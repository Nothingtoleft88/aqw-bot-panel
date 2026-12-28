import { db } from './db.js'
import { startBot } from './runner.js'
import { notifyEvent } from './notifier.js'

let schedulerTimer = null
let tick = null
const runningSchedules = new Set()

export function validateScheduleTiming({ schedule_type: type, run_time: time, day_of_week: day, interval_minutes: interval }) {
  if (!['daily', 'weekly', 'interval'].includes(type)) throw new Error('Tipe jadwal tidak valid.')
  if (type !== 'interval' && !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time)) {
    throw new Error('Waktu UTC harus memakai format HH:MM (00:00–23:59).')
  }
  if (type === 'weekly' && (!Number.isInteger(day) || day < 0 || day > 6)) {
    throw new Error('Hari harus berupa angka 0 (Minggu) sampai 6 (Sabtu).')
  }
  if (type === 'interval' && (!Number.isSafeInteger(interval) || interval < 5)) {
    throw new Error('Interval harus berupa bilangan bulat minimal 5 menit.')
  }
}

export function computeNextRunAt(schedule, fromDate = new Date()) {
  validateScheduleTiming(schedule)
  const now = new Date(fromDate.getTime())
  if (schedule.schedule_type === 'interval') {
    const next = new Date(now.getTime() + schedule.interval_minutes * 60_000)
    if (!Number.isFinite(next.getTime())) throw new Error('Interval melebihi batas kalender.')
    return next.toISOString()
  }
  const [hours, minutes] = schedule.run_time.split(':').map(Number)
  const next = new Date(now)
  next.setUTCHours(hours, minutes, 0, 0)

  if (schedule.schedule_type === 'weekly') {
    let days = (schedule.day_of_week - next.getUTCDay() + 7) % 7
    if (days === 0 && next <= now) days = 7
    next.setUTCDate(next.getUTCDate() + days)
  } else if (next <= now) {
    next.setUTCDate(next.getUTCDate() + 1)
  }
  return next.toISOString()
}

export async function runScheduleNow(scheduleId, { manual = false } = {}) {
  if (runningSchedules.has(scheduleId)) return { ok: false, status: 'skipped_already_running' }
  const row = db.prepare('SELECT * FROM schedules WHERE id = ?').get(scheduleId)
  if (!row) return { ok: false, status: 'missing', error: 'Jadwal tidak ditemukan.' }
  const now = new Date()
  const nowIso = now.toISOString()
  if (!manual && (!row.enabled || !row.next_run_at || row.next_run_at > nowIso)) {
    return { ok: false, status: 'skipped_not_due' }
  }

  let nextIso
  try {
    nextIso = computeNextRunAt(row, now)
    if (manual && row.next_run_at) nextIso = row.next_run_at
  } catch (error) {
    db.prepare('UPDATE schedules SET next_run_at = NULL, last_status = ?, updated_at = ? WHERE id = ?')
      .run(`error: ${error.message}`, nowIso, row.id)
    return { ok: false, status: 'invalid_schedule', error: error.message }
  }

  const bot = db.prepare('SELECT * FROM bots WHERE id = ? AND user_id = ?').get(row.bot_id, row.user_id)
  const finish = (status, error) => {
    db.prepare('UPDATE schedules SET last_status = ?, updated_at = ? WHERE id = ? AND last_run_at = ?')
      .run(status, new Date().toISOString(), row.id, nowIso)
    return { ok: status === 'started', status, ...(error ? { error } : {}) }
  }

  runningSchedules.add(row.id)
  try {
    db.prepare('UPDATE schedules SET last_run_at = ?, next_run_at = ?, last_status = ?, updated_at = ? WHERE id = ?')
      .run(nowIso, nextIso, 'starting', nowIso, row.id)
    if (!bot) return finish('error: Bot untuk jadwal ini tidak ditemukan.', 'Bot untuk jadwal ini tidak ditemukan.')
    if (bot.status === 'running' && !manual) return finish('skipped_already_running')
    await startBot(bot.id, {
      ...(row.script_id !== null ? { script_id: row.script_id } : {}),
      skipIfRunning: !manual,
    })
    const result = finish('started')
    notifyEvent(row.user_id, 'schedule_started', {
      botId: bot.id,
      botLabel: bot.label,
      title: `Scheduler: ${row.name}`,
      message: `Bot ${bot.label} dimulai oleh jadwal "${row.name}".`,
    }).catch(() => {})
    return result
  } catch (error) {
    if (error.code === 'BOT_RUNNING') return finish('skipped_already_running')
    return finish(`error: ${String(error.message || error).slice(0, 140)}`, error.message)
  } finally {
    runningSchedules.delete(row.id)
  }
}

async function tickScheduler() {
  const due = db.prepare(`
    SELECT id FROM schedules
    WHERE enabled = 1 AND next_run_at IS NOT NULL AND next_run_at <= ?
    ORDER BY next_run_at ASC LIMIT 5
  `).all(new Date().toISOString())

  for (const { id } of due) {
    if (!schedulerTimer) break
    await runScheduleNow(id).catch((error) => console.error(`[scheduler] gagal menjalankan jadwal ${id}:`, error.message))
  }
}

export function startScheduler() {
  stopScheduler()
  schedulerTimer = setInterval(() => {
    if (tick) return
    tick = tickScheduler()
      .catch((error) => console.error('[scheduler] tick error:', error.message))
      .finally(() => { tick = null })
  }, 30_000)
  schedulerTimer.unref()
}

export function stopScheduler() {
  clearInterval(schedulerTimer)
  schedulerTimer = null
}
