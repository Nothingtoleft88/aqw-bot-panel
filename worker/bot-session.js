import { aqwHttpLogin } from './aqw-api.js'
import { SmartFoxClient } from './sfs-client.js'

function nowTime() {
  const d = new Date()
  const p = (n) => String(n).padStart(2, '0')
  return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function mapServerItemType(raw) {
  const s = String(raw || '').toLowerCase()
  const lookup = {
    class: 'Class',
    armor: 'Armor',
    helm: 'Helm',
    cape: 'Cape',
    sword: 'Sword',
    axe: 'Axe',
    dagger: 'Dagger',
    mace: 'Mace',
    polearm: 'Polearm',
    staff: 'Staff',
    pet: 'Pet',
    'quest item': 'Quest Item',
    resource: 'Resource',
  }
  return lookup[s] || 'Item'
}

function normalizeServerItem(raw, idx) {
  return {
    char_item_id: String(raw.CharItemID ?? raw.char_item_id ?? `ci-${idx}`),
    item_id: String(raw.ItemID ?? raw.item_id ?? idx),
    name: String(raw.sName ?? raw.name ?? 'Unknown Item'),
    type: mapServerItemType(raw.sType ?? raw.type),
    slot: String(raw.sES ?? raw.slot ?? ''),
    ac: Boolean(Number(raw.bCoins ?? raw.ac ?? 0)),
    equipped: Boolean(Number(raw.bEquip ?? raw.equipped ?? 0)),
    member: Boolean(Number(raw.bUpg ?? raw.member ?? 0)),
    level: Number(raw.iLvl ?? raw.level ?? 1),
    quantity: Number(raw.iQty ?? raw.quantity ?? 1),
    max_stack: Number(raw.iStk ?? raw.max_stack ?? 1),
    rarity: Number(raw.iRty ?? raw.rarity ?? 10),
  }
}

function normalizeFaction(raw) {
  const rankTable = [0, 900, 3600, 10000, 22500, 44100, 78400, 129600, 202500, 302500]
  const xp = Number(raw.iRep ?? raw.xp ?? 0)
  let rank = 1
  for (let i = 1; i < rankTable.length; i++) {
    if (xp >= rankTable[i]) rank = i + 1
  }
  const baseXp = rankTable[rank - 1] || 0
  const nextXp = rank >= 10 ? 302500 : rankTable[rank]
  return {
    name: String(raw.sName ?? raw.name ?? 'Unknown'),
    rank,
    xp,
    next_xp: nextXp,
    current_xp: rank >= 10 ? nextXp : Math.max(0, xp - baseXp),
    required_xp: rank >= 10 ? nextXp : Math.max(1, nextXp - baseXp),
    maxed: rank >= 10,
  }
}

function normalizeMapName(raw) {
  const s = String(raw || 'battleon-99999').trim().toLowerCase()
  const [base, room] = s.split('-')
  if (!room) return base || 'battleon'
  // AQW server rejects scientific notation like "1e99" — must be plain digits!
  if (/^\d+$/.test(room)) return `${base}-${room}`
  return `${base}-99999`
}

export class BotSession {
  constructor(job, config) {
    this.botId = Number(job.bot_id)
    this.runId = Number(job.run_id)
    this.username = String(job.username || '')
    this.password = String(job.password || '')
    this.preferredServer = job.server || { name: 'Artix', host: 'sock7.aq.com', port: 5588 }
    this.commands = Array.isArray(job.commands) ? job.commands : []
    this.scriptName = String(job.script_name || 'Untitled')
    this.loopScript = job.loop_script !== false
    this.autoReconnect = job.auto_reconnect !== false
    this.allowSell = Boolean(job.allow_sell)
    this.selectedClass = String(job.selected_class || '')
    this.stopItem = String(job.stop_item || '').trim()
    this.stopQty = Math.max(1, Number(job.stop_qty || 1))

    this.panelUrl = String(config.panelUrl).replace(/\/$/, '')
    this.ingestToken = String(config.workerToken || '')
    this.loginUrl = config.aqwLoginUrl || process.env.AQW_LOGIN_URL
    this.stepDelayMs = Number(job.step_delay_ms || config.stepDelayMs || 900)

    this.stopping = false
    this.client = null
    this.flushTimer = null
    this.logBuffer = []
    this.startedAt = Date.now()
    this.roomId = 1
    this.actionId = 0
    this.userId = ''
    this.inventoryLoaded = false
    this.joinedFirstRoom = false
    this.roomMonsters = []
    this.dropMap = new Map()
    this.moveWaiters = []
    this.invWaiters = []
    this.sleepTimers = new Set()
    this.lastTferAt = 0
    this.gold = null
    this.acs = null
    this.inventory = null
    this.reputation = null
    this.dirtyInventory = false
    this.labelIndex = new Map()
    this.commands.forEach((cmd, idx) => {
      if (cmd.type === 'label' && cmd.name) this.labelIndex.set(String(cmd.name), idx)
    })

    this.summary = {
      id: `run-${this.runId}`,
      state: 'running',
      stage: 'Menghubungkan ke server login AQW...',
      step: 1,
      steps: Math.max(1, this.commands.length),
      loop: this.loopScript,
      gold: 0,
      exp: 0,
      kills: 0,
      deaths: 0,
      quests_completed: 0,
      duration_seconds: 0,
      reconnects: 0,
      script_restarts: 0,
      stuck_restarts: 0,
      classes: [],
      items: [],
      reputation: [],
    }
  }

  log(text) {
    this.logBuffer.push({ text: String(text), time: nowTime() })
    if (this.logBuffer.length > 250) {
      this.logBuffer = this.logBuffer.slice(-250)
    }
  }

  _abortableSleep(ms) {
    if (this.stopping) return Promise.resolve()
    return new Promise((resolve) => {
      const done = () => {
        this.sleepTimers.delete(cancel)
        resolve()
      }
      const timer = setTimeout(done, ms)
      const cancel = () => {
        clearTimeout(timer)
        done()
      }
      this.sleepTimers.add(cancel)
    })
  }

  _wakeAllWaiters() {
    for (const fn of this.moveWaiters.splice(0)) fn()
    for (const fn of this.invWaiters.splice(0)) fn()
    for (const cancel of Array.from(this.sleepTimers)) cancel()
    this.sleepTimers.clear()
  }

  async flush(extra = {}) {
    if (this.stopping && !extra.force) return
    this.summary.duration_seconds = Math.max(0, Math.floor((Date.now() - this.startedAt) / 1000))
    const logs = this.logBuffer.splice(0, this.logBuffer.length)
    const body = {
      run_id: this.runId,
      summary: this.summary,
      logs,
      ...extra,
    }
    delete body.force
    if (this.dirtyInventory) {
      if (this.gold !== null) body.gold = this.gold
      if (this.acs !== null) body.acs = this.acs
      if (Array.isArray(this.inventory)) body.inventory = this.inventory
      if (Array.isArray(this.reputation)) body.reputation = this.reputation
      this.dirtyInventory = false
    }

    try {
      await fetch(`${this.panelUrl}/api/bots/${this.botId}/ingest`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(this.ingestToken ? { Authorization: `Bearer ${this.ingestToken}` } : {}),
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(5000),
      })
    } catch (err) {
      console.error(`[worker] ingest failed for bot ${this.botId}:`, err.message)
    }
  }

  start() {
    this.flushTimer = setInterval(() => {
      if (this.stopping) return
      if (this.logBuffer.length > 0 || this.dirtyInventory) {
        this.flush()
      }
    }, 1500)
    this.flushTimer.unref?.()

    this._runLoop().catch(async (err) => {
      if (this.stopping) return
      this.summary.state = 'error'
      this.summary.stage = err.message
      this.log(`[error] ${err.message}`)
      await this.flush({ state: 'stopped', error: err.message, stop_reason: err.message, force: true })
      this._cleanupTimers()
    })
  }

  async stop(reason = 'Dihentikan oleh operator') {
    if (this.stopping) return
    this.stopping = true
    this.summary.state = 'stopped'
    this.log(`[worker] stop requested: ${reason}`)
    this._wakeAllWaiters()
    if (this.client) {
      this.client.destroy()
      this.client = null
    }
    this._cleanupTimers()
    await this.flush({ state: 'stopped', stop_reason: reason, force: true })
  }

  refreshInventory() {
    if (!this.client || !this.client.loggedIn) return false
    this.client.sendXt('retrieveInventory', this.roomId, this.userId)
    this.log('[inv] meminta refresh inventory & reputation...')
    return true
  }

  _cleanupTimers() {
    if (this.flushTimer) {
      clearInterval(this.flushTimer)
      this.flushTimer = null
    }
  }

  async _runLoop() {
    let attempt = 0
    while (!this.stopping) {
      try {
        await this._connectAndExecute()
        if (this.stopping || !this.loopScript) break
      } catch (err) {
        if (this.stopping) break
        this.log(`[net] terputus: ${err.message}`)
        if (!this.autoReconnect) {
          throw err
        }
        attempt += 1
        this.summary.reconnects = attempt
        const waitMs = Math.min(30000, 2000 * attempt)
        this.summary.stage = `Reconnect dalam ${Math.round(waitMs / 1000)}s...`
        await this.flush()
        await sleep(waitMs)
      }
    }

    if (!this.stopping) {
      this.summary.state = 'stopped'
      await this.flush({ state: 'stopped', stop_reason: 'Script selesai (mode non-loop)', force: true })
      this._cleanupTimers()
    }
  }

  async _connectAndExecute() {
    this.log(`[auth] login HTTP ke API AQW untuk ${this.username}...`)
    const auth = await aqwHttpLogin({
      username: this.username,
      password: this.password,
      loginUrl: this.loginUrl,
    })
    this.userId = auth.userId
    this.username = auth.username

    const chosen =
      auth.servers.find((s) => s.name.toLowerCase() === String(this.preferredServer.name || '').toLowerCase()) ||
      auth.servers.find((s) => s.online) ||
      {
        name: this.preferredServer.name || 'Artix',
        ip: this.preferredServer.host || this.preferredServer.ip || 'sock7.aq.com',
        port: Number(this.preferredServer.port || 5588),
      }

    this.log(`[net] connecting ${chosen.name} (${chosen.ip}:${chosen.port})...`)
    const client = new SmartFoxClient({ host: chosen.ip, port: chosen.port })
    this.client = client

    const loginDone = new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error('Timeout menunggu loginResponse')), 15000)

      let loginSent = false
      client.on('tx', (pkt) => this.log(`[tx] ${pkt}`))
      client.on('apiOK', () => {
        if (!loginSent) {
          loginSent = true
          this.log('[net] apiOK diterima, mengirim login SmartFox...')
          client.sendLogin(auth.username, auth.token)
        }
      })
      client.on('rndK', () => {
        if (!loginSent) {
          loginSent = true
          this.log('[net] rndK diterima, mengirim login SmartFox...')
          client.sendLogin(auth.username, auth.token)
        }
      })
      client.on('apiKO', () => {
        clearTimeout(timeout)
        reject(new Error('Server menolak versi client (apiKO). Perbarui SFS_VERSION di .env.'))
      })
      client.on('joinOK', ({ roomId }) => {
        this.roomId = roomId
        this.log(`[room] joinOK roomId=${roomId}`)
      })
      client.on('xt', (pkt) => this._handleXt(pkt, () => {
        clearTimeout(timeout)
        resolve()
      }, (msg) => {
        clearTimeout(timeout)
        reject(new Error(msg))
      }))
      client.on('json', (json) => this._handleJson(json))
      client.on('error', (err) => this.log(`[socket-err] ${err.message}`))
      client.on('close', ({ closedByCaller }) => {
        if (!closedByCaller) {
          clearTimeout(timeout)
          reject(new Error('Socket ditutup oleh server.'))
        }
      })
    })

    await client.connect()
    await loginDone

    client.loggedIn = true
    this.log(`[auth] loginResponse sukses (userId=${this.userId})`)

    // Standard AQW post-login initialization packets
    const initDone = new Promise((resolve) => {
      const doneTimer = setTimeout(resolve, 7000)
      const check = () => {
        if (this.joinedFirstRoom && this.inventoryLoaded) {
          clearTimeout(doneTimer)
          resolve()
        }
      }
      this.moveWaiters.push(check)
      this.invWaiters.push(check)
    })

    client.sendXt('firstJoin', 1)
    await sleep(600)
    client.sendXt('retrieveInventory', this.roomId, this.userId)
    client.sendXt('getQuests', this.roomId)
    await initDone

    // Equip requested class once real inventory is loaded
    if (this.selectedClass && Array.isArray(this.inventory)) {
      const clsItem = this.inventory.find(
        (i) =>
          (i.type === 'Class' || i.slot.toLowerCase() === 'ar') &&
          i.name.toLowerCase() === this.selectedClass.toLowerCase(),
      )
      if (clsItem && !clsItem.equipped) {
        client.sendXt('equipItem', this.roomId, clsItem.item_id)
        this.log(`[class] equip ${clsItem.name} (id=${clsItem.item_id})`)
        await sleep(500)
      } else if (clsItem?.equipped) {
        this.log(`[class] ${clsItem.name} sudah dipakai`)
      }
    }

    await this._executeCommands(client)
  }

  _handleXt(pkt, onLoginOk, onLoginFail) {
    if (pkt.cmd === 'loginResponse') {
      const ok = pkt.args[0] === 'true' || pkt.args[0] === '1'
      if (ok) {
        if (pkt.args[1] && pkt.args[1] !== '-1') this.userId = pkt.args[1]
        onLoginOk()
      } else {
        const reason = pkt.args.slice(2).filter(Boolean).join(' ') || pkt.args.slice(1).filter(Boolean).join(' ')
        onLoginFail(reason || 'loginResponse ditolak server')
      }
      return
    }

    if (pkt.cmd === 'server') {
      this.log(`[srv] ${pkt.args.join(' ')}`)
      return
    }

    if (pkt.cmd === 'ccqr') {
      this.summary.quests_completed += 1
      this.log(`[quest] quest selesai (#${pkt.args[1] || '?'})`)
      return
    }

    if (pkt.cmd === 'dropItem') {
      const rawDrop = pkt.args[0] || ''
      this.log(`[drop] item drop: ${rawDrop}`)
      if (rawDrop) {
        if (/^\d+$/.test(rawDrop)) {
          this.dropMap.set(rawDrop, rawDrop)
        }
        let entry = this.summary.items.find((i) => i.name.toLowerCase() === rawDrop.toLowerCase())
        if (!entry) {
          entry = { item_id: rawDrop, name: rawDrop, quantity: 0 }
          this.summary.items.push(entry)
        }
        entry.quantity += 1
        if (this.stopItem && rawDrop.toLowerCase() === this.stopItem.toLowerCase() && entry.quantity >= this.stopQty) {
          this.log(`[stop-cond] target tercapai: ${rawDrop} (${entry.quantity}/${this.stopQty})`)
          this.stop(`Target item tercapai: ${rawDrop} (${entry.quantity}x)`)
        }
      }
      return
    }

    if (pkt.cmd === 'warning') {
      this.log(`[warn] ${pkt.args.join(' ')}`)
      return
    }

    if (pkt.cmd === 'addGoldExp') {
      const goldGain = Number(pkt.args[0] || 0)
      const expGain = Number(pkt.args[1] || 0)
      if (goldGain > 0) this.summary.gold += goldGain
      if (expGain > 0) this.summary.exp += expGain
      if (goldGain > 0 || expGain > 0) {
        this.log(`[reward] +${goldGain} gold, +${expGain} exp`)
      }
      return
    }

    // Ignore noisy other-player movement & exit packets to keep log readable
    if (pkt.cmd === 'uotls' || pkt.cmd === 'exitArea') return

    this.log(`[rx] ${pkt.raw}`)
  }

  _handleJson(json) {
    const obj = json?.b?.o || json
    const cmd = obj?.cmd

    if (cmd === 'loadInventoryBig' || Array.isArray(obj?.items)) {
      const rawItems = Array.isArray(obj.items) ? obj.items : []
      this.inventory = rawItems.map(normalizeServerItem)
      if (obj.iGold !== undefined) this.gold = Number(obj.iGold)
      if (obj.iCoins !== undefined) this.acs = Number(obj.iCoins)
      if (Array.isArray(obj.factions)) {
        this.reputation = obj.factions.map(normalizeFaction)
      }
      this.summary.classes = this.inventory
        .filter((i) => i.type === 'Class' || i.slot.toLowerCase() === 'ar')
        .map((i) => ({ name: i.name, equipped: i.equipped }))
      this.inventoryLoaded = true
      this.dirtyInventory = true
      this.log(`[inv] loaded ${this.inventory.length} items${this.reputation ? `, ${this.reputation.length} factions` : ''}`)
      const waiters = this.invWaiters.splice(0)
      waiters.forEach((fn) => fn())
      return
    }

    if (cmd === 'moveToArea') {
      if (obj?.areaId) this.roomId = Number(obj.areaId)
      this.joinedFirstRoom = true
      // Cache monsters in room for real targeting (MonMapID + monster name from mondef/monBranch)
      const defs = new Map()
      if (Array.isArray(obj?.mondef)) {
        for (const md of obj.mondef) {
          defs.set(String(md.MonID), String(md.strMonName || '').toLowerCase())
        }
      }
      if (Array.isArray(obj?.monmap) && Array.isArray(obj?.monBranch)) {
        const branchById = new Map()
        for (const b of obj.monBranch) {
          branchById.set(String(b.MonMapID), b)
        }
        this.roomMonsters = obj.monmap.map((m) => {
          const b = branchById.get(String(m.MonMapID)) || {}
          return {
            monMapId: String(m.MonMapID),
            name: defs.get(String(m.MonID)) || '',
            frame: String(m.strFrame || ''),
            hp: Number(b.intHP ?? 1),
            state: Number(b.intState ?? 1),
          }
        })
      } else {
        this.roomMonsters = []
      }
      this.log(`[map] masuk area ${obj.areaName || ''} (roomId=${this.roomId}, mobs=${this.roomMonsters.length})`)
      const waiters = this.moveWaiters.splice(0)
      waiters.forEach((fn) => fn())
      return
    }

    if (cmd === 'dropItem' && obj?.items && typeof obj.items === 'object') {
      for (const [itemId, itemObj] of Object.entries(obj.items)) {
        const name = String(itemObj?.sName || '')
        if (name) this.dropMap.set(name.toLowerCase(), String(itemId))
        this.log(`[drop] ${name || itemId} (id=${itemId})`)
      }
      return
    }

    if (cmd === 'ct') {
      // Update live monster HP/alive state from combat tick
      if (obj?.m && typeof obj.m === 'object') {
        for (const [mid, mState] of Object.entries(obj.m)) {
          const target = this.roomMonsters.find((m) => m.monMapId === String(mid))
          if (target) {
            if (mState.intHP !== undefined) target.hp = Number(mState.intHP)
            if (mState.intState !== undefined) {
              if (target.state !== 0 && Number(mState.intState) === 0) {
                this.summary.kills += 1
              }
              target.state = Number(mState.intState)
            }
          }
        }
      }
      if (obj?.kills) this.summary.kills += Number(obj.kills || 0)
      if (obj?.died) this.summary.deaths += 1
      return
    }

    // Ignore noisy other-player appearance broadcasts
    if (cmd === 'uotls' || cmd === 'equipItem' || cmd === 'updateClass' || cmd === 'wearItem' || cmd === 'sars') return

    if (obj?.cmd) {
      this.log(`[json] cmd=${obj.cmd}`)
    }
  }

  _waitForMove(timeoutMs = 6000) {
    return new Promise((resolve) => {
      const t = setTimeout(resolve, timeoutMs)
      this.moveWaiters.push(() => {
        clearTimeout(t)
        resolve()
      })
    })
  }

  _pickMonsterId(targetName = '*') {
    const alive = this.roomMonsters.filter((m) => m.state !== 0 && m.hp > 0)
    if (targetName && targetName !== '*') {
      const t = targetName.toLowerCase()
      const exact = alive.find((m) => m.name.includes(t))
      if (exact) return exact.monMapId
      const anyMatch = this.roomMonsters.find((m) => m.name.includes(t))
      if (anyMatch) return anyMatch.monMapId
    }
    return alive[0]?.monMapId || this.roomMonsters[0]?.monMapId || '1'
  }

  async _executeCommands(client) {
    const cmds = this.commands.length > 0 ? this.commands : [{ type: 'delay', ms: 2000, label: 'Idle' }]
    let idx = 0

    while (!this.stopping && client.connected) {
      const cmd = cmds[idx]
      this.summary.step = idx + 1
      this.summary.steps = cmds.length
      this.summary.stage = cmd.label || cmd.type

      if (cmd.type === 'join') {
        const cleanMap = normalizeMapName(cmd.map || 'battleon-99999')
        const sinceTfer = Date.now() - this.lastTferAt
        if (sinceTfer < 2200) {
          await this._abortableSleep(2200 - sinceTfer)
        }
        if (this.stopping || !client.connected) break
        this.lastTferAt = Date.now()
        client.sendXt('cmd', this.roomId, 'tfer', this.username, cleanMap)
        await this._waitForMove(6000)
        await this._abortableSleep(350)
      } else if (cmd.type === 'move') {
        client.sendXt('moveToCell', this.roomId, cmd.cell || 'Enter', cmd.pad || 'Spawn')
        await this._abortableSleep(300)
      } else if (cmd.type === 'quest_accept') {
        client.sendXt('acceptQuest', this.roomId, cmd.quest_id || '0')
        await this._abortableSleep(350)
      } else if (cmd.type === 'quest_complete') {
        client.sendXt('tryQuestComplete', this.roomId, cmd.quest_id || '0', -1, 'false')
        await this._abortableSleep(450)
      } else if (cmd.type === 'skill' || cmd.type === 'kill' || cmd.type === 'kill_for') {
        this.actionId += 1
        const skillIdx = Number(cmd.index || 1)
        const monId = this._pickMonsterId(cmd.target)
        client.sendXt('gar', this.roomId, this.actionId, `a${skillIdx}>m:${monId}`, 'wvz')
        await this._abortableSleep(this.stepDelayMs)
      } else if (cmd.type === 'get_drop') {
        const key = String(cmd.item_id || cmd.item || '').toLowerCase()
        const resolvedId = /^\d+$/.test(key) ? key : (this.dropMap.get(key) || '')
        if (resolvedId) {
          client.sendXt('getDrop', this.roomId, resolvedId)
        } else {
          this.log(`[drop] skip "${cmd.item}" (belum ada ID drop dari server)`)
        }
        await this._abortableSleep(250)
      } else if (cmd.type === 'delay') {
        await this._abortableSleep(Math.min(10000, Number(cmd.ms || 500)))
      } else if (cmd.type === 'goto' && cmd.target && this.labelIndex.has(String(cmd.target))) {
        idx = this.labelIndex.get(String(cmd.target))
        this.summary.script_restarts += 1
        continue
      }

      if (this.stopping) break
      idx += 1
      if (idx >= cmds.length) {
        if (!this.loopScript) break
        idx = 0
        this.summary.script_restarts += 1
      }
    }
  }
}
