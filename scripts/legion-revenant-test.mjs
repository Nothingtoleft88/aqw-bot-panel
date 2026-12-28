import assert from 'node:assert/strict'
import net from 'node:net'
import zlib from 'node:zlib'
import express from 'express'
import { BotSession } from '../worker/bot-session.js'
import {
  buildPreStartReadiness,
  checkAchievementBit,
  computeFarmingRates,
  evaluateCondition,
  evaluateQuestProgress,
  findBoostItem,
  getQuestSlotValue,
  normalizeClassProgress,
  parseGearBoosts,
  pickActiveClass,
  updateQuestSlotValue,
} from '../worker/condition-engine.js'
import { getClassProfile, pickNextSkill } from '../worker/class-profiles.js'
import { STARTER_SCRIPTS, analyzeGbotReport, parseGbot } from '../server/gbot.js'

const TEST_SECRET_TOKEN = 'lr-test-token'
const TEST_GAME_PASSWORD = 'lr-mock-password'

function makeQuestString(updates = {}) {
  const arr = new Array(100).fill('0')
  for (const [idx, ch] of Object.entries(updates)) arr[Number(idx)] = String(ch)
  return arr.join('')
}

function deflateJson(obj) {
  return 'Z' + zlib.deflateSync(Buffer.from(JSON.stringify({ b: { o: obj } }))).toString('base64')
}

async function startMockIngestServer() {
  const batches = []
  const latest = { summary: null, terminal: null }
  const app = express()
  app.use(express.json({ limit: '2mb' }))
  app.post('/api/bots/:botId/ingest', (req, res) => {
    batches.push(req.body)
    if (req.body.summary) latest.summary = req.body.summary
    if (req.body.state === 'stopped') latest.terminal = req.body
    res.json({ ok: true })
  })
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s))
  })
  return { server, url: `http://127.0.0.1:${server.address().port}`, batches, latest }
}

async function startMockLoginApi(sfsPort) {
  const app = express()
  app.post('/api/login/now', (_req, res) => {
    res.json({
      login: { bSuccess: 1, userid: '777001', unm: 'MockLR', sToken: 'mock-tok' },
      servers: [{ sName: 'Yorumi', sIP: '127.0.0.1', iPort: sfsPort, bOnline: 1, iCount: 10, iMax: 1500 }],
    })
  })
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s))
  })
  return { server, url: `http://127.0.0.1:${server.address().port}/api/login/now` }
}

