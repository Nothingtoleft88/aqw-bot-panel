import { randomUUID } from 'node:crypto'
import { aqwHttpLogin } from './aqw-api.js'
import { SmartFoxClient } from './sfs-client.js'
import {
  ENHANCE_SHOPS,
  getClassProfile,
  pickNextSkill,
  resolveCombatMode,
} from './class-profiles.js'
import {
  GOLD_CAP,
  buildRequirements,
  decideDropAction,
  evaluateCondition,
  extractScriptItemNames,
  getScopedItemQty,
  parseDropList,
  getItemQtyFromList,
  isBagNearFull,
  isNearGoldCap,
  normalizeClassProgress,
  pickActiveClass,
  CLASS_RANK_THRESHOLDS,
  CLASS_MAX_CP,
  updateQuestSlotValue,
} from './condition-engine.js'

function nowTime() {
  const d = new Date()
  const p = (n) => String(n).padStart(2, '0')
  return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`
}

function mapServerItemType(raw) {
  const s = String(raw || '').toLowerCase()
  const lookup = {
    class: 'Class', armor: 'Armor', helm: 'Helm', cape: 'Cape',
    sword: 'Sword', axe: 'Axe', dagger: 'Dagger', mace: 'Mace',
    polearm: 'Polearm', staff: 'Staff', pet: 'Pet',
    'quest item': 'Quest Item', resource: 'Resource',
  }
  return lookup[s] || (raw ? String(raw) : 'Item')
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
  if (/^\d+$/.test(room)) return `${base}-${room}`
  return `${base}-99999`
}

function normalizeName(name) {
  return String(name ?? '').trim().toLowerCase()
}

function mapBase(name) {
  return String(name || '').trim().toLowerCase().split('-')[0]
}

class ScriptControlError extends Error {}

export class BotSession {
  constructor(job, config) {
    this.botId = Number(job.bot_id)
    this.runId = Number(job.run_id)
    this.username = String(job.username || '')
    this.password = String(job.password || '')
    this.preferredServer = job.server || { name: 'Artix', host: 'sock7.aq.com', port: 5588 }
    this.commands = Array.isArray(job.commands) ? job.commands : []
    this.scriptName = String(job.script_name || 'Untitled')
    this.scriptCategory = String(job.script_category || '')
    this.isRepScript =
      this.scriptCategory === 'Reputation' ||
      this.scriptName.toLowerCase().startsWith('rep ') ||
      this.scriptName.toLowerCase().includes('rep —')
    this.isClassScript =
      this.scriptCategory === 'Class' ||
      this.scriptName.toLowerCase().startsWith('class ') ||
      this.scriptName.toLowerCase().includes('class —')
    const repMatch = this.scriptName.match(/^Rep\s+—\s+(.+)$/i)
    this.targetFaction = repMatch ? repMatch[1].trim() : ''
    const classMatch = this.scriptName.match(/^Class\s+—\s+([^(]+)/i)
    this.targetClassUnlock = classMatch ? classMatch[1].trim() : ''
    // Reputation & Class scripts keep running until Rank 10 / class obtained unless stopped by Operator
    this.loopScript = (this.isRepScript || this.isClassScript) ? true : job.loop_script !== false
    this.autoReconnect = (this.isRepScript || this.isClassScript) ? true : job.auto_reconnect !== false
    this.allowSell = Boolean(job.allow_sell)
    this.selectedClass = String(job.selected_class || '')
    this.combatMode = ['auto', 'farm', 'boss'].includes(job.combat_mode) ? job.combat_mode : 'auto'
    this.autoEnhance = Boolean(job.auto_enhance)
    this.enhanceType = String(job.enhance_type || 'auto')
    this.activeClassName = this.selectedClass
    this.classProfile = getClassProfile(this.selectedClass)
    this.skillLastUsed = new Map()
    this.stopItem = String(job.stop_item || '').trim()
    this.stopQty = Math.max(1, Number(job.stop_qty || 1))
    this.dropMode = job.drop_mode === 'whitelist' ? 'whitelist' : 'all'
    this.dropWhitelist = String(job.drop_whitelist || '')
    this.dropBlacklist = String(job.drop_blacklist || '')
    this.autoBankAc = Boolean(job.auto_bank_ac)
    this.watchdogTimeoutSec = Math.max(30, Number(job.watchdog_timeout_sec || 180))
    this.autoServerHop = job.auto_server_hop !== false
    this.availableServers = Array.isArray(job.available_servers) ? job.available_servers : []
    this.scriptNeededItems = extractScriptItemNames(this.commands)

    this.panelUrl = String(config.panelUrl).replace(/\/$/, '')
    this.ingestToken = String(config.workerToken || '')
    this.loginUrl = config.aqwLoginUrl || process.env.AQW_LOGIN_URL
    this.stepDelayMs = Number(job.step_delay_ms || config.stepDelayMs || 950)

    this.stopping = false
    this.client = null
    this.sessionAbort = new AbortController()
    this.flushTimer = null
    this.watchdogTimer = null
    this.logBuffer = []
    this.eventQueue = []
    this.flushInFlight = null
    this.pendingBatch = null
    this.flushSequence = 0
    this.terminalBatch = null
    this.finalizing = null
    this.ingestSuperseded = false
    this.bankQueue = Promise.resolve()
    this.startedAt = Date.now()
    this.lastProgressAt = Date.now()
    this.logoutWarningCount = 0
    this.triedServerNames = new Set()
    this.activeServerName = String(this.preferredServer.name || 'Artix')
    this.roomId = 1
    this.currentMap = ''
    this.currentCell = 'Enter'
    this.currentPad = 'Spawn'
    this.actionId = 0
    this.skillCursor = 0
    this.userId = ''
    this.inventoryLoaded = false
    this.bankLoaded = false
    this.joinedFirstRoom = false
    this.inCombat = false
    this.playerDead = false
    this.playerHp = 0
    this.playerMaxHp = 0
    this.playerLevel = 1
    this.playerLevelKnown = false
    this.playerExp = null
    this.playerExpToLevel = null
    this.activeClassCp = 0
    this.classGainedCp = new Map()
    this.bagSlots = 60
    this.bankSlots = 100
    this.goldCapWarned = false
    this.bagFullWarned = false
    this.roomMonsters = []
    this.dropMap = new Map()
    this.sessionItems = new Map()
    this.tempInventory = new Map()
    this.questStrings = null
    this.userDataLoaded = false
    this.questMeta = new Map()
    this.pendingPurchase = null
    this.purchaseDecisionResolvers = new Set()
    this.lastCcqrQuest = null
    this.moveWaiters = new Set()
    this.invWaiters = new Set()
    this.bankWaiters = new Set()
    this.shopWaiters = new Set()
    this.buyWaiters = new Set()
    this.userDataWaiters = new Set()
    this.questMetaWaiters = new Set()
    this.turnInWaiters = new Set()
    this.activeTurnInQuestId = null
    this.sleepTimers = new Set()
    this.lastTferAt = 0
    this.gold = null
    this.acs = null
    this.inventory = null
    this.bank = []
    this.reputation = null
    this.dirtyInventory = false
    this.dirtyBank = false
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
      player_level: null,
      player_exp: null,
      player_exp_to_level: null,
      active_class: null,
      gold: 0,
      exp: 0,
      kills: 0,
      deaths: 0,
      quests_completed: 0,
      duration_seconds: 0,
      reconnects: 0,
      script_restarts: 0,
      stuck_restarts: 0,
      server_hops: 0,
      skipped_steps: 0,
      drops_accepted: 0,
      drops_rejected: 0,
      bag_slots: this.bagSlots,
      bank_slots: this.bankSlots,
      bank_count: 0,
      gold_cap: GOLD_CAP,
      active_server: this.activeServerName,
      pending_purchase: null,
      requirements: [],
      classes: [],
      items: [],
      reputation: [],
      target: null,
    }
  }

  _redact(text) {
    let value = String(text)
    for (const secret of [this.password, this.authToken]) {
      if (secret) value = value.replaceAll(secret, '[REDACTED]')
    }
    return value
  }

  log(text) {
    if (this.logBuffer.length === 1000) {
      this.logBuffer.splice(0, 250, { text: '[worker] Buffer log penuh. Sebagian log lama dilewati.', time: nowTime() })
    }
    this.logBuffer.push({ text: this._redact(text).slice(0, 8192), time: nowTime() })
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

  _waitFor(waiters, timeoutMs, matches = Boolean) {
    return new Promise((resolve) => {
      const finish = (value) => {
        if (value !== null && !matches(value)) return
        clearTimeout(timer)
        waiters.delete(finish)
        resolve(value)
      }
      const timer = setTimeout(() => finish(null), timeoutMs)
      waiters.add(finish)
    })
  }

  _notifyWaiters(waiters, value) {
    for (const finish of waiters) finish(value)
  }

  _wakeAllWaiters() {
    for (const waiters of [
      this.moveWaiters,
      this.invWaiters,
      this.bankWaiters,
      this.shopWaiters,
      this.buyWaiters,
      this.userDataWaiters,
      this.questMetaWaiters,
      this.turnInWaiters,
    ]) {
      this._notifyWaiters(waiters, null)
    }
    this.resolvePurchaseDecision({ purchase_id: this.pendingPurchase?.purchase_id, approve: false, reason: 'Koneksi terputus' })
    for (const cancel of this.sleepTimers) cancel()
  }

  _queueEvent(type, title, message, details = {}) {
    if (this.eventQueue.length >= 100) this.eventQueue.shift()
    this.eventQueue.push({ type, title: String(title).slice(0, 200), message: String(message).slice(0, 4096), details })
  }

  _getConditionState() {
    return {
      inventory: this.inventory || [],
      bank: this.bank || [],
      tempInventory: this.tempInventory,
      sessionItems: this.sessionItems,
      reputation: this.reputation || [],
      gold: this.gold ?? this.summary.gold ?? 0,
      acs: this.acs ?? 0,
      playerLevel: Number.isSafeInteger(this.summary.player_level) ? this.summary.player_level : null,
      questStrings: this.questStrings,
      questMeta: this.questMeta,
      currentMap: this.currentMap,
      stopItem: this.stopItem,
      stopQty: this.stopQty,
    }
  }

  resolvePurchaseDecision({ purchase_id, approve, reason = '' } = {}) {
    const pending = this.pendingPurchase
    if (!pending) return { ok: false, error: 'Tidak ada permintaan pembelian AC yang menunggu.' }
    if (purchase_id && String(purchase_id) !== pending.purchase_id) {
      return { ok: false, error: 'ID permintaan pembelian tidak cocok atau sudah kedaluwarsa.' }
    }
    const accepted = Boolean(approve)
    this.pendingPurchase = null
    this.summary.pending_purchase = null
    for (const fn of this.purchaseDecisionResolvers) {
      fn({ purchase_id: pending.purchase_id, approve: accepted, reason })
    }
    this.purchaseDecisionResolvers.clear()
    this._touchProgress()
    return { ok: true, approved: accepted, purchase_id: pending.purchase_id }
  }

  _refreshActiveClass() {
    if (Array.isArray(this.inventory)) {
      this.summary.classes = this.inventory
        .filter((i) => i.type === 'Class' || String(i.slot || '').toLowerCase() === 'ar')
        .map((i) => normalizeClassProgress(i.name, i.quantity || 0, {
          equipped: i.equipped,
          gained: this.classGainedCp.get(normalizeName(i.name)) || 0,
        }))
      const picked = pickActiveClass(this.inventory, this.activeClassName, this.classGainedCp)
      if (picked) {
        this.activeClassName = picked.name
        this.activeClassCp = picked.cp
        this.summary.active_class = picked
        return
      }
    }
    if (this.activeClassName) {
      this.summary.active_class = normalizeClassProgress(this.activeClassName, this.activeClassCp, {
        equipped: true,
        gained: this.classGainedCp.get(normalizeName(this.activeClassName)) || 0,
      })
    }
  }

  _refreshRequirements() {
    this._refreshActiveClass()
    this.summary.requirements = buildRequirements(this.commands, this.scriptName, this._getConditionState())
    this.summary.bag_slots = this.bagSlots
    this.summary.bank_slots = this.bankSlots
    this.summary.bank_count = Array.isArray(this.bank) ? this.bank.length : 0
    this.summary.active_server = this.activeServerName
  }

  _touchProgress() {
    this.lastProgressAt = Date.now()
  }

  _checkResourceWarnings() {
    const goldNow = Number(this.gold ?? 0)
    if (goldNow > 0 && isNearGoldCap(goldNow) && !this.goldCapWarned) {
      this.goldCapWarned = true
      this.log(`[warn] Gold mendekati cap (${goldNow.toLocaleString('id-ID')} / ${GOLD_CAP.toLocaleString('id-ID')})!`)
      this._queueEvent('gold_cap', 'Gold Mendekati Cap', `Gold ${this.username} sudah ${goldNow.toLocaleString('id-ID')} / 100.000.000.`, { Gold: goldNow.toLocaleString('id-ID') })
    }
    const count = Array.isArray(this.inventory) ? this.inventory.length : 0
    if (count > 0 && isBagNearFull(count, this.bagSlots) && !this.bagFullWarned) {
      this.bagFullWarned = true
      this.log(`[warn] Bag hampir penuh (${count}/${this.bagSlots} slot)! Pertimbangkan Auto-Bank AC.`)
      this._queueEvent('bag_full', 'Bag Hampir Penuh', `Slot bag ${this.username} ${count}/${this.bagSlots}. Aktifkan Auto-Bank AC atau bersihkan item.`, { Slots: `${count}/${this.bagSlots}` })
    }
  }

  flush() {
    if (this.ingestSuperseded) return Promise.resolve(false)
    if (this.flushInFlight) return this.flushInFlight
    this.flushInFlight = this._sendBatch().finally(() => {
      this.flushInFlight = null
    })
    return this.flushInFlight
  }

  async _sendBatch() {
    if (!this.pendingBatch) {
      this.summary.duration_seconds = Math.max(0, Math.floor((Date.now() - this.startedAt) / 1000))
      this._refreshRequirements()
      const logs = this.logBuffer.splice(0, 250)
      const events = this.eventQueue.splice(0, 20)
      const terminal = this.logBuffer.length === 0 && this.eventQueue.length === 0 ? this.terminalBatch : null
      const body = {
        run_id: this.runId,
        sequence: ++this.flushSequence,
        batch_id: randomUUID(),
        summary: this.summary,
        logs,
        ...(events.length > 0 ? { events } : {}),
        ...terminal,
      }
      if (this.dirtyInventory || this.dirtyBank) {
        if (this.gold !== null) body.gold = this.gold
        if (this.acs !== null) body.acs = this.acs
        if (this.playerLevelKnown && this.playerLevel > 0) body.player_level = this.playerLevel
        if (this.playerExp !== null) body.player_exp = this.playerExp
        if (this.playerExpToLevel !== null) body.player_exp_to_level = this.playerExpToLevel
        if (Array.isArray(this.inventory)) body.inventory = this.inventory
        if (Array.isArray(this.reputation)) body.reputation = this.reputation
        if (this.dirtyBank && Array.isArray(this.bank)) body.bank = this.bank
        body.temp_inventory = Array.from(this.tempInventory.entries()).map(([name, quantity]) => ({ name, quantity }))
        body.bag_slots = this.bagSlots
        body.bank_slots = this.bankSlots
        this.dirtyInventory = false
        this.dirtyBank = false
      }
      this.pendingBatch = { json: JSON.stringify(body), terminal }
    }

    try {
      const res = await fetch(`${this.panelUrl}/api/bots/${this.botId}/ingest`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(this.ingestToken ? { Authorization: `Bearer ${this.ingestToken}` } : {}),
        },
        body: this.pendingBatch.json,
        signal: AbortSignal.timeout(5000),
      })
      if (res.status === 409 || res.status === 404) {
        const details = await res.json().catch(() => ({}))
        if (res.status === 404 || details.code === 'stale_run') {
          this.ingestSuperseded = true
          this.pendingBatch = null
          void this.stop('Run sudah diganti panel')
          return false
        }
      }
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      if (this.pendingBatch.terminal) this.terminalBatch = null
      this.pendingBatch = null
      return true
    } catch (err) {
      console.error(`[worker] ingest failed for bot ${this.botId}:`, err.message)
      return false
    }
  }

  start() {
    this._refreshRequirements()
    this.flushTimer = setInterval(() => {
      if (this.stopping) return
      if (this.pendingBatch || this.logBuffer.length > 0 || this.dirtyInventory || this.dirtyBank || this.eventQueue.length > 0) {
        this.flush()
      }
    }, 1000)
    this.flushTimer.unref?.()

    this.watchdogTimer = setInterval(() => {
      if (this.stopping || !this.client || !this.client.loggedIn) return
      if (this.pendingPurchase) {
        this._touchProgress()
        return
      }
      const idleMs = Date.now() - this.lastProgressAt
      if (idleMs >= this.watchdogTimeoutSec * 1000 || this.logoutWarningCount >= 3) {
        const why =
          this.logoutWarningCount >= 3
            ? `logoutWarning berulang (${this.logoutWarningCount}x)`
            : `stuck ${Math.round(idleMs / 1000)}s tanpa progres`
        this.logoutWarningCount = 0
        this.lastProgressAt = Date.now()
        this.summary.stuck_restarts += 1
        if (this.autoServerHop) {
          this.triedServerNames.add(this.activeServerName.toLowerCase())
          this.summary.server_hops += 1
          this.log(`[watchdog] ${why} — reconnect & hop server...`)
          this._queueEvent('watchdog_hop', 'Watchdog Auto Server-Hop', `Bot ${this.username}: ${why}. Pindah server dari ${this.activeServerName}.`, { Server: this.activeServerName, Reason: why })
        } else {
          this.log(`[watchdog] ${why} — memaksa reconnect...`)
        }
        this.flush()
        this.client.destroy()
        this._wakeAllWaiters()
      }
    }, 10_000)
    this.watchdogTimer.unref?.()

    this.runTask = this._runLoop().catch((err) => {
      if (this.stopping) return
      this.summary.stage = this._redact(err.message)
      this.log(`[error] ${err.message}`)
      return this._finish(err.message, err.message)
    })
    return this.runTask
  }

  stop(reason = 'Dihentikan oleh operator') {
    if (!this.stopping) this.log(`[worker] stop requested: ${reason}`)
    return this._finish(reason)
  }

  _finish(reason, error) {
    if (this.finalizing) return this.finalizing
    this.stopping = true
    this.summary.state = error ? 'error' : 'stopped'
    this.sessionAbort.abort()
    this._wakeAllWaiters()
    this.client?.destroy()
    this._cleanupTimers()
    this.tempInventory.clear()
    this.dirtyInventory = true
    this.terminalBatch = {
      state: 'stopped',
      stop_reason: this._redact(reason).slice(0, 4096),
      ...(error ? { error: this._redact(error).slice(0, 4096) } : {}),
    }
    this.finalizing = this._flushTerminal()
    return this.finalizing
  }

  async _flushTerminal() {
    const deadline = Date.now() + 60_000
    while (this.terminalBatch && !this.ingestSuperseded && Date.now() < deadline) {
      const sent = await this.flush()
      if (!sent && !this.ingestSuperseded) await new Promise((resolve) => setTimeout(resolve, 1000))
    }
  }

  refreshInventory() {
    if (!this.client || !this.client.loggedIn) return false
    this.client.sendXt('retrieveInventory', this.roomId, this.userId)
    this.log('[inv] meminta refresh inventory & reputation...')
    return true
  }

  _queueBankAction(task) {
    const result = this.bankQueue.then(task)
    this.bankQueue = result.catch(() => {})
    return result
  }

  async _bankSnapshot(client) {
    if (this.stopping || !client?.loggedIn || client !== this.client) return false
    const snapshot = this._waitFor(this.bankWaiters, 4000)
    client.sendXt('loadBank', this.roomId, 'All')
    this.log('[bank] meminta daftar item Bank dari server...')
    return Boolean(await snapshot)
  }

  requestBankLoad() {
    return this._queueBankAction(() => this._bankSnapshot(this.client))
  }

  async _moveBankItem(action, item) {
    const client = this.client
    if (this.stopping || !client?.loggedIn || !this.inventoryLoaded) return false
    if (!this.bankLoaded && !await this._bankSnapshot(client)) return false
    if (this.stopping || !client.loggedIn || client !== this.client) return false
    const toBank = action === 'to_bank'
    const itemId = String(item.item_id ?? '')
    const charItemId = String(item.char_item_id ?? '')
    if (!/^\d+$/.test(itemId) || !/^\d+$/.test(charItemId)) return false
    const matches = (entry) => entry.item_id === itemId && entry.char_item_id === charItemId
    const source = (toBank ? this.inventory : this.bank) || []
    const target = (toBank ? this.bank : this.inventory) || []
    const found = source.find(matches)
    if (!found || (toBank && found.equipped)) return false
    const oldQty = getItemQtyFromList(target, found.name)

    if (!client.sendXt(toBank ? 'bankFromInv' : 'bankToInv', this.roomId, itemId, charItemId)) return false
    // Confirm the move using fresh inventory and bank snapshots.
    for (let attempt = 0; attempt < 3; attempt += 1) {
      await this._abortableSleep(300)
      if (this.stopping || client !== this.client || !client.loggedIn) return false
      const inventory = this._waitFor(this.invWaiters, 3500)
      client.sendXt('retrieveInventory', this.roomId, this.userId)
      const [inventoryOk, bankOk] = await Promise.all([inventory, this._bankSnapshot(client)])
      if (!inventoryOk || !bankOk) return false
      const afterSource = (toBank ? this.inventory : this.bank) || []
      const afterTarget = (toBank ? this.bank : this.inventory) || []
      if (!afterSource.some(matches) && getItemQtyFromList(afterTarget, found.name) - oldQty >= found.quantity) {
        this._touchProgress()
        this.log(`[bank] perpindahan terkonfirmasi: ${found.name}`)
        return true
      }
    }
    this.log(`[bank] perubahan belum terkonfirmasi: ${found.name}`)
    return false
  }

  _moveNamedBankItem(action, name) {
    return this._queueBankAction(async () => {
      if (action === 'to_inventory' && !this.bankLoaded && !await this._bankSnapshot(this.client)) return false
      const source = action === 'to_bank' ? this.inventory : this.bank
      const found = (source || []).find((item) => normalizeName(item.name) === normalizeName(name))
      return found ? this._moveBankItem(action, found) : false
    })
  }

  autoBankAcItems() {
    return this._queueBankAction(async () => {
      if (!this.client?.loggedIn || !Array.isArray(this.inventory)) return 0
      const classTargets = this.targetClassUnlock.split('/').map(normalizeName)
      const candidates = this.inventory.filter((item) => {
        const name = normalizeName(item.name)
        return item.ac && !item.equipped && item.type !== 'Class'
          && name !== normalizeName(this.stopItem) && !classTargets.includes(name) && !this.scriptNeededItems.has(name)
      })
      let moved = 0
      for (const item of candidates.slice(0, 15)) {
        if (this.stopping || !this.client?.loggedIn || !await this._moveBankItem('to_bank', item)) break
        moved += 1
      }
      if (moved > 0) this.log(`[bank] auto-bank selesai: ${moved} item AC disimpan`)
      return moved
    })
  }

  async bankAction(action, item = {}) {
    if (this.stopping || !this.client?.loggedIn) {
      return { ok: false, live: false, error: 'Bot belum tersambung ke AQW.' }
    }
    if (action === 'auto_bank_ac') {
      const moved = await this.autoBankAcItems()
      return { ok: true, live: true, moved, cache_synced: await this._flushBankSnapshot() }
    }
    if (!['load', 'to_bank', 'to_inventory'].includes(action)) {
      return { ok: false, live: true, error: 'Aksi Bank tidak dikenal.' }
    }
    const ok = action === 'load' ? await this.requestBankLoad()
      : await this._queueBankAction(() => this._moveBankItem(action, item))
    return ok
      ? { ok: true, live: true, cache_synced: await this._flushBankSnapshot() }
      : { ok: false, live: true, error: 'Perubahan Bank belum terkonfirmasi.' }
  }

  async _flushBankSnapshot() {
    if (!await this.flush()) return false
    if (this.dirtyInventory || this.dirtyBank) return this.flush()
    return true
  }

  _cleanupTimers() {
    if (this.flushTimer) {
      clearInterval(this.flushTimer)
      this.flushTimer = null
    }
    if (this.watchdogTimer) {
      clearInterval(this.watchdogTimer)
      this.watchdogTimer = null
    }
  }

  async _runLoop() {
    let attempt = 0
    while (!this.stopping) {
      try {
        try {
          await this._connectAndExecute()
        } finally {
          this.client?.destroy()
          this.client = null
          this._wakeAllWaiters()
        }
        if (this.stopping || !this.loopScript) break
      } catch (err) {
        if (this.stopping) break
        this.log(`[net] terputus: ${err.message}`)
        if (!this.autoReconnect || err instanceof ScriptControlError) throw err
        attempt += 1
        this.summary.reconnects = attempt
        const waitMs = Math.min(30000, 2000 * attempt)
        this.summary.stage = `Reconnect dalam ${Math.round(waitMs / 1000)}s...`
        void this.flush()
        await this._abortableSleep(waitMs)
      }
    }

    if (!this.stopping) await this._finish('Script selesai (mode non-loop)')
  }

  _resetConnectionState() {
    this.roomId = 1
    this.currentMap = ''
    this.currentCell = 'Enter'
    this.currentPad = 'Spawn'
    this.inventoryLoaded = false
    this.bankLoaded = false
    this.joinedFirstRoom = false
    this.inCombat = false
    this.playerDead = false
    this.playerHp = 0
    this.playerMaxHp = 0
    this.logoutWarningCount = 0
    this.actionId = 0
    this.lastTferAt = 0
    this.roomMonsters = []
    this.activeCombatTarget = null
    this.summary.target = null
    this.userDataLoaded = false
    this.questStrings = null
    this.activeTurnInQuestId = null
    this.skillLastUsed.clear()
    this.dropMap.clear()
    if (this.tempInventory.size > 0) {
      this.tempInventory.clear()
      this.dirtyInventory = true
    }
  }

  async _connectAndExecute() {
    this._resetConnectionState()
    this.log(`[auth] login HTTP ke API AQW untuk ${this.username}...`)
    const auth = await aqwHttpLogin({
      username: this.username,
      password: this.password,
      loginUrl: this.loginUrl,
      signal: this.sessionAbort.signal,
    })
    if (this.stopping) return
    this.authToken = auth.token
    this.userId = auth.userId
    this.username = auth.username

    let chosen = null
    if (this.autoServerHop && this.triedServerNames.size > 0) {
      const candidates = (auth.servers.length > 0 ? auth.servers : this.availableServers)
        .filter((s) => s.online !== false && !this.triedServerNames.has(String(s.name || '').toLowerCase()))
        .sort((a, b) => Number(a.count ?? a.users ?? 9999) - Number(b.count ?? b.users ?? 9999))
      if (candidates.length > 0) {
        chosen = candidates[0]
        this.log(`[watchdog] server-hop → ${chosen.name} (${chosen.count ?? chosen.users ?? '?'} online)`)
      } else {
        this.triedServerNames.clear()
      }
    }
    if (!chosen) {
      chosen =
        auth.servers.find((s) => s.name.toLowerCase() === String(this.preferredServer.name || '').toLowerCase()) ||
        auth.servers.find((s) => s.online) ||
        {
          name: this.preferredServer.name || 'Artix',
          ip: this.preferredServer.host || this.preferredServer.ip || 'sock7.aq.com',
          port: Number(this.preferredServer.port || 5588),
        }
    }
    this.activeServerName = chosen.name
    this.summary.active_server = chosen.name
    this._touchProgress()

    this.log(`[net] connecting ${chosen.name} (${chosen.ip}:${chosen.port})...`)
    const client = new SmartFoxClient({ host: chosen.ip, port: chosen.port })
    this.client = client

    let timeout
    const loginDone = new Promise((resolve, reject) => {
      timeout = setTimeout(() => reject(new Error('Timeout menunggu loginResponse')), 15000)
      let loginSent = false

      client.on('tx', (pkt) => {
        if (!pkt.includes('moveToCell') && !pkt.includes('getDrop')) {
          this.log(`[tx] ${pkt}`)
        }
      })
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
      client.on('json', (json) => {
        if (!this.stopping && this.client === client) this._handleJson(json)
      })
      client.on('error', (err) => this.log(`[socket-err] ${err.message}`))
      client.on('close', () => {
        clearTimeout(timeout)
        if (this.client === client) this._wakeAllWaiters()
        reject(new Error('Koneksi socket ditutup.'))
      })
    })

    try {
      await Promise.all([client.connect(), loginDone])
    } finally {
      clearTimeout(timeout)
    }
    if (this.stopping) return
    if (!client.connected) throw new Error('Socket ditutup setelah login.')

    client.loggedIn = true
    this.log(`[auth] loginResponse sukses (userId=${this.userId})`)
    const room = this._waitFor(this.moveWaiters, 7500)
    const inventory = this._waitFor(this.invWaiters, 7500)
    client.sendXt('firstJoin', 1)
    await this._abortableSleep(600)
    if (this.stopping) return
    client.sendXt('retrieveInventory', this.roomId, this.userId)
    client.sendXt('getQuests', this.roomId)
    const [joined, loaded] = await Promise.all([room, inventory])
    if (this.stopping) return
    if (!joined || !loaded || !client.connected) throw new Error('Inisialisasi room atau inventory belum terkonfirmasi.')
    if (!this.userDataLoaded && this.userId) {
      client.sendXt('retrieveUserData', this.roomId, this.userId)
    }

    if (Array.isArray(this.inventory)) {
      const equippedClass = this.inventory.find((i) => (i.type === 'Class' || i.slot.toLowerCase() === 'ar') && i.equipped)
      if (this.selectedClass) {
        const clsItem = this.inventory.find(
          (i) =>
            (i.type === 'Class' || i.slot.toLowerCase() === 'ar') &&
            normalizeName(i.name) === normalizeName(this.selectedClass),
        )
        if (clsItem && !clsItem.equipped) {
          client.sendXt('equipItem', this.roomId, clsItem.item_id)
          this.log(`[class] equip ${clsItem.name} (id=${clsItem.item_id})`)
          for (const item of this.inventory) {
            if (item.type === 'Class' || String(item.slot || '').toLowerCase() === 'ar') {
              item.equipped = item === clsItem
            }
          }
          this.activeClassName = clsItem.name
          this.activeClassCp = Number(clsItem.quantity || 0)
          this._refreshActiveClass()
          this.dirtyInventory = true
          await this._abortableSleep(500)
        } else if (clsItem?.equipped) {
          this.activeClassName = clsItem.name
          this.activeClassCp = Number(clsItem.quantity || 0)
          this._refreshActiveClass()
          this.log(`[class] ${clsItem.name} sudah dipakai`)
        }
      } else if (equippedClass) {
        this.activeClassName = equippedClass.name
        this.activeClassCp = Number(equippedClass.quantity || 0)
        this._refreshActiveClass()
      }

      this.classProfile = getClassProfile(this.activeClassName)
      this.log(
        `[class] profile=${this.classProfile.label} | mode=${this.combatMode} | rekomendasi enhance=${this.classProfile.enhance}`,
      )

      if (this.autoEnhance && !this.stopping) {
        await this._runAutoEnhance(client)
      }
    }

    if (this.autoBankAc && Array.isArray(this.inventory) && !this.stopping) {
      await this.autoBankAcItems()
    }

    await this._executeCommands(client)
  }

  _recordRepGain(factionName, gained) {
    if (!factionName || !gained) return
    if (!Array.isArray(this.summary.reputation)) this.summary.reputation = []
    let entry = this.summary.reputation.find((r) => r.name.toLowerCase() === factionName.toLowerCase())
    let totalXp = gained
    let rank = 1
    if (Array.isArray(this.reputation)) {
      const fac = this.reputation.find((f) => f.name.toLowerCase() === factionName.toLowerCase())
      if (fac) {
        fac.xp = Math.min(302500, (fac.xp || 0) + gained)
        const rankTable = [0, 900, 3600, 10000, 22500, 44100, 78400, 129600, 202500, 302500]
        for (let i = 1; i < rankTable.length; i++) {
          if (fac.xp >= rankTable[i]) rank = i + 1
        }
        fac.rank = rank
        fac.maxed = rank >= 10
        const baseXp = rankTable[rank - 1] || 0
        fac.next_xp = rank >= 10 ? 302500 : rankTable[rank]
        fac.current_xp = rank >= 10 ? fac.next_xp : Math.max(0, fac.xp - baseXp)
        fac.required_xp = rank >= 10 ? fac.next_xp : Math.max(1, fac.next_xp - baseXp)
        totalXp = fac.xp
        this.dirtyInventory = true
      }
    }
    if (!entry) {
      entry = { name: factionName, rank, total: totalXp, gained: 0 }
      this.summary.reputation.push(entry)
    }
    entry.rank = rank
    entry.total = totalXp
    entry.gained += gained

    if (this.targetFaction && factionName.toLowerCase() === this.targetFaction.toLowerCase() && rank >= 10) {
      this.log(`[rep] ${factionName} mencapai Rank 10 (302.500 XP)!`)
      this._queueEvent('rank10', `Rank 10 Tercapai: ${factionName}`, `${this.username} sudah mencapai Rank 10 ${factionName} (302.500 XP)!`, { Faction: factionName, Rank: '10' })
      this.stop(`${factionName} sudah mencapai Rank 10!`)
    }
  }

  _recordItemGain(name, qty, itemId) {
    if (!name || qty <= 0) return
    const key = normalizeName(name)
    const total = (this.sessionItems.get(key) || 0) + qty
    this.sessionItems.set(key, total)
    let entry = this.summary.items.find((item) => normalizeName(item.name) === key)
    if (!entry) {
      entry = { item_id: itemId || name, name, quantity: 0 }
      this.summary.items.push(entry)
    }
    entry.quantity = total
    this._touchProgress()
  }

  _checkStopItem() {
    if (this.stopping || !this.stopItem) return
    const qty = this.sessionItems.get(normalizeName(this.stopItem)) || 0
    if (qty >= this.stopQty) {
      this.log(`[stop-cond] target tercapai: ${this.stopItem} (${qty}/${this.stopQty})`)
      void this.stop(`Target item tercapai: ${this.stopItem} (${qty}x)`)
    }
  }

  _requestDrop(itemId, name = '', details = {}) {
    if (this.stopping || !/^[1-9]\d*$/.test(itemId)) return
    if (!name && (this.dropMode !== 'all' || parseDropList(this.dropBlacklist).length)) return
    const now = Date.now()
    for (const [id, drop] of this.dropMap) {
      if (now - drop.requestedAt >= 60_000) this.dropMap.delete(id)
    }
    const existing = this.dropMap.get(itemId)
    if (existing && now - existing.requestedAt < 10_000) return
    const decision = decideDropAction(name || itemId, {
      dropMode: this.dropMode,
      whitelist: this.dropWhitelist,
      blacklist: this.dropBlacklist,
      scriptNeededItems: this.scriptNeededItems,
      stopItem: this.stopItem,
    })
    if (decision.action === 'reject') {
      this.summary.drops_rejected += 1
      this.log(`[drop] tolak (${decision.reason}): ${name || itemId}`)
      return
    }
    if (this.client?.sendXt('getDrop', this.roomId, itemId)) {
      this.dropMap.set(itemId, { ...details, name, requestedAt: now })
      this.log(`[drop] meminta ${name || itemId} (${decision.reason})`)
    }
  }

  _applyItemUpdate(items, removing) {
    for (const [key, raw] of Object.entries(items)) {
      if (!raw || typeof raw !== 'object') continue
      const itemId = String(raw.ItemID ?? raw.item_id ?? key)
      const pending = this.dropMap.get(itemId)
      const existing = this.inventory?.find((item) => item.item_id === itemId
        && (!raw.CharItemID || item.char_item_id === String(raw.CharItemID)))
      const name = String(raw.sName ?? raw.name ?? existing?.name ?? pending?.name ?? '').trim()
      if (!name) continue
      const nameKey = normalizeName(name)
      const isTemp = Boolean(Number(raw.bTemp ?? raw.bTempItem ?? 0))
        || (removing && !existing && this.tempInventory.has(nameKey))
      const oldQty = isTemp ? this.tempInventory.get(nameKey) || 0 : existing?.quantity || 0
      const delta = Number(raw.iQty ?? raw.quantity ?? 1)
      const qty = Math.max(0, Number(raw.iQtyNow ?? (removing ? oldQty - delta : oldQty + delta)))
      if (!Number.isFinite(qty)) continue

      if (isTemp) {
        if (qty === 0) this.tempInventory.delete(nameKey)
        else this.tempInventory.set(nameKey, qty)
      } else if (existing) {
        if (qty === 0) this.inventory = this.inventory.filter((item) => item !== existing)
        else existing.quantity = qty
      } else if (qty > 0 && !removing) {
        this.inventory ||= []
        this.inventory.push(normalizeServerItem({ ...raw, ItemID: itemId, sName: name, iQty: qty }, this.inventory.length))
      }

      this.dirtyInventory = true
      const gained = qty - oldQty
      if (gained <= 0 || removing) continue
      this._recordItemGain(name, gained, itemId)
      if (pending && (!pending.name || normalizeName(pending.name) === nameKey)) {
        this.dropMap.delete(itemId)
        this.summary.drops_accepted += 1
        this.log(`[drop] diterima: ${name} x${gained}`)
        if (pending.isAc || pending.rarity >= 30 || nameKey === normalizeName(this.stopItem)) {
          this._queueEvent('rare_drop', `Drop Didapat: ${name}`, `${this.username} mendapatkan ${name} x${gained}.`, { Item: name, Qty: String(gained) })
        }
      }
      const aliases = this.targetClassUnlock.split('/').map(normalizeName).filter(Boolean)
      const type = mapServerItemType(raw.sType ?? raw.type ?? existing?.type)
      const slot = normalizeName(raw.sES ?? raw.slot ?? existing?.slot)
      if ((type === 'Class' || slot === 'ar') && aliases.includes(nameKey)) {
        this.log(`[class] ${name} berhasil didapatkan!`)
        this._queueEvent('class_unlocked', `Class Unlock: ${name}`, `${this.username} berhasil mendapatkan class ${name}.`, { Class: name })
        void this.stop(`Class ${name} berhasil didapatkan!`)
        return
      }
    }
    this._refreshRequirements()
    this._checkStopItem()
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

    if (pkt.cmd === 'warning' || pkt.cmd === 'notify') {
      const msg = pkt.args.join(' ')
      this.log(`[warn] ${msg}`)
      if (this.activeTurnInQuestId && /(quest|turn-?in|complete|requirement|one.?time|inventory full|failed)/i.test(msg)) {
        this._notifyWaiters(this.turnInWaiters, {
          ok: false,
          questId: this.activeTurnInQuestId,
          message: msg || 'Quest gagal diselesaikan.',
        })
      }
      return
    }

    if (pkt.cmd === 'logoutWarning') {
      this.logoutWarningCount += 1
      this.log(`[warn] server kirim logoutWarning #${this.logoutWarningCount} (${pkt.args.join(' ')})`)
      return
    }

    if (pkt.cmd === 'ccqr') {
      this.summary.quests_completed += 1
      this.lastCcqrQuest = String(pkt.args[1] || pkt.args[0] || '')
      this._touchProgress()
      this.log(`[quest] quest #${pkt.args[1] || '?'} selesai! (total=${this.summary.quests_completed})`)
      this._notifyWaiters(this.turnInWaiters, {
        ok: true,
        questId: this.lastCcqrQuest || this.activeTurnInQuestId || '',
      })
      return
    }

    if (pkt.cmd === 'dropItem') {
      this._requestDrop(String(pkt.args[0] || ''), pkt.args[1] || '')
      return
    }

    if (pkt.cmd === 'addGoldExp') {
      const goldGain = Number(pkt.args[0] || 0)
      const expGain = Number(pkt.args[1] || 0)
      const repGain = Number(pkt.args[2] || 0)
      const factionName = pkt.args[3] || this.targetFaction || ''
      const cpGain = Number(pkt.args[4] || 0)
      this._applyGoldExpReward({ goldGain, expGain, cpGain, repGain, factionName })
      return
    }

    if (pkt.cmd === 'uotls' || pkt.cmd === 'exitArea') return
    this.log(`[rx] ${pkt.raw}`)
  }

  _applyGoldExpReward({ goldGain = 0, expGain = 0, cpGain = 0, repGain = 0, factionName = '' }) {
    const g = Math.max(0, Math.trunc(Number(goldGain || 0)))
    const e = Math.max(0, Math.trunc(Number(expGain || 0)))
    const cp = Math.max(0, Math.trunc(Number(cpGain || 0)))
    const r = Math.max(0, Math.trunc(Number(repGain || 0)))

    if (g > 0) {
      this.summary.gold += g
    }
    if (e > 0) {
      this.summary.exp += e
      if (this.playerExp !== null) {
        this.playerExp += e
        this.summary.player_exp = this.playerExp
        this.dirtyInventory = true
      }
    }
    if (cp > 0) {
      const eq = Array.isArray(this.inventory)
        ? (this.inventory.find((i) => (i.type === 'Class' || String(i.slot || '').toLowerCase() === 'ar') && i.equipped) ||
          this.inventory.find((i) => (i.type === 'Class' || String(i.slot || '').toLowerCase() === 'ar') && normalizeName(i.name) === normalizeName(this.activeClassName)))
        : null
      const clsName = eq?.name || this.activeClassName || 'Class'
      const curCp = eq ? Number(eq.quantity || 0) : Number(this.activeClassCp || 0)
      const prevRank = normalizeClassProgress(clsName, curCp).rank
      const nextCp = Math.min(CLASS_MAX_CP, curCp + cp)
      if (eq) eq.quantity = nextCp
      this.activeClassCp = nextCp
      const clsKey = normalizeName(clsName)
      this.classGainedCp.set(clsKey, (this.classGainedCp.get(clsKey) || 0) + cp)
      this.dirtyInventory = true
      this._refreshActiveClass()
      const newRank = normalizeClassProgress(clsName, nextCp).rank
      if (newRank > prevRank) {
        this.log(`[class] ${clsName} naik ke Rank ${newRank}!`)
      }
    }
    if (r > 0 && factionName) {
      this._recordRepGain(factionName, r)
    }
    if (g > 0 || e > 0 || cp > 0 || r > 0) {
      this._touchProgress()
      const parts = []
      if (g > 0) parts.push(`+${g} gold`)
      if (e > 0) parts.push(`+${e} exp`)
      if (cp > 0) parts.push(`+${cp} cp`)
      if (r > 0 && factionName) parts.push(`+${r} rep (${factionName})`)
      this.log(`[reward] ${parts.join(', ')}`)
    }
  }

  _applyLevelExp(data) {
    if (!data || typeof data !== 'object') return
    const prevLevel = this.playerLevelKnown ? this.playerLevel : 0
    const lvlRaw = data.intLevel ?? data.iLvl
    if (lvlRaw !== undefined && Number.isSafeInteger(Number(lvlRaw)) && Number(lvlRaw) > 0) {
      this.playerLevel = Number(lvlRaw)
      this.playerLevelKnown = true
      this.summary.player_level = this.playerLevel
      this.dirtyInventory = true
    }
    const expRaw = data.intExp ?? data.xp
    if (expRaw !== undefined && Number.isFinite(Number(expRaw)) && Number(expRaw) >= 0) {
      this.playerExp = Math.trunc(Number(expRaw))
      this.summary.player_exp = this.playerExp
      this.dirtyInventory = true
    }
    const nextExpRaw = data.intExpToLevel
    if (nextExpRaw !== undefined && Number.isFinite(Number(nextExpRaw)) && Number(nextExpRaw) > 0) {
      this.playerExpToLevel = Math.trunc(Number(nextExpRaw))
      this.summary.player_exp_to_level = this.playerExpToLevel
      this.dirtyInventory = true
    }
    if (typeof data.strClassName === 'string' && data.strClassName.trim() && !Array.isArray(this.inventory)) {
      this.activeClassName = data.strClassName.trim()
      if (data.iCP !== undefined && Number.isFinite(Number(data.iCP))) {
        this.activeClassCp = Math.max(0, Math.trunc(Number(data.iCP)))
      }
      this._refreshActiveClass()
    }
    if (prevLevel > 0 && this.playerLevel > prevLevel && data.cmd === 'levelUp') {
      this.log(`[level] Level Up! Level ${this.playerLevel} (EXP ${this.playerExp ?? 0}/${this.playerExpToLevel ?? '-'})`)
    }
  }

  _handleJson(json) {
    const obj = json?.b?.o || json
    const cmd = obj?.cmd

    if (cmd === 'initUserData' || cmd === 'retrieveUserData') {
      const data = obj?.data && typeof obj.data === 'object' ? obj.data : obj
      const respName = String(data?.strUsername ?? data?.username ?? data?.strName ?? obj?.strUsername ?? '').trim()
      const respId = String(data?.UserID ?? data?.userId ?? obj?.uid ?? '').trim()
      const isOwn =
        (respName && respName.toLowerCase() === this.username.toLowerCase()) ||
        (respId && this.userId && respId === String(this.userId)) ||
        (!respName && !respId)
      if (isOwn) {
        const nextQuestStrings = { ...(this.questStrings || {}) }
        let hasQuestField = false
        for (const [k, v] of Object.entries(data || {})) {
          if (/^strQuests\d*$/.test(k) && typeof v === 'string') {
            nextQuestStrings[k] = v
            hasQuestField = true
          }
        }
        if (hasQuestField) {
          this.questStrings = nextQuestStrings
          this.userDataLoaded = true
        }
        if (data.intGold !== undefined || data.iGold !== undefined) {
          this.gold = Number(data.intGold ?? data.iGold)
          this.dirtyInventory = true
        }
        if (data.intCoins !== undefined || data.iCoins !== undefined) {
          this.acs = Number(data.intCoins ?? data.iCoins)
          this.dirtyInventory = true
        }
        this._applyLevelExp(data)
        this._refreshRequirements()
        this._notifyWaiters(this.userDataWaiters, true)
      }
      return
    }

    if (cmd === 'updateQuest') {
      const slot = Number(obj?.iIndex)
      const val = Number(obj?.iValue)
      if (Number.isSafeInteger(slot) && slot >= 0 && Number.isSafeInteger(val) && val >= 0) {
        this.questStrings = updateQuestSlotValue(this.questStrings, slot, val)
        this.userDataLoaded = true
        this._refreshRequirements()
        this.log(`[quest] progres update slot=${slot} nilai=${val}`)
      }
      return
    }

    if (cmd === 'addGoldExp') {
      const goldGain = Number(obj.intGold ?? obj.iGold ?? 0)
      const expGain = Number(obj.intExp ?? obj.iExp ?? 0)
      const cpGain = Number(obj.iCP ?? 0)
      const repGain = Number(obj.iRep ?? 0)
      let factionName = String(obj.sFaction || '').trim()
      if (!factionName && obj.FactionID !== undefined && Array.isArray(this.reputation)) {
        const fid = String(obj.FactionID)
        const matched = this.reputation.find((f) => String(f.faction_id || '') === fid)
        if (matched?.name) factionName = matched.name
      }
      if (!factionName && repGain > 0) factionName = this.targetFaction || ''
      this._applyGoldExpReward({ goldGain, expGain, cpGain, repGain, factionName })
      return
    }

    if (cmd === 'levelUp' || cmd === 'balance') {
      this._applyLevelExp(obj)
      return
    }

    if (cmd === 'getQuests' && obj?.quests) {
      const entries = Array.isArray(obj.quests) ? obj.quests : Object.entries(obj.quests).map(([k, q]) => ({ QuestID: k, ...(q || {}) }))
      for (const q of entries) {
        if (!q || typeof q !== 'object') continue
        const qid = String(q.QuestID ?? q.id ?? '').trim()
        if (!qid) continue
        const slot = /^-?\d+$/.test(String(q.iSlot ?? '')) ? Number(q.iSlot) : -1
        const value = /^\d+$/.test(String(q.iValue ?? '')) ? Number(q.iValue) : 0
        this.questMeta.set(qid, { slot, value, name: String(q.sName ?? q.name ?? '') })
      }
      this._refreshRequirements()
      this._notifyWaiters(this.questMetaWaiters, true)
      return
    }

    if (cmd === 'buyItem') {
      this._notifyWaiters(this.buyWaiters, obj)
      return
    }

    if (cmd === 'loadBank' || Array.isArray(obj?.bankItems)) {
      const items = obj?.bankItems ?? obj?.items
      if (!items || typeof items !== 'object') return
      this.bank = Object.values(items).filter(Boolean).map(normalizeServerItem)
      this.bankLoaded = true
      this.dirtyBank = true
      this._refreshRequirements()
      this.log(`[bank] loaded ${this.bank.length} item dari Bank`)
      this._notifyWaiters(this.bankWaiters, true)
      return
    }

    if (cmd === 'loadInventoryBig' || cmd === 'loadInventory' || (!cmd && Array.isArray(obj?.items))) {
      if (!obj?.items || typeof obj.items !== 'object') return
      const rawItems = Object.values(obj.items).filter(Boolean)
      const previousInventory = JSON.stringify(this.inventory)
      this.inventory = rawItems.filter((item) => !Number(item.bTemp ?? item.bTempItem ?? 0)).map(normalizeServerItem)
      for (const item of rawItems) {
        if (Number(item.bTemp ?? item.bTempItem ?? 0) && item.sName) {
          const qty = Number(item.iQtyNow ?? item.iQty ?? 0)
          if (Number.isFinite(qty)) this.tempInventory.set(normalizeName(item.sName), qty)
        }
      }
      if (obj.iGold !== undefined) this.gold = Number(obj.iGold)
      if (obj.iCoins !== undefined) this.acs = Number(obj.iCoins)
      this._applyLevelExp(obj)
      if (obj.iBagSlots !== undefined) this.bagSlots = Math.max(10, Number(obj.iBagSlots))
      if (obj.iBankSlots !== undefined) this.bankSlots = Math.max(10, Number(obj.iBankSlots))
      if (Array.isArray(obj.factions)) {
        this.reputation = obj.factions.map(normalizeFaction)
      }
      this._refreshActiveClass()
      this.inventoryLoaded = true
      this.dirtyInventory = true
      if (previousInventory !== JSON.stringify(this.inventory)) this._touchProgress()
      this._checkResourceWarnings()
      this._refreshRequirements()
      this.log(`[inv] loaded ${this.inventory.length}/${this.bagSlots} items${this.reputation ? `, ${this.reputation.length} factions` : ''}`)
      if (this.targetFaction && Array.isArray(this.reputation)) {
        const fac = this.reputation.find((f) => f.name.toLowerCase() === this.targetFaction.toLowerCase())
        if (fac) {
          this.log(`[rep] target ${fac.name}: Rank ${fac.rank} (${fac.xp}/${fac.next_xp} XP)`)
          if (fac.maxed || fac.rank >= 10) {
            this.log(`[rep] ${fac.name} sudah Rank 10 (Maksimal)!`)
            this._queueEvent('rank10', `Rank 10 Tercapai: ${fac.name}`, `${this.username} sudah Rank 10 ${fac.name}!`, { Faction: fac.name })
            this.stop(`${fac.name} sudah mencapai Rank 10!`)
          }
        }
      }
      if (this.targetClassUnlock && !this.targetClassUnlock.toLowerCase().startsWith('all')) {
        const aliases = this.targetClassUnlock.split('/').map((s) => s.trim().toLowerCase()).filter(Boolean)
        const owned = this.inventory.find(
          (i) =>
            (i.type === 'Class' || i.slot.toLowerCase() === 'ar') &&
            aliases.includes(normalizeName(i.name)),
        )
        if (owned) {
          this.log(`[class] kamu sudah memiliki ${owned.name} di inventory — tetap lanjut farming sampai kamu tekan Stop.`)
        } else {
          this.log(`[class] target unlock: ${this.targetClassUnlock} (loop terus sampai kamu tekan Stop)`)
        }
      }
      this._notifyWaiters(this.invWaiters, true)
      return
    }

    if (cmd === 'loadShop' && obj?.shopinfo) {
      this._notifyWaiters(this.shopWaiters, obj.shopinfo)
      return
    }

    if (cmd === 'moveToArea') {
      const previousMap = this.currentMap
      const previousRoom = this.roomId
      if (obj?.areaId) this.roomId = Number(obj.areaId)
      this.currentMap = mapBase(obj?.areaName || '')
      this.currentCell = 'Enter'
      this.currentPad = 'Spawn'
      this.inCombat = false
      this.joinedFirstRoom = true
      if (previousMap !== this.currentMap || previousRoom !== this.roomId) this._touchProgress()
      this.dropMap.clear()

      const defs = new Map()
      if (Array.isArray(obj?.mondef)) {
        for (const md of obj.mondef) {
          defs.set(String(md.MonID), String(md.strMonName || ''))
        }
      }
      if (Array.isArray(obj?.monmap)) {
        const branchById = new Map()
        if (Array.isArray(obj?.monBranch)) {
          for (const b of obj.monBranch) {
            branchById.set(String(b.MonMapID), b)
          }
        }
        this.roomMonsters = obj.monmap.map((m) => {
          const b = branchById.get(String(m.MonMapID)) || {}
          return {
            monMapId: String(m.MonMapID),
            name: defs.get(String(m.MonID)) || `Monster #${m.MonMapID}`,
            frame: String(b.strFrame || m.strFrame || 'Enter'),
            hp: Number(b.intHP ?? b.intHPMax ?? 1000),
            hpMax: Number(b.intHPMax ?? b.intHP ?? 1000),
            state: Number(b.intState ?? 1),
          }
        })
      } else {
        this.roomMonsters = []
      }

      const mobNames = Array.from(new Set(this.roomMonsters.map((m) => m.name))).slice(0, 4).join(', ')
      this.log(`[map] masuk ${obj.areaName || this.currentMap} (roomId=${this.roomId}, mobs=${this.roomMonsters.length}${mobNames ? `: ${mobNames}` : ''})`)
      this._notifyWaiters(this.moveWaiters, this.currentMap || true)
      return
    }

    if (cmd === 'dropItem' && obj?.items && typeof obj.items === 'object') {
      for (const [key, item] of Object.entries(obj.items)) {
        this._requestDrop(String(item?.ItemID ?? key), String(item?.sName || ''), {
          isAc: Boolean(Number(item?.bCoins || 0)),
          rarity: Number(item?.iRty || 0),
        })
      }
      return
    }

    if ((cmd === 'addItems' || cmd === 'removeItems') && obj?.items && typeof obj.items === 'object') {
      this._applyItemUpdate(obj.items, cmd === 'removeItems')
      return
    }

    if (cmd === 'ccqr') {
      const qid = String(obj.QuestID || '')
      const ok = obj.bSuccess === undefined ? true : Boolean(Number(obj.bSuccess) !== 0 && obj.bSuccess !== false)
      const msg = String(obj.msg ?? obj.sMsg ?? '')
      if (!ok) {
        this.log(`[quest] turn-in gagal #${qid || '?'}: ${msg || 'ditolak server'}`)
        this._notifyWaiters(this.turnInWaiters, { ok: false, questId: qid, message: msg || 'Turn-in ditolak server.' })
        return
      }
      this.summary.quests_completed += 1
      this.lastCcqrQuest = qid
      this._touchProgress()
      const repGain = Number(obj.iRep || 0)
      const facName = String(obj.sFactionName || this.targetFaction || '')
      this.log(`[quest] turn-in sukses! #${qid || '?'} (+${repGain} rep, +${obj.iGold || 0} gold)`)
      if (Number(obj.iGold) > 0) this.summary.gold += Number(obj.iGold)
      if (Number(obj.iExp) > 0) this.summary.exp += Number(obj.iExp)
      if (repGain > 0 && facName) {
        this._recordRepGain(facName, repGain)
      }
      this._notifyWaiters(this.turnInWaiters, { ok: true, questId: qid })
      return
    }

    if (cmd === 'acceptQuest') {
      const ok = obj.bSuccess !== 0 && obj.bSuccess !== false
      this.log(`[quest] accept #${obj.QuestID || '?'} → ${ok ? 'OK' : (obj.sMsg || 'gagal')}`)
      return
    }

    if (cmd === 'ct') {
      if (obj?.m && typeof obj.m === 'object') {
        for (const [mid, mState] of Object.entries(obj.m)) {
          const target = this.roomMonsters.find((m) => m.monMapId === String(mid))
          if (target) {
            const prevState = target.state
            const previousHp = target.hp
            if (mState.intHP !== undefined) target.hp = Math.max(0, Number(mState.intHP))
            if (mState.intHPMax !== undefined) target.hpMax = Math.max(1, Number(mState.intHPMax))
            if (mState.intState !== undefined) target.state = Number(mState.intState)
            if (this.summary.target && this.summary.target.id === target.monMapId) {
              if (target.monMapId === this.activeCombatTarget && target.hp < previousHp) this._touchProgress()
              this.summary.target.hp = target.hp
              this.summary.target.hp_max = target.hpMax
            }
            if (prevState !== 0 && (target.state === 0 || target.hp <= 0)) {
              target.state = 0
              target.hp = 0
              if (this.summary.target && this.summary.target.id === target.monMapId) {
                this.summary.target.hp = 0
              }
              if (target.monMapId === this.activeCombatTarget) {
                this.summary.kills += 1
                this._touchProgress()
              }
              this.log(`[kill] ${target.name} mati! (total kill=${this.summary.kills})`)
            }
          }
        }
      }

      if (obj?.p && typeof obj.p === 'object') {
        const myKey = this.username.toLowerCase()
        const me = obj.p[myKey] || obj.p[this.username]
        if (me) {
          if (me.intHP !== undefined) this.playerHp = Number(me.intHP)
          if (me.intHPMax !== undefined) this.playerMaxHp = Number(me.intHPMax)
          if (me.intState !== undefined) {
            const st = Number(me.intState)
            this.inCombat = st === 2
            if (st === 0 && !this.playerDead) {
              this.playerDead = true
              this.summary.deaths += 1
              this.log(`[death] karakter mati — menunggu respawn...`)
            } else if (st !== 0 && this.playerDead) {
              this.playerDead = false
            }
          }
        }
      }

      if (obj?.kills) this.summary.kills += Number(obj.kills || 0)
      if (obj?.died) this.summary.deaths += 1
      return
    }

    if (cmd === 'equipItem' || cmd === 'updateClass') {
      const isSelf = !obj?.uid || !this.userId || String(obj.uid) === String(this.userId)
      const itemId = obj?.ItemID !== undefined ? String(obj.ItemID) : ''
      if (isSelf && itemId && Array.isArray(this.inventory)) {
        const clsItem = this.inventory.find(
          (i) => (i.type === 'Class' || String(i.slot || '').toLowerCase() === 'ar') && String(i.item_id) === itemId,
        )
        if (clsItem) {
          for (const item of this.inventory) {
            if (item.type === 'Class' || String(item.slot || '').toLowerCase() === 'ar') {
              item.equipped = item === clsItem
            }
          }
          this.activeClassName = clsItem.name
          this.activeClassCp = Number(clsItem.quantity || 0)
          this.classProfile = getClassProfile(clsItem.name)
          this.dirtyInventory = true
          this._refreshActiveClass()
        }
      }
      return
    }

    if (cmd === 'uotls' || cmd === 'wearItem' || cmd === 'sars') return
    if (obj?.cmd) this.log(`[json] cmd=${obj.cmd}`)
  }

  async _runAutoEnhance(client) {
    const resolvedType =
      this.enhanceType && this.enhanceType !== 'auto'
        ? this.enhanceType
        : (this.classProfile?.enhance || 'Lucky')
    const shopCfg = ENHANCE_SHOPS[resolvedType] || ENHANCE_SHOPS.Lucky
    const shopId = this.playerLevel >= 50 ? shopCfg.high : shopCfg.low
    const gearSlots = new Set(['ar', 'weapon', 'he', 'ba'])
    const equippedGear = (this.inventory || []).filter(
      (i) => i.equipped && (gearSlots.has(String(i.slot).toLowerCase()) || i.type === 'Class' || i.type === 'Helm' || i.type === 'Cape'),
    )

    if (equippedGear.length === 0) {
      this.log(`[enhance] tidak ada gear terpasang untuk di-enhance`)
      return
    }

    const shop = this._waitFor(this.shopWaiters, 4000)
    client.sendXt('loadShop', this.roomId, shopId)
    const shopInfo = await shop

    const shopItems = Array.isArray(shopInfo?.items) ? shopInfo.items : []
    if (shopItems.length === 0) {
      this.log(`[enhance] shop ${shopId} (${resolvedType}) tidak tersedia di sini — lewati enhance`)
      await this._abortableSleep(800)
      return
    }

    // Pick best enhancement item matching type & character level
    const candidates = shopItems
      .filter((it) => Number(it.iLvl || 1) <= Math.max(1, this.playerLevel))
      .sort((a, b) => Number(b.iLvl || 0) - Number(a.iLvl || 0))
    const picked = candidates[0] || shopItems[0]
    const enhItemId = String(picked.ItemID || picked.id || '')
    if (!enhItemId) {
      this.log(`[enhance] gagal membaca ItemID enhancement — lewati`)
      return
    }

    this.log(`[enhance] enhance ${equippedGear.length} gear ke "${picked.sName || resolvedType}" (shop=${shopId}, id=${enhItemId})`)
    for (const item of equippedGear) {
      if (this.stopping || !client.connected) break
      client.sendXt('enhanceItemShop', this.roomId, item.char_item_id, shopId, enhItemId)
      this.log(`[enhance] → ${item.name}`)
      await this._abortableSleep(850)
    }
    await this._abortableSleep(900)
  }

  async _moveToCell(client, cell, pad = 'Left') {
    const targetCell = String(cell || 'Enter')
    if (this.currentCell === targetCell) return
    client.sendXt('moveToCell', this.roomId, targetCell, pad)
    this.currentCell = targetCell
    this.currentPad = pad
    this.log(`[move] pindah cell → ${targetCell} (${pad})`)
    await this._abortableSleep(350)
  }

  async _leaveCombatForTransfer(client) {
    if (this.inCombat || this.currentCell !== 'Enter') {
      await this._moveToCell(client, 'Enter', 'Spawn')
      this.inCombat = false
      await this._abortableSleep(650)
    }
    const sinceTfer = Date.now() - this.lastTferAt
    if (sinceTfer < 2600) {
      await this._abortableSleep(2600 - sinceTfer)
    }
  }

  _findMonster(targetName = '*') {
    const alive = this.roomMonsters.filter((m) => m.state !== 0 && m.hp > 0)
    if (targetName && targetName !== '*') {
      const target = normalizeName(targetName)
      return alive.find((mob) => normalizeName(mob.name) === target)
        || this.roomMonsters.find((mob) => normalizeName(mob.name) === target)
        || null
    }
    // Prefer monster in current cell first
    return alive.find((m) => m.frame === this.currentCell) || alive[0] || this.roomMonsters[0] || null
  }

  async _fightUntilKill(client, targetName = '*', maxMs = 40000) {
    const deadline = Date.now() + maxMs
    let mob = this._findMonster(targetName)
    if (!mob) {
      this.log(`[combat] monster ${targetName} tidak ditemukan di ${this.currentMap || 'room ini'}`)
      await this._abortableSleep(500)
      return false
    }
    while (!this.stopping && client.connected && Date.now() < deadline && (mob.state === 0 || mob.hp <= 0)) {
      await this._abortableSleep(400)
      mob = this._findMonster(targetName) || mob
    }
    if (this.stopping || !client.connected || Date.now() >= deadline) return false

    // Automatically jump to the cell where this monster actually spawns!
    if (mob.frame && mob.frame !== this.currentCell) {
      await this._moveToCell(client, mob.frame, 'Left')
    }

    this.summary.target = {
      id: mob.monMapId,
      name: mob.name,
      cell: mob.frame,
      hp: mob.hp,
      hp_max: mob.hpMax || mob.hp || 1000,
    }

    const effectiveMode = resolveCombatMode(this.combatMode, mob, this.scriptName)
    this.log(
      `[combat] (${this.classProfile.label} • ${effectiveMode.toUpperCase()}) serang ${mob.name} (id=${mob.monMapId}, cell=${mob.frame}, hp=${mob.hp})`,
    )
    this.activeCombatTarget = mob.monMapId
    let swings = 0

    while (!this.stopping && client.connected && Date.now() < deadline) {
      if (this.playerDead) {
        await this._abortableSleep(2000)
        client.sendXt('resPlayerTimed', this.roomId, this.userId)
        continue
      }

      if (mob.state === 0 || mob.hp <= 0) {
        break
      }

      const skillKey = pickNextSkill(this.classProfile, effectiveMode, this.skillLastUsed, Date.now())
      this.actionId += 1
      swings += 1
      client.sendXt('gar', this.roomId, this.actionId, `${skillKey}>m:${mob.monMapId}`, 'wvz')

      // Rest check if HP drops below 40%
      if (this.playerMaxHp > 0 && this.playerHp > 0 && this.playerHp < this.playerMaxHp * 0.4) {
        client.sendXt('restPlayer', this.roomId)
      }

      await this._abortableSleep(950)
    }

    this.activeCombatTarget = null
    if (swings > 0 && mob.state !== 0 && mob.hp > 0 && !this.stopping) {
      this.log(`[combat] ${mob.name} selesai giliran (${swings} skill)`)
    }
    return mob.state === 0 || mob.hp <= 0
  }

  async _loadShopInfo(client, shopId) {
    const shop = this._waitFor(this.shopWaiters, 5000, (info) => Number(info?.ShopID) === Number(shopId))
    client.sendXt('loadShop', this.roomId, shopId)
    return await shop
  }

  _waitPurchaseDecision(pending) {
    return new Promise((resolve) => {
      const done = (result) => {
        clearTimeout(timer)
        this.purchaseDecisionResolvers.delete(done)
        resolve(result)
      }
      const timer = setTimeout(() => {
        if (this.pendingPurchase?.purchase_id === pending.purchase_id) {
          this.pendingPurchase = null
          this.summary.pending_purchase = null
        }
        done({ purchase_id: pending.purchase_id, approve: false, reason: 'Timeout menunggu persetujuan.' })
      }, 15 * 60 * 1000)
      this.purchaseDecisionResolvers.add(done)
    })
  }

  async _executeBuyItem(client, cmd) {
    const shopId = Number(cmd.shop_id)
    const itemName = String(cmd.item || '').trim()
    const wantQty = Math.max(1, Number(cmd.qty || 1))
    if (cmd.check_owned !== false) {
      if (!this.bankLoaded) await this.requestBankLoad().catch(() => false)
      const ownedQty = getScopedItemQty(this._getConditionState(), itemName, 'total')
      if (ownedQty >= wantQty) {
        this.summary.skipped_steps += 1
        this.log(`[shop] skip beli "${itemName}" — sudah dimiliki (${ownedQty}/${wantQty})`)
        return
      }
    }

    const shopInfo = await this._loadShopInfo(client, shopId)
    if (this.stopping || !client.connected) return
    if (!shopInfo || !Array.isArray(shopInfo.items)) {
      throw new ScriptControlError(`Shop #${shopId} gagal dimuat dari server untuk membeli "${itemName}".`)
    }
    const targetKey = normalizeName(itemName)
    let shopItem = shopInfo.items.find((it) => normalizeName(it?.sName) === targetKey)
    if (!shopItem) {
      throw new ScriptControlError(`Item "${itemName}" tidak ditemukan di Shop #${shopId}.`)
    }

    const price = Number(shopItem.iCost ?? 0)
    const isAc = Number(shopItem.bCoins ?? 0) !== 0
    if (isAc) {
      const pending = {
        purchase_id: randomUUID(),
        shop_id: shopId,
        item_id: String(shopItem.ItemID ?? ''),
        shop_item_id: String(shopItem.ShopItemID ?? ''),
        item: String(shopItem.sName || itemName),
        price,
        currency: 'AC',
        qty: 1,
        requested_at: new Date().toISOString(),
      }
      this.pendingPurchase = pending
      this.summary.pending_purchase = pending
      this.summary.stage = `Menunggu konfirmasi beli ${pending.item} (${price} AC)`
      this.log(`[shop] JEDA PERSETUJUAN AC: "${pending.item}" harga ${price} AC (Shop #${shopId}). Pilih Setujui atau Batal di panel.`)
      await this.flush()

      const decision = await this._waitPurchaseDecision(pending)
      if (this.stopping || !client.connected) return
      if (!decision?.approve) {
        throw new ScriptControlError(`Pembelian AC "${pending.item}" (${price} AC) dibatalkan atau belum disetujui.`)
      }

      // Single-use approval verified: re-read shop price before sending buyItem
      const verifiedShop = await this._loadShopInfo(client, shopId)
      if (this.stopping || !client.connected) return
      const freshItem = Array.isArray(verifiedShop?.items)
        ? verifiedShop.items.find((it) => normalizeName(it?.sName) === targetKey)
        : null
      if (!freshItem) {
        throw new ScriptControlError(`Item "${pending.item}" hilang dari Shop #${shopId} saat verifikasi ulang. Pembelian dibatalkan.`)
      }
      const freshPrice = Number(freshItem.iCost ?? 0)
      const freshAc = Number(freshItem.bCoins ?? 0) !== 0
      if (freshPrice !== price || freshAc !== isAc) {
        throw new ScriptControlError(
          `Harga "${pending.item}" berubah (${price} AC -> ${freshPrice} ${freshAc ? 'AC' : 'Gold'}). Pembelian dibatalkan demi keamanan.`,
        )
      }
      shopItem = freshItem
    }

    const buyWait = this._waitFor(this.buyWaiters, 6000)
    client.sendXt('buyItem', this.roomId, String(shopItem.ItemID), shopId, String(shopItem.ShopItemID))
    const buyResult = await buyWait
    if (this.stopping || !client.connected) return
    if (!buyResult) {
      throw new ScriptControlError(`Konfirmasi pembelian "${shopItem.sName}" dari server tidak diterima.`)
    }
    const success = Number(buyResult.bitSuccess ?? 0) !== 0
    if (!success) {
      throw new ScriptControlError(`Pembelian "${shopItem.sName}" gagal: ${buyResult.strMessage || 'ditolak server'}`)
    }
    this.log(`[shop] berhasil membeli "${shopItem.sName}" (${price} ${isAc ? 'AC' : 'Gold'})`)
    this.refreshInventory()
    await this._abortableSleep(500)
  }

  async _executeCommands(client) {
    const cmds = this.commands.length > 0 ? this.commands : [{ type: 'delay', ms: 2000, label: 'Idle' }]
    let idx = 0
    const controlSteps = new Set()

    while (!this.stopping && client.connected) {
      if (idx >= cmds.length) {
        if (!this.loopScript) break
        idx = 0
        this.summary.script_restarts += 1
      }
      await this._abortableSleep(25)
      if (this.stopping || !client.connected) break
      const cmd = cmds[idx]
      const controlOnly = ['label', 'goto', 'require', 'custom'].includes(cmd.type) || cmd.type.startsWith('if_')
      if (!controlOnly) controlSteps.clear()
      else if (controlSteps.has(idx)) {
        throw new ScriptControlError("Script terjebak dalam siklus kondisi atau goto. Tambahkan aksi atau delay.")
      } else controlSteps.add(idx)
      this.summary.step = idx + 1
      this.summary.steps = cmds.length
      this.summary.stage = cmd.label || cmd.type
      this._refreshRequirements()

      if (cmd.type === 'require') {
        // Metadata step tracked in Requirement Tracker checklist
        idx += 1
      } else if (['if_item', 'if_bank', 'if_rep', 'if_gold', 'if_class', 'if_map', 'if_level', 'if_quest'].includes(cmd.type)) {
        const needsBank = cmd.type === 'if_bank' || (cmd.type === 'if_item' && cmd.scope === 'bank')
        if (needsBank && !this.bankLoaded && !await this.requestBankLoad()) {
          if (this.stopping || !client.connected) break
          throw new Error('Kondisi Bank tidak dapat diperiksa sebelum daftar Bank tersedia.')
        }
        if (cmd.type === 'if_quest') {
          if (cmd.quest_id && cmd.slot == null && !this.questMeta.has(String(cmd.quest_id))) {
            const metaWait = this._waitFor(this.questMetaWaiters, 3000)
            client.sendXt('getQuests', this.roomId, cmd.quest_id)
            await metaWait
            if (this.stopping || !client.connected) break
          }
          if (!this.userDataLoaded && this.userId) {
            const udWait = this._waitFor(this.userDataWaiters, 2500)
            client.sendXt('retrieveUserData', this.roomId, this.userId)
            await udWait
            if (this.stopping || !client.connected) break
          }
        }
        const result = evaluateCondition(cmd, this._getConditionState())
        if (result.unknown) {
          this.log(`[halt] ${result.reason}`)
          throw new ScriptControlError(result.reason)
        }
        if (result.matched && cmd.goto && this.labelIndex.has(String(cmd.goto))) {
          this.summary.skipped_steps += 1
          this.log(`[cond] TRUE (${result.label}) -> goto [${cmd.goto}]`)
          idx = this.labelIndex.get(String(cmd.goto))
        } else if (result.matched) {
          this.summary.skipped_steps += 1
          const skipCount = Math.max(0, Number(cmd.skip ?? 1))
          this.log(`[cond] TRUE (${result.label}) -> skip ${skipCount} step`)
          idx += skipCount + 1
        } else {
          this.log(`[cond] FALSE (${result.label}) -> lanjut`)
          idx += 1
        }
      } else if (cmd.type === 'bank_load') {
        const loaded = await this.requestBankLoad()
        if (!loaded && !this.stopping && client.connected) throw new Error('Daftar Bank belum terkonfirmasi.')
        idx += 1
      } else if (cmd.type === 'bank_in' || cmd.type === 'bank_out') {
        const confirmed = await this._moveNamedBankItem(cmd.type === 'bank_in' ? 'to_bank' : 'to_inventory', cmd.item)
        if (!confirmed && !this.stopping && client.connected) throw new Error(`Perubahan Bank belum terkonfirmasi: ${cmd.item}`)
        idx += 1
      } else if (cmd.type === 'join') {
        const cleanMap = normalizeMapName(cmd.map || 'battleon-99999')
        if (this.currentMap !== mapBase(cleanMap)) {
          await this._leaveCombatForTransfer(client)
          if (this.stopping || !client.connected) break
          this.lastTferAt = Date.now()
          const move = this._waitFor(this.moveWaiters, 7000, (map) => map === mapBase(cleanMap))
          client.sendXt('cmd', this.roomId, 'tfer', this.username, cleanMap)
          if (!await move && !this.stopping && client.connected) {
            throw new Error(`Perpindahan ke ${cleanMap} belum terkonfirmasi.`)
          }
          await this._abortableSleep(650)
        }
        idx += 1
      } else if (cmd.type === 'move') {
        await this._moveToCell(client, cmd.cell || 'Enter', cmd.pad || 'Spawn')
        idx += 1
      } else if (cmd.type === 'quest_accept') {
        client.sendXt('acceptQuest', this.roomId, cmd.quest_id || '0')
        await this._abortableSleep(550)
        idx += 1
      } else if (cmd.type === 'quest_complete') {
        const qid = String(cmd.quest_id || '0')
        this.activeTurnInQuestId = qid
        const turnIn = this._waitFor(this.turnInWaiters, 6000, (res) => !res?.questId || String(res.questId) === qid)
        client.sendXt('tryQuestComplete', this.roomId, qid, -1, 'false')
        const res = await turnIn
        this.activeTurnInQuestId = null
        if (this.stopping || !client.connected) break
        if (!res) {
          throw new ScriptControlError(`Konfirmasi turn-in Quest #${qid} tidak diterima server (timeout).`)
        }
        if (!res.ok) {
          throw new ScriptControlError(`Turn-in Quest #${qid} gagal: ${res.message || 'ditolak server'}`)
        }
        idx += 1
      } else if (cmd.type === 'get_map_item') {
        client.sendXt('getMapItem', this.roomId, String(cmd.map_item_id || '0'))
        this.log(`[map] ambil map item #${cmd.map_item_id}`)
        await this._abortableSleep(500)
        idx += 1
      } else if (cmd.type === 'buy_item') {
        await this._executeBuyItem(client, cmd)
        idx += 1
      } else if (cmd.type === 'kill') {
        await this._fightUntilKill(client, cmd.target || '*', 40000)
        idx += 1
      } else if (cmd.type === 'kill_for') {
        const needQty = Math.max(1, Number(cmd.qty || 1))
        if (String(cmd.scope).toLowerCase() === 'bank' && !this.bankLoaded && !await this.requestBankLoad()) {
          if (this.stopping || !client.connected) break
          throw new Error('Daftar Bank belum terkonfirmasi.')
        }
        const available = () => getScopedItemQty(this._getConditionState(), cmd.item, cmd.scope)
        if (available() >= needQty) {
          this.summary.skipped_steps += 1
        } else {
          for (let rounds = 0; available() < needQty && rounds < 25 && !this.stopping && client.connected; rounds += 1) {
            await this._fightUntilKill(client, cmd.target || '*', 35000)
            if (available() < needQty) await this._abortableSleep(500)
          }
          if (available() < needQty && !this.stopping && client.connected) {
            throw new Error(`Target ${cmd.item} belum cukup (${available()}/${needQty}).`)
          }
          if (available() >= needQty) this.log(`[farm] target ${cmd.item} tercapai (${available()}/${needQty})`)
        }
        idx += 1
      } else if (cmd.type === 'skill') {
        this.actionId += 1
        const mob = this._findMonster('*')
        if (mob) {
          if (mob.frame && mob.frame !== this.currentCell) {
            await this._moveToCell(client, mob.frame, 'Left')
          }
          const rawIdx = Number(cmd.index || 1)
          const mappedKey = rawIdx <= 1 ? 'aa' : `a${Math.min(4, rawIdx)}`
          client.sendXt('gar', this.roomId, this.actionId, `${mappedKey}>m:${mob.monMapId}`, 'wvz')
        }
        await this._abortableSleep(950)
        idx += 1
      } else if (cmd.type === 'get_drop') {
        const key = normalizeName(cmd.item_id || cmd.item)
        if (/^\d+$/.test(key)) this._requestDrop(key, this.dropMap.get(key)?.name)
        else {
          for (const [itemId, offer] of this.dropMap) {
            if (key === '*' || normalizeName(offer.name) === key) this._requestDrop(itemId, offer.name, offer)
          }
        }
        await this._abortableSleep(350)
        idx += 1
      } else if (cmd.type === 'delay') {
        await this._abortableSleep(Math.min(10000, Number(cmd.ms || 500)))
        idx += 1
      } else if (cmd.type === 'goto' && cmd.target && this.labelIndex.has(String(cmd.target))) {
        idx = this.labelIndex.get(String(cmd.target))
        this.summary.script_restarts += 1
      } else {
        idx += 1
      }

    }
    if (!this.stopping && !client.connected) {
      throw new Error('Koneksi socket ditutup oleh server.')
    }
  }
}
