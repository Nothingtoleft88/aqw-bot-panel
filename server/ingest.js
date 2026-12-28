import { db, withTransaction } from './db.js'
import { emitBotEvent } from './events.js'
import { DEFAULT_NOTIFY_EVENTS, notifyEvent } from './notifier.js'
import { acknowledgeWorkerTermination, advanceTaskQueueIfEligible, buildBotPayload } from './runner.js'

const integer = (value, min = 0) => Number.isSafeInteger(value) && value >= min
const object = (value) => value !== null && typeof value === 'object' && !Array.isArray(value)
const boundedString = (value, max) => typeof value === 'string' && value.length <= max
const snapshotFields = {
  gold: ['gold', (v) => integer(v), (v) => v],
  acs: ['acs', (v) => integer(v), (v) => v],
  bag_slots: ['bag_slots', (v) => integer(v, 1), (v) => v],
  bank_slots: ['bank_slots', (v) => integer(v, 1), (v) => v],
  player_level: ['level', (v) => v === null || integer(v, 1), (v) => v],
  player_exp: ['exp', (v) => v === null || integer(v, 0), (v) => v],
  player_exp_to_level: ['exp_to_level', (v) => v === null || integer(v, 1), (v) => v],
  inventory: ['inventory_json', (v) => Array.isArray(v) && v.every(object), JSON.stringify],
  reputation: ['reputation_json', (v) => Array.isArray(v) && v.every(object), JSON.stringify],
  bank: ['bank_json', (v) => Array.isArray(v) && v.every(object), JSON.stringify],
  house: ['house_json', (v) => Array.isArray(v) && v.every(object), JSON.stringify],
  house_slots: ['house_slots', (v) => integer(v, 1), (v) => v],
  sold_items: ['sold_items_json', (v) => Array.isArray(v) && v.every(object), JSON.stringify],
  temp_inventory: ['temp_inventory_json', (v) => Array.isArray(v) && v.every(object), JSON.stringify],
}

function validate(body) {
  if (!object(body) || !integer(body.run_id, 1) || !integer(body.sequence, 1) ||
      !boundedString(body.batch_id, 128) || !/^[A-Za-z0-9_-]+$/.test(body.batch_id)) return false
  if (body.state !== undefined && !['running', 'stopped'].includes(body.state)) return false
  if (body.summary !== undefined && !object(body.summary)) return false
  if (body.stop_reason !== undefined && !boundedString(body.stop_reason, 4096)) return false
  if (body.error !== undefined && body.error !== null && !boundedString(body.error, 4096)) return false
  if (body.logs !== undefined && (!Array.isArray(body.logs) || body.logs.length > 1000 ||
      !body.logs.every((log) => object(log) && boundedString(log.text, 64_000) &&
        (log.time === undefined || boundedString(log.time, 40))))) return false
  if (body.events !== undefined && (!Array.isArray(body.events) || body.events.length > 1000 ||
      !body.events.every((event) => object(event) && boundedString(event.type, 64) &&
        (event.title === undefined || boundedString(event.title, 200)) &&
        (event.message === undefined || boundedString(event.message, 4096)) &&
        (event.details === undefined || object(event.details))))) return false
  return Object.entries(snapshotFields).every(([field, [, check]]) => body[field] === undefined || check(body[field]))
}