async function startProgrammableSfs(onPacket) {
  let connCount = 0
  const txLog = []
  const server = net.createServer((socket) => {
    connCount += 1
    const connId = connCount
    let buf = ''
    socket.setEncoding('utf8')
    const send = (msg) => {
      if (!socket.destroyed) socket.write(`${msg}\0`)
    }
    socket.on('data', (chunk) => {
      buf += chunk
      let idx = buf.indexOf('\0')
      while (idx !== -1) {
        const frame = buf.slice(0, idx).trim()
        buf = buf.slice(idx + 1)
        if (frame.includes("action='verChk'")) {
          send(`<msg t='sys'><body action='apiOK' r='0'></body></msg>`)
        } else if (frame.includes("action='login'")) {
          send(`%xt%loginResponse%-1%true%777001%MockLR%`)
        } else if (frame.startsWith('%xt%zm%')) {
          txLog.push(frame)
          onPacket({ frame, connId, send, socket, txLog })
        }
        idx = buf.indexOf('\0')
      }
    })
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  return { server, port: server.address().port, txLog, getConnCount: () => connCount }
}

async function runSession({ commands, sfsHandler, afterCreate, loopScript = false }) {
  const ingest = await startMockIngestServer()
  const sfs = await startProgrammableSfs(sfsHandler)
  const api = await startMockLoginApi(sfs.port)
  const session = new BotSession(
    {
      bot_id: 99,
      run_id: 1,
      username: 'MockLR',
      password: TEST_GAME_PASSWORD,
      server: { name: 'Yorumi', host: '127.0.0.1', port: sfs.port },
      script_name: 'Mock LR Test',
      script_category: 'Custom',
      commands,
      loop_script: loopScript,
      auto_reconnect: true,
    },
    {
      panelUrl: ingest.url,
      workerToken: TEST_SECRET_TOKEN,
      aqwLoginUrl: api.url,
      stepDelayMs: 50,
    },
  )

  try {
    if (afterCreate) afterCreate({ session, ingest, sfs })
    await session.start()
    if (session.finalizing) await session.finalizing
    return { session, ingest, sfs }
  } finally {
    sfs.server.close()
    api.server.close()
    ingest.server.close()
  }
}

async function runUnitAndSpecTests() {
  // 1. Base-36 quest value decoding & updating across chunks
  const qs = { strQuests: makeQuestString({ 31: '5' }), strQuests4: makeQuestString({ 7: '2' }) }
  assert.equal(getQuestSlotValue(qs, 31), 5)
  assert.equal(getQuestSlotValue(qs, 307), 2)
  assert.equal(getQuestSlotValue(qs, -1), null)
  assert.equal(getQuestSlotValue({}, 31), null)
  const updated = updateQuestSlotValue(qs, 307, 10)
  assert.equal(getQuestSlotValue(updated, 307), 10)

  const meta = new Map([
    ['793', { slot: 31, value: 5, name: 'Fail to the King' }],
    ['6899', { slot: 307, value: 3, name: 'Legion Fealty 3' }],
    ['4849', { slot: -1, value: 0, name: 'Undead Champion Recruitment' }],
  ])
  assert.equal(evaluateQuestProgress({ quest_id: '793' }, { questStrings: qs, questMeta: meta }).status, 'completed')
  assert.equal(evaluateQuestProgress({ quest_id: '6899' }, { questStrings: qs, questMeta: meta }).status, 'incomplete')
  assert.equal(evaluateQuestProgress({ quest_id: '4849' }, { questStrings: qs, questMeta: meta }).status, 'unknown')
  // getQuests found: true with metadata WITHOUT character strQuests MUST remain unknown!
  assert.equal(evaluateQuestProgress({ quest_id: '793' }, { questStrings: null, questMeta: meta }).status, 'unknown')
  const condUnknown = evaluateCondition({ type: 'if_quest', quest_id: '793' }, { questStrings: null, questMeta: meta })
  assert.equal(condUnknown.unknown, true)

  // 2. Strict Grimoire importer rules preserved + new commands supported
  const rejectedSamples = [
    { Commands: { $values: [{ $type: 'Grimoire.Botting.Commands.Misc.CmdIndex, Grimoire', Index: 2 }] } },
    { Commands: { $values: [{ $type: 'Grimoire.Botting.Commands.Misc.CmdPacket, Grimoire', Packet: '%xt%' }] } },
    { Commands: { $values: [{ $type: 'Grimoire.Botting.Commands.Item.CmdBuyItem, Grimoire', ShopId: 215, ItemName: 'Undead Warrior' }] } },
    { Commands: { $values: [{ $type: 'Grimoire.Botting.Commands.Misc.CmdLoad, Grimoire', Name: 'other' }] } },
    { Commands: { $values: [{ $type: 'Grimoire.Botting.Commands.Combat.CmdSkillSet, Grimoire', Name: 'LR' }] } },
    { Commands: { $values: [{ $type: 'Grimoire.Botting.Commands.Misc.Statements.CmdInInventory, Grimoire', Value1: 'Item' }] } },
  ]
  for (const sample of rejectedSamples) {
    assert.throws(() => parseGbot(JSON.stringify(sample)), /Command belum didukung/)
  }

  // 3. Legion Revenant Full Route validation
  const lrStarter = STARTER_SCRIPTS.find((s) => s.name === 'Class — Legion Revenant (Full Route)')
  assert.ok(lrStarter, 'Legion Revenant starter script must exist')
  const parsedLr = parseGbot(lrStarter.raw_content)
  assert.ok(parsedLr.commands.length > 100)
  const cohortCmds = parsedLr.commands.filter(
    (c) => c.type === 'kill_for' && String(c.item).includes('Cohort Conquered'),
  )
  assert.equal(cohortCmds.length, 10, 'Fealty 2 must cover all 10 Cohorts')
  assert.ok(cohortCmds.every((c) => c.qty === 400), 'Each Cohort must require exactly 400')
  assert.ok(parsedLr.commands.some((c) => c.type === 'if_quest' && c.quest_id === '6245'))
  assert.ok(parsedLr.commands.some((c) => c.type === 'buy_item' && c.shop_id === 215 && c.item === 'Undead Warrior'))
  assert.ok(!parsedLr.commands.some((c) => /sell/i.test(c.type)), 'Never emit sell commands')
}

async function runMockSfsScenarios() {
  // Scenario A: Completed quest skipped + verified EXP/next-level telemetry vs session EXP
  {
    const { ingest, sfs } = await runSession({
      commands: [
        { type: 'if_quest', quest_id: '793', slot: 31, value: 5, goto: 'DONE' },
        { type: 'join', map: 'underworld-99999' },
        { type: 'buy_item', shop_id: 215, item: 'Undead Warrior', qty: 1 },
        { type: 'label', name: 'DONE' },
        { type: 'delay', ms: 40 },
      ],
      sfsHandler({ frame, send }) {
        if (frame.includes('%firstJoin%')) {
          send(deflateJson({ cmd: 'moveToArea', areaId: 10, areaName: 'battleon-1', mondef: [], monmap: [], monBranch: [] }))
          send(deflateJson({
            cmd: 'initUserData',
            data: { strUsername: 'MockLR', strQuests: makeQuestString({ 31: '5' }), intLevel: 85, intExp: 123456, intExpToLevel: 500000 },
          }))
          send('%xt%addGoldExp%-1%10%50%0%%')
        } else if (frame.includes('%retrieveInventory%')) {
          send(deflateJson({ cmd: 'loadInventoryBig', iGold: 100000, iCoins: 2000, iLvl: 85, items: [], factions: [] }))
        }
      },
    })
    assert.ok(!sfs.txLog.some((x) => x.includes('%buyItem%')), 'Must NOT buy Undead Warrior when #793 already done')
    assert.equal(ingest.latest.terminal.error ?? null, null)
    assert.equal(ingest.latest.summary.player_level, 85)
    assert.equal(ingest.latest.summary.player_exp, 123506)
    assert.equal(ingest.latest.summary.player_exp_to_level, 500000)
    assert.equal(ingest.latest.summary.exp, 50)
  }

  // Scenario B: Incomplete quest runs + server turn-in confirmation + null player_exp when server omits it
  {
    const { ingest, sfs } = await runSession({
      commands: [
        { type: 'if_quest', quest_id: '789', slot: 31, value: 1, goto: 'SKIP' },
        { type: 'quest_accept', quest_id: '789' },
        { type: 'quest_complete', quest_id: '789' },
        { type: 'label', name: 'SKIP' },
        { type: 'delay', ms: 30 },
      ],
      sfsHandler({ frame, send }) {
        if (frame.includes('%firstJoin%')) {
          send(deflateJson({ cmd: 'moveToArea', areaId: 10, areaName: 'battleon-1', mondef: [], monmap: [], monBranch: [] }))
          send(deflateJson({ cmd: 'initUserData', data: { strUsername: 'MockLR', strQuests: makeQuestString({ 31: '0' }) } }))
        } else if (frame.includes('%retrieveInventory%')) {
          send(deflateJson({ cmd: 'loadInventoryBig', iGold: 1000, iCoins: 0, iLvl: 45, items: [], factions: [] }))
        } else if (frame.includes('%tryQuestComplete%10%789%')) {
          send(deflateJson({ cmd: 'ccqr', QuestID: '789', bSuccess: 1, iGold: 100, iExp: 200 }))
          send(deflateJson({ cmd: 'updateQuest', iIndex: 31, iValue: 1 }))
        }
      },
    })
    assert.ok(sfs.txLog.some((x) => x.includes('%acceptQuest%10%789%')))
    assert.ok(sfs.txLog.some((x) => x.includes('%tryQuestComplete%10%789%')))
    assert.equal(ingest.latest.summary.quests_completed, 1)
    assert.equal(ingest.latest.summary.player_level, 45)
    assert.equal(ingest.latest.summary.player_exp, null)
    assert.equal(ingest.latest.summary.player_exp_to_level, null)
  }

  // Scenario C: Unknown quest progression (getQuests found:true, but strQuests missing) MUST halt dependent step
  {
    const { ingest, sfs } = await runSession({
      commands: [
        { type: 'if_quest', quest_id: '789', goto: 'SKIP' },
        { type: 'quest_accept', quest_id: '789' },
        { type: 'label', name: 'SKIP' },
      ],
      sfsHandler({ frame, send }) {
        if (frame.includes('%firstJoin%')) {
          send(deflateJson({ cmd: 'moveToArea', areaId: 10, areaName: 'battleon-1', mondef: [], monmap: [], monBranch: [] }))
        } else if (frame.includes('%retrieveInventory%')) {
          send(deflateJson({ cmd: 'loadInventoryBig', iGold: 1000, iCoins: 0, iLvl: 45, items: [], factions: [] }))
        } else if (frame.includes('%getQuests%')) {
          send(deflateJson({ cmd: 'getQuests', quests: { 789: { QuestID: 789, sName: 'Init', iSlot: 31, iValue: 1 } } }))
        } else if (frame.includes('%retrieveUserData%')) {
          send(deflateJson({ cmd: 'retrieveUserData', data: { strUsername: 'MockLR' } })) // No strQuests!
        }
      },
    })
    assert.match(ingest.latest.terminal.error || '', /belum diterima dari server/i)
    assert.ok(!sfs.txLog.some((x) => x.includes('%acceptQuest%')), 'Must halt instead of running dependent step')
  }

  // Scenario D: Turn-in failure stops before advancing
  {
    const { ingest, sfs } = await runSession({
      commands: [
        { type: 'quest_complete', quest_id: '6897' },
        { type: 'join', map: 'neverreached-1' },
      ],
      sfsHandler({ frame, send }) {
        if (frame.includes('%firstJoin%')) {
          send(deflateJson({ cmd: 'moveToArea', areaId: 10, areaName: 'battleon-1', mondef: [], monmap: [], monBranch: [] }))
        } else if (frame.includes('%retrieveInventory%')) {
          send(deflateJson({ cmd: 'loadInventoryBig', iGold: 1000, iCoins: 0, iLvl: 80, items: [], factions: [] }))
        } else if (frame.includes('%tryQuestComplete%10%6897%')) {
          send(deflateJson({ cmd: 'ccqr', QuestID: '6897', bSuccess: 0, msg: 'Missing required items' }))
        }
      },
    })
    assert.match(ingest.latest.terminal.error || '', /Turn-in Quest #6897 gagal: Missing required items/)
    assert.equal(ingest.latest.summary.quests_completed, 0)
    assert.ok(!sfs.txLog.some((x) => x.includes('neverreached')))
  }

  // Scenario E: Reconnect re-checks prerequisites & item quantities
  {
    const { ingest, sfs } = await runSession({
      commands: [
        { type: 'if_quest', quest_id: '791', slot: 31, value: 3, goto: 'DONE' },
        { type: 'join', map: 'battleunderb-99999' },
        { type: 'label', name: 'DONE' },
        { type: 'delay', ms: 30 },
      ],
      sfsHandler({ frame, connId, send, socket }) {
        if (frame.includes('%firstJoin%')) {
          send(deflateJson({ cmd: 'moveToArea', areaId: 10, areaName: 'battleon-1', mondef: [], monmap: [], monBranch: [] }))
          send(deflateJson({
            cmd: 'initUserData',
            data: { strUsername: 'MockLR', strQuests: makeQuestString({ 31: connId === 1 ? '2' : '3' }) },
          }))
        } else if (frame.includes('%retrieveInventory%')) {
          send(deflateJson({ cmd: 'loadInventoryBig', iGold: 1000, iCoins: 0, iLvl: 80, items: [], factions: [] }))
        } else if (frame.includes('battleunderb') && connId === 1) {
          socket.destroy()
        }
      },
    })
    assert.equal(sfs.getConnCount(), 2)
    assert.equal(ingest.latest.summary.reconnects, 1)
    assert.equal(ingest.latest.terminal.error ?? null, null)
  }

  // Scenario F1: AC purchase approved once, NOT reused on second AC purchase; zero sellItem
  {
    let sessionRef = null
    const { ingest, sfs } = await runSession({
      commands: [
        { type: 'buy_item', shop_id: 215, item: 'Undead Warrior', qty: 1 },
        { type: 'buy_item', shop_id: 217, item: 'Extra AC Item', qty: 1 },
      ],
      afterCreate({ session }) {
        sessionRef = session
        let approvedFirst = false
        const t = setInterval(() => {
          const pending = session.summary.pending_purchase
          if (!pending) return
          if (!approvedFirst && pending.item === 'Undead Warrior') {
            approvedFirst = true
            assert.equal(pending.price, 1200)
            assert.equal(pending.currency, 'AC')
            session.resolvePurchaseDecision({ purchase_id: pending.purchase_id, approve: true })
          } else if (pending.item === 'Extra AC Item') {
            clearInterval(t)
            session.resolvePurchaseDecision({ purchase_id: pending.purchase_id, approve: false })
          }
        }, 40)
        t.unref()
      },
      sfsHandler({ frame, send }) {
        if (frame.includes('%firstJoin%')) {
          send(deflateJson({ cmd: 'moveToArea', areaId: 10, areaName: 'underworld-99999', mondef: [], monmap: [], monBranch: [] }))
        } else if (frame.includes('%retrieveInventory%')) {
          send(deflateJson({ cmd: 'loadInventoryBig', iGold: 50000, iCoins: 2000, iLvl: 80, items: [], factions: [] }))
        } else if (frame.includes('%loadBank%')) {
          send(deflateJson({ cmd: 'loadBank', bankItems: [] }))
        } else if (frame.includes('%loadShop%10%215%')) {
          send(deflateJson({ cmd: 'loadShop', shopinfo: { ShopID: 215, items: [{ ItemID: 1770, ShopItemID: 901, sName: 'Undead Warrior', iCost: 1200, bCoins: 1 }] } }))
        } else if (frame.includes('%loadShop%10%217%')) {
          send(deflateJson({ cmd: 'loadShop', shopinfo: { ShopID: 217, items: [{ ItemID: 9999, ShopItemID: 902, sName: 'Extra AC Item', iCost: 500, bCoins: 1 }] } }))
        } else if (frame.includes('%buyItem%10%1770%215%901%')) {
          send(deflateJson({ cmd: 'buyItem', bitSuccess: 1, sName: 'Undead Warrior' }))
        }
      },
    })
    assert.ok(sessionRef)
    const buys = sfs.txLog.filter((x) => x.includes('%buyItem%'))
    assert.equal(buys.length, 1, 'Only approved single AC purchase may send buyItem')
    assert.ok(buys[0].includes('1770%215%901'))
    assert.ok(!sfs.txLog.some((x) => x.includes('sellItem')), 'Never auto-sell armor')
    assert.match(ingest.latest.terminal.error || '', /Extra AC Item.*dibatalkan/)
  }

  // Scenario F2: AC purchase canceled -> zero buyItem sent
  {
    const { ingest, sfs } = await runSession({
      commands: [{ type: 'buy_item', shop_id: 215, item: 'Undead Warrior', qty: 1 }],
      afterCreate({ session }) {
        const t = setInterval(() => {
          const pending = session.summary.pending_purchase
          if (pending) {
            clearInterval(t)
            session.resolvePurchaseDecision({ purchase_id: pending.purchase_id, approve: false })
          }
        }, 40)
        t.unref()
      },
      sfsHandler({ frame, send }) {
        if (frame.includes('%firstJoin%')) {
          send(deflateJson({ cmd: 'moveToArea', areaId: 10, areaName: 'underworld-99999', mondef: [], monmap: [], monBranch: [] }))
        } else if (frame.includes('%retrieveInventory%')) {
          send(deflateJson({ cmd: 'loadInventoryBig', iGold: 50000, iCoins: 2000, iLvl: 80, items: [], factions: [] }))
        } else if (frame.includes('%loadBank%')) {
          send(deflateJson({ cmd: 'loadBank', bankItems: [] }))
        } else if (frame.includes('%loadShop%10%215%')) {
          send(deflateJson({ cmd: 'loadShop', shopinfo: { ShopID: 215, items: [{ ItemID: 1770, ShopItemID: 901, sName: 'Undead Warrior', iCost: 1200, bCoins: 1 }] } }))
        }
      },
    })
    assert.ok(!sfs.txLog.some((x) => x.includes('%buyItem%')))
    assert.match(ingest.latest.terminal.error || '', /dibatalkan/)
  }

  // Scenario F3: Price changed after approval -> abort before sending buyItem
  {
    let shopLoads = 0
    const { ingest, sfs } = await runSession({
      commands: [{ type: 'buy_item', shop_id: 215, item: 'Undead Warrior', qty: 1 }],
      afterCreate({ session }) {
        const t = setInterval(() => {
          const pending = session.summary.pending_purchase
          if (pending) {
            clearInterval(t)
            session.resolvePurchaseDecision({ purchase_id: pending.purchase_id, approve: true })
          }
        }, 40)
        t.unref()
      },
      sfsHandler({ frame, send }) {
        if (frame.includes('%firstJoin%')) {
          send(deflateJson({ cmd: 'moveToArea', areaId: 10, areaName: 'underworld-99999', mondef: [], monmap: [], monBranch: [] }))
        } else if (frame.includes('%retrieveInventory%')) {
          send(deflateJson({ cmd: 'loadInventoryBig', iGold: 50000, iCoins: 2000, iLvl: 80, items: [], factions: [] }))
        } else if (frame.includes('%loadBank%')) {
          send(deflateJson({ cmd: 'loadBank', bankItems: [] }))
        } else if (frame.includes('%loadShop%10%215%')) {
          shopLoads += 1
          const price = shopLoads === 1 ? 1200 : 1800
          send(deflateJson({ cmd: 'loadShop', shopinfo: { ShopID: 215, items: [{ ItemID: 1770, ShopItemID: 901, sName: 'Undead Warrior', iCost: price, bCoins: 1 }] } }))
        }
      },
    })
    assert.ok(!sfs.txLog.some((x) => x.includes('%buyItem%')))
    assert.match(ingest.latest.terminal.error || '', /Harga .* berubah/)
  }

  // Scenario G: Player EXP + Active Class Rank/CP progression via loadInventoryBig, json addGoldExp, updateClass, levelUp
  {
    const rank1 = normalizeClassProgress('Mage', 450, { equipped: true })
    assert.equal(rank1.rank, 1)
    assert.equal(rank1.current_cp, 450)
    assert.equal(rank1.required_cp, 900)
    assert.equal(rank1.percent, 50)
    const rank4 = normalizeClassProgress('Ninja', 15250, { equipped: true, gained: 250 })
    assert.equal(rank4.rank, 4)
    assert.equal(rank4.current_cp, 5250)
    assert.equal(rank4.required_cp, 12500)
    assert.equal(rank4.gained, 250)
    const rank10 = normalizeClassProgress('Legion Revenant', 302500, { equipped: true })
    assert.equal(rank10.rank, 10)
    assert.equal(rank10.maxed, true)
    assert.equal(rank10.percent, 100)

    const { ingest } = await runSession({
      commands: [{ type: 'delay', ms: 60 }, { type: 'delay', ms: 60 }],
      sfsHandler({ frame, send }) {
        if (frame.includes('%firstJoin%')) {
          send(deflateJson({ cmd: 'moveToArea', areaId: 10, areaName: 'battleon-1', mondef: [], monmap: [], monBranch: [] }))
          send(deflateJson({
            cmd: 'initUserData',
            data: { strUsername: 'MockLR', intLevel: 50, intExp: 9000, intExpToLevel: 10000 },
          }))
        } else if (frame.includes('%retrieveInventory%')) {
          send(deflateJson({
            cmd: 'loadInventoryBig',
            iGold: 1000,
            iCoins: 0,
            iLvl: 50,
            items: [
              { CharItemID: '1', ItemID: '10', sName: 'Mage', sType: 'Class', sES: 'ar', bEquip: 1, iLvl: 50, iQty: 850 },
              { CharItemID: '2', ItemID: '20', sName: 'Legion Revenant', sType: 'Class', sES: 'ar', bEquip: 0, iLvl: 50, iQty: 302500 },
            ],
            factions: [],
          }))
          // Gain 100 CP (850 -> 950 Rank 2!) and 500 EXP via AQW JSON addGoldExp
          send(deflateJson({ cmd: 'addGoldExp', intGold: 120, intExp: 500, iCP: 100 }))
          // Level up event
          send(deflateJson({ cmd: 'levelUp', intLevel: 51, xp: 200, intExpToLevel: 12500 }))
        }
      },
    })
    assert.equal(ingest.latest.summary.player_level, 51)
    assert.equal(ingest.latest.summary.player_exp, 200)
    assert.equal(ingest.latest.summary.player_exp_to_level, 12500)
    assert.equal(ingest.latest.summary.exp, 500)
    assert.equal(ingest.latest.summary.active_class?.name, 'Mage')
    assert.equal(ingest.latest.summary.active_class?.rank, 2)
    assert.equal(ingest.latest.summary.active_class?.cp, 950)
    assert.equal(ingest.latest.summary.active_class?.current_cp, 50)
    assert.equal(ingest.latest.summary.active_class?.required_cp, 2700)
    assert.equal(ingest.latest.summary.active_class?.gained, 100)
  }

  // Scenario H: New 9 features verification (Boosts, Gear Mods, Achievement Bitmasks, Rates/ETA, Reactive Combat, New Script Commands)
  {
    const gear = parseGearBoosts([
      { name: 'Polly Roger', equipped: true, meta: 'dmgAll:1.05,gold:30' },
      { name: 'Cape of Awe', equipped: true, meta: 'exp:25,gold:25,rep:25,cp:25' },
    ])
    assert.equal(gear.exp, 25)
    assert.equal(gear.gold, 30)
    assert.equal(gear.dmgAll, 5)

    const boostMatch = findBoostItem([
      { item_id: '27552', name: 'XP Boost! (1 hr)' },
      { item_id: '27554', name: 'Gold Boost! (1 hr)' },
    ], 'xp')
    assert.equal(boostMatch?.item_id, '27552')

    const bitSet = checkAchievementBit({ id0: 1 << 5 }, 'id0', 5)
    const bitUnset = checkAchievementBit({ id0: 1 << 5 }, 'id0', 4)
    const bitMissing = checkAchievementBit({}, 'id0', 5)
    assert.equal(bitSet, true)
    assert.equal(bitUnset, false)
    assert.equal(bitMissing, null)

    const rates = computeFarmingRates({
      duration_seconds: 1800,
      gold: 50000,
      exp: 10000,
      kills: 100,
      quests_completed: 20,
      player_level: 50,
      player_exp: 10000,
      player_exp_to_level: 30000,
      active_class: { gained: 5000, cp: 5000, remaining_cp: 5000, maxed: false },
    })
    assert.equal(rates.gold_per_hour, 100000)
    assert.equal(rates.exp_per_hour, 20000)
    assert.equal(rates.cp_per_hour, 10000)
    assert.equal(rates.eta_level_sec, 3600)

    const profile = getClassProfile('ArchPaladin')
    const holdDecision = pickNextSkill(profile, 'boss', new Map(), Date.now(), {
      pauseOnReflect: true,
      targetAuras: new Map([['counter attack', { name: 'Counter Attack', expiresAt: Date.now() + 5000 }]]),
      selfAuras: new Map(),
    })
    assert.ok(holdDecision && typeof holdDecision === 'object')
    assert.ok(holdDecision.holdReason)

    const healDecision = pickNextSkill(profile, 'boss', new Map(), Date.now(), {
      reactiveCombat: true,
      healHpPercent: 60,
      playerHp: 300,
      playerMaxHp: 1000,
      targetAuras: new Map(),
      selfAuras: new Map(),
    })
    assert.equal(healDecision, 'a2')

    const parsedExtended = parseGbot(JSON.stringify([
      { type: 'use_boost', boost_type: 'xp' },
      { type: 'use_potion', item: 'Potent Honor Potion' },
      { type: 'sell_item', item: 'Junk Blade', qty: 1, allow_ac: false },
      { type: 'if_quest', slot: -1, field: 'id0', index: 2, match: 'completed', goto: 'done' },
      { type: 'label', name: 'done' },
    ]))
    assert.equal(parsedExtended.commands.length, 5)
    assert.throws(() => parseGbot(JSON.stringify({ Commands: { $values: [{ $type: 'Grimoire.Botting.Commands.Misc.CmdPacket, Grimoire' }] } })))

    const auditBad = analyzeGbotReport(JSON.stringify([
      { $type: 'Grimoire.Botting.Commands.Misc.CmdPacket, Grimoire' },
      { type: 'goto', target: 'MISSING_LABEL' },
    ]))
    assert.equal(auditBad.ok, false)
    assert.ok(auditBad.unsupported.length >= 1)
    assert.ok(auditBad.broken_jumps.length >= 1)

    const targetRates = computeFarmingRates({
      duration_seconds: 1800,
      exp: 50000,
      player_level: 50,
      player_exp: 0,
      player_exp_to_level: 100000,
    }, 52)
    assert.ok(targetRates.eta_target_level_sec > targetRates.eta_level_sec)

    const lr = STARTER_SCRIPTS.find((s) => s.name.includes('Legion Revenant'))
    assert.ok(lr && !lr.raw_content.includes('bludrutbrawl-999999'))
    const lrCmds = parseGbot(lr.raw_content).commands
    const readiness = buildPreStartReadiness(lrCmds, lr.name, { playerLevel: 50, reputation: [{ name: 'Evil', rank: 4 }], inventory: [], bank: [] })
    assert.ok(readiness.some((r) => r.category === 'Level' && r.status === 'missing'))
    assert.ok(readiness.some((r) => r.category === 'Reputation' && r.status === 'missing'))
  }
}

await runUnitAndSpecTests()
await runMockSfsScenarios()
console.log('LEGION_REVENANT_TEST_PASSED: quest values + unknown halt + turn-in confirm + reconnect + AC approval/cancel/price-change + EXP telemetry + Fealty 2 400x Cohort + strict parser OK')
