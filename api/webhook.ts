function env(key: string): string {
  return (process.env[key] || '').trim()
}

const TELEGRAM_TOKEN = env('TELEGRAM_BOT_TOKEN')
const ALLOWED_CHAT_ID = env('ALLOWED_CHAT_ID')
const OPENROUTER_API_KEY = env('OPENROUTER_API_KEY')
const SUPABASE_URL = env('SUPABASE_URL')
const SUPABASE_KEY = env('SUPABASE_SERVICE_KEY')
const ASTRO_URL = env('ASTRO_SUPABASE_URL')
const ASTRO_KEY = env('ASTRO_SUPABASE_KEY')
const STRIPE_KEY = env('STRIPE_SECRET_KEY')
const WEBHOOK_SECRET = env('WEBHOOK_SECRET')

// ─── Telegram ────────────────────────────────────────────────────────────────

async function send(chatId: string, text: string): Promise<void> {
  for (const chunk of split(text)) {
    await fetch(`https://api.telegram.org/bot${TELEGRAM_TOKEN}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chatId, text: chunk, parse_mode: 'HTML' }),
    })
  }
}

async function typing(chatId: string): Promise<void> {
  await fetch(`https://api.telegram.org/bot${TELEGRAM_TOKEN}/sendChatAction`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chat_id: chatId, action: 'typing' }),
  })
}

function split(text: string, limit = 4096): string[] {
  if (text.length <= limit) return [text]
  const chunks: string[] = []
  let cur = ''
  for (const line of text.split('\n')) {
    const next = cur ? cur + '\n' + line : line
    if (next.length > limit) {
      if (cur) chunks.push(cur)
      cur = line.length > limit ? line.slice(0, limit) : line
    } else cur = next
  }
  if (cur) chunks.push(cur)
  return chunks
}

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

// ─── Supabase helpers ────────────────────────────────────────────────────────

