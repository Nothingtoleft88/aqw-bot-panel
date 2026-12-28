import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import http from 'node:http'
import net from 'node:net'
import { fileURLToPath } from 'node:url'
import { checkAkiwekScript, getAkiwekLibraryDir } from '../server/akiwek.js'
import { BotSession } from '../worker/bot-session.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '..')

function assertThrows(fn, msg) {
  let threw = false
  try { fn() } catch { threw = true }
  assert.ok(threw, msg)
}

// 1. Compile check real Legion Revenant Akiwek .cs script + broken syntax diagnostic check
const lrPath = path.join(ROOT, 'docs', 'akiwek-scripts', 'Scripts', 'Legion', 'Revenant', '0LegionRevenant.cs')
const lrRaw = fs.readFileSync(lrPath, 'utf8')
const lrCheck = checkAkiwekScript(lrRaw, '0LegionRevenant.cs')
assert.equal(lrCheck.ok, true, `0LegionRevenant.cs must compile: ${lrCheck.reason}`)
assert.equal(lrCheck.source_format, 'akiwek-cs')
assert.equal(lrCheck.mainType, 'LegionFealty4')
assert.ok(lrCheck.includes.includes('CoreLR.cs'), 'Expected CoreLR.cs include')
console.log('[1/3] 0LegionRevenant.cs Roslyn compile check PASSED')

const badCheck = checkAkiwekScript('using Akiwek.Core.Interfaces;\npublic class Broken { public void ScriptMain(IScriptInterface b) { INVALID_TOKEN(; } }', 'Broken.cs')
assert.equal(badCheck.ok, false)
assert.ok(badCheck.diagnostics.some((d) => d.severity === 'error'), 'Expected C# diagnostic error')
console.log('[2/3] Invalid C# syntax rejection & line diagnostic check PASSED')

// 2. End-to-end PC Node BotSession <-> AkiwekRunner.Host <-> Mock AQW SmartFox server
const packets = []
const panelIngests = []
let sfsServer = null
let mockLoginServer = null
let mockPanelServer = null

