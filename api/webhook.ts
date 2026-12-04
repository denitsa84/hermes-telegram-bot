function env(key: string): string {
  return (process.env[key] || '').trim()
}

const TELEGRAM_TOKEN = env('TELEGRAM_BOT_TOKEN')
const ALLOWED_CHAT_ID = env('ALLOWED_CHAT_ID')
const OPENROUTER_KEY = env('OPENROUTER_API_KEY')
const ANTHROPIC_KEY = env('ANTHROPIC_API_KEY')
const ASTRO_URL = env('ASTRO_SUPABASE_URL')
const ASTRO_KEY = env('ASTRO_SUPABASE_KEY')
const STRIPE_KEY = env('STRIPE_SECRET_KEY')
const WEBHOOK_SECRET = env('WEBHOOK_SECRET')
const GITHUB_TOKEN = env('GITHUB_TOKEN')
const VERCEL_TOKEN = env('VERCEL_TOKEN')
const VERCEL_TEAM_ID = env('VERCEL_TEAM_ID')
const ASTRO_PROJECT_ID = env('ASTRO_PROJECT_ID')
const GITHUB_REPO = 'denitsa84/astroaureum'

// ─── Telegram ─────────────────────────────────────────────────────────────────

async function send(chatId: string, text: string, opts: Record<string, unknown> = {}): Promise<void> {
  for (const chunk of split(text)) {
    await fetch(`https://api.telegram.org/bot${TELEGRAM_TOKEN}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chatId, text: chunk, parse_mode: 'HTML', ...opts }),
    })
  }
}

async function sendPhoto(chatId: string, imageBuffer: ArrayBuffer, caption = ''): Promise<void> {
  const boundary = 'boundary' + Date.now()
  const metaStr = `--${boundary}\r\nContent-Disposition: form-data; name="chat_id"\r\n\r\n${chatId}\r\n` +
    `--${boundary}\r\nContent-Disposition: form-data; name="caption"\r\n\r\n${caption}\r\n` +
    `--${boundary}\r\nContent-Disposition: form-data; name="photo"; filename="screenshot.png"\r\nContent-Type: image/png\r\n\r\n`
  const endStr = `\r\n--${boundary}--\r\n`
  const meta = new TextEncoder().encode(metaStr)
  const end = new TextEncoder().encode(endStr)
  const img = new Uint8Array(imageBuffer)
  const body = new Uint8Array(meta.length + img.length + end.length)
  body.set(meta, 0)
  body.set(img, meta.length)
  body.set(end, meta.length + img.length)
  await fetch(`https://api.telegram.org/bot${TELEGRAM_TOKEN}/sendPhoto`, {
    method: 'POST',
    headers: { 'Content-Type': `multipart/form-data; boundary=${boundary}` },
    body,
  })
}

async function answerCallback(callbackId: string, text = ''): Promise<void> {
  await fetch(`https://api.telegram.org/bot${TELEGRAM_TOKEN}/answerCallbackQuery`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ callback_query_id: callbackId, text }),
  })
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

function inlineKeyboard(rows: Array<Array<{ text: string; callback_data: string }>>) {
  return { reply_markup: JSON.stringify({ inline_keyboard: rows }) }
}

// ─── Supabase (astro-aureum) ──────────────────────────────────────────────────

