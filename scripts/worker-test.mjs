import assert from 'node:assert/strict'
import net from 'node:net'
import zlib from 'node:zlib'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawn } from 'node:child_process'
import express from 'express'

const TEST_SECRET_TOKEN = 'test-shared-worker-token-987654'
const TEST_GAME_PASSWORD = 'super-secret-aqw-password-xyz'
const TEST_SESSION_TOKEN = 'fake-sfs-session-token-abc123'
const PANEL_PORT = 3199
const WORKER_PORT = 3299
const MOCK_API_PORT = 3399

const receivedXt = []
let mockSocketRef = null

function startMockSfs() {
  return new Promise((resolve) => {
    const server = net.createServer((socket) => {
      mockSocketRef = socket
      let sfsBuffer = ''
      socket.setEncoding('utf8')
      socket.on('data', (chunk) => {
        sfsBuffer += chunk
        let idx = sfsBuffer.indexOf('\0')
        while (idx !== -1) {
          const frame = sfsBuffer.slice(0, idx).trim()
          sfsBuffer = sfsBuffer.slice(idx + 1)
          handleMockFrame(socket, frame)
          idx = sfsBuffer.indexOf('\0')
        }
      })
    })
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address()
      resolve({ server, port: addr.port })
    })
  })
}

function sendFrame(socket, msg) {
  socket.write(`${msg}\0`)
}

function handleMockFrame(socket, frame) {
  if (frame.includes("action='verChk'")) {
    sendFrame(socket, `<msg t='sys'><body action='apiOK' r='0'></body></msg>`)
    return
  }
  if (frame.includes("action='login'")) {
    assert.ok(frame.includes('~5.31'), 'Expected AQW gameVersion ~5.31 in SFS login nick')
    assert.ok(frame.includes(TEST_SESSION_TOKEN), 'Expected session token in SFS login packet')
    sendFrame(socket, `%xt%loginResponse%-1%true%777001%MockHero%`)
    return
  }
  if (frame.startsWith('%xt%zm%')) {
    receivedXt.push(frame)
    if (frame.includes('%retrieveInventory%')) {
      const payload = {
        b: {
          o: {
            cmd: 'loadInventoryBig',
            iGold: 9876543,
            iCoins: 5555,
            items: [
              { CharItemID: '901', ItemID: '1', sName: 'Legion Revenant', sType: 'Class', sES: 'ar', bCoins: 1, bEquip: 1, iLvl: 100, iQty: 10, iStk: 1, iRty: 40 },
              { CharItemID: '902', ItemID: '2', sName: 'Legion Token', sType: 'Resource', sES: 're', bCoins: 1, bEquip: 0, iLvl: 1, iQty: 25000, iStk: 50000, iRty: 30 },
            ],
            factions: [
              { sName: 'Chaos', iRep: 302500 },
              { sName: 'Arcangrove', iRep: 45000 },
            ],
          },
        },
      }
      sendFrame(socket, 'Z' + zlib.deflateSync(Buffer.from(JSON.stringify(payload))).toString('base64'))
    } else if (frame.includes('%firstJoin%')) {
      sendFrame(socket, JSON.stringify({ b: { o: { cmd: 'moveToArea', areaId: 10, areaName: 'battleon-1', mondef: [], monmap: [], monBranch: [] } } }))
    } else if (frame.includes('%cmd%') && frame.includes('%tfer%')) {
      sendFrame(socket, JSON.stringify({
        b: {
          o: {
            cmd: 'moveToArea',
            areaId: 42,
            areaName: 'dreadrock-99999',
            mondef: [{ MonID: 101, strMonName: 'Fallen Knight' }],
            monmap: [{ MonMapID: 7, MonID: 101, strFrame: 'r2' }],
            monBranch: [{ MonMapID: 7, intHP: 1000, intState: 1 }],
          },
        },
      }))
    } else if (frame.includes('%loadShop%')) {
      sendFrame(socket, JSON.stringify({
        b: {
          o: {
            cmd: 'loadShop',
            shopinfo: {
              ShopID: 147,
              items: [
                { ItemID: 1861, sName: 'Lucky Enhancement', iLvl: 1 },
              ],
            },
          },
        },
      }))
    } else if (frame.includes('%gar%')) {
      assert.ok(!frame.includes('a5>'), `Invalid skill slot a5 sent: ${frame}`)
      // Simulate monster dying + drop appearing on attack
      sendFrame(socket, JSON.stringify({ b: { o: { cmd: 'ct', m: { 7: { intHP: 0, intState: 0 } } } } }))
      sendFrame(socket, JSON.stringify({ b: { o: { cmd: 'dropItem', items: { 5551: { sName: 'Legion Token', iQty: 1 } } } } }))
    } else if (frame.includes('%getDrop%42%5551%')) {
      sendFrame(socket, JSON.stringify({
        b: { o: { cmd: 'addItems', items: { 5551: { ItemID: 5551, sName: 'Legion Token', iQty: 1, iQtyNow: 1, bTemp: 1 } } } },
      }))
    } else if (frame.includes('%tryQuestComplete%')) {
      sendFrame(socket, `%xt%ccqr%-1%4849%`)
      sendFrame(socket, `%xt%addGoldExp%-1%1500%3000%`)
    } else if (frame.includes('%getQuests%')) {
      const requested = frame.split('%').slice(4).filter((x) => /^\d+$/.test(x))
      const quests = {}
      if (requested.includes('4849')) {
        quests['4849'] = {
          QuestID: 4849,
          sName: 'Undead Champion Recruitment',
          sFactionName: 'Dreadrock',
          iRep: 250,
          iGold: 1000,
          iExp: 2000,
          iLvl: 1,
        }
      }
      const qPayload = { b: { o: { cmd: 'getQuests', quests } } }
      sendFrame(socket, 'Z' + zlib.deflateSync(Buffer.from(JSON.stringify(qPayload))).toString('base64'))
    }
  }
}