function persistBatch(botId, body) {
  const bot = db.prepare('SELECT * FROM bots WHERE id = ?').get(botId)
  if (!bot) return { status: 404, error: 'Bot tidak ditemukan.' }
  const run = db.prepare('SELECT * FROM bot_runs WHERE bot_id = ? ORDER BY id DESC LIMIT 1').get(botId)
  if (!run || run.id !== body.run_id) return { status: 409, code: 'stale_run', error: 'Run sudah tidak aktif.' }

  const batch = db.prepare('SELECT sequence, batch_id FROM bot_ingest_batches WHERE run_id = ? AND (sequence = ? OR batch_id = ?)')
    .all(run.id, body.sequence, body.batch_id)
  if (batch.length === 1 && batch[0].sequence === body.sequence && batch[0].batch_id === body.batch_id) {
    return { status: 200, duplicate: true }
  }
  if (batch.length) return { status: 409, code: 'batch_conflict', error: 'Identitas batch bentrok.' }
  if (run.state !== 'running' || bot.status !== 'running') return { status: 409, code: 'stale_run', error: 'Run sudah tidak aktif.' }
  const last = db.prepare('SELECT COALESCE(MAX(sequence), 0) AS seq FROM bot_ingest_batches WHERE run_id = ?').get(run.id)
  if (body.sequence !== last.seq + 1) return { status: 409, code: 'sequence_mismatch', error: 'Urutan batch belum cocok.', expected_sequence: last.seq + 1 }

  const now = new Date().toISOString()
  const stopped = body.state === 'stopped'
  const terminalState = body.error ? 'error' : 'stopped'
  const summary = body.summary ? { ...body.summary, state: stopped ? terminalState : body.summary.state || 'running' } : null
  if (stopped) {
    const terminalSummary = summary || { ...JSON.parse(run.summary_json), state: terminalState }
    db.prepare(`UPDATE bot_runs SET state = 'stopped', stop_reason = ?, error = ?, summary_json = ?, finished_at = ?, updated_at = ? WHERE id = ?`)
      .run(body.stop_reason || 'Worker stopped', body.error || null, JSON.stringify(terminalSummary), now, now, run.id)
    db.prepare("UPDATE bots SET status = 'stopped', updated_at = ? WHERE id = ?").run(now, bot.id)
  } else if (summary) {
    db.prepare('UPDATE bot_runs SET summary_json = ?, updated_at = ? WHERE id = ?').run(JSON.stringify(summary), now, run.id)
  }

  const lines = []
  let seq = 0
  if (body.logs?.length) {
    seq = db.prepare('SELECT COALESCE(MAX(seq), 0) AS seq FROM bot_logs WHERE run_id = ?').get(run.id).seq
    const insert = db.prepare('INSERT INTO bot_logs (run_id, seq, text, time) VALUES (?, ?, ?, ?)')
    for (const entry of body.logs) {
      const line = { seq: ++seq, text: entry.text, time: entry.time || new Date(now).toTimeString().slice(0, 8) }
      insert.run(run.id, line.seq, line.text, line.time)
      lines.push(line)
    }
    if (seq > 500) db.prepare('DELETE FROM bot_logs WHERE run_id = ? AND seq <= ?').run(run.id, seq - 500)
  }

  let updatedCharacter = false
  const updates = Object.entries(snapshotFields).filter(([field]) => body[field] !== undefined)
  if (run.character_id && updates.length) {
    const newerRun = db.prepare('SELECT 1 FROM bot_runs WHERE character_id = ? AND id > ? LIMIT 1').get(run.character_id, run.id)
    if (!newerRun) {
      const assignments = updates.map(([, [column]]) => `${column} = ?`)
      const values = updates.map(([field, [, , serialize]]) => serialize(body[field]))
      const info = db.prepare(`UPDATE characters SET ${assignments.join(', ')}, updated_at = ? WHERE id = ? AND user_id = ? AND lower(username) = lower(?)`)
        .run(...values, now, run.character_id, bot.user_id, run.aqw_user)
      updatedCharacter = info.changes > 0
    }
  }

  db.prepare('INSERT INTO bot_ingest_batches (run_id, sequence, batch_id) VALUES (?, ?, ?)').run(run.id, body.sequence, body.batch_id)
  return { status: 200, bot, run, stopped, summary, lines, seq, updatedCharacter }
}

export function ingestWorkerBatch(botId, body) {
  if (!integer(botId, 1) || !validate(body)) return { status: 400, error: 'Payload worker tidak valid.' }
  const result = withTransaction(() => persistBatch(botId, body))
  if (result.status !== 200 || result.duplicate) return result
  const { bot, run, stopped, summary, lines, seq, updatedCharacter } = result

  if (summary) emitBotEvent(botId, 'summary', { bot_id: botId, run_id: run.id, summary, status: stopped ? 'stopped' : bot.status })
  if (lines.length) emitBotEvent(botId, 'logs', { run_id: run.id, lines, next: seq })
  if (updatedCharacter) emitBotEvent(botId, 'inventory', { run_id: run.id, character_id: run.character_id })
  if (stopped) {
    acknowledgeWorkerTermination(botId, run.id)
    const row = db.prepare('SELECT * FROM bots WHERE id = ?').get(botId)
    emitBotEvent(botId, 'status', { bot: buildBotPayload(row) })
    advanceTaskQueueIfEligible(botId, body.stop_reason, body.error)
  }
  for (const event of body.events || []) {
    if (!Object.hasOwn(DEFAULT_NOTIFY_EVENTS, event.type)) continue
    notifyEvent(bot.user_id, event.type, {
      botId,
      botLabel: bot.label,
      title: event.title || `Bot ${bot.label}: ${event.type}`,
      message: event.message || '',
      details: event.details || {},
    }).catch(() => {})
  }
  return result
}
