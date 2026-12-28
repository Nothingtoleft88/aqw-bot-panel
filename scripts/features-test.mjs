import assert from 'node:assert/strict'
import {
  buildRequirements,
  decideDropAction,
  evaluateCondition,
  isBagNearFull,
  isNearGoldCap,
} from '../worker/condition-engine.js'
import { BotSession } from '../worker/bot-session.js'
import { parseGbot } from '../server/gbot.js'
import { computeNextRunAt } from '../server/scheduler.js'

const BASE = process.env.TEST_BASE_URL || 'http://127.0.0.1:3100'

function assertStatus(res, expected, label) {
  assert.equal(res.status, expected, `${label}: expected ${expected}, got ${res.status}`)
}

async function runUnitTests() {
  // 1) Conditional engine
  const state = {
    inventory: [
      { name: 'Spirit Orb', type: 'Resource', quantity: 100, ac: true, equipped: false },
      { name: 'ArchPaladin', type: 'Class', slot: 'ar', quantity: 1, ac: true, equipped: true },
    ],
    bank: [{ name: 'Legion Token', type: 'Resource', quantity: 250, ac: true, equipped: false }],
    tempInventory: new Map([['bone dust', 5]]),
    reputation: [{ name: 'Good', rank: 10, xp: 302500, maxed: true }, { name: 'DoomWood', rank: 6, xp: 60000, maxed: false }],
    gold: 96_000_000,
    currentMap: 'castleundead',
    stopItem: 'Void Aura',
    stopQty: 10,
  }

  assert.equal(evaluateCondition({ type: 'if_item', item: 'Spirit Orb', op: '>=', qty: 100 }, state).matched, true)
  assert.equal(evaluateCondition({ type: 'if_item', item: 'Spirit Orb', op: '>=', qty: 200 }, state).matched, false)
  assert.equal(evaluateCondition({ type: 'if_item', item: 'Bone Dust', scope: 'temp', op: '>=', qty: 5 }, state).matched, true)
  assert.equal(evaluateCondition({ type: 'if_bank', item: 'Legion Token', op: '>=', qty: 250 }, state).matched, true)
  assert.equal(evaluateCondition({ type: 'if_rep', faction: 'Good', op: '>=', rank: 10 }, state).matched, true)
  assert.equal(evaluateCondition({ type: 'if_rep', faction: 'DoomWood', op: '>=', rank: 10 }, state).matched, false)
  assert.equal(evaluateCondition({ type: 'if_gold', amount: 95_000_000, op: '>=' }, state).matched, true)
  assert.equal(evaluateCondition({ type: 'if_class', name: 'ArchPaladin' }, state).matched, true)
  assert.equal(evaluateCondition({ type: 'if_class', name: 'Void Highlord' }, state).matched, false)
  assert.equal(evaluateCondition({ type: 'if_map', map: 'castleundead-99999' }, state).matched, true)

  // Requirement tracker derivation
  const reqs = buildRequirements(
    [
      { type: 'require', kind: 'rep', target: 'Good', qty: 10 },
      { type: 'kill_for', item: 'Spirit Orb', qty: 50, target: '*' },
      { type: 'if_item', item: 'Legion Token', op: '>=', qty: 500 },
    ],
    'Class — ArchPaladin (Good Rep + Sacred Trials)',
    state,
  )
  assert.ok(reqs.some((r) => r.type === 'class' && r.done === true), 'ArchPaladin class req should be done')
  assert.ok(reqs.some((r) => r.type === 'rep' && r.target === 'Good' && r.done === true), 'Good rep req should be done')
  assert.ok(reqs.some((r) => r.target === 'Spirit Orb' && r.done === true), 'Spirit Orb req should be done')
  assert.ok(reqs.some((r) => r.target === 'Legion Token' && r.done === false && r.current === 250), 'Bank Legion Token counted')
  assert.ok(reqs.some((r) => r.type === 'stop_item' && r.target === 'Void Aura'), 'stop_item tracked')

  // Plain DSL + JSON parsing for new commands
  const parsedPlain = parseGbot([
    'require rep Good 10',
    'if_item Spirit Orb >= 100 goto SKIP',
    'bank_load',
    'bank_in Spirit Orb',
    'bank_out Legion Token',
    'if_rep Good >= 10',
    'label SKIP',
  ].join('\n'))
  assert.equal(parsedPlain.commands.length, 7)
  assert.equal(parsedPlain.commands[0].type, 'require')
  assert.equal(parsedPlain.commands[1].type, 'if_item')
  assert.equal(parsedPlain.commands[1].goto, 'SKIP')
  assert.equal(parsedPlain.commands[2].type, 'bank_load')
  assert.equal(parsedPlain.commands[3].type, 'bank_in')
  assert.equal(parsedPlain.commands[4].type, 'bank_out')
  assert.equal(parsedPlain.commands[5].type, 'if_rep')

  // 3) Drop filter & warnings
  const scriptNeeded = new Set(['spirit orb'])
  assert.equal(decideDropAction('Junk Hat', { dropMode: 'all', blacklist: 'junk hat' }).action, 'reject')
  assert.equal(decideDropAction('Junk Hat', { dropMode: 'whitelist', whitelist: 'bone dust', scriptNeededItems: scriptNeeded }).action, 'reject')
  assert.equal(decideDropAction('Spirit Orb', { dropMode: 'whitelist', whitelist: 'bone dust', scriptNeededItems: scriptNeeded }).reason, 'script_required')
  assert.equal(decideDropAction('Void Aura', { dropMode: 'whitelist', stopItem: 'Void Aura' }).reason, 'stop_item')
  assert.equal(decideDropAction('Bone Dust', { dropMode: 'whitelist', whitelist: 'Bone Dust' }).reason, 'whitelist')
  assert.equal(isNearGoldCap(96_000_000), true)
  assert.equal(isNearGoldCap(50_000_000), false)
  assert.equal(isBagNearFull(59, 60), true)
  assert.equal(isBagNearFull(30, 60), false)

  // 5) Scheduler date math
  const ref = new Date('2026-12-24T04:00:00.000Z')
  const dailySame = computeNextRunAt({ schedule_type: 'daily', run_time: '05:00' }, ref)
  assert.equal(dailySame, '2026-12-24T05:00:00.000Z')
  const dailyNext = computeNextRunAt({ schedule_type: 'daily', run_time: '03:00' }, ref)
  assert.equal(dailyNext, '2026-12-25T03:00:00.000Z')
  const interval = computeNextRunAt({ schedule_type: 'interval', interval_minutes: 30 }, ref)
  assert.equal(interval, '2026-12-24T04:30:00.000Z')
  const weekly = computeNextRunAt({ schedule_type: 'weekly', day_of_week: 5, run_time: '05:00' }, ref) // 2026-12-24 is Thursday (4)
  assert.equal(weekly, '2026-12-25T05:00:00.000Z')
}