function startMockLoginApi(sfsPort) {
  return new Promise((resolve) => {
    const app = express()
    app.use(express.json())
    app.post('/api/login/now', (req, res) => {
      assert.equal(req.body.user, 'MockHero')
      assert.equal(req.body.pass, TEST_GAME_PASSWORD)
      res.json({
        login: {
          bSuccess: 1,
          userid: 777001,
          unm: 'MockHero',
          sToken: TEST_SESSION_TOKEN,
          iAccess: 1,
          iUpgDays: 0,
        },
        servers: [
          { sName: 'Sepulchure', sIP: '127.0.0.1', iPort: sfsPort, iCount: 100, iMax: 1500, bOnline: 1, bUpg: 0, iChat: 2 },
        ],
      })
    })
    const server = app.listen(MOCK_API_PORT, '127.0.0.1', () => resolve(server))
  })
}

async function waitForHealth(url, timeoutMs = 10000) {
  const start = Date.now()
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url)
      if (res.ok) return
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 150))
  }
  throw new Error(`Timed out waiting for ${url}`)
}

async function run() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aqw-worker-test-'))
  const dbPath = path.join(tmpDir, 'test.db')
  const { server: sfsServer, port: sfsPort } = await startMockSfs()
  const mockApi = await startMockLoginApi(sfsPort)

  const panelProc = spawn(process.execPath, ['server/index.js'], {
    env: {
      ...process.env,
      PANEL_PORT: String(PANEL_PORT),
      DB_PATH: dbPath,
      ENGINE_MODE: 'external',
      EXTERNAL_WORKER_URL: `http://127.0.0.1:${WORKER_PORT}`,
      EXTERNAL_WORKER_TOKEN: TEST_SECRET_TOKEN,
      SEED_SAMPLE_DATA: 'false',
    },
    stdio: 'pipe',
  })

  const workerProc = spawn(process.execPath, ['worker/index.js'], {
    env: {
      ...process.env,
      WORKER_PORT: String(WORKER_PORT),
      PANEL_URL: `http://127.0.0.1:${PANEL_PORT}`,
      EXTERNAL_WORKER_TOKEN: TEST_SECRET_TOKEN,
      AQW_LOGIN_URL: `http://127.0.0.1:${MOCK_API_PORT}/api/login/now`,
    },
    stdio: 'pipe',
  })

  try {
    await waitForHealth(`http://127.0.0.1:${PANEL_PORT}/api/health`)
    await waitForHealth(`http://127.0.0.1:${WORKER_PORT}/health`)

    const api = async (p, opts = {}, cookie = '') => {
      const res = await fetch(`http://127.0.0.1:${PANEL_PORT}${p}`, {
        ...opts,
        headers: {
          'Content-Type': 'application/json',
          ...(cookie ? { Cookie: cookie } : {}),
        },
      })
      return { res, json: await res.json() }
    }

    const login = await api('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ identity: 'operator', password: 'changeme123' }),
    })
    assert.equal(login.res.status, 200)
    const cookie = login.res.headers.get('set-cookie').split(';')[0]

    const ch = await api('/api/characters', {
      method: 'POST',
      body: JSON.stringify({ username: 'MockHero', password: TEST_GAME_PASSWORD, note: 'mock test' }),
    }, cookie)
    assert.equal(ch.res.status, 201)

    const sc = await api('/api/scripts', {
      method: 'POST',
      body: JSON.stringify({
        name: 'Worker Test Script',
        raw_content: [
          'join dreadrock-1e99',
          'quest 4849',
          'kill Fallen Knight',
          'drop Legion Token',
          'complete 4849',
          'delay 200',
        ].join('\n'),
      }),
    }, cookie)
    assert.equal(sc.res.status, 201)

    const bot = await api('/api/bots', {
      method: 'POST',
      body: JSON.stringify({
        label: 'LiveSocketBot',
        server: 'Sepulchure',
        script_id: sc.json.script.id,
        character_id: ch.json.character.id,
        loop_script: false,
      }),
    }, cookie)
    assert.equal(bot.res.status, 201)
    const botId = bot.json.bot.id

    const fetchRes = await api(`/api/bots/${botId}/classes`, {
      method: 'POST',
      body: JSON.stringify({
        username: 'MockHero',
        password: TEST_GAME_PASSWORD,
        server: 'Sepulchure',
      }),
    }, cookie)
    assert.equal(fetchRes.res.status, 200, JSON.stringify(fetchRes.json))
    assert.equal(fetchRes.json.live, true, 'expected live class fetch')
    assert.equal(fetchRes.json.classes.length, 1, 'expected 1 class from mock SFS')

    const start = await api(`/api/bots/${botId}/start`, {
      method: 'POST',
      body: JSON.stringify({
        combat_mode: 'boss',
        auto_enhance: true,
        enhance_type: 'auto',
      }),
    }, cookie)
    assert.equal(start.res.status, 200, JSON.stringify(start.json))
    assert.equal(start.json.bot.status, 'running')

    // Give worker time to complete handshake, init, loadShop+enhance, run commands, and flush ingest
    await new Promise((r) => setTimeout(r, 7800))

    const live = await api(`/api/bots/${botId}/live?after=0`, {}, cookie)
    assert.equal(live.res.status, 200)
    const logText = live.json.lines.map((l) => l.text).join('\n')
    assert.ok(!logText.includes(TEST_GAME_PASSWORD), 'Password leaked in logs!')
    assert.ok(!logText.includes(TEST_SESSION_TOKEN), 'Session token leaked in logs!')
    assert.ok(logText.includes('loginResponse sukses'), `Expected loginResponse sukses in logs:\n${logText}`)

    const inv = await api(`/api/bots/${botId}/inventory`, {}, cookie)
    assert.equal(inv.res.status, 200)
    assert.equal(inv.json.gold, 9876543, 'Expected synced gold from mock SmartFoxServer')
    assert.equal(inv.json.acs, 5555, 'Expected synced ACs from mock SmartFoxServer')
    assert.equal(inv.json.items.length, 2, 'Expected synced inventory items')
    assert.equal(inv.json.reputation.length, 2, 'Expected synced reputation factions')

    assert.ok(receivedXt.some((p) => p.includes('%firstJoin%')), 'missing firstJoin packet')
    assert.ok(receivedXt.some((p) => p.includes('%retrieveInventory%')), 'missing retrieveInventory packet')
    assert.ok(receivedXt.some((p) => p.includes('%tfer%MockHero%dreadrock-99999%')), `missing numeric tfer packet: ${receivedXt.join(' | ')}`)
    assert.ok(receivedXt.some((p) => p.includes('%acceptQuest%42%4849%')), `missing acceptQuest with updated roomId=42: ${receivedXt.join(' | ')}`)
    assert.ok(receivedXt.some((p) => p.includes('>m:7%')), `expected real monster targeting >m:7: ${receivedXt.join(' | ')}`)
    assert.ok(receivedXt.some((p) => p.includes('%loadShop%')), `expected loadShop before enhanceItemShop: ${receivedXt.join(' | ')}`)
    assert.ok(receivedXt.some((p) => p.includes('%enhanceItemShop%')), `expected enhanceItemShop before questing: ${receivedXt.join(' | ')}`)
    assert.ok(receivedXt.some((p) => p.includes('%moveToCell%42%r2%')), `expected moveToCell to monster frame r2: ${receivedXt.join(' | ')}`)
    assert.ok(receivedXt.some((p) => p.includes('%getDrop%42%5551%')), `expected auto-pickup getDrop 5551: ${receivedXt.join(' | ')}`)
    assert.ok(receivedXt.some((p) => p.includes('%tryQuestComplete%42%4849%-1%false%')), `missing tryQuestComplete packet: ${receivedXt.join(' | ')}`)
    assert.equal(live.json.bot.latest_run.summary.kills, 1, 'expected 1 real kill from ct tick')
    assert.ok(live.json.bot.latest_run.summary.target, 'expected live target monster HP object')
    assert.equal(live.json.bot.latest_run.summary.target.name, 'Fallen Knight')
    assert.equal(live.json.bot.latest_run.summary.target.hp, 0, 'expected monster HP updated to 0 after kill')

    const stop = await api(`/api/bots/${botId}/stop`, { method: 'POST', body: '{}' }, cookie)
    assert.equal(stop.res.status, 200)
    assert.equal(stop.json.bot.status, 'stopped')

    // Test live quest verifier endpoint against mock SFS using compressed getQuests
    const { verifyQuestIdsLive } = await import('../worker/verify-quests.js')
    const vReport = await verifyQuestIdsLive({
      username: 'MockHero',
      password: TEST_GAME_PASSWORD,
      preferredServer: 'Sepulchure',
      questIds: ['4849', '999999'],
      loginUrl: `http://127.0.0.1:${MOCK_API_PORT}/api/login/now`,
    })
    assert.equal(vReport.found_count, 1, 'expected quest 4849 valid')
    assert.equal(vReport.missing_count, 1, 'expected quest 999999 missing')
    assert.equal(vReport.results.find((r) => r.quest_id === '4849').name, 'Undead Champion Recruitment')

    console.log(
      `WORKER_TEST_PASSED: HTTP login + SFS TCP handshake + ${receivedXt.length} XT packets + live inventory/gold/AC/rep sync + quest verifier + secret redaction + stop OK`,
    )
  } finally {
    const waitExit = (proc) =>
      proc.exitCode !== null
        ? Promise.resolve()
        : new Promise((resolve) => {
            proc.once('exit', resolve)
            proc.kill()
            setTimeout(resolve, 1500)
          })
    await Promise.all([waitExit(workerProc), waitExit(panelProc)])
    mockSocketRef?.destroy()
    sfsServer.close()
    mockApi.close()
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true })
    } catch {
      // Windows SQLite WAL handle may release shortly after process exit
    }
  }
}

run().catch((err) => {
  console.error('WORKER_TEST_FAILED:', err)
  process.exit(1)
})
