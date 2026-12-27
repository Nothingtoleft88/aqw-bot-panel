import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtemp, rm } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { setTimeout as delay } from 'node:timers/promises'

const listen = async (server) => {
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  return server.address().port
}

const testDir = await mkdtemp(join(tmpdir(), 'aqw-panel-regression-'))
const dbPath = join(testDir, 'panel.db')
const token = 'test-worker-token'
const calls = []
const active = new Map()
let stopFails = false
const fakeWorker = createServer(async (req, res) => {
  const send = (status, body) => {
    res.writeHead(status, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify(body))
  }
  const url = new URL(req.url, 'http://localhost')
  if (url.pathname === '/servers') return send(200, [{ sName: 'Artix', sIP: '127.0.0.1', iPort: 1 }])
  assert.equal(req.headers.authorization, `Bearer ${token}`)
  if (url.pathname === '/status') {
    const sessions = [...active.entries()].map(([bot_id, run_id]) => ({ bot_id, run_id }))
    return send(200, { ok: true, active: sessions.length > 0, sessions })
  }
  let text = ''
  for await (const chunk of req) text += chunk
  const body = JSON.parse(text)
  calls.push({ route: url.pathname, body })

  if (url.pathname === '/start') {
    assert.equal(active.has(body.bot_id), false)
    await delay(60)
    active.set(body.bot_id, body.run_id)
    return send(200, { ok: true })
  }
  if (url.pathname === '/stop') {
    if (stopFails) return send(502, { error: 'Mock worker stop failure' })
    if (active.has(body.bot_id)) assert.equal(body.run_id, active.get(body.bot_id))
    active.delete(body.bot_id)
    return send(200, { ok: true })
  }
  assert.equal(body.run_id, active.get(body.bot_id))
  if (url.pathname === '/bank-action') {
    assert.equal(body.action, 'to_bank')
    assert.equal(body.item_id, '101')
    assert.equal(body.char_item_id, '201')
    return send(200, { ok: true, live: true, moved: 'Test item' })
  }
  return send(404, { error: 'Unexpected route' })
})

