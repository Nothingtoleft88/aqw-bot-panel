import crypto from 'node:crypto'
import express from 'express'
import { BotSession } from './bot-session.js'
import { validateGbotCommands } from '../server/gbot.js'
import { fetchAqwCharacterSnapshot } from './fetch-classes.js'

const PORT = Number.parseInt(process.env.WORKER_PORT || '3200', 10)
const HOST = process.env.WORKER_HOST || '127.0.0.1'
const PANEL_URL = process.env.PANEL_URL || 'http://127.0.0.1:3100'
const WORKER_TOKEN = process.env.EXTERNAL_WORKER_TOKEN || ''
const AQW_LOGIN_URL = process.env.AQW_LOGIN_URL || 'https://game.aq.com/game/api/login/now'

if (!WORKER_TOKEN && !['127.0.0.1', '::1', 'localhost'].includes(HOST)) {
  throw new Error('EXTERNAL_WORKER_TOKEN wajib diisi untuk bind non-loopback.')
}

const sessions = new Map()
let shuttingDown = false
const validId = (id) => Number.isSafeInteger(id) && id > 0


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
    active_sessions: [...sessions.values()].filter((session) => !session.stopping).length,
  })
})

app.post('/start', verifyBearer, (req, res) => {
  const job = req.body || {}
  const botId = Number(job.bot_id)
  const runId = Number(job.run_id)
  if (shuttingDown) return res.status(503).json({ error: 'Worker sedang berhenti.' })
  if (!validId(botId) || !validId(runId)) return res.status(400).json({ error: 'bot_id dan run_id wajib diisi.' })
  if (!job.username || !job.password) {
    return res.status(400).json({ error: 'Username & password AQW wajib tersedia di Vault Karakter.' })
  }

  try {
    if (job.commands != null && !Array.isArray(job.commands)) throw new Error('Format commands tidak valid.')
    if (job.commands?.length) validateGbotCommands(job.commands)
  } catch (error) {
    return res.status(400).json({ error: error.message })
  }

  const prev = sessions.get(botId)
  if (prev && prev.runId > runId) return res.status(409).json({ error: 'Run sudah diganti.' })
  if (prev?.runId === runId) {
    return res.json({ ok: true, bot_id: botId, status: prev.summary.state })
  }
  if (prev) void prev.stop('Restarted')

  const session = new BotSession(job, {
    panelUrl: PANEL_URL,
    workerToken: WORKER_TOKEN,
    aqwLoginUrl: AQW_LOGIN_URL,
  })
  sessions.set(botId, session)
  void session.start().then(async () => {
    if (session.finalizing) await session.finalizing
    if (sessions.get(botId) === session) sessions.delete(botId)
  })

  res.json({ ok: true, bot_id: botId, status: 'starting' })
})

function findSession(payload) {
  const botId = Number(payload?.bot_id)
  const runId = payload?.run_id == null ? null : Number(payload.run_id)
  if (!validId(botId) || (runId !== null && !validId(runId))) {
    return { status: 400, error: 'bot_id atau run_id tidak valid.' }
  }
  const session = sessions.get(botId)
  if (session && runId !== null && runId !== session.runId) {
    return { status: 409, error: 'Run sudah diganti.' }
  }
  return { botId, session }
}