try {
  mockPanelServer = http.createServer((req, res) => {
    let buf = ''
    req.on('data', (c) => { buf += c })
    req.on('end', () => {
      try { panelIngests.push(JSON.parse(buf || '{}')) } catch {}
      res.setHeader('Content-Type', 'application/json')
      res.end('{"ok":true}')
    })
  })
  await new Promise((r) => mockPanelServer.listen(0, '127.0.0.1', r))
  const panelPort = mockPanelServer.address().port

  sfsServer = net.createServer((sock) => {
    let buf = ''
    sock.on('data', (chunk) => {
      buf += chunk.toString('utf8')
      const parts = buf.split('\0')
      buf = parts.pop()
      for (const frame of parts) {
        if (!frame) continue
        packets.push(frame)
        if (frame.includes("action='verChk'")) {
          sock.write(`<msg t='sys'><body action='apiOK' r='0'></body></msg>\0`)
        } else if (frame.includes("action='login'")) {
          sock.write(`%xt%loginResponse%-1%true%12345%MockAkiwek%0%\0`)
        } else if (frame.includes('%firstJoin%')) {
          sock.write(`%xt%joinOK%7129%battleon-99999%MockAkiwek%\0`)
          sock.write(`${JSON.stringify({ b: { o: { cmd: 'moveToArea', areaId: 7129, areaName: 'battleon-99999', mondef: [{ MonID: 1, strMonName: 'Frogzard' }], monmap: [{ MonMapID: 55, MonID: 1 }], monBranch: [{ MonMapID: 55, strFrame: 'Enter', intHP: 100, intHPMax: 100, intState: 1 }] } } })}\0`)
        } else if (frame.includes('%retrieveInventory%')) {
          sock.write(`${JSON.stringify({ b: { o: { cmd: 'loadInventoryBig', bagSlots: 60, bankCount: 100, items: [{ ItemID: 1, CharItemID: 10, sName: 'Legion Token', sType: 'Resource', iQty: 10, iStk: 50000 }], factions: [{ sName: 'Evil', iRep: 1000 }] } } })}\0`)
        } else if (frame.includes('%retrieveUserData%')) {
          sock.write(`${JSON.stringify({ b: { o: { cmd: 'initUserData', data: { strUsername: 'MockAkiwek', UserID: 12345, intGold: 50000, intCoins: 2000, intLevel: 100, strQuests: '55555' } } } })}\0`)
        } else if (frame.includes('%getQuests%')) {
          sock.write(`${JSON.stringify({ b: { o: { cmd: 'getQuests', quests: { 2857: { QuestID: 2857, sName: 'Mock Quest', iSlot: 0, iValue: 1, status: null } } } } })}\0`)
        } else if (frame.includes('%loadShop%')) {
          sock.write(`${JSON.stringify({ b: { o: { cmd: 'loadShop', shopinfo: { ShopID: 777, sName: 'MockACShop', items: [{ ItemID: 888, ShopItemID: 999, sName: 'Secret AC Pack', iCost: 1200, bCoins: 1, iStk: 1 }] } } } })}\0`)
        } else if (frame.includes('%tfer%')) {
          sock.write(`%xt%joinOK%8888%necropolis-99999%MockAkiwek%\0`)
          sock.write(`${JSON.stringify({ b: { o: { cmd: 'moveToArea', areaId: 8888, areaName: 'necropolis-99999', mondef: [{ MonID: 2, strMonName: 'Skeleton' }], monmap: [{ MonMapID: 77, MonID: 2 }], monBranch: [{ MonMapID: 77, strFrame: 'r2', intHP: 100, intHPMax: 100, intState: 1 }] } } })}\0`)
        } else if (frame.includes('%gar%')) {
          sock.write(`${JSON.stringify({ b: { o: { cmd: 'ct', m: { 77: { intHP: 0, intHPMax: 100, intState: 0 } } } } })}\0`)
        } else if (frame.includes('%tryQuestComplete%')) {
          sock.write(`%xt%ccqr%-1%2857%\0`)
        }
      }
    })
  })
  await new Promise((r) => sfsServer.listen(0, '127.0.0.1', r))
  const sfsPort = sfsServer.address().port

  mockLoginServer = http.createServer((_req, res) => {
    res.setHeader('Content-Type', 'application/json')
    res.end(JSON.stringify({
      bSuccess: 1,
      login: { sUsername: 'MockAkiwek', iAccess: 0, userid: 12345, sToken: 'tok-mock' },
      servers: [{ sName: 'MockSFS', sIP: '127.0.0.1', iPort: sfsPort, bOnline: 1, iCount: 10, iMax: 1000 }],
    }))
  })
  await new Promise((r) => mockLoginServer.listen(0, '127.0.0.1', r))
  const loginPort = mockLoginServer.address().port

  const akiwekScript = `
using Akiwek.Core.Interfaces;
using Akiwek.Core.Options;

public class MockE2EAkiwek
{
    public List<IOption> Options = new()
    {
        new Option<string>("targetCell", "Cell", "Cell target", "r2"),
    };

    public void ScriptMain(IScriptInterface bot)
    {
        string cell = bot.Config!.Get<string>("targetCell") ?? "r2";
        bot.Map.Join("necropolis-99999", cell, "Left");
        bot.Quests.Accept(2857);
        bot.Hunt.Monster("Skeleton");
        bot.Quests.Complete(2857);
        bot.Send.Packet("%xt%zm%buyItem%1%888%777%999%"); // Must be blocked by AC raw-packet guard
        bot.Shops.Load(777);
        bot.Shops.BuyItem(888, 999, 1); // Must trigger pending_purchase pause!
        bot.Log("E2E finished");
    }
}
`

  const session = new BotSession({
    bot_id: 901,
    run_id: 901,
    username: 'MockAkiwek',
    password: 'pw',
    server: { name: 'MockSFS', host: '127.0.0.1', port: sfsPort },
    script_name: 'MockE2EAkiwek',
    source_format: 'akiwek-cs',
    akiwek_raw_content: akiwekScript,
    akiwek_options: { targetCell: 'r2' },
    loop_script: false,
    auto_reconnect: false,
    commands: [],
  }, {
    panelUrl: `http://127.0.0.1:${panelPort}`,
    workerToken: '',
    aqwLoginUrl: `http://127.0.0.1:${loginPort}/login`,
  })

  // Start session and reject AC purchase as soon as it pauses
  const waitPendingAndCancel = new Promise((resolve, reject) => {
    const t0 = Date.now()
    const timer = setInterval(() => {
      if (session.pendingPurchase) {
        clearInterval(timer)
        const pid = session.pendingPurchase.purchase_id
        const price = session.pendingPurchase.price
        assert.equal(price, 1200)
        session.resolvePurchaseDecision({ purchase_id: pid, approve: false, reason: 'Operator test reject' })
        resolve(true)
      } else if (Date.now() - t0 > 30_000) {
        clearInterval(timer)
        reject(new Error('Timeout waiting for Akiwek pending AC purchase modal'))
      }
    }, 100)
  })

  const runPromise = session.start()
  await waitPendingAndCancel
  await Promise.race([
    runPromise,
    new Promise((r) => setTimeout(r, 8000)),
  ])
  await session.stop('Test done')

  assert.ok(packets.some((p) => p.includes('%tfer%MockAkiwek%necropolis-99999%')), 'Expected map join packet from C# Akiwek')
  assert.ok(packets.some((p) => p.includes('%acceptQuest%') && p.includes('2857')), 'Expected acceptQuest packet from C# Akiwek')
  assert.ok(packets.some((p) => p.includes('%tryQuestComplete%') && p.includes('2857')), 'Expected tryQuestComplete packet from C# Akiwek')
  assert.ok(!packets.some((p) => p.includes('%buyItem%')), 'buyItem packet MUST NOT be sent when raw-blocked or AC rejected!')
  console.log('[3/3] End-to-end PC Node BotSession <-> AkiwekRunner.Host <-> Mock SFS PASSED')
} finally {
  try { sfsServer?.close() } catch {}
  try { mockLoginServer?.close() } catch {}
  try { mockPanelServer?.close() } catch {}
}

console.log('AKIWEK_INTEGRATION_TEST_PASSED')