async function astro(path: string, method = 'GET', body?: unknown): Promise<any> {
  try {
    const res = await fetch(`${ASTRO_URL}/rest/v1/${path}`, {
      method,
      headers: {
        'apikey': ASTRO_KEY,
        'Authorization': `Bearer ${ASTRO_KEY}`,
        'Content-Type': 'application/json',
        ...(method === 'POST' ? { 'Prefer': 'return=representation' } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    })
    if (method === 'DELETE') return null
    return res.json()
  } catch {
    return null
  }
}

// ─── Stripe ───────────────────────────────────────────────────────────────────

async function stripe(path: string, params?: Record<string, string>): Promise<any> {
  const qs = params ? '?' + new URLSearchParams(params).toString() : ''
  const res = await fetch(`https://api.stripe.com/v1/${path}${qs}`, {
    headers: { 'Authorization': `Basic ${btoa(STRIPE_KEY + ':')}` },
  })
  return res.json()
}

// ─── GitHub API ───────────────────────────────────────────────────────────────

async function ghApi(path: string, method = 'GET', body?: unknown): Promise<any> {
  const res = await fetch(`https://api.github.com${path}`, {
    method,
    headers: {
      'Authorization': `Bearer ${GITHUB_TOKEN}`,
      'Accept': 'application/vnd.github.v3+json',
      'Content-Type': 'application/json',
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  })
  return res.json()
}

async function ghReadFile(repo: string, path: string): Promise<{ content: string; sha: string } | null> {
  const data = await ghApi(`/repos/${repo}/contents/${path}`)
  if (!data.content) return null
  const decoded = Buffer.from(data.content, 'base64').toString('utf8')
  return { content: decoded, sha: data.sha }
}

async function ghWriteFile(repo: string, path: string, content: string, message: string, sha: string): Promise<boolean> {
  const encoded = Buffer.from(content).toString('base64')
  const res = await ghApi(`/repos/${repo}/contents/${path}`, 'PUT', { message, content: encoded, sha })
  return !!res.commit
}

// ─── Vercel API ───────────────────────────────────────────────────────────────

async function vercelApi(path: string, method = 'GET', body?: unknown): Promise<any> {
  const sep = path.includes('?') ? '&' : '?'
  const teamParam = VERCEL_TEAM_ID ? `${sep}teamId=${VERCEL_TEAM_ID}` : ''
  const res = await fetch(`https://api.vercel.com${path}${teamParam}`, {
    method,
    headers: {
      'Authorization': `Bearer ${VERCEL_TOKEN}`,
      'Content-Type': 'application/json',
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  })
  return res.json()
}

// ─── Business Commands ────────────────────────────────────────────────────────

async function cmdDashboard(): Promise<string> {
  const now = new Date()
  const today = now.toISOString().split('T')[0]
  const weekAgo = new Date(now.getTime() - 7 * 86400000).toISOString()

  const [orders, leads, convos, msgs] = await Promise.all([
    astro(`orders?select=id,status,amount_paid,currency,created_at&order=created_at.desc&limit=20`),
    astro(`free_leads?select=id&created_at=gte.${weekAgo}`),
    astro(`stella_conversations?select=id&created_at=gte.${weekAgo}`),
    astro(`stella_messages?select=id&role=eq.user&created_at=gte.${weekAgo}`),
  ])

  const paid = Array.isArray(orders) ? orders.filter((o: any) => ['completed', 'paid'].includes(o.status)) : []
  const pending = Array.isArray(orders) ? orders.filter((o: any) => ['pending', 'generating'].includes(o.status)) : []
  const revenue = paid.reduce((s: number, o: any) => s + (o.amount_paid || 0), 0) / 100

  return (
    `<b>Dashboard — ${today}</b>\n\n` +
    `Ventas: ${paid.length} completadas, ${pending.length} en proceso\n` +
    `Ingresos: ${revenue.toFixed(2)} EUR\n\n` +
    `Shivani (7 dias): ${Array.isArray(convos) ? convos.length : 0} conv / ${Array.isArray(msgs) ? msgs.length : 0} mensajes\n` +
    `Leads nuevos (7 dias): ${Array.isArray(leads) ? leads.length : 0}`
  )
}

async function cmdVentas(): Promise<string> {
  const orders = await astro(
    `orders?select=id,product_id,customer_name,amount_paid,currency,status,created_at&order=created_at.desc&limit=10`
  )
  if (!Array.isArray(orders) || !orders.length) return 'No hay pedidos recientes.'

  const lines = orders.map((o: any, i: number) => {
    const amount = ((o.amount_paid || 0) / 100).toFixed(2)
    const date = new Date(o.created_at).toLocaleDateString('es-ES')
    const status = o.status === 'completed' ? 'OK' : o.status === 'paid' ? 'Pagado' : o.status
    return `${i + 1}. <b>${esc(o.product_id || '?')}</b> — ${amount} ${(o.currency || 'EUR').toUpperCase()}\n   ${esc(o.customer_name || 'Anonimo')} | ${status} | ${date}`
  })

  return `<b>Ultimos 10 pedidos</b>\n\n${lines.join('\n\n')}`
}

async function cmdLeads(): Promise<string> {
  const weekAgo = new Date(Date.now() - 7 * 86400000).toISOString()
  const monthAgo = new Date(Date.now() - 30 * 86400000).toISOString()

  const [w, m] = await Promise.all([
    astro(`free_leads?select=id&created_at=gte.${weekAgo}`),
    astro(`free_leads?select=id&created_at=gte.${monthAgo}`),
  ])

  return `<b>Leads</b>\n\n7 dias: ${Array.isArray(w) ? w.length : 0}\n30 dias: ${Array.isArray(m) ? m.length : 0}`
}

async function cmdStripe(): Promise<string> {
  if (!STRIPE_KEY) return 'Stripe no configurado.'
  const [bal, charges] = await Promise.all([stripe('balance'), stripe('charges', { limit: '5' })])

  let text = '<b>Stripe</b>\n\n'
  for (const b of (bal.available || [])) {
    text += `Disponible: ${(b.amount / 100).toFixed(2)} ${b.currency.toUpperCase()}\n`
  }
  if (charges.data?.length) {
    text += '\n<b>Ultimos cobros:</b>\n'
    for (const c of charges.data) {
      const date = new Date(c.created * 1000).toLocaleDateString('es-ES')
      text += `  ${(c.amount / 100).toFixed(2)} ${c.currency.toUpperCase()} | ${c.paid ? 'OK' : c.status} | ${date}\n`
    }
  }
  return text
}

async function cmdShivani(): Promise<string> {
  const weekAgo = new Date(Date.now() - 7 * 86400000).toISOString()
  const [convos, msgs] = await Promise.all([
    astro(`stella_conversations?select=id,channel,language,created_at&order=created_at.desc&limit=8`),
    astro(`stella_messages?select=id&role=eq.user&created_at=gte.${weekAgo}`),
  ])

  let text = `<b>Shivani</b>\n\nMensajes (7 dias): ${Array.isArray(msgs) ? msgs.length : 0}\n`
  if (Array.isArray(convos) && convos.length) {
    text += '\n<b>Ultimas conversaciones:</b>\n'
    for (const c of convos.slice(0, 5)) {
      text += `  ${c.channel} | ${c.language || '?'} | ${new Date(c.created_at).toLocaleDateString('es-ES')}\n`
    }
  }
  return text
}

async function cmdPreview(): Promise<string> {
  if (!VERCEL_TOKEN || !ASTRO_PROJECT_ID) return 'VERCEL_TOKEN o ASTRO_PROJECT_ID no configurados.'
  const data = await vercelApi(`/v6/deployments?projectId=${ASTRO_PROJECT_ID}&limit=5`)
  const deployments: any[] = data.deployments || []
  if (!deployments.length) return 'No hay deployments.'

  const lines = deployments.map((d: any, i: number) => {
    const url = d.url ? `https://${d.url}` : '—'
    const state = d.readyState || d.state || '?'
    const date = d.createdAt ? new Date(d.createdAt).toLocaleDateString('es-ES') : '?'
    const type = d.target === 'production' ? 'PROD' : 'Preview'
    return `${i + 1}. [${type}] ${state} — ${date}\n   ${url}`
  })

  const latest = deployments.find((d: any) => d.target !== 'production') || deployments[0]
  const previewUrl = latest?.url ? `https://${latest.url}` : null

  return `<b>Deployments — astroaureum.com</b>\n\n${lines.join('\n\n')}` +
    (previewUrl ? `\n\n<b>Preview mas reciente:</b>\n${previewUrl}` : '')
}

async function cmdGit(repo = GITHUB_REPO): Promise<string> {
  const commits = await ghApi(`/repos/${repo}/commits?per_page=8`)
  if (!Array.isArray(commits)) return `No se pudo leer commits de ${repo}.`

  const lines = commits.map((c: any, i: number) => {
    const date = new Date(c.commit.author.date).toLocaleDateString('es-ES')
    const msg = c.commit.message.split('\n')[0].slice(0, 70)
    const sha = c.sha.slice(0, 7)
    return `${i + 1}. [${sha}] ${esc(msg)}\n   ${date}`
  })

  return `<b>Commits recientes — ${repo}</b>\n\n${lines.join('\n\n')}`
}

async function cmdVerArchivo(path: string, repo = GITHUB_REPO): Promise<string> {
  const file = await ghReadFile(repo, path)
  if (!file) return `No se encontro: ${path}`

  const content = file.content.slice(0, 3000)
  const truncated = file.content.length > 3000 ? '\n...[truncado]' : ''
  return `<b>${esc(path)}</b>\n\n<code>${esc(content)}${truncated}</code>`
}

async function cmdCaptura(chatId: string, url: string): Promise<void> {
  // Fetch screenshot binary via microlink API and upload directly to Telegram
  const microlinkUrl = `https://api.microlink.io?url=${encodeURIComponent(url)}&screenshot=true&meta=false&embed=screenshot.url`
  const imgRes = await fetch(microlinkUrl, { headers: { 'User-Agent': 'Mozilla/5.0' } })
  if (!imgRes.ok) {
    await send(chatId, `No se pudo capturar: ${url}`)
    return
  }
  const buffer = await imgRes.arrayBuffer()
  await sendPhoto(chatId, buffer, `Captura: ${url}`)
}

// ─── AI (Claude primero, OpenRouter como fallback) ────────────────────────────

const SYS = `Eres Hermes, el asistente operativo de Denitsa Georgieva, propietaria de Astro Aureum (astroaureum.com). Ella te contacta desde Telegram desde su movil.

Astro Aureum: SaaS de astrologia. Next.js 15 + TypeScript + Supabase + Stripe + Vercel. 37 productos, 13 packs, bot de voz Shivani, lecturas AI con Claude. Repo: denitsa84/astroaureum en GitHub.

Comandos que el bot puede ejecutar directamente:
/biz /ventas /shivani /leads /stripe /preview /git /ver <ruta> /captura [url] /deploy /tasks /ayuda

Para cambios en codigo o tareas que requieren el PC, indica que se guardara como tarea.

REGLAS: Responde en espanol. Sin emojis. Maximo 3 parrafos. Directo y concreto.

Responde con JSON sin markdown:
{"response":"...","is_task":false,"task_summary":null}
Si requiere accion en PC: {"response":"Entendido, guardado como tarea.","is_task":true,"task_summary":"descripcion"}`

async function askAI(msg: string): Promise<{ response: string; is_task: boolean; task_summary: string | null }> {
  let raw = ''

  try {
    if (ANTHROPIC_KEY) {
      const res = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: {
          'x-api-key': ANTHROPIC_KEY,
          'anthropic-version': '2023-06-01',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model: 'claude-haiku-4-5-20251001',
          max_tokens: 1500,
          system: SYS,
          messages: [{ role: 'user', content: msg }],
        }),
      })
      const data = await res.json() as any
      raw = data.content?.[0]?.text || ''
    }

    if (!raw && OPENROUTER_KEY) {
      const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${OPENROUTER_KEY}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model: 'google/gemini-2.5-flash',
          messages: [{ role: 'system', content: SYS }, { role: 'user', content: msg }],
          response_format: { type: 'json_object' },
          max_tokens: 1500,
        }),
      })
      const data = await res.json() as any
      raw = data.choices?.[0]?.message?.content || ''
    }
  } catch {}

  if (!raw) return { response: 'No hay AI disponible en este momento.', is_task: false, task_summary: null }

  try {
    const p = JSON.parse(raw)
    return { response: p.response || raw, is_task: !!p.is_task, task_summary: p.task_summary || null }
  } catch {
    return { response: raw, is_task: false, task_summary: null }
  }
}