app.post('/stop', verifyBearer, async (req, res) => {
  const { botId, session, status, error } = findSession(req.body)
  if (status) return res.status(status).json({ error })
  if (session) {
    const reason = String(req.body?.reason || 'Dihentikan oleh operator').slice(0, 4096)
    let timer
    try {
      await Promise.race([session.stop(reason), new Promise((resolve) => { timer = setTimeout(resolve, 12_000) })])
    } finally {
      clearTimeout(timer)
    }
    if (session.terminalBatch && !session.ingestSuperseded) {
      return res.status(503).json({ error: 'Bot telah berhenti. Sinkronisasi akhir masih dicoba.' })
    }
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
  const { session, status, error } = findSession(req.body)
  if (status) return res.status(status).json({ error })
  if (!session || session.stopping) return res.status(404).json({ error: 'Tidak ada sesi aktif untuk bot ini.' })
  res.json({ ok: session.refreshInventory() })
})

app.post('/purchase-decision', verifyBearer, (req, res) => {
  const { session, status, error } = findSession(req.body)
  if (status) return res.status(status).json({ error })
  if (!session || session.stopping) return res.status(404).json({ error: 'Tidak ada sesi aktif untuk bot ini.' })
  const result = session.resolvePurchaseDecision({
    purchase_id: req.body?.purchase_id,
    approve: Boolean(req.body?.approve),
    reason: req.body?.reason,
  })
  return res.status(result.ok ? 200 : 409).json(result)
})

app.post('/bank-action', verifyBearer, async (req, res, next) => {
  const { session, status, error } = findSession(req.body)
  if (status) return res.status(status).json({ error })
  if (!session || session.stopping) return res.status(404).json({ error: 'Tidak ada sesi aktif untuk bot ini.' })
  const action = String(req.body?.action || '')
  if (!['load', 'load_house', 'to_bank', 'to_inventory', 'house_to_bank', 'bank_to_house', 'auto_bank_ac'].includes(action)) {
    return res.status(400).json({ error: 'Aksi Bank/House tidak dikenal.' })
  }
  try {
    const result = await session.bankAction(action, req.body)
    return res.status(result.ok ? 200 : 409).json(result)
  } catch (error) {
    next(error)
  }
})

app.post('/sniffer', verifyBearer, (req, res) => {
  const { session, status, error } = findSession(req.body)
  if (status) return res.status(status).json({ error })
  if (!session || session.stopping) return res.status(404).json({ error: 'Tidak ada sesi aktif untuk bot ini.' })
  res.json(session.setSniffer(Boolean(req.body?.enabled)))
})

app.post('/pause', verifyBearer, (req, res) => {
  const { session, status, error } = findSession(req.body)
  if (status) return res.status(status).json({ error })
  if (!session || session.stopping) return res.status(404).json({ error: 'Tidak ada sesi aktif untuk bot ini.' })
  const paused = Boolean(req.body?.paused)
  const ok = paused ? session.pause() : session.resume()
  res.json({ ok, paused: session.paused })
})

app.post('/shop', verifyBearer, async (req, res, next) => {
  const { session, status, error } = findSession(req.body)
  if (status) return res.status(status).json({ error })
  if (!session || session.stopping) return res.status(404).json({ error: 'Tidak ada sesi aktif untuk bot ini.' })
  try {
    const info = await session.loadShopLive(Number(req.body?.shop_id))
    return res.json({ ok: true, shopinfo: info })
  } catch (err) {
    next(err)
  }
})

app.post('/craft', verifyBearer, async (req, res, next) => {
  const { session, status, error } = findSession(req.body)
  if (status) return res.status(status).json({ error })
  if (!session || session.stopping) return res.status(404).json({ error: 'Tidak ada sesi aktif untuk bot ini.' })
  try {
    const result = await session.craftOrBuyLive({
      shop_id: Number(req.body?.shop_id),
      item: req.body?.item,
      qty: Number(req.body?.qty || 1),
      approve_ac: Boolean(req.body?.approve_ac),
    })
    return res.status(result.ok ? 200 : 409).json(result)
  } catch (err) {
    next(err)
  }
})

app.get('/status', verifyBearer, (req, res) => {
  const { bot_id: botId, run_id: runId } = req.query
  const list = []
  for (const [id, session] of sessions) {
    if ((session.stopping && (!session.terminalBatch || session.ingestSuperseded))
      || (botId !== undefined && Number(botId) !== id)
      || (runId !== undefined && Number(runId) !== session.runId)) continue
    list.push({
      bot_id: id,
      run_id: session.runId,
      username: session.username,
      room_id: session.roomId,
      state: session.summary.state,
      stopping: session.stopping,
      stage: session.summary.stage,
    })
  }
  res.json({ ok: true, active: list.some((session) => !session.stopping), sessions: list })
})

const server = app.listen(PORT, HOST, () => {
  console.log(`[aqw-worker] listening on http://${HOST}:${PORT} -> panel=${PANEL_URL}`)
})

async function shutdown() {
  if (shuttingDown) return
  shuttingDown = true
  await Promise.allSettled([...sessions.values()].map((session) => session.stop('Worker shutdown')))
  sessions.clear()
  server.close(() => process.exit(0))
}

process.on('SIGINT', shutdown)
process.on('SIGTERM', shutdown)