async function runWorkerRegressions() {
  const makeBot = (commands = []) => new BotSession({
    bot_id: 1, run_id: 1, commands, loop_script: false,
  }, { panelUrl: 'http://127.0.0.1:1' })
  const condition = makeBot([{ type: 'if_gold', amount: 0, skip: 1 }])
  await condition._executeCommands({ connected: true })
  const cyclic = makeBot(parseGbot('label A\ngoto A').commands)
  await assert.rejects(cyclic._executeCommands({ connected: true }), /siklus kondisi atau goto/)

  const bot = makeBot()
  bot.inventory = [{ name: 'Bag Item' }]
  bot._handleJson({ cmd: 'loadBank', items: [{ ItemID: 12, sName: 'Bank Item' }] })
  assert.equal(bot.inventory[0].name, 'Bag Item')
  assert.equal(bot.bank[0].name, 'Bank Item')
  assert.equal(bot.bankLoaded, true)

  bot._handleJson({ cmd: 'addItems', items: { 11: { ItemID: 11, sName: 'Dust', bTemp: 1, iQtyNow: 4 } } })
  assert.equal(bot.tempInventory.get('dust'), 4)
  assert.equal(bot.dirtyInventory, true)

  const sent = []
  const realFetch = globalThis.fetch
  try {
    globalThis.fetch = async (_url, options) => {
      sent.push(options.body)
      return new Response(null, { status: sent.length === 1 ? 503 : 200 })
    }
    bot.log('Retry fixture')
    assert.equal(await bot.flush(), false)
    assert.equal(await bot.flush(), true)
    assert.equal(sent[0], sent[1], 'retry sends exactly the same batch and sequence')
    assert.ok(JSON.parse(sent[0]).logs.some((line) => line.text === 'Retry fixture'))
  } finally {
    globalThis.fetch = realFetch
  }
}

