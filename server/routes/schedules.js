import { Router } from 'express'
import { db } from '../db.js'
import { computeNextRunAt, runScheduleNow } from '../scheduler.js'
import { requireAuth } from './auth.js'

const router = Router()
router.use(requireAuth)

function serializeSchedule(row) {
  const bot = db.prepare('SELECT id, label, status, server FROM bots WHERE id = ? AND user_id = ?').get(row.bot_id, row.user_id)
  const script = row.script_id ? db.prepare('SELECT id, name, category FROM scripts WHERE id = ? AND user_id = ?').get(row.script_id, row.user_id) : null
  return {
    id: row.id,
    bot_id: bot?.id || null,
    bot_label: bot?.label || '(bot tidak tersedia)',
    bot_status: bot?.status || 'stopped',
    script_id: script?.id || null,
    script_name: script?.name || '(script aktif bot)',
    name: row.name,
    schedule_type: row.schedule_type,
    run_time: row.run_time,
    day_of_week: row.day_of_week,
    interval_minutes: row.interval_minutes,
    enabled: Boolean(row.enabled),
    last_run_at: row.last_run_at,
    next_run_at: row.next_run_at,
    last_status: row.last_status,
    created_at: row.created_at,
    updated_at: row.updated_at,
  }
}

router.get('/', (req, res) => {
  const rows = db.prepare('SELECT * FROM schedules WHERE user_id = ? ORDER BY id DESC').all(req.user.id)
  res.json({ schedules: rows.map(serializeSchedule) })
})

function parseSchedule(req, row = {}) {
  const input = req.body || {}
  const rawBot = input.bot_id === undefined ? row.bot_id : input.bot_id
  const rawScript = input.script_id === undefined ? row.script_id : input.script_id
  const botId = Number(rawBot)
  const scriptId = rawScript === null || rawScript === undefined || rawScript === '' ? null : Number(rawScript)
  const name = String(input.name === undefined ? row.name || '' : input.name || '').trim()
  const type = input.schedule_type === undefined ? row.schedule_type ?? 'daily' : input.schedule_type
  const runTime = String(input.run_time === undefined ? row.run_time ?? '05:00' : input.run_time ?? '').trim()
  const day = type === 'weekly' ? parseTimingNumber(input.day_of_week, row.day_of_week ?? 1) : null
  const interval = type === 'interval' ? parseTimingNumber(input.interval_minutes, row.interval_minutes ?? 60) : null
  const enabled = input.enabled === undefined ? row.enabled ?? 1 : Number(Boolean(input.enabled))

  if (!name) throw new Error('Nama jadwal wajib diisi.')
  if (!['number', 'string'].includes(typeof rawBot) || !Number.isSafeInteger(botId) || botId < 1 ||
      !db.prepare('SELECT 1 FROM bots WHERE id = ? AND user_id = ?').get(botId, req.user.id)) {
    throw new Error('Bot tidak ditemukan.')
  }
  if (scriptId !== null && (!['number', 'string'].includes(typeof rawScript) || !Number.isSafeInteger(scriptId) || scriptId < 1 ||
      !db.prepare('SELECT 1 FROM scripts WHERE id = ? AND user_id = ?').get(scriptId, req.user.id))) {
    throw new Error('Script tidak ditemukan.')
  }

  const now = new Date()
  const next = computeNextRunAt({ schedule_type: type, run_time: runTime, day_of_week: day, interval_minutes: interval }, now)
  return [botId, scriptId, name, type, runTime, day, interval, enabled, next, now.toISOString()]
}

function parseTimingNumber(value, fallback) {
  if (value === undefined) return fallback
  return typeof value === 'number' || (typeof value === 'string' && /^\d+$/.test(value)) ? Number(value) : NaN
}

router.post('/', (req, res) => {
  let fields
  try {
    fields = parseSchedule(req)
  } catch (error) {
    return res.status(400).json({ error: error.message })
  }
  const info = db.prepare(`
    INSERT INTO schedules (user_id, bot_id, script_id, name, schedule_type, run_time, day_of_week, interval_minutes, enabled, next_run_at, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(req.user.id, ...fields, fields.at(-1))
  const created = db.prepare('SELECT * FROM schedules WHERE id = ?').get(Number(info.lastInsertRowid))
  res.status(201).json({ schedule: serializeSchedule(created) })
})

router.patch('/:id', (req, res) => {
  const row = db.prepare('SELECT * FROM schedules WHERE id = ? AND user_id = ?').get(Number(req.params.id), req.user.id)
  if (!row) return res.status(404).json({ error: 'Jadwal tidak ditemukan.' })
  let fields
  try {
    fields = parseSchedule(req, row)
  } catch (error) {
    return res.status(400).json({ error: error.message })
  }
  db.prepare(`
    UPDATE schedules
    SET bot_id = ?, script_id = ?, name = ?, schedule_type = ?, run_time = ?, day_of_week = ?, interval_minutes = ?, enabled = ?, next_run_at = ?, updated_at = ?
    WHERE id = ? AND user_id = ?
  `).run(...fields, row.id, req.user.id)
  const updated = db.prepare('SELECT * FROM schedules WHERE id = ?').get(row.id)
  res.json({ schedule: serializeSchedule(updated) })
})

router.post('/:id/run-now', async (req, res) => {
  const row = db.prepare('SELECT * FROM schedules WHERE id = ? AND user_id = ?').get(Number(req.params.id), req.user.id)
  if (!row) return res.status(404).json({ error: 'Jadwal tidak ditemukan.' })
  try {
    const result = await runScheduleNow(row.id, { manual: true })
    const updated = db.prepare('SELECT * FROM schedules WHERE id = ? AND user_id = ?').get(row.id, req.user.id)
    res.json({ ...result, schedule: updated ? serializeSchedule(updated) : null })
  } catch (error) {
    res.status(500).json({ error: error.message })
  }
})

router.delete('/:id', (req, res) => {
  const row = db.prepare('SELECT id FROM schedules WHERE id = ? AND user_id = ?').get(Number(req.params.id), req.user.id)
  if (!row) return res.status(404).json({ error: 'Jadwal tidak ditemukan.' })
  db.prepare('DELETE FROM schedules WHERE id = ?').run(row.id)
  res.json({ ok: true })
})

export default router
