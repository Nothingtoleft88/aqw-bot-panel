import crypto from 'node:crypto'
import express from 'express'
import { BotSession } from './bot-session.js'
import { fetchAqwCharacterSnapshot } from './fetch-classes.js'

const PORT = Number.parseInt(process.env.WORKER_PORT || '3200', 10)
const HOST = process.env.WORKER_HOST || '127.0.0.1'
const PANEL_URL = process.env.PANEL_URL || 'http://127.0.0.1:3100'
const WORKER_TOKEN = process.env.EXTERNAL_WORKER_TOKEN || ''
const AQW_LOGIN_URL = process.env.AQW_LOGIN_URL || 'https://game.aq.com/game/api/login/now'

const sessions = new Map()

function verifyBearer(req, res, next) {
  if (!WORKER_TOKEN) return next()
  const auth = String(req.headers.authorization || '')
  const provided = auth.startsWith('Bearer ') ? auth.slice(7).trim() : ''
  const a = Buffer.from(provided)
  const b = Buffer.from(WORKER_TOKEN)
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return res.status(401).json({ error: 'Unauthorized worker token.' })
  }
  next()
}

const app = express()
app.disable('x-powered-by')
app.use(express.json({ limit: '2mb' }))

app.get('/health', (_req, res) => {
  res.json({
    ok: true,
    active_sessions: sessions.size,
    login_url: AQW_LOGIN_URL,
  })
})

app.post('/start', verifyBearer, async (req, res) => {
  const job = req.body || {}
  const botId = Number(job.bot_id)
  if (!botId) return res.status(400).json({ error: 'bot_id wajib diisi.' })
  if (!job.username || !job.password) {
    return res.status(400).json({ error: 'Username & password AQW wajib tersedia di Vault Karakter.' })
  }

  const prev = sessions.get(botId)
  if (prev) {
    await prev.stop('Restarted')
    sessions.delete(botId)
  }

  const session = new BotSession(job, {
    panelUrl: PANEL_URL,
    workerToken: WORKER_TOKEN,
    aqwLoginUrl: AQW_LOGIN_URL,
  })
  sessions.set(botId, session)
  session.start()

  res.json({ ok: true, bot_id: botId, status: 'starting' })
})

app.post('/stop', verifyBearer, async (req, res) => {
  const botId = Number(req.body?.bot_id)
  const reason = String(req.body?.reason || 'Dihentikan oleh operator')
  const session = sessions.get(botId)
  if (session) {
    await session.stop(reason)
    sessions.delete(botId)
  }
  res.json({ ok: true, bot_id: botId, stopped: Boolean(session) })
})

app.post('/fetch-classes', verifyBearer, async (req, res) => {
  const { username, password, server } = req.body || {}
  if (!username || !password) {
    return res.status(400).json({ error: 'Isi username dan password AQW dulu.' })
  }
  try {
    const snapshot = await fetchAqwCharacterSnapshot({
      username: String(username).trim(),
      password: String(password),
      preferredServer: String(server || ''),
      loginUrl: AQW_LOGIN_URL,
    })
    res.json(snapshot)
  } catch (err) {
    res.status(502).json({ error: err.message })
  }
})

app.post('/refresh-inventory', verifyBearer, (req, res) => {
  const botId = Number(req.body?.bot_id)
  const session = sessions.get(botId)
  if (!session) return res.status(404).json({ error: 'Tidak ada sesi aktif untuk bot ini.' })
  const sent = session.refreshInventory()
  res.json({ ok: sent })
})

app.get('/status', verifyBearer, (_req, res) => {
  const list = []
  for (const [botId, s] of sessions.entries()) {
    list.push({
      bot_id: botId,
      run_id: s.runId,
      username: s.username,
      room_id: s.roomId,
      state: s.summary.state,
      stage: s.summary.stage,
    })
  }
  res.json({ sessions: list })
})

const server = app.listen(PORT, HOST, () => {
  console.log(`[aqw-worker] listening on http://${HOST}:${PORT} -> panel=${PANEL_URL}`)
})

async function shutdown() {
  for (const s of sessions.values()) {
    await s.stop('Worker shutdown')
  }
  sessions.clear()
  server.close(() => process.exit(0))
}

process.on('SIGINT', shutdown)
process.on('SIGTERM', shutdown)