async function runApiTests() {
  // Login using demo credentials from /api/auth/config
  const cfgRes = await fetch(`${BASE}/api/auth/config`)
  assertStatus(cfgRes, 200, 'auth config')
  const cfg = await cfgRes.json()
  const creds = cfg.demo_hint || { username: 'operator', password: 'changeme123' }

  const loginRes = await fetch(`${BASE}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ identity: creds.username, password: creds.password }),
  })
  assertStatus(loginRes, 200, 'login')
  const cookie = (loginRes.headers.get('set-cookie') || '').split(';')[0]
  assert.ok(cookie, 'session cookie required')
  const headers = { Cookie: cookie, 'Content-Type': 'application/json' }

  // Find a bot & test bank endpoints
  const botsRes = await fetch(`${BASE}/api/bots`, { headers })
  assertStatus(botsRes, 200, 'list bots')
  const { bots } = await botsRes.json()
  assert.ok(bots.length > 0, 'need at least 1 bot')
  const bot = bots.find((b) => b.character_id) || bots[0]

  const bankRes = await fetch(`${BASE}/api/bots/${bot.id}/bank`, { headers })
  assertStatus(bankRes, 200, 'get bank')
  const bankData = await bankRes.json()
  assert.equal(bankData.gold_cap, 100_000_000)
  assert.ok(Array.isArray(bankData.items))
  assert.ok(Array.isArray(bankData.bank))
  assert.ok(Array.isArray(bankData.temp_inventory))

  // Test non-destructive bank move roundtrip if stopped & has non-equipped item
  if (bot.status === 'stopped') {
    const movable = bankData.items.find((i) => !i.equipped && i.char_item_id)
    if (movable) {
      const toBankRes = await fetch(`${BASE}/api/bots/${bot.id}/bank-action`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ action: 'to_bank', item_id: movable.item_id, char_item_id: movable.char_item_id }),
      })
      assertStatus(toBankRes, 200, 'move to bank')
      const toInvRes = await fetch(`${BASE}/api/bots/${bot.id}/bank-action`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ action: 'to_inv', item_id: movable.item_id, char_item_id: movable.char_item_id }),
      })
      assertStatus(toInvRes, 200, 'move back to inv')
    }
  }

  // Test PATCH bot with drop filter & watchdog config (and restore after)
  const patchRes = await fetch(`${BASE}/api/bots/${bot.id}`, {
    method: 'PATCH',
    headers,
    body: JSON.stringify({
      drop_mode: 'whitelist',
      drop_whitelist: 'Spirit Orb, Bone Dust',
      drop_blacklist: 'Junk',
      auto_bank_ac: true,
      watchdog_timeout_sec: 120,
      auto_server_hop: true,
    }),
  })
  assertStatus(patchRes, 200, 'patch drop/watchdog')
  const patched = (await patchRes.json()).bot
  assert.equal(patched.drop_mode, 'whitelist')
  assert.equal(patched.drop_whitelist, 'Spirit Orb, Bone Dust')
  assert.equal(patched.watchdog_timeout_sec, 120)
  // Restore original config
  await fetch(`${BASE}/api/bots/${bot.id}`, {
    method: 'PATCH',
    headers,
    body: JSON.stringify({
      drop_mode: bot.drop_mode,
      drop_whitelist: bot.drop_whitelist,
      drop_blacklist: bot.drop_blacklist,
      auto_bank_ac: bot.auto_bank_ac,
      watchdog_timeout_sec: bot.watchdog_timeout_sec,
      auto_server_hop: bot.auto_server_hop,
    }),
  })

  // Test SSE stream endpoint emits snapshot
  const abortCtrl = new AbortController()
  const sseRes = await fetch(`${BASE}/api/bots/${bot.id}/stream`, {
    headers: { Cookie: cookie },
    signal: abortCtrl.signal,
  })
  assertStatus(sseRes, 200, 'sse stream')
  assert.match(sseRes.headers.get('content-type') || '', /text\/event-stream/i)
  const reader = sseRes.body.getReader()
  const chunk = await Promise.race([
    reader.read(),
    new Promise((_, rej) => setTimeout(() => rej(new Error('SSE snapshot timeout')), 3000)),
  ])
  const text = new TextDecoder().decode(chunk.value || new Uint8Array())
  assert.ok(text.includes('event: snapshot'), `expected snapshot event, got: ${text.slice(0, 120)}`)
  abortCtrl.abort()

  // Test schedules CRUD
  const createSchRes = await fetch(`${BASE}/api/schedules`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      name: '__TEST_DAILY__',
      bot_id: bot.id,
      schedule_type: 'daily',
      run_time: '05:00',
      enabled: false,
    }),
  })
  assertStatus(createSchRes, 201, 'create schedule')
  const { schedule } = await createSchRes.json()
  assert.ok(schedule.next_run_at)

  const toggleSchRes = await fetch(`${BASE}/api/schedules/${schedule.id}`, {
    method: 'PATCH',
    headers,
    body: JSON.stringify({ enabled: true }),
  })
  assertStatus(toggleSchRes, 200, 'patch schedule')
  assert.equal((await toggleSchRes.json()).schedule.enabled, true)

  const delSchRes = await fetch(`${BASE}/api/schedules/${schedule.id}`, { method: 'DELETE', headers })
  assertStatus(delSchRes, 200, 'delete schedule')

  // Test notification settings validation & GET
  const getNotif = await fetch(`${BASE}/api/settings/notifications`, { headers })
  assertStatus(getNotif, 200, 'get notifications')
  const badWebhook = await fetch(`${BASE}/api/settings/notifications`, {
    method: 'PUT',
    headers,
    body: JSON.stringify({ discord_webhook_url: 'http://evil.local/hook' }),
  })
  assertStatus(badWebhook, 400, 'reject invalid discord webhook')

  const testWebhook = await fetch(`${BASE}/api/settings/notifications/test`, { method: 'POST', headers })
  assertStatus(testWebhook, 200, 'test webhook endpoint')
}

await runUnitTests()
await runWorkerRegressions()
await runApiTests()
console.log('FEATURES_TEST_PASSED: condition engine + req tracker + drop filter + bank roundtrip + SSE snapshot + scheduler CRUD + webhook settings OK')