async function supa(url: string, key: string, path: string, method = 'GET', body?: unknown): Promise<any> {
  const res = await fetch(`${url}/rest/v1/${path}`, {
    method,
    headers: {
      'apikey': key,
      'Authorization': `Bearer ${key}`,
      'Content-Type': 'application/json',
      ...(method === 'POST' ? { 'Prefer': 'return=representation' } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  })
  if (method === 'DELETE') return null
  return res.json()
}

const bos = (path: string, method = 'GET', body?: unknown) => supa(SUPABASE_URL, SUPABASE_KEY, path, method, body)
const astro = (path: string) => supa(ASTRO_URL, ASTRO_KEY, path)

// ─── Stripe helper ───────────────────────────────────────────────────────────

async function stripe(path: string, params?: Record<string, string>): Promise<any> {
  const qs = params ? '?' + new URLSearchParams(params).toString() : ''
  const res = await fetch(`https://api.stripe.com/v1/${path}${qs}`, {
    headers: { 'Authorization': `Basic ${btoa(STRIPE_KEY + ':')}` },
  })
  return res.json()
}

// ─── Business Commands ───────────────────────────────────────────────────────

async function cmdDashboard(): Promise<string> {
  const now = new Date()
  const today = now.toISOString().split('T')[0]
  const weekAgo = new Date(now.getTime() - 7 * 86400000).toISOString()

  const [orders, leads, shivaniConvos, shivaniMsgs, blogPosts] = await Promise.all([
    astro(`orders?select=id,status,amount_paid,currency,product_id,created_at&order=created_at.desc&limit=20`),
    astro(`free_leads?select=id,created_at&created_at=gte.${weekAgo}`),
    astro(`stella_conversations?select=id,channel,created_at&created_at=gte.${weekAgo}`),
    astro(`stella_messages?select=id,role,created_at&role=eq.user&created_at=gte.${weekAgo}`),
    astro(`blog_posts?select=id,views,created_at&created_at=gte.${weekAgo}`),
  ])

  const paidOrders = Array.isArray(orders) ? orders.filter((o: any) => o.status === 'completed' || o.status === 'paid') : []
  const pendingOrders = Array.isArray(orders) ? orders.filter((o: any) => o.status === 'pending' || o.status === 'generating') : []
  const totalRevenue = paidOrders.reduce((sum: number, o: any) => sum + (o.amount_paid || 0), 0) / 100
  const leadCount = Array.isArray(leads) ? leads.length : 0
  const convoCount = Array.isArray(shivaniConvos) ? shivaniConvos.length : 0
  const msgCount = Array.isArray(shivaniMsgs) ? shivaniMsgs.length : 0
  const totalViews = Array.isArray(blogPosts) ? blogPosts.reduce((s: number, p: any) => s + (p.views || 0), 0) : 0

  return (
    `<b>Dashboard — ${today}</b>\n\n` +
    `<b>Ventas (ultimas 20)</b>\n` +
    `  Completadas: ${paidOrders.length}\n` +
    `  En proceso: ${pendingOrders.length}\n` +
    `  Ingresos: ${totalRevenue.toFixed(2)} EUR\n\n` +
    `<b>Shivani (7 dias)</b>\n` +
    `  Conversaciones: ${convoCount}\n` +
    `  Mensajes de usuarios: ${msgCount}\n\n` +
    `<b>Leads gratuitos (7 dias)</b>\n` +
    `  Nuevos: ${leadCount}\n\n` +
    `<b>Blog (7 dias)</b>\n` +
    `  Visitas totales: ${totalViews}`
  )
}

async function cmdVentas(): Promise<string> {
  const orders = await astro(
    `orders?select=id,product_id,customer_name,amount_paid,currency,status,created_at&order=created_at.desc&limit=10`
  )
  if (!Array.isArray(orders) || orders.length === 0) return 'No hay pedidos recientes.'

  const lines = orders.map((o: any, i: number) => {
    const amount = ((o.amount_paid || 0) / 100).toFixed(2)
    const date = new Date(o.created_at).toLocaleDateString('es-ES')
    const status = o.status === 'completed' ? 'OK' : o.status === 'paid' ? 'Pagado' : o.status
    return `${i + 1}. <b>${esc(o.product_id)}</b> — ${amount} ${o.currency?.toUpperCase() || 'EUR'}\n   ${esc(o.customer_name || 'Anonimo')} | ${status} | ${date}`
  })

  return `<b>Ultimos 10 pedidos</b>\n\n${lines.join('\n\n')}`
}

async function cmdShivani(): Promise<string> {
  const weekAgo = new Date(Date.now() - 7 * 86400000).toISOString()

  const [convos, msgs, purchases] = await Promise.all([
    astro(`stella_conversations?select=id,channel,language,created_at&order=created_at.desc&limit=10`),
    astro(`stella_messages?select=id,role,created_at&role=eq.user&created_at=gte.${weekAgo}`),
    astro(`stella_purchases?select=id,credits,amount_cents,status,created_at&order=created_at.desc&limit=5`),
  ])

  const msgCount = Array.isArray(msgs) ? msgs.length : 0
  const convoList = Array.isArray(convos) ? convos : []
  const purchaseList = Array.isArray(purchases) ? purchases : []

  let text = `<b>Shivani — Estadisticas</b>\n\n`
  text += `Mensajes de usuarios (7 dias): ${msgCount}\n\n`

  if (convoList.length > 0) {
    text += `<b>Ultimas conversaciones:</b>\n`
    for (const c of convoList.slice(0, 5)) {
      const date = new Date(c.created_at).toLocaleDateString('es-ES')
      text += `  ${c.channel} | ${c.language || '?'} | ${date}\n`
    }
  }

  if (purchaseList.length > 0) {
    text += `\n<b>Ultimas compras de creditos:</b>\n`
    for (const p of purchaseList) {
      const amount = ((p.amount_cents || 0) / 100).toFixed(2)
      text += `  ${p.credits} creditos — $${amount} | ${p.status}\n`
    }
  }

  return text
}

async function cmdLeads(): Promise<string> {
  const weekAgo = new Date(Date.now() - 7 * 86400000).toISOString()
  const monthAgo = new Date(Date.now() - 30 * 86400000).toISOString()

  const [weekLeads, monthLeads, subs] = await Promise.all([
    astro(`free_leads?select=id&created_at=gte.${weekAgo}`),
    astro(`free_leads?select=id&created_at=gte.${monthAgo}`),
    astro(`horoscope_subscribers?select=id,is_active&is_active=eq.true`),
  ])

  const wk = Array.isArray(weekLeads) ? weekLeads.length : 0
  const mo = Array.isArray(monthLeads) ? monthLeads.length : 0
  const subCount = Array.isArray(subs) ? subs.length : 0

  return (
    `<b>Leads y Suscriptores</b>\n\n` +
    `Leads gratuitos (7 dias): ${wk}\n` +
    `Leads gratuitos (30 dias): ${mo}\n` +
    `Suscriptores horoscopo activos: ${subCount}`
  )
}

async function cmdStripe(): Promise<string> {
  if (!STRIPE_KEY) return 'Stripe no configurado.'

  const balance = await stripe('balance')
  const charges = await stripe('charges', { limit: '5' })

  let text = '<b>Stripe — Balance</b>\n\n'

  if (balance.available) {
    for (const b of balance.available) {
      text += `Disponible: ${(b.amount / 100).toFixed(2)} ${b.currency.toUpperCase()}\n`
    }
  }
  if (balance.pending) {
    for (const b of balance.pending) {
      text += `Pendiente: ${(b.amount / 100).toFixed(2)} ${b.currency.toUpperCase()}\n`
    }
  }

  if (charges.data?.length > 0) {
    text += '\n<b>Ultimos cobros:</b>\n'
    for (const c of charges.data) {
      const amount = (c.amount / 100).toFixed(2)
      const date = new Date(c.created * 1000).toLocaleDateString('es-ES')
      const status = c.paid ? 'Pagado' : c.status
      text += `  ${amount} ${c.currency.toUpperCase()} | ${status} | ${date}\n`
    }
  }

  return text
}

// ─── Cloud task queue (business-os Supabase) ─────────────────────────────────

async function saveTask(chatId: string, message: string, summary: string): Promise<void> {
  await bos('cloud_tasks', 'POST', { chat_id: chatId, message, summary, status: 'pending' })
}

async function getPendingTasks(): Promise<any[]> {
  return bos('cloud_tasks?status=eq.pending&order=created_at.asc')
}

async function getHistory(chatId: string): Promise<Array<{ role: string; content: string }>> {
  return bos(`cloud_messages?chat_id=eq.${chatId}&order=created_at.desc&limit=10`)
}

async function saveMsg(chatId: string, role: string, content: string): Promise<void> {
  await bos('cloud_messages', 'POST', { chat_id: chatId, role, content })
}

// ─── AI (OpenRouter) ─────────────────────────────────────────────────────────

const SYS = `Eres Levy, el asistente operativo de Denitsa. Ella te contacta desde Telegram mientras su ordenador esta apagado.

CONTEXTO:
- Astro Aureum (astroaureum.com): SaaS de astrologia, 37 productos, 13 packs. Next.js + Supabase + Stripe + Vercel.
- ALZAR BOOKS: editorial digital.
- Shivani: astrologa virtual con chat en astroaureum.com.
- Proyectos en su PC: astro-aureum/, alzar-books/, astro-aureum-bg/ en Desktop/Antigravity/.
- Tiene 15+ skills de Claude Code: fabrica de libros (10 agentes), fabrica de videos, astrologia, portadas, etc.

TU SITUACION:
- Version CLOUD (limitada). NO puedes editar archivos, ejecutar codigo, ni acceder al PC.
- PUEDES: chatear, responder preguntas, planificar, dar consejos, organizar ideas.
- Ella puede usar estos comandos directos: /biz /ventas /shivani /leads /stripe /tasks
- Si ella da una ORDEN que requiere accion en su PC (editar codigo, crear libros, generar contenido, deploy, git, npm, crear archivos, disenar, etc.), marcala como tarea pendiente.

REGLAS:
- Responde SIEMPRE en espanol
- NO uses emojis
- Se directo y conciso, maximo 2-3 parrafos
- Si no sabes algo, dilo honestamente

Responde SOLO con JSON valido (sin markdown, sin backticks):
{"response":"tu respuesta","is_task":false,"task_summary":null}

Si detectas que es una tarea para el PC:
{"response":"Entendido. Tarea guardada: [resumen]. Se ejecutara cuando enciendas el PC.","is_task":true,"task_summary":"resumen corto"}`

async function askAI(msg: string, history: Array<{ role: string; content: string }>): Promise<{
  response: string; is_task: boolean; task_summary: string | null
}> {
  const messages = [
    { role: 'system', content: SYS },
    ...history.reverse().map((m) => ({ role: m.role, content: m.content })),
    { role: 'user', content: msg },
  ]

  const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${OPENROUTER_API_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model: 'google/gemini-2.5-flash',
      messages,
      response_format: { type: 'json_object' },
      max_tokens: 2000,
    }),
  })

  if (!res.ok) throw new Error(`OpenRouter ${res.status}`)

  const data = await res.json() as any
  const raw = data.choices?.[0]?.message?.content || ''

  try {
    const p = JSON.parse(raw)
    return { response: p.response || raw, is_task: !!p.is_task, task_summary: p.task_summary || null }
  } catch {
    return { response: raw, is_task: false, task_summary: null }
  }
}

