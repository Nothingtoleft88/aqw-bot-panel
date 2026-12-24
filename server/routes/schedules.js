import { Router } from 'express'
import { db } from '../db.js'
import { computeNextRunAt, runScheduleNow } from '../scheduler.js'
import { requireAuth } from './auth.js'

const router = Router()
router.use(requireAuth)

function serializeSchedule(row) {
  const bot = db.prepare('SELECT id, label, status, server FROM bots WHERE id = ?').get(row.bot_id)
  const script = row.script_id ? db.prepare('SELECT id, name, category FROM scripts WHERE id = ?').get(row.script_id) : null
  return {
    id: row.id,
    bot_id: row.bot_id,
    bot_label: bot?.label || `Bot #${row.bot_id}`,
    bot_status: bot?.status || 'stopped',
    script_id: row.script_id,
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

router.post('/', (req, res) => {
  const botId = Number(req.body?.bot_id)
  const scriptId = req.body?.script_id ? Number(req.body.script_id) : null
  const name = String(req.body?.name || '').trim()
  const scheduleType = ['daily', 'weekly', 'interval'].includes(req.body?.schedule_type) ? req.body.schedule_type : 'daily'
  const runTime = String(req.body?.run_time || '05:00').trim()
  const dayOfWeek = scheduleType === 'weekly' ? Math.min(6, Math.max(0, Number(req.body?.day_of_week ?? 1))) : null
  const intervalMinutes = scheduleType === 'interval' ? Math.max(5, Number(req.body?.interval_minutes || 60)) : null
  const enabled = req.body?.enabled !== undefined ? (req.body.enabled ? 1 : 0) : 1

  if (!name) return res.status(400).json({ error: 'Nama jadwal wajib diisi.' })
  if (!db.prepare('SELECT id FROM bots WHERE id = ? AND user_id = ?').get(botId, req.user.id)) {
    return res.status(400).json({ error: 'Bot tidak ditemukan.' })
  }
  if (scriptId && !db.prepare('SELECT id FROM scripts WHERE id = ? AND user_id = ?').get(scriptId, req.user.id)) {
    return res.status(400).json({ error: 'Script tidak ditemukan.' })
  }

  const now = new Date()
  const nowIso = now.toISOString()
  const nextRunAt = computeNextRunAt({ schedule_type: scheduleType, run_time: runTime, day_of_week: dayOfWeek, interval_minutes: intervalMinutes }, now)

  const info = db.prepare(`
    INSERT INTO schedules (user_id, bot_id, script_id, name, schedule_type, run_time, day_of_week, interval_minutes, enabled, next_run_at, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(req.user.id, botId, scriptId, name, scheduleType, runTime, dayOfWeek, intervalMinutes, enabled, nextRunAt, nowIso, nowIso)

  const created = db.prepare('SELECT * FROM schedules WHERE id = ?').get(Number(info.lastInsertRowid))
  res.status(201).json({ schedule: serializeSchedule(created) })
})

router.patch('/:id', (req, res) => {
  const row = db.prepare('SELECT * FROM schedules WHERE id = ? AND user_id = ?').get(Number(req.params.id), req.user.id)
  if (!row) return res.status(404).json({ error: 'Jadwal tidak ditemukan.' })

  const name = req.body?.name !== undefined ? String(req.body.name).trim() : row.name
  const enabled = req.body?.enabled !== undefined ? (req.body.enabled ? 1 : 0) : row.enabled
  const scheduleType = ['daily', 'weekly', 'interval'].includes(req.body?.schedule_type) ? req.body.schedule_type : row.schedule_type
  const runTime = req.body?.run_time !== undefined ? String(req.body.run_time).trim() : row.run_time
  const dayOfWeek = scheduleType === 'weekly' ? Math.min(6, Math.max(0, Number(req.body?.day_of_week ?? row.day_of_week ?? 1))) : null
  const intervalMinutes = scheduleType === 'interval' ? Math.max(5, Number(req.body?.interval_minutes ?? row.interval_minutes ?? 60)) : null
  const scriptId = req.body?.script_id !== undefined ? (req.body.script_id ? Number(req.body.script_id) : null) : row.script_id
  const nextRunAt = computeNextRunAt({ schedule_type: scheduleType, run_time: runTime, day_of_week: dayOfWeek, interval_minutes: intervalMinutes })

  db.prepare(`
    UPDATE schedules
    SET name = ?, script_id = ?, schedule_type = ?, run_time = ?, day_of_week = ?, interval_minutes = ?, enabled = ?, next_run_at = ?, updated_at = ?
    WHERE id = ?
  `).run(name, scriptId, scheduleType, runTime, dayOfWeek, intervalMinutes, enabled, nextRunAt, new Date().toISOString(), row.id)

  const updated = db.prepare('SELECT * FROM schedules WHERE id = ?').get(row.id)
  res.json({ schedule: serializeSchedule(updated) })
})

router.post('/:id/run-now', async (req, res) => {
  const row = db.prepare('SELECT * FROM schedules WHERE id = ? AND user_id = ?').get(Number(req.params.id), req.user.id)
  if (!row) return res.status(404).json({ error: 'Jadwal tidak ditemukan.' })
  const result = await runScheduleNow(row.id, { manual: true })
  const updated = db.prepare('SELECT * FROM schedules WHERE id = ?').get(row.id)
  res.json({ ...result, schedule: serializeSchedule(updated) })
})

router.delete('/:id', (req, res) => {
  const row = db.prepare('SELECT id FROM schedules WHERE id = ? AND user_id = ?').get(Number(req.params.id), req.user.id)
  if (!row) return res.status(404).json({ error: 'Jadwal tidak ditemukan.' })
  db.prepare('DELETE FROM schedules WHERE id = ?').run(row.id)
  res.json({ ok: true })
})

export default router
