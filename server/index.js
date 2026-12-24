import fs from 'node:fs'
import path from 'node:path'
import express from 'express'
import { config, DIST_DIR } from './config.js'
import { initDatabase } from './db.js'
import { resumeRunningBotsOnBoot, shutdownAllTimers } from './runner.js'
import authRoutes, { requireAuth } from './routes/auth.js'
import botRoutes from './routes/bots.js'
import scriptRoutes from './routes/scripts.js'
import characterRoutes from './routes/characters.js'
import scheduleRoutes from './routes/schedules.js'
import settingsRoutes from './routes/settings.js'
import { startScheduler, stopScheduler } from './scheduler.js'
import { fetchLiveServers } from './data/servers.js'

initDatabase()
resumeRunningBotsOnBoot()
startScheduler()

const app = express()
app.disable('x-powered-by')
app.use(express.json({ limit: '5mb' }))

app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('X-Frame-Options', 'SAMEORIGIN')
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin')
  next()
})

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, engine_mode: config.engineMode, uptime: Math.floor(process.uptime()) })
})

app.get('/api/servers', requireAuth, async (req, res) => {
  const force = req.query.refresh === '1' || req.query.refresh === 'true'
  const result = await fetchLiveServers(force)
  res.json(result)
})

app.use('/api/auth', authRoutes)
app.use('/api/bots', botRoutes)
app.use('/api/scripts', scriptRoutes)
app.use('/api/characters', characterRoutes)
app.use('/api/schedules', scheduleRoutes)
app.use('/api/settings', settingsRoutes)

app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'Endpoint API tidak ditemukan.' })
})

if (fs.existsSync(DIST_DIR)) {
  app.use(express.static(DIST_DIR))
  app.get('*', (_req, res) => {
    res.sendFile(path.join(DIST_DIR, 'index.html'))
  })
} else {
  app.get('/', (_req, res) => {
    res.send('Frontend belum di-build. Jalankan `npm run build` atau `npm run dev`.')
  })
}

const server = app.listen(config.port, config.host, () => {
  console.log(`[aqw-bot-panel] server listening on http://${config.host}:${config.port} (engine=${config.engineMode})`)
})

function gracefulShutdown() {
  stopScheduler()
  shutdownAllTimers()
  server.close(() => process.exit(0))
}

process.on('SIGINT', gracefulShutdown)
process.on('SIGTERM', gracefulShutdown)
