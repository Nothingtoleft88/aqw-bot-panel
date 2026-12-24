import { db } from './db.js'
import { startBot } from './runner.js'
import { notifyEvent } from './notifier.js'

let schedulerTimer = null

export function computeNextRunAt(schedule, fromDate = new Date()) {
  const type = String(schedule.schedule_type || 'daily')
  const now = new Date(fromDate.getTime())

  if (type === 'interval') {
    const mins = Math.max(5, Number(schedule.interval_minutes || 60))
    return new Date(now.getTime() + mins * 60 * 1000).toISOString()
  }

  const [hhRaw, mmRaw] = String(schedule.run_time || '05:00').split(':')
  const hh = Math.min(23, Math.max(0, Number.parseInt(hhRaw || '5', 10) || 0))
  const mm = Math.min(59, Math.max(0, Number.parseInt(mmRaw || '0', 10) || 0))

  const next = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), hh, mm, 0, 0))

  if (type === 'weekly') {
    const targetDow = Math.min(6, Math.max(0, Number(schedule.day_of_week ?? 1)))
    let diff = (targetDow - next.getUTCDay() + 7) % 7
    if (diff === 0 && next.getTime() <= now.getTime()) diff = 7
    next.setUTCDate(next.getUTCDate() + diff)
    return next.toISOString()
  }

  // daily (UTC)
  if (next.getTime() <= now.getTime()) {
    next.setUTCDate(next.getUTCDate() + 1)
  }
  return next.toISOString()
}

export async function runScheduleNow(scheduleId, { manual = false } = {}) {
  const row = db.prepare('SELECT * FROM schedules WHERE id = ?').get(Number(scheduleId))
  if (!row) throw new Error('Jadwal tidak ditemukan.')
  const bot = db.prepare('SELECT * FROM bots WHERE id = ? AND user_id = ?').get(row.bot_id, row.user_id)
  if (!bot) throw new Error('Bot untuk jadwal ini tidak ditemukan.')

  const now = new Date()
  const nowIso = now.toISOString()
  const nextIso = manual ? row.next_run_at || computeNextRunAt(row, now) : computeNextRunAt(row, now)

  if (bot.status === 'running' && !manual) {
    db.prepare('UPDATE schedules SET last_run_at = ?, next_run_at = ?, last_status = ?, updated_at = ? WHERE id = ?').run(
      nowIso,
      nextIso,
      'skipped_already_running',
      nowIso,
      row.id,
    )
    return { ok: false, status: 'skipped_already_running' }
  }

  try {
    await startBot(bot.id, {
      script_id: row.script_id || bot.script_id,
    })
    db.prepare('UPDATE schedules SET last_run_at = ?, next_run_at = ?, last_status = ?, updated_at = ? WHERE id = ?').run(
      nowIso,
      nextIso,
      'started',
      nowIso,
      row.id,
    )
    await notifyEvent(row.user_id, 'bot_stopped', {
      botId: bot.id,
      botLabel: bot.label,
      title: `Scheduler: ${row.name}`,
      message: `Bot ${bot.label} otomatis dimulai oleh jadwal "${row.name}".`,
    }).catch(() => {})
    return { ok: true, status: 'started' }
  } catch (err) {
    const status = `error: ${String(err.message || err).slice(0, 140)}`
    db.prepare('UPDATE schedules SET last_run_at = ?, next_run_at = ?, last_status = ?, updated_at = ? WHERE id = ?').run(
      nowIso,
      nextIso,
      status,
      nowIso,
      row.id,
    )
    return { ok: false, status, error: err.message }
  }
}

async function tickScheduler() {
  const nowIso = new Date().toISOString()
  const due = db
    .prepare('SELECT * FROM schedules WHERE enabled = 1 AND next_run_at IS NOT NULL AND next_run_at <= ? ORDER BY next_run_at ASC LIMIT 5')
    .all(nowIso)

  for (const s of due) {
    await runScheduleNow(s.id, { manual: false }).catch((err) => {
      console.error(`[scheduler] failed schedule ${s.id}:`, err.message)
    })
  }
}

export function startScheduler() {
  stopScheduler()
  schedulerTimer = setInterval(() => {
    tickScheduler().catch((err) => console.error('[scheduler] tick error:', err.message))
  }, 30_000)
  schedulerTimer.unref?.()
}

export function stopScheduler() {
  if (schedulerTimer) {
    clearInterval(schedulerTimer)
    schedulerTimer = null
  }
}
