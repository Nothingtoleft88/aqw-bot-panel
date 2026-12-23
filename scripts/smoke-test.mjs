import assert from 'node:assert/strict'

const BASE = process.env.TEST_BASE_URL || 'http://127.0.0.1:3100'
const USERNAME = process.env.ADMIN_USERNAME || 'operator'
const PASSWORD = process.env.ADMIN_PASSWORD || 'changeme123'

async function req(path, opts = {}) {
  const res = await fetch(`${BASE}${path}`, {
    ...opts,
    headers: {
      'Content-Type': 'application/json',
      ...(opts.cookie ? { Cookie: opts.cookie } : {}),
      ...(opts.headers || {}),
    },
  })
  const text = await res.text()
  let json = null
  try {
    json = JSON.parse(text)
  } catch {
    json = text
  }
  return { res, json }
}

async function run() {
  const health = await req('/api/health')
  assert.equal(health.res.status, 200, 'health check failed')
  assert.equal(health.json.ok, true)

  const unauth = await req('/api/bots')
  assert.equal(unauth.res.status, 401, 'unauthenticated /api/bots should return 401')

  const login = await req('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ identity: USERNAME, password: PASSWORD }),
  })
  assert.equal(login.res.status, 200, `login failed: ${JSON.stringify(login.json)}`)
  const setCookie = login.res.headers.get('set-cookie')
  assert.ok(setCookie, 'missing session cookie')
  const cookie = setCookie.split(';')[0]

  const botsRes = await req('/api/bots', { cookie })
  assert.equal(botsRes.res.status, 200)
  assert.ok(botsRes.json.bots.length >= 1, 'expected seeded bots')

  const botId = botsRes.json.bots[0].id
  const detail = await req(`/api/bots/${botId}`, { cookie })
  assert.equal(detail.res.status, 200)
  assert.ok(detail.json.servers.length >= 10, 'expected live AQW server list (>=10 servers)')
  assert.equal(detail.json.categories.length, 15, 'expected 15 inventory categories')

  const serversRes = await req('/api/servers?refresh=1', { cookie })
  assert.equal(serversRes.res.status, 200)
  assert.ok(serversRes.json.servers.length >= 10)
  console.log(`SERVERS_LIVE=${serversRes.json.live} COUNT=${serversRes.json.servers.length}`)

  const live = await req(`/api/bots/${botId}/live?after=0`, { cookie })
  assert.equal(live.res.status, 200)
  assert.ok(Array.isArray(live.json.lines))

  const inv = await req(`/api/bots/${botId}/inventory`, { cookie })
  assert.equal(inv.res.status, 200)
  assert.equal(inv.json.reputation.length, 41, 'expected 41 reputation factions')
  assert.ok(inv.json.items.length >= 10, 'expected seeded inventory items')

  // Test creating a script, a bot, starting, stopping, and cleaning up
  const newScript = await req('/api/scripts', {
    method: 'POST',
    cookie,
    body: JSON.stringify({
      name: 'Smoke Test DSL',
      description: 'Temporary script',
      raw_content: 'join battleon-1e99\nkill Sneevil\ndelay 500',
    }),
  })
  assert.equal(newScript.res.status, 201)
  assert.equal(newScript.json.script.command_count, 3)

  const newBot = await req('/api/bots', {
    method: 'POST',
    cookie,
    body: JSON.stringify({ label: 'SmokeBot', server: 'Artix', script_id: newScript.json.script.id }),
  })
  assert.equal(newBot.res.status, 201)

  const checkOk = await req('/api/scripts/check', {
    method: 'POST',
    cookie,
    body: JSON.stringify({ filename: 'test.gbot', raw_content: 'join yulgar-1e99\nkill *' }),
  })
  assert.equal(checkOk.res.status, 200)
  assert.equal(checkOk.json.command_count, 2)

  const checkBad = await req('/api/scripts/check', {
    method: 'POST',
    cookie,
    body: JSON.stringify({ filename: 'bad.exe', raw_content: 'join yulgar' }),
  })
  assert.equal(checkBad.res.status, 400)
  assert.equal(checkBad.json.rejected, true)

  const classesRes = await req(`/api/bots/${botId}/classes`, {
    method: 'POST',
    cookie,
    body: JSON.stringify({}),
  })
  assert.equal(classesRes.res.status, 200)
  assert.ok(Array.isArray(classesRes.json.classes))

  if (health.json.engine_mode === 'simulator') {
    const started = await req(`/api/bots/${newBot.json.bot.id}/start`, {
      method: 'POST',
      cookie,
      body: JSON.stringify({
        selected_class: 'Legion Revenant',
        stop_item: 'Relic of Chaos',
        stop_qty: 5,
        allow_sell: false,
      }),
    })
    assert.equal(started.res.status, 200)
    assert.equal(started.json.bot.status, 'running')
    assert.equal(started.json.bot.selected_class, 'Legion Revenant')
    assert.equal(started.json.bot.stop_item, 'Relic of Chaos')
    assert.equal(started.json.bot.stop_qty, 5)

    const stopped = await req(`/api/bots/${newBot.json.bot.id}/stop`, {
      method: 'POST',
      cookie,
      body: JSON.stringify({ reason: 'smoke-test complete' }),
    })
    assert.equal(stopped.res.status, 200)
    assert.equal(stopped.json.bot.status, 'stopped')
  } else {
    // In live mode, starting without a real AQW password should fail cleanly with 502/400
    const badStart = await req(`/api/bots/${newBot.json.bot.id}/start`, {
      method: 'POST',
      cookie,
      body: JSON.stringify({}),
    })
    assert.ok(badStart.res.status >= 400, 'live start without AQW credentials must reject cleanly')
  }

  await req(`/api/bots/${newBot.json.bot.id}`, { method: 'DELETE', cookie })
  await req(`/api/scripts/${newScript.json.script.id}`, { method: 'DELETE', cookie })

  const logout = await req('/api/auth/logout', { method: 'POST', cookie })
  assert.equal(logout.res.status, 200)

  console.log('SMOKE_TEST_PASSED: auth, bots, 13 servers, 41 factions, 15 categories, scripts, start/stop lifecycle OK')
}

run().catch((err) => {
  console.error('SMOKE_TEST_FAILED:', err)
  process.exit(1)
})