// In-memory task queue (resets on cold start, but sufficient for session use)
const taskQueue: Array<{ summary: string; date: string }> = []

// ─── Help ─────────────────────────────────────────────────────────────────────

const HELP = `<b>Hermes v2 — Control de Astro Aureum</b>

<b>Negocio:</b>
/biz — Dashboard (ventas, leads, Shivani)
/ventas — Ultimos 10 pedidos
/shivani — Estadisticas Shivani
/leads — Leads nuevos
/stripe — Balance y cobros

<b>Web y Codigo:</b>
/preview — Deployments y URL de preview
/git — Commits recientes
/ver ruta/al/archivo — Lee un archivo del repo
/captura [url] — Captura de pantalla

<b>Deploy:</b>
/deploy — Publicar en produccion (pide confirmacion)

<b>Sistema:</b>
/tasks — Tareas anotadas en esta sesion
/ayuda — Esta ayuda

<b>Chat libre:</b>
Cualquier mensaje → Hermes (IA con contexto de tu negocio)`

// ─── Handler ──────────────────────────────────────────────────────────────────

export default async function handler(req: any, res: any) {
  if (req.method !== 'POST') {
    return res.status(200).json({ ok: true, bot: 'hermes', version: '2.0' })
  }

  if (WEBHOOK_SECRET && req.headers['x-telegram-bot-api-secret-token'] !== WEBHOOK_SECRET) {
    return res.status(401).end()
  }

  // ── Callback query (confirmations via inline buttons) ──
  const cb = req.body?.callback_query
  if (cb) {
    const chatId = String(cb.message?.chat?.id || '')
    if (chatId !== ALLOWED_CHAT_ID) {
      await answerCallback(cb.id, 'No autorizado')
      return res.status(200).json({ ok: true })
    }
    await answerCallback(cb.id)
    const data = cb.data || ''

    if (data === 'deploy_confirm') {
      await send(chatId, 'Iniciando deployment a produccion...')
      const deployRes = await vercelApi(`/v13/deployments`, 'POST', {
        name: 'astroaureum',
        project: ASTRO_PROJECT_ID,
        target: 'production',
      })
      if (deployRes.id) {
        await send(chatId, `Deployment iniciado.\nID: ${deployRes.id}\nURL: https://${deployRes.url || 'pending.vercel.app'}`)
      } else {
        await send(chatId, `Error al iniciar deployment: ${JSON.stringify(deployRes.error || deployRes)}`)
      }
    } else if (data === 'deploy_cancel') {
      await send(chatId, 'Deployment cancelado.')
    }

    return res.status(200).json({ ok: true })
  }

  // ── Regular message ──
  const msg = req.body?.message
  if (!msg?.chat?.id) return res.status(200).json({ ok: true })

  const chatId = String(msg.chat.id)
  if (chatId !== ALLOWED_CHAT_ID) return res.status(200).json({ ok: true })

  const text = (msg.text || msg.caption || '').trim()
  if (!text) return res.status(200).json({ ok: true })

  try {
    await typing(chatId)

    if (text === '/start' || text === '/ayuda' || text === '/help') {
      await send(chatId, HELP)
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

    if (text === '/preview' || text === '/deploys') {
      await send(chatId, await cmdPreview())
      return res.status(200).json({ ok: true })
    }

    if (text === '/git' || text.startsWith('/git ')) {
      const repo = text.split(' ')[1] || GITHUB_REPO
      await send(chatId, await cmdGit(repo))
      return res.status(200).json({ ok: true })
    }

    if (text.startsWith('/ver ')) {
      const path = text.slice(5).trim()
      if (!path) {
        await send(chatId, 'Uso: /ver ruta/al/archivo.ts')
        return res.status(200).json({ ok: true })
      }
      await send(chatId, await cmdVerArchivo(path))
      return res.status(200).json({ ok: true })
    }

    if (text.startsWith('/captura') || text.startsWith('/screenshot')) {
      const url = text.split(' ')[1] || 'https://astroaureum.com'
      await cmdCaptura(chatId, url)
      return res.status(200).json({ ok: true })
    }

    if (text === '/deploy') {
      await send(chatId,
        'Vas a publicar en PRODUCCION (astroaureum.com).\n\n¿Confirmas?',
        inlineKeyboard([[
          { text: 'SI, publicar ahora', callback_data: 'deploy_confirm' },
          { text: 'Cancelar', callback_data: 'deploy_cancel' },
        ]])
      )
      return res.status(200).json({ ok: true })
    }

    if (text === '/tasks') {
      if (!taskQueue.length) {
        await send(chatId, 'No hay tareas anotadas en esta sesion.')
      } else {
        const lines = taskQueue.map((t, i) => `${i + 1}. ${t.summary} (${t.date})`)
        await send(chatId, `<b>Tareas de esta sesion (${taskQueue.length}):</b>\n\n${lines.join('\n')}`)
      }
      return res.status(200).json({ ok: true })
    }

    // ── AI Chat ──
    const ai = await askAI(text)

    if (ai.is_task && ai.task_summary) {
      taskQueue.push({ summary: ai.task_summary, date: new Date().toLocaleDateString('es-ES') })
    }

    await send(chatId, ai.response)
  } catch (err: any) {
    console.error('Webhook error:', err)
    try { await send(chatId, `Error: ${String(err).slice(0, 200)}`) } catch {}
  }

  return res.status(200).json({ ok: true })
}