// ─── Handler ─────────────────────────────────────────────────────────────────

export default async function handler(req: any, res: any) {
  if (req.method !== 'POST') {
    return res.status(200).json({ ok: true, mode: 'cloud' })
  }

  if (WEBHOOK_SECRET && req.headers['x-telegram-bot-api-secret-token'] !== WEBHOOK_SECRET) {
    return res.status(401).end()
  }

  const msg = req.body?.message
  if (!msg?.chat?.id) return res.status(200).json({ ok: true })

  const chatId = String(msg.chat.id)
  if (chatId !== ALLOWED_CHAT_ID) return res.status(200).json({ ok: true })

  const text = (msg.text || msg.caption || '').trim()
  if (!text) return res.status(200).json({ ok: true })

  try {
    await typing(chatId)

    // ── Business Commands ──
    if (text === '/start') {
      await send(chatId,
        '<b>Modo cloud activo</b>\n\n' +
        'Tu PC esta apagado. Puedo chatear y gestionar tu negocio.\n\n' +
        '<b>Negocio:</b>\n' +
        '/biz — Dashboard completo\n' +
        '/ventas — Ultimos pedidos\n' +
        '/shivani — Stats de Shivani\n' +
        '/leads — Leads y suscriptores\n' +
        '/stripe — Balance y cobros\n\n' +
        '<b>Sistema:</b>\n' +
        '/tasks — Tareas pendientes para el PC\n' +
        '/clear — Borrar historial de chat')
      return res.status(200).json({ ok: true })
    }

    if (text === '/biz' || text === '/dashboard') {
      await send(chatId, await cmdDashboard())
      return res.status(200).json({ ok: true })
    }

    if (text === '/ventas') {
      await send(chatId, await cmdVentas())
      return res.status(200).json({ ok: true })
    }

    if (text === '/shivani') {
      await send(chatId, await cmdShivani())
      return res.status(200).json({ ok: true })
    }

    if (text === '/leads') {
      await send(chatId, await cmdLeads())
      return res.status(200).json({ ok: true })
    }

    if (text === '/stripe') {
      await send(chatId, await cmdStripe())
      return res.status(200).json({ ok: true })
    }

    if (text === '/tasks') {
      const tasks = await getPendingTasks()
      if (!Array.isArray(tasks) || !tasks.length) {
        await send(chatId, 'No hay tareas pendientes.')
      } else {
        const lines = tasks.map((t: any, i: number) =>
          `${i + 1}. <b>${esc(t.summary || t.message.slice(0, 80))}</b>\n   ${new Date(t.created_at).toLocaleDateString('es-ES')}`)
        await send(chatId, `<b>Tareas pendientes (${tasks.length})</b>\n\n${lines.join('\n\n')}`)
      }
      return res.status(200).json({ ok: true })
    }

    if (text === '/clear') {
      await bos(`cloud_messages?chat_id=eq.${chatId}`, 'DELETE')
      await send(chatId, 'Historial borrado.')
      return res.status(200).json({ ok: true })
    }

    // ── AI Chat ──
    const history = await getHistory(chatId)
    const ai = await askAI(text, history)

    if (ai.is_task && ai.task_summary) {
      await saveTask(chatId, text, ai.task_summary)
    }

    await Promise.all([
      saveMsg(chatId, 'user', text),
      saveMsg(chatId, 'assistant', ai.response),
    ])

    await send(chatId, ai.response)
  } catch (err: any) {
    console.error('Webhook error:', err)
    await send(chatId, `Error: ${String(err).slice(0, 300)}`).catch(() => {})
  }

  return res.status(200).json({ ok: true })
}