let panel
let output = ''
let db
try {
  const workerPort = await listen(fakeWorker)
  const slot = createServer()
  const panelPort = await listen(slot)
  await new Promise((resolve) => slot.close(resolve))
  const base = `http://127.0.0.1:${panelPort}`
  panel = spawn(process.execPath, ['server/index.js'], {
    env: {
      ...process.env,
      HOST: '127.0.0.1',
      PANEL_PORT: String(panelPort),
      DB_PATH: dbPath,
      APP_SECRET: 'isolated-regression-secret-for-panel',
      ADMIN_USERNAME: 'operator',
      ADMIN_EMAIL: 'operator@example.invalid',
      ADMIN_PASSWORD: 'regression-local-password',
      ALLOW_REGISTER: 'true',
      SEED_SAMPLE_DATA: 'false',
      ENGINE_MODE: 'external',
      EXTERNAL_WORKER_URL: `http://127.0.0.1:${workerPort}`,
      EXTERNAL_WORKER_TOKEN: token,
      AQW_SERVERS_URL: `http://127.0.0.1:${workerPort}/servers`,
    },
  })
  for (const stream of [panel.stdout, panel.stderr]) stream.on('data', (data) => { output += data })

  let cookie = ''
  const request = async (path, method = 'GET', data, headers = {}) => {
    const response = await fetch(base + path, {
      method,
      headers: { 'Content-Type': 'application/json', Cookie: cookie, ...headers },
      ...(data === undefined ? {} : { body: JSON.stringify(data) }),
      signal: AbortSignal.timeout(8000),
    })
    return { status: response.status, data: await response.json(), cookie: response.headers.get('set-cookie')?.split(';')[0] }
  }
  for (let attempt = 0; attempt < 50; attempt += 1) {
    if (await request('/api/health').then((res) => res.status === 200).catch(() => false)) break
    if (panel.exitCode !== null) throw new Error(output)
    await delay(100)
  }
  const authConfig = await request('/api/auth/config')
  assert.equal(authConfig.data.quest_verifier, true)
  assert.equal(authConfig.data.demo_hint, null)
  const auth = await request('/api/auth/login', 'POST', { identity: 'operator', password: 'regression-local-password' })
  assert.equal(auth.status, 200)
  cookie = auth.cookie
  const other = await request('/api/auth/register', 'POST', {
    username: 'other', email: 'other@example.invalid', password: 'another-local-password',
  })
  assert.equal(other.status, 201)
  const foreign = await request('/api/scripts', 'POST', { name: 'Foreign', raw_content: 'delay 500' }, { Cookie: other.cookie })
  assert.equal(foreign.status, 201)
  const character = await request('/api/characters', 'POST', { username: 'test-character', password: 'mock-login-only' })
  assert.equal(character.status, 201)
  const created = await request('/api/bots', 'POST', { label: 'Test bot', character_id: character.data.character.id })
  assert.equal(created.status, 201)
  const botId = created.data.bot.id
  const route = `/api/bots/${botId}`
  const bank = { action: 'to_bank', item_id: '101', char_item_id: '201' }
  assert.equal((await request(route + '/bank-action', 'POST', bank)).status, 409)
  assert.equal((await request(route, 'PATCH', { script_id: foreign.data.script.id })).status, 400)
  assert.equal((await request(route, 'PATCH', { script_id: 'bad' })).status, 400)
  assert.equal((await request(route + '/start', 'POST', { script_id: foreign.data.script.id })).status, 400)

  const schedule = await request('/api/schedules', 'POST', { bot_id: botId, name: 'UTC test', run_time: '25:90' })
  assert.equal(schedule.status, 400)
  const valid = await request('/api/schedules', 'POST', { bot_id: botId, name: 'UTC test', run_time: '05:00' })
  assert.equal(valid.status, 201)
  const scheduleId = valid.data.schedule.id
  assert.equal((await request(`/api/schedules/${scheduleId}`, 'PATCH', { script_id: foreign.data.script.id })).status, 400)
  assert.equal((await request(`/api/schedules/${scheduleId}`, 'PATCH', { schedule_type: 'weekly', day_of_week: 7 })).status, 400)

  const [first, second] = await Promise.all([
    request(route + '/start', 'POST', {}),
    request(route + '/start', 'POST', {}),
  ])
  assert.equal(first.status, 200)
  assert.equal(second.status, 200)
  const runs = [first.data.bot.latest_run.id, second.data.bot.latest_run.id].sort((a, b) => a - b)
  const runId = runs[1]
  assert.deepEqual(calls.filter(({ route }) => ['/start', '/stop'].includes(route)).map((call) => call.route),
    ['/start', '/stop', '/start'])
  assert.equal((await request(route, 'PATCH', { character_id: null })).status, 409)

  const ingest = (body) => request(route + '/ingest', 'POST', body, { Authorization: `Bearer ${token}` })
  assert.equal((await ingest({ summary: {} })).status, 400)
  const stale = await ingest({ run_id: runs[0], sequence: 1, batch_id: 'stale', gold: 999 })
  assert.equal(stale.status, 409)
  assert.equal(stale.data.code, 'stale_run')
  const outOfOrder = await ingest({ run_id: runId, sequence: 2, batch_id: 'batch-2', gold: 999 })
  assert.equal(outOfOrder.status, 409)
  assert.equal(outOfOrder.data.expected_sequence, 1)
  assert.equal((await ingest({ run_id: runId, sequence: 1, batch_id: 'bad', gold: -1 })).status, 400)
  const batch = { run_id: runId, sequence: 1, batch_id: 'batch-1', gold: 123, reputation: [{ name: 'Test rank' }], logs: [{ text: 'ingested once' }] }
  assert.equal((await ingest(batch)).status, 200)
  assert.equal((await ingest(batch)).data.duplicate, true)
  const live = await request(route + '/live')
  assert.equal(live.data.lines.filter(({ text }) => text === 'ingested once').length, 1)
  assert.equal((await request(route + '/inventory')).data.gold, 123)
  assert.deepEqual((await request(route + '/bank')).data.reputation, [{ name: 'Test rank' }])

  const bankResult = await request(route + '/bank-action', 'POST', bank)
  assert.deepEqual(bankResult.data, { ok: true, live: true, moved: 'Test item' })
  stopFails = true
  assert.equal((await request(route + '/stop', 'POST', {})).status, 502)
  assert.equal((await request(route + '/live')).data.bot.status, 'running')
  assert.equal((await request(route, 'DELETE')).status, 502)
  stopFails = false
  assert.equal((await request(route + '/stop', 'POST', {})).data.bot.status, 'stopped')
  assert.equal((await ingest({ run_id: runId, sequence: 2, batch_id: 'late', gold: 999 })).status, 409)
  const restarted = await request(route + '/start', 'POST', {})
  assert.equal(restarted.status, 200)
  const terminal = { run_id: restarted.data.bot.latest_run.id, sequence: 1, batch_id: 'terminal', state: 'stopped', error: 'Mock session rejected' }
  assert.equal((await ingest(terminal)).status, 200)
  assert.equal((await ingest(terminal)).data.duplicate, true)
  assert.equal((await request(route + '/live')).data.bot.latest_run.summary.state, 'error')
  active.delete(botId)

  const notifications = '/api/settings/notifications'
  const secret = 'mock-Discord-webhook-token'
  for (const url of [
    'https://discord.com.evil.invalid/api/webhooks/123/abc',
    'https://discord.com:8443/api/webhooks/123/abc',
    'https://user:pass@discord.com/api/webhooks/123/abc',
    'https://discord.com/api/webhooks/not-a-webhook',
  ]) {
    assert.equal((await request(notifications, 'PUT', { discord_webhook_url: url })).status, 400)
  }
  const saved = await request(notifications, 'PUT', { discord_webhook_url: `https://discord.com/api/webhooks/123/${secret}` })
  assert.equal(saved.status, 200)
  assert.equal(saved.data.settings.has_discord, true)
  assert.equal(JSON.stringify(saved.data).includes(secret), false)
  db = new DatabaseSync(dbPath)
  db.prepare("UPDATE notification_settings SET discord_webhook_enc = 'unreadable-test-row'").run()
  assert.equal((await request(notifications, 'PUT', { events: { rank10: false } })).status, 200)
  assert.equal(db.prepare('SELECT discord_webhook_enc FROM notification_settings').get().discord_webhook_enc, 'unreadable-test-row')

  const stream = await fetch(base + route + '/stream', { headers: { Cookie: cookie }, signal: AbortSignal.timeout(5000) })
  const reader = stream.body.getReader()
  assert.match(new TextDecoder().decode((await reader.read()).value), /event: snapshot/)
  await reader.cancel()
  console.log('PANEL_REGRESSION_PASSED: concurrency, ownership, ingest, external Bank, Stop, schedule, notification settings and SSE')
} catch (error) {
  if (output) console.error(output)
  throw error
} finally {
  db?.close()
  if (panel?.exitCode === null) {
    const exited = once(panel, 'exit')
    panel.kill()
    await exited
  }
  await new Promise((resolve) => fakeWorker.close(resolve))
  await rm(testDir, { recursive: true, force: true })
}
