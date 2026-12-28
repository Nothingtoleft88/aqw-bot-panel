<script setup>
import { ref, computed, onBeforeUnmount, nextTick, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import {
  RefreshCw, Play, Square, Search, ArrowLeft, Terminal, Coins, Shield, Package,
  Upload, X, Check, AlertTriangle, FileCode,
} from 'lucide-vue-next'
import AppShell from '@/components/AppShell.vue'
import BotStage from '@/components/BotStage.vue'
import { apiFetch } from '@/lib/api'
import { formatDuration, formatNumber } from '@/lib/format'
import { pushToast } from '@/lib/toast'

const CATEGORY_ORDER = [
  'Class', 'Armor', 'Helm', 'Cape', 'Sword', 'Axe', 'Dagger',
  'Gun', 'Mace', 'Polearm', 'Staff', 'Wand', 'Bow', 'Pet',
]
const RANK_THRESHOLDS = [0, 900, 3600, 10000, 22500, 44100, 78400, 129600, 202500, 302500]

const route = useRoute()
const router = useRouter()
const botId = computed(() => route.params.id)

const bot = ref(null)
const servers = ref([])
const scripts = ref([])
const characters = ref([])

const logs = ref([])
const lastSeq = ref(0)
const lastRunId = ref(null)
const logEl = ref(null)
const warning = ref('')

const gold = ref(0)
const goldCap = ref(100000000)
const acs = ref(0)
const bagSlots = ref(60)
const bankSlots = ref(100)
const items = ref([])
const bankItems = ref([])
const tempItems = ref([])
const reputation = ref([])
const loadingInv = ref(true)
const invError = ref('')
const invTab = ref('inv') // 'inv' | 'bank' | 'temp'
const bankBusy = ref(false)
const nearGoldCap = ref(false)
const nearBagFull = ref(false)

const repSearch = ref('')
const invSearch = ref('')
const invCategory = ref('Semua')
const sseConnected = ref(false)
let sseSource = null

// Start form state
const scriptMode = ref('saved') // 'saved' | 'file'
const scriptCategory = ref('Semua')
const scriptSearch = ref('')
const formServer = ref('')
const formScriptId = ref(null)
const formCharacterId = ref(null)
const formUsername = ref('')
const formPassword = ref('')
const formSaveToVault = ref(false)
const formClass = ref('')
const formCombatMode = ref('auto')
const formAutoEnhance = ref(false)
const formEnhanceType = ref('auto')
const formStopItem = ref('')
const formStopQty = ref(1)
const formLoop = ref(true)
const formAllowSell = ref(false)
const formReconnect = ref(true)
const formDropMode = ref('all')
const formDropWhitelist = ref('')
const formDropBlacklist = ref('')
const formAutoBankAc = ref(false)
const formWatchdogSec = ref(180)
const formAutoServerHop = ref(true)

// File upload state
const fileInput = ref(null)
const dragOver = ref(false)
const uploadedFileName = ref('')
const uploadedFileSize = ref(0)
const uploadedFileRaw = ref('')
const uploadedInfo = ref(null)
const uploadError = ref('')
const checkingFile = ref(false)

// Class fetch state
const fetchedClasses = ref(null)
const fetchingClasses = ref(false)
const classMsg = ref('')

const busy = ref(false)
const purchaseBusy = ref(false)
const error = ref('')
const loading = ref(true)
let liveTimer = null
let page = null
let inventoryRequest = 0
let uploadRequest = 0
let monitorRevision = 0

const isRunning = computed(() => bot.value?.status === 'running')
const summary = computed(() => bot.value?.latest_run?.summary || {})
const stepCurrent = computed(() => Number(summary.value.step) || 0)
const stepTotal = computed(() => Math.max(1, Number(summary.value.steps) || 1))
const stepPercent = computed(() => Math.min(100, Math.round((stepCurrent.value / stepTotal.value) * 100)))

const statusLabel = computed(() => {
  if (isRunning.value) return 'Berjalan'
  if (!bot.value?.latest_run) return 'Belum dijalankan'
  return 'Berhenti'
})

const scriptCategories = computed(() => {
  const order = ['Story', 'Class', 'Reputation', 'Farming', 'Endgame', 'Daily', 'Custom']
  const present = Array.from(new Set(scripts.value.map((s) => s.category || 'Custom')))
  present.sort((a, b) => {
    const ia = order.indexOf(a)
    const ib = order.indexOf(b)
    if (ia !== -1 && ib !== -1) return ia - ib
    if (ia !== -1) return -1
    if (ib !== -1) return 1
    return a.localeCompare(b)
  })
  return ['Semua', ...present]
})

const filteredScripts = computed(() => {
  const q = scriptSearch.value.trim().toLowerCase()
  return scripts.value.filter((s) => {
    const cat = s.category || 'Custom'
    const matchCat = scriptCategory.value === 'Semua' || cat === scriptCategory.value
    const matchQ = !q || s.name.toLowerCase().includes(q) || cat.toLowerCase().includes(q)
    return matchCat && matchQ
  })
})

const selectedCharacter = computed(() =>
  characters.value.find(
    (c) =>
      c.id === formCharacterId.value ||
      (formUsername.value.trim() && c.username.toLowerCase() === formUsername.value.trim().toLowerCase()),
  ) || null,
)

const availableClasses = computed(() => {
  if (fetchedClasses.value) return fetchedClasses.value
  return selectedCharacter.value?.classes || []
})

const readiness = computed(() => [
  {
    ready: bot.value?.engine_mode === 'simulator' || Boolean(formUsername.value.trim()),
    label: 'Akun AQW',
    missing: 'Isi nama akun AQW.',
  },
  {
    ready: scriptMode.value === 'file'
      ? Boolean(uploadedFileRaw.value && uploadedInfo.value && !uploadError.value)
      : scripts.value.some((script) => script.id === formScriptId.value),
    label: 'Script',
    missing: scriptMode.value === 'file' ? 'Pilih file yang lulus validasi.' : 'Pilih script yang tersedia.',
  },
])
const canStart = computed(() => !busy.value && !checkingFile.value && readiness.value.every((row) => row.ready))

watch(() => summary.value.pending_purchase?.purchase_id, (id) => {
  const pending = summary.value.pending_purchase
  if (id && pending) {
    pushToast(`Konfirmasi diperlukan untuk ${pending.item} (${formatNumber(pending.price)} AC). Buka Hasil sesi ini.`, 'info', 8000)
  }
})

const sessionDrops = computed(() => {
  const arr = Array.isArray(summary.value.items) ? [...summary.value.items] : []
  return arr.sort((a, b) => (Number(b.quantity) || 0) - (Number(a.quantity) || 0))
})

const sessionReps = computed(() =>
  Array.isArray(summary.value.reputation) ? summary.value.reputation : [],
)

const sessionRequirements = computed(() =>
  Array.isArray(summary.value.requirements) ? summary.value.requirements : [],
)

const playerProgress = computed(() => {
  const level = summary.value.player_level ?? bot.value?.player_level ?? selectedCharacter.value?.player_level ?? null
  const exp = summary.value.player_exp ?? bot.value?.player_exp ?? selectedCharacter.value?.player_exp ?? null
  const expToLevel = summary.value.player_exp_to_level ?? bot.value?.player_exp_to_level ?? selectedCharacter.value?.player_exp_to_level ?? null
  const sessionExp = Number(summary.value.exp || 0)
  const hasBar = exp != null && expToLevel != null && Number(expToLevel) > 0
  const maxLevel = Number(level) >= 100
  const percent = maxLevel
    ? 100
    : (hasBar ? Math.min(100, Math.round((Number(exp) / Number(expToLevel)) * 100)) : null)
  const remaining = hasBar ? Math.max(0, Number(expToLevel) - Number(exp)) : null
  return { level, exp, expToLevel, sessionExp, hasBar, maxLevel, percent, remaining }
})

const classProgress = computed(() => {
  const direct = summary.value.active_class || bot.value?.active_class || selectedCharacter.value?.active_class
  if (direct && direct.name) {
    const currentCp = Number(direct.current_cp ?? 0)
    const requiredCp = Math.max(1, Number(direct.required_cp ?? 900))
    const maxed = Boolean(direct.maxed || Number(direct.rank) >= 10)
    const percent = maxed
      ? 100
      : (direct.percent != null ? Number(direct.percent) : Math.min(100, Math.round((currentCp / requiredCp) * 100)))
    return {
      ...direct,
      current_cp: currentCp,
      required_cp: requiredCp,
      remaining_cp: maxed ? 0 : Math.max(0, Number(direct.remaining_cp ?? (requiredCp - currentCp))),
      percent,
      maxed,
      gained: Number(direct.gained || 0),
    }
  }
  const invClass =
    items.value.find((i) => (i.type === 'Class' || String(i.slot || '').toLowerCase() === 'ar') && i.equipped) ||
    (formClass.value ? items.value.find((i) => i.type === 'Class' && i.name.toLowerCase() === formClass.value.toLowerCase()) : null) ||
    items.value.find((i) => i.type === 'Class')
  if (invClass) return deriveClassProgress(invClass.name, invClass.quantity || 0, Boolean(invClass.equipped), 0)
  const listCls =
    availableClasses.value.find((c) => c.equipped) ||
    (formClass.value ? availableClasses.value.find((c) => c.name.toLowerCase() === formClass.value.toLowerCase()) : null) ||
    availableClasses.value[0]
  if (listCls) {
    const rawCp = listCls.cp != null ? listCls.cp : (listCls.rank ? RANK_THRESHOLDS[Math.max(0, Math.min(9, Number(listCls.rank) - 1))] : 0)
    return deriveClassProgress(listCls.name, rawCp, Boolean(listCls.equipped), 0)
  }
  return null
})

const goldCapPercent = computed(() =>
  Math.min(100, Math.round((Number(gold.value || 0) / Math.max(1, Number(goldCap.value || 100000000))) * 100)),
)

const bagPercent = computed(() =>
  Math.min(100, Math.round((items.value.length / Math.max(1, Number(bagSlots.value || 60))) * 100)),
)

const activeStorageItems = computed(() => {
  if (invTab.value === 'bank') return bankItems.value
  if (invTab.value === 'temp') return tempItems.value
  return items.value
})

const filteredReputation = computed(() => {
  const q = repSearch.value.trim().toLowerCase()
  if (!q) return reputation.value
  return reputation.value.filter((r) => r.name.toLowerCase().includes(q))
})

function classRankFromValue(qty) {
  const n = Math.max(0, Number(qty) || 0)
  let rank = 1
  for (let i = 1; i < RANK_THRESHOLDS.length; i++) {
    if (n >= RANK_THRESHOLDS[i]) rank = i + 1
  }
  return rank
}

function deriveClassProgress(name, rawCp = 0, equipped = false, gained = 0) {
  const cp = Math.max(0, Math.min(302500, Math.trunc(Number(rawCp || 0))))
  const rank = classRankFromValue(cp)
  const baseCp = RANK_THRESHOLDS[rank - 1] || 0
  const nextCp = rank >= 10 ? 302500 : RANK_THRESHOLDS[rank]
  const currentCp = rank >= 10 ? nextCp : Math.max(0, cp - baseCp)
  const requiredCp = rank >= 10 ? nextCp : Math.max(1, nextCp - baseCp)
  const maxed = rank >= 10
  return {
    name: String(name || 'Unknown Class'),
    equipped: Boolean(equipped),
    rank,
    cp,
    base_cp: baseCp,
    next_cp: nextCp,
    current_cp: currentCp,
    required_cp: requiredCp,
    remaining_cp: maxed ? 0 : Math.max(0, requiredCp - currentCp),
    maxed,
    percent: maxed ? 100 : Math.min(100, Math.round((currentCp / requiredCp) * 100)),
    gained: Math.max(0, Math.trunc(Number(gained || 0))),
  }
}

const itemCategories = computed(() => {
  const types = Array.from(new Set(activeStorageItems.value.map((i) => i.type || 'Lainnya')))
  types.sort((a, b) => {
    const ia = CATEGORY_ORDER.indexOf(a)
    const ib = CATEGORY_ORDER.indexOf(b)
    if (ia !== -1 && ib !== -1) return ia - ib
    if (ia !== -1) return -1
    if (ib !== -1) return 1
    return a.localeCompare(b)
  })
  return ['Semua', ...types]
})

const groupedInventory = computed(() => {
  const q = invSearch.value.trim().toLowerCase()
  const filtered = activeStorageItems.value.filter((item) => {
    const t = item.type || 'Lainnya'
    const matchCat = invCategory.value === 'Semua' || t === invCategory.value
    const matchQ = !q || item.name.toLowerCase().includes(q)
    return matchCat && matchQ
  })

  const map = new Map()
  for (const item of filtered) {
    const t = item.type || 'Lainnya'
    if (!map.has(t)) map.set(t, [])
    map.get(t).push(item)
  }

  return Array.from(map.entries())
    .sort(([a], [b]) => {
      const ia = CATEGORY_ORDER.indexOf(a)
      const ib = CATEGORY_ORDER.indexOf(b)
      if (ia !== -1 && ib !== -1) return ia - ib
      if (ia !== -1) return -1
      if (ib !== -1) return 1
      return a.localeCompare(b)
    })
    .map(([type, list]) => ({
      type,
      items: list.sort((a, b) => a.name.localeCompare(b.name)),
    }))
})

function syncFormFromBot(b) {
  if (!b) return
  formServer.value = b.server || ''
  formScriptId.value = b.script_id || scripts.value[0]?.id || null
  formCharacterId.value = b.character_id || characters.value[0]?.id || null
  const linked = characters.value.find((c) => c.id === formCharacterId.value)
  formUsername.value = linked?.username || (b.aqw_user && b.aqw_user !== '-' ? b.aqw_user : '')
  formPassword.value = ''
  formClass.value = b.selected_class || ''
  formCombatMode.value = b.combat_mode || 'auto'
  formAutoEnhance.value = Boolean(b.auto_enhance)
  formEnhanceType.value = b.enhance_type || 'auto'
  formStopItem.value = b.stop_item || ''
  formStopQty.value = Number(b.stop_qty || 1)
  formLoop.value = b.loop_script !== false
  formAllowSell.value = Boolean(b.allow_sell)
  formReconnect.value = b.auto_reconnect !== false
  formDropMode.value = b.drop_mode === 'whitelist' ? 'whitelist' : 'all'
  formDropWhitelist.value = b.drop_whitelist || ''
  formDropBlacklist.value = b.drop_blacklist || ''
  formAutoBankAc.value = Boolean(b.auto_bank_ac)
  formWatchdogSec.value = Number(b.watchdog_timeout_sec || 180)
  formAutoServerHop.value = b.auto_server_hop !== false
  if (scripts.value.length === 0) scriptMode.value = 'file'
}

watch(formCharacterId, (val) => {
  const ch = characters.value.find((c) => c.id === val)
  if (ch) formUsername.value = ch.username
  fetchedClasses.value = null
  classMsg.value = ''
  if (formClass.value && !availableClasses.value.some((c) => c.name === formClass.value)) {
    formClass.value = ''
  }
})

watch(formUsername, () => {
  fetchedClasses.value = null
  classMsg.value = ''
})

watch(formScriptId, (val) => {
  const sc = scripts.value.find((s) => s.id === val)
  if (!sc) return
  if (['Reputation', 'Class', 'Farming', 'Endgame'].includes(sc.category)) {
    formLoop.value = true
    formReconnect.value = true
  } else if (sc.category === 'Story') {
    formLoop.value = false
  }
})

function current(scope) {
  return scope !== null && page === scope && !scope.signal.aborted
}

function clearLiveTimer() {
  if (liveTimer !== null) clearTimeout(liveTimer)
  liveTimer = null
}

function scheduleNextPoll(scope) {
  if (!current(scope)) return
  clearLiveTimer()
  if (sseConnected.value) return
  liveTimer = setTimeout(async () => {
    await Promise.all([pollLive(scope), loadBankAndInventory(scope)])
    scheduleNextPoll(scope)
  }, isRunning.value ? 2500 : 12000)
}

function closeSse() {
  sseSource?.close()
  sseSource = null
  sseConnected.value = false
}

function runOf(payload) {
  return Number(payload?.latest_run?.id) || null
}

function showBot(payload) {
  if (!payload) return false
  const nextRun = runOf(payload)
  if (lastRunId.value && (!nextRun || nextRun < lastRunId.value)) return false
  if (lastRunId.value !== nextRun) {
    lastRunId.value = nextRun
    lastSeq.value = 0
    logs.value = []
  }
  bot.value = payload
  return true
}

async function addLogs(scope, runId, lines) {
  if (!current(scope) || Number(runId) !== lastRunId.value || !Array.isArray(lines) || !lines.length) return
  const nearBottom = !logEl.value || logEl.value.scrollHeight - logEl.value.scrollTop - logEl.value.clientHeight <= 32
  const bySeq = new Map(logs.value.map((line) => [Number(line.seq), line]))
  for (const line of lines) {
    const seq = Number(line?.seq)
    if (seq > 0) bySeq.set(seq, line)
  }
  logs.value = [...bySeq.entries()].sort(([a], [b]) => a - b).slice(-500).map(([, line]) => line)
  lastSeq.value = Number(logs.value.at(-1)?.seq) || 0
  if (nearBottom) {
    await nextTick()
    if (current(scope) && logEl.value) logEl.value.scrollTop = logEl.value.scrollHeight
  }
}

function openSse(scope) {
  if (!current(scope) || typeof EventSource === 'undefined') return
  closeSse()
  const src = new EventSource(`/api/bots/${scope.id}/stream`)
  sseSource = src
  const active = () => current(scope) && sseSource === src
  const on = (type, handler) => src.addEventListener(type, (event) => {
    if (!active()) return
    let data
    try { data = JSON.parse(event.data) }
    catch { return }
    handler(data)
  })
  src.addEventListener('open', () => {
    if (!active()) return
    sseConnected.value = true
    clearLiveTimer()
  })
  on('snapshot', (data) => {
    if (!showBot(data.bot)) return
    monitorRevision++
    void addLogs(scope, runOf(data.bot), data.lines)
    void loadBankAndInventory(scope)
  })
  on('log', (data) => { void addLogs(scope, data.run_id, [data.line]) })
  on('logs', (data) => { void addLogs(scope, data.run_id, data.lines) })
  on('summary', (data) => {
    if (!bot.value?.latest_run || Number(data.run_id) !== lastRunId.value) return
    monitorRevision++
    bot.value = {
      ...bot.value,
      latest_run: { ...bot.value.latest_run, summary: data.summary },
    }
  })
  on('status', (data) => {
    const previous = lastRunId.value
    if (!showBot(data.bot)) return
    monitorRevision++
    if (previous !== lastRunId.value) void pollLive(scope, true)
    void loadBankAndInventory(scope)
  })
  on('inventory', () => { void loadBankAndInventory(scope) })
  src.onerror = () => {
    if (!active()) return
    sseConnected.value = false
    if (liveTimer === null) scheduleNextPoll(scope)
  }
}

async function loadBankAndInventory(scope = page) {
  if (!current(scope)) return
  const request = ++inventoryRequest
  try {
    const snapshot = await apiFetch(`/api/bots/${scope.id}/bank`, { signal: scope.signal })
    if (!current(scope) || request !== inventoryRequest) return
    gold.value = Number(snapshot.gold ?? 0)
    goldCap.value = Number(snapshot.gold_cap || 100000000)
    acs.value = Number(snapshot.acs ?? 0)
    bagSlots.value = Number(snapshot.bag_slots || 60)
    bankSlots.value = Number(snapshot.bank_slots || 100)
    items.value = snapshot.items || []
    bankItems.value = snapshot.bank || []
    tempItems.value = snapshot.temp_inventory || []
    reputation.value = snapshot.reputation || []
    nearGoldCap.value = Boolean(snapshot.near_gold_cap)
    nearBagFull.value = Boolean(snapshot.near_bag_full)
    invError.value = ''
  } catch (err) {
    if (current(scope) && request === inventoryRequest) invError.value = err.message
  } finally {
    if (current(scope) && request === inventoryRequest) loadingInv.value = false
  }
}

const canMoveBank = computed(() => isRunning.value || bot.value?.engine_mode === 'simulator')

async function bankAction(action, item = null) {
  const scope = page
  if (!current(scope) || bankBusy.value || (action !== 'load_bank' && !canMoveBank.value)) return
  bankBusy.value = true
  try {
    const res = await apiFetch(`/api/bots/${scope.id}/bank-action`, {
      signal: scope.signal,
      method: 'POST',
      body: JSON.stringify({ action, item_id: item?.item_id, char_item_id: item?.char_item_id }),
    })
    if (!current(scope)) return
    if (!res?.ok) throw new Error(res?.error || 'Operasi Bank belum dikonfirmasi.')
    if (action === 'auto_bank_ac') {
      pushToast(`Auto-bank AC: ${res.moved || 0} item dipindah ke Bank.`)
    } else if (action === 'to_bank') {
      pushToast(`${item?.name || 'Item'} dipindah ke Bank.`)
    } else if (action === 'to_inv') {
      pushToast(`${item?.name || 'Item'} ditarik ke Inventory.`)
    } else {
      pushToast(res.message || 'Bank diperbarui.')
    }
    await loadBankAndInventory(scope)
  } catch (err) {
    if (current(scope)) pushToast(err.message, 'error')
  } finally {
    if (current(scope)) bankBusy.value = false
  }
}

async function loadInitial(scope) {
  try {
    const res = await apiFetch(`/api/bots/${scope.id}`, { signal: scope.signal })
    if (!current(scope)) return
    showBot(res.bot)
    servers.value = res.servers || []
    scripts.value = res.scripts || []
    characters.value = res.characters || []
    syncFormFromBot(res.bot)
    await Promise.all([pollLive(scope, true), loadBankAndInventory(scope)])
    openSse(scope)
    scheduleNextPoll(scope)
  } catch (err) {
    if (current(scope)) error.value = err.message
  } finally {
    if (current(scope)) loading.value = false
  }
}

async function pollLive(scope, reset = false) {
  if (!current(scope) || !bot.value) return
  const revision = monitorRevision
  const query = new URLSearchParams({ after: reset ? '0' : String(lastSeq.value) })
  if (lastRunId.value) query.set('run', String(lastRunId.value))
  try {
    const res = await apiFetch(`/api/bots/${scope.id}/live?${query}`, { signal: scope.signal })
    if (!current(scope)) return
    if (revision === monitorRevision && showBot(res.bot)) {
      monitorRevision++
      warning.value = res.warning || ''
    }
    await addLogs(scope, runOf(res.bot), res.lines)
  } catch (err) {
    if (current(scope) && !sseConnected.value) warning.value = err.message
  }
}

async function loadInventory(askWorker = false) {
  const scope = page
  if (!current(scope)) return
  loadingInv.value = true
  try {
    if (askWorker && bot.value?.engine_mode !== 'simulator' && isRunning.value) {
      const res = await apiFetch(`/api/bots/${scope.id}/refresh-inventory`, { method: 'POST', signal: scope.signal })
      if (!res?.worker_notified) throw new Error('Worker belum siap menyegarkan inventory.')
    }
    await loadBankAndInventory(scope)
  } catch (err) {
    if (current(scope)) {
      invError.value = err.message
      loadingInv.value = false
    }
  }
}

async function handleSelectedFile(file) {
  const scope = page
  const request = ++uploadRequest
  const valid = () => current(scope) && request === uploadRequest
  if (!current(scope)) return
  checkingFile.value = false
  uploadError.value = ''
  uploadedInfo.value = null
  uploadedFileRaw.value = ''
  if (!file) return

  if (!/\.(gbot|json|txt)$/i.test(file.name)) {
    uploadError.value = 'Pilih file .gbot atau .json.'
    return
  }
  if (file.size > 1024 * 1024) {
    uploadError.value = 'Ukuran file maksimal 1 MB.'
    return
  }

  checkingFile.value = true
  uploadedFileName.value = file.name
  uploadedFileSize.value = Math.max(1, Math.round(file.size / 1024))
  try {
    const raw = await file.text()
    if (!valid()) return
    const check = await apiFetch('/api/scripts/check', {
      signal: scope.signal,
      method: 'POST',
      body: JSON.stringify({ filename: file.name, raw_content: raw }),
    })
    if (!valid()) return
    if (check.rejected) {
      uploadError.value = check.reason || 'Script belum didukung.'
    } else {
      uploadedFileRaw.value = raw
      uploadedInfo.value = check
    }
  } catch (err) {
    if (valid()) uploadError.value = err.message || 'Gagal memeriksa script.'
  } finally {
    if (valid()) checkingFile.value = false
  }
}

function onFileInputChange(e) {
  const file = e.target.files?.[0]
  handleSelectedFile(file)
  e.target.value = ''
}

function onDropFile(e) {
  dragOver.value = false
  const file = e.dataTransfer?.files?.[0]
  handleSelectedFile(file)
}

function clearUploadedFile() {
  uploadRequest++
  checkingFile.value = false
  uploadedFileName.value = ''
  uploadedFileSize.value = 0
  uploadedFileRaw.value = ''
  uploadedInfo.value = null
  uploadError.value = ''
}

async function refreshServerList() {
  const scope = page
  if (!current(scope)) return
  try {
    const res = await apiFetch('/api/servers?refresh=1', { signal: scope.signal })
    if (!current(scope)) return
    servers.value = res.servers || servers.value
    pushToast(res.live ? 'Jumlah pemain server diperbarui.' : 'Server AQW offline, memakai daftar cadangan.')
  } catch (err) {
    if (current(scope)) pushToast(err.message, 'error')
  }
}

async function fetchClasses() {
  const scope = page
  if (!current(scope) || fetchingClasses.value) return
  const u = formUsername.value.trim()
  const p = formPassword.value
  const hasSavedPassword = Boolean(selectedCharacter.value?.has_password)

  if (!u) {
    classMsg.value = 'Isi Username AQW dulu.'
    return
  }
  if (!p && !hasSavedPassword) {
    classMsg.value = 'Isi Password AQW dulu untuk narik class asli dari server AQW (atau centang Simpan ke Vault saat login).'
    return
  }

  fetchingClasses.value = true
  classMsg.value = 'Login sebentar ke AQW untuk membaca class (10–30 detik)...'
  try {
    const res = await apiFetch(`/api/bots/${scope.id}/classes`, {
      signal: scope.signal,
      method: 'POST',
      body: JSON.stringify({
        character_id: formCharacterId.value,
        username: u,
        password: p,
        server: formServer.value,
        save_to_vault: formSaveToVault.value,
      }),
    })
    if (!current(scope)) return
    fetchedClasses.value = res.classes || []
    if (res.live) {
      pushToast(`Sinkron AQW berhasil: ${fetchedClasses.value.length} class & ${res.items_count || 0} item.`)
      classMsg.value =
        fetchedClasses.value.length > 0
          ? `${fetchedClasses.value.length} class asli ditemukan dari ${res.username} (${res.server}).`
          : 'Karakter ini belum punya class di inventory.'
      const detail = await apiFetch(`/api/bots/${scope.id}`, { signal: scope.signal })
      if (!current(scope)) return
      characters.value = detail.characters || []
      formCharacterId.value = res.character_id
      await loadBankAndInventory(scope)
    } else {
      classMsg.value =
        fetchedClasses.value.length > 0
          ? `${fetchedClasses.value.length} class (cache lokal). Isi password AQW untuk ambil data asli.`
          : 'Karakter ini belum punya class di cache.'
    }
  } catch (err) {
    if (current(scope)) {
      classMsg.value = err.message
      pushToast(err.message, 'error')
    }
  } finally {
    if (current(scope)) fetchingClasses.value = false
  }
}

async function start() {
  const scope = page
  if (!current(scope) || !canStart.value) return
  busy.value = true
  error.value = ''
  try {
    const body = {
      server: formServer.value || '',
      character_id: formCharacterId.value,
      username: formUsername.value.trim(),
      password: formPassword.value,
      save_to_vault: formSaveToVault.value,
      selected_class: formClass.value,
      combat_mode: formCombatMode.value,
      auto_enhance: formAutoEnhance.value,
      enhance_type: formEnhanceType.value,
      stop_item: formStopItem.value.trim(),
      stop_qty: Math.max(1, Number(formStopQty.value) || 1),
      loop_script: formLoop.value,
      allow_sell: formAllowSell.value,
      auto_reconnect: formReconnect.value,
      drop_mode: formDropMode.value,
      drop_whitelist: formDropWhitelist.value,
      drop_blacklist: formDropBlacklist.value,
      auto_bank_ac: formAutoBankAc.value,
      watchdog_timeout_sec: Math.max(30, Number(formWatchdogSec.value) || 180),
      auto_server_hop: formAutoServerHop.value,
    }
    if (scriptMode.value === 'file') {
      body.inline_raw_content = uploadedFileRaw.value
      body.inline_filename = uploadedFileName.value
    } else {
      body.script_id = formScriptId.value
    }

    const res = await apiFetch(`/api/bots/${scope.id}/start`, {
      signal: scope.signal,
      method: 'POST',
      body: JSON.stringify(body),
    })
    if (!current(scope)) return
    if (showBot(res.bot)) monitorRevision++
    formPassword.value = ''
    pushToast(`${bot.value.label} dimulai.`)
    await Promise.all([pollLive(scope, true), loadBankAndInventory(scope)])
    scheduleNextPoll(scope)
  } catch (err) {
    if (current(scope)) {
      error.value = err.message
      pushToast(err.message, 'error')
    }
  } finally {
    if (current(scope)) busy.value = false
  }
}

async function stop() {
  const scope = page
  if (!current(scope) || busy.value) return
  busy.value = true
  error.value = ''
  try {
    const res = await apiFetch(`/api/bots/${scope.id}/stop`, {
      signal: scope.signal,
      method: 'POST',
      body: JSON.stringify({ reason: 'Dihentikan dari monitor panel' }),
    })
    if (!current(scope)) return
    if (showBot(res.bot)) monitorRevision++
    pushToast(`${bot.value.label} dihentikan.`)
    await Promise.all([pollLive(scope), loadBankAndInventory(scope)])
    scheduleNextPoll(scope)
  } catch (err) {
    if (current(scope)) {
      error.value = err.message
      pushToast(err.message, 'error')
    }
  } finally {
    if (current(scope)) busy.value = false
  }
}

async function respondPurchase(approve) {
  const scope = page
  const pending = summary.value?.pending_purchase
  if (!current(scope) || !pending || purchaseBusy.value) return
  purchaseBusy.value = true
  error.value = ''
  try {
    const res = await apiFetch(`/api/bots/${scope.id}/purchase-decision`, {
      signal: scope.signal,
      method: 'POST',
      body: JSON.stringify({
        purchase_id: pending.purchase_id,
        approve: Boolean(approve),
      }),
    })
    if (!current(scope)) return
    pushToast(
      approve ? `Pembelian "${pending.item}" (${pending.price} AC) disetujui.` : `Pembelian "${pending.item}" dibatalkan.`,
      approve ? 'info' : 'error',
    )
    if (res?.ok) await pollLive(scope)
  } catch (err) {
    if (current(scope)) {
      error.value = err.message
      pushToast(err.message, 'error')
    }
  } finally {
    if (current(scope)) purchaseBusy.value = false
  }
}

function closePage() {
  page?.controller.abort()
  page = null
  closeSse()
  clearLiveTimer()
}

watch(botId, (id) => {
  closePage()
  if (!id) return
  const controller = new AbortController()
  page = { id, controller, signal: controller.signal }
  bot.value = null
  warning.value = ''
  error.value = ''
  loading.value = true
  loadingInv.value = true
  busy.value = false
  bankBusy.value = false
  fetchingClasses.value = false
  fetchedClasses.value = null
  classMsg.value = ''
  formPassword.value = ''
  lastSeq.value = 0
  lastRunId.value = null
  logs.value = []
  clearUploadedFile()
  void loadInitial(page)
}, { immediate: true })

onBeforeUnmount(closePage)
</script>

<template>
  <AppShell :title="bot?.label || 'Detail Bot'">
    <div class="flex flex-col gap-4">
      <div class="flex items-center justify-between gap-2">
        <button type="button" class="btn-outline px-3 py-1.5 text-xs" @click="router.push('/dashboard')">
          <ArrowLeft class="h-3.5 w-3.5" />
          <span>Kembali ke Bot Saya</span>
        </button>
        <span class="flex items-center gap-2 text-xs text-[#b8aa97]">
          <span
            class="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold"
            :class="sseConnected ? 'border-emerald-600/70 bg-emerald-950/60 text-emerald-300' : 'border-[#5d4c32]/70 bg-black/40 text-[#b8aa97]'"
          >
            <span class="h-1.5 w-1.5 rounded-full" :class="sseConnected ? 'bg-emerald-400 animate-pulse' : 'bg-[#b8aa97]'" />
            {{ sseConnected ? 'LIVE SSE' : 'Polling' }}
          </span>
          Mode engine: <code class="text-[#f9db85]">{{ bot?.engine_mode || 'simulator' }}</code>
        </span>
      </div>

      <p v-if="error" class="rounded border border-red-700/70 bg-red-950/60 px-3 py-2 text-sm text-red-200">
        {{ error }}
      </p>

      <div v-if="loading" class="panel p-8 text-center text-sm text-[#b8aa97]">
        Memuat monitor bot...
      </div>

      <template v-else-if="bot">
        <!-- Status Card -->
        <section class="panel p-5 space-y-4">
          <div class="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 class="font-display text-xl font-bold text-[#e6b333]">
                {{ bot.label }} — {{ statusLabel }}
              </h2>
              <p class="mt-0.5 text-xs text-[#b8aa97]">
                <template v-if="isRunning">
                  Aktif selama {{ formatDuration(bot.uptime_seconds) }} • Tanpa batas waktu
                </template>
                <template v-else-if="bot.latest_run?.stop_reason">
                  Terakhir berhenti: {{ bot.latest_run.stop_reason }}
                </template>
                <template v-else>
                  Siap dijalankan • Tanpa batas waktu
                </template>
              </p>
            </div>

            <button
              v-if="isRunning"
              type="button"
              class="btn-danger px-4 py-2 text-sm font-semibold"
              :disabled="busy"
              @click="stop"
            >
              <Square class="h-4 w-4" />
              <span>Stop bot</span>
            </button>
          </div>

          <BotStage
            :status="bot.status"
            :stage="summary.stage || ''"
            :has-run="Boolean(bot.latest_run)"
            :warning="warning"
            :target="summary.target || null"
          />

          <dl class="grid gap-3 sm:grid-cols-3 text-sm">
            <div class="rounded-md border border-[#5d4c32]/70 bg-black/35 px-3 py-2.5">
              <dt class="text-xs text-[#b8aa97]">Akun</dt>
              <dd class="mt-0.5 font-semibold text-[#f1eadb] truncate">{{ bot.aqw_user }}</dd>
            </div>
            <div class="rounded-md border border-[#5d4c32]/70 bg-black/35 px-3 py-2.5">
              <dt class="text-xs text-[#b8aa97]">Script</dt>
              <dd class="mt-0.5 font-semibold text-[#f1eadb] truncate">{{ bot.script_name }}</dd>
            </div>
            <div class="rounded-md border border-[#5d4c32]/70 bg-black/35 px-3 py-2.5">
              <dt class="text-xs text-[#b8aa97]">Status</dt>
              <dd class="mt-0.5 font-semibold" :class="isRunning ? 'text-emerald-400' : 'text-[#b8aa97]'">
                {{ bot.latest_run?.state || bot.status }}
              </dd>
            </div>
          </dl>

          <!-- Always-visible Player EXP & Class Rank Progress Bars -->
          <div class="grid gap-3 sm:grid-cols-2">
            <div class="rounded-md border border-[#5d4c32]/70 bg-black/35 p-3 space-y-1.5">
              <div class="flex items-center justify-between gap-2">
                <span class="text-xs font-semibold text-[#f9db85]">EXP Player</span>
                <span class="rounded bg-[#3c3120] px-2 py-0.5 text-[11px] font-bold text-[#f9db85]">
                  Lv. {{ playerProgress.level ?? '—' }}
                </span>
              </div>
              <div class="flex items-baseline justify-between gap-2 text-xs">
                <span class="font-semibold text-[#f1eadb]">
                  <template v-if="playerProgress.hasBar">
                    {{ formatNumber(playerProgress.exp) }} / {{ formatNumber(playerProgress.expToLevel) }} EXP
                  </template>
                  <template v-else-if="playerProgress.exp != null">
                    {{ formatNumber(playerProgress.exp) }} EXP
                  </template>
                  <template v-else>
                    Menunggu data EXP server
                  </template>
                </span>
                <span class="font-semibold text-[#f9db85]">
                  {{ playerProgress.percent != null ? `${playerProgress.percent}%` : '—' }}
                </span>
              </div>
              <div class="h-2 w-full overflow-hidden rounded-full bg-black/60 border border-[#5d4c32]/40">
                <div
                  class="h-full rounded-full bg-gradient-to-r from-[#d49a24] to-[#f9db85] transition-all"
                  :style="{ width: `${playerProgress.percent ?? 0}%` }"
                />
              </div>
              <div class="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#b8aa97]">
                <span v-if="playerProgress.maxLevel" class="text-emerald-400 font-medium">Level Maksimal (100)</span>
                <span v-else-if="playerProgress.remaining != null">Sisa ke Lv. {{ (Number(playerProgress.level || 0) + 1) }}: {{ formatNumber(playerProgress.remaining) }} EXP</span>
                <span v-else>Tekan Ambil daftar class / Start untuk sync</span>
                <span v-if="playerProgress.sessionExp > 0" class="font-medium text-emerald-400">
                  +{{ formatNumber(playerProgress.sessionExp) }} sesi
                </span>
              </div>
            </div>

            <div class="rounded-md border border-[#5d4c32]/70 bg-black/35 p-3 space-y-1.5">
              <div class="flex items-center justify-between gap-2">
                <span class="text-xs font-semibold text-[#f9db85] truncate">
                  Lv. Class · {{ classProgress?.name || 'Belum dipilih' }}
                </span>
                <span
                  v-if="classProgress"
                  class="shrink-0 rounded px-2 py-0.5 text-[11px] font-bold"
                  :class="classProgress.maxed ? 'bg-emerald-900/80 text-emerald-300' : 'bg-[#3c3120] text-[#f9db85]'"
                >
                  {{ classProgress.maxed ? 'RANK 10 MAX' : `Rank ${classProgress.rank} / 10` }}
                </span>
                <span v-else class="rounded bg-[#3c3120] px-2 py-0.5 text-[11px] font-bold text-[#b8aa97]">
                  Rank —
                </span>
              </div>
              <div class="flex items-baseline justify-between gap-2 text-xs">
                <span class="font-semibold text-[#f1eadb]">
                  <template v-if="classProgress">
                    {{ formatNumber(classProgress.current_cp) }} / {{ formatNumber(classProgress.required_cp) }} CP
                  </template>
                  <template v-else>
                    Menunggu data class karakter
                  </template>
                </span>
                <span class="font-semibold text-cyan-300">
                  {{ classProgress ? `${classProgress.percent}%` : '—' }}
                </span>
              </div>
              <div class="h-2 w-full overflow-hidden rounded-full bg-black/60 border border-[#5d4c32]/40">
                <div
                  class="h-full rounded-full transition-all"
                  :class="classProgress?.maxed ? 'bg-emerald-400' : 'bg-gradient-to-r from-cyan-500 to-emerald-400'"
                  :style="{ width: `${classProgress?.percent ?? 0}%` }"
                />
              </div>
              <div class="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#b8aa97]">
                <template v-if="classProgress">
                  <span>Total CP: {{ formatNumber(classProgress.cp) }} / 302.500</span>
                  <span v-if="classProgress.gained > 0" class="font-medium text-emerald-400">
                    +{{ formatNumber(classProgress.gained) }} CP sesi
                  </span>
                  <span v-else-if="!classProgress.maxed">
                    Sisa ke Rank {{ classProgress.rank + 1 }}: {{ formatNumber(classProgress.remaining_cp) }} CP
                  </span>
                </template>
                <span v-else>Ambil daftar class untuk menampilkan Rank &amp; CP</span>
              </div>
            </div>
          </div>
        </section>

        <!-- Warning / Error banners -->
        <p v-if="warning" class="flex items-center gap-2 rounded border border-amber-600/70 bg-amber-950/50 px-3 py-2 text-xs text-amber-300">
          <AlertTriangle class="h-4 w-4 shrink-0" />
          <span>{{ warning }}</span>
        </p>
        <p v-if="bot.latest_run?.error" class="rounded border border-red-700/70 bg-red-950/50 px-3 py-2 text-xs text-red-300">
          {{ bot.latest_run.error }}
        </p>

        <!-- Full Start / Config Form (when stopped) -->
        <form v-if="!isRunning" class="panel p-5 space-y-5" @submit.prevent="start">
          <div class="text-center sm:text-left">
            <h2 class="plaque">Konfigurasi Start</h2>
          </div>

          <!-- Script Picker -->
          <div class="space-y-2.5">
            <label class="block text-sm font-medium text-[#f1eadb]">Script</label>
            <div class="grid grid-cols-2 rounded-md border border-[#5d4c32] bg-[#130f0c] p-0.5 text-xs">
              <button
                type="button"
                class="rounded px-3 py-2 font-semibold cursor-pointer transition-colors"
                :aria-pressed="scriptMode === 'saved'"
                :class="scriptMode === 'saved' ? 'bg-[#e6b333] text-[#1c120c]' : 'text-[#b8aa97] hover:text-[#f1eadb]'"
                @click="scriptMode = 'saved'"
              >
                Template
              </button>
              <button
                type="button"
                class="rounded px-3 py-2 font-semibold cursor-pointer transition-colors"
                :aria-pressed="scriptMode === 'file'"
                :class="scriptMode === 'file' ? 'bg-[#e6b333] text-[#1c120c]' : 'text-[#b8aa97] hover:text-[#f1eadb]'"
                @click="scriptMode = 'file'"
              >
                File dari komputer
              </button>
            </div>

            <!-- Template mode -->
            <div v-if="scriptMode === 'saved'" class="space-y-2">
              <div v-if="scriptCategories.length > 2" class="flex flex-wrap gap-1.5">
                <button
                  v-for="cat in scriptCategories"
                  :key="cat"
                  type="button"
                  class="rounded-full border px-2.5 py-0.5 text-[11px] font-semibold transition-colors cursor-pointer"
                  :class="
                    scriptCategory === cat
                      ? 'border-[#e6b333] bg-[#e6b333] text-[#1c120c]'
                      : 'border-[#5d4c32]/70 bg-[#130f0c] text-[#b8aa97] hover:text-[#f1eadb]'
                  "
                  @click="scriptCategory = cat"
                >
                  {{ cat }}
                </button>
              </div>

              <div class="relative">
                <Search class="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-[#b8aa97] pointer-events-none" />
                <input
                  v-model="scriptSearch"
                  type="text"
                  class="field-input pl-8 pr-8 py-2 text-xs"
                  placeholder="Cari script"
                />
                <button
                  v-if="scriptSearch"
                  type="button"
                  class="absolute right-2 top-1/2 -translate-y-1/2 text-[#b8aa97] hover:text-[#f1eadb] cursor-pointer"
                  aria-label="Hapus pencarian"
                  @click="scriptSearch = ''"
                >
                  <X class="h-3.5 w-3.5" />
                </button>
              </div>

              <div class="max-h-56 overflow-auto rounded-md border border-[#5d4c32]/70 bg-black/35 p-1.5 space-y-1.5">
                <button
                  v-for="sc in filteredScripts"
                  :key="sc.id"
                  type="button"
                  class="flex w-full items-center justify-between gap-3 rounded px-3 py-2 text-left text-xs transition-colors cursor-pointer"
                  :class="
                    formScriptId === sc.id
                      ? 'bg-[#3c3120] border border-[#e6b333]/80 text-[#f9db85]'
                      : 'border border-[#5d4c32]/40 bg-[#130f0c]/60 text-[#f1eadb] hover:bg-[#1f1914]'
                  "
                  @click="formScriptId = sc.id"
                >
                  <span class="min-w-0 flex items-center gap-2 truncate">
                    <span class="shrink-0 rounded border border-[#5d4c32] bg-black/40 px-1.5 py-0.5 text-[10px] text-[#b8aa97]">
                      {{ sc.category || 'Custom' }}
                    </span>
                    <span class="font-medium truncate">{{ sc.name }}</span>
                  </span>
                  <span class="shrink-0 inline-flex items-center gap-1.5 text-[11px] text-[#b8aa97]">
                    <span>{{ sc.command_count }} command</span>
                    <Check v-if="formScriptId === sc.id" class="h-3.5 w-3.5 text-[#e6b333]" />
                  </span>
                </button>
                <p v-if="filteredScripts.length === 0" class="p-4 text-center text-xs text-[#b8aa97]">
                  {{ scripts.length === 0 ? 'Belum ada template. Pakai file dari komputer.' : 'Tidak ada script yang cocok.' }}
                </p>
              </div>
              <div class="text-right">
                <router-link to="/scripts" class="text-xs text-[#f9db85] hover:underline">
                  Kelola template script →
                </router-link>
              </div>
            </div>

            <!-- FileDrop mode -->
            <div v-else class="space-y-2">
              <input
                ref="fileInput"
                type="file"
                accept=".gbot,.json,.txt"
                class="hidden"
                @change="onFileInputChange"
              />
              <div
                class="flex flex-col items-center justify-center gap-2 rounded-md border-2 border-dashed p-6 text-center transition-colors cursor-pointer"
                :class="dragOver ? 'border-[#e6b333] bg-[#3c3120]/40' : 'border-[#5d4c32] bg-black/30 hover:border-[#e6b333]/70'"
                @click="fileInput?.click()"
                @dragover.prevent="dragOver = true"
                @dragleave.prevent="dragOver = false"
                @drop.prevent="onDropFile"
              >
                <Upload class="h-6 w-6 text-[#e6b333]" />
                <template v-if="checkingFile">
                  <p class="text-xs text-[#f9db85]">Memeriksa {{ uploadedFileName }}…</p>
                </template>
                <template v-else-if="uploadedInfo">
                  <div class="flex items-center gap-2 text-xs text-emerald-300 font-semibold">
                    <FileCode class="h-4 w-4" />
                    <span>{{ uploadedFileName }} ({{ uploadedFileSize }} KB • {{ uploadedInfo.command_count }} command)</span>
                  </div>
                  <button
                    type="button"
                    class="btn-outline px-2.5 py-1 text-[11px]"
                    @click.stop="clearUploadedFile"
                  >
                    Hapus file
                  </button>
                </template>
                <template v-else>
                  <p class="text-xs font-medium text-[#f1eadb]">Klik untuk pilih file, atau seret ke sini</p>
                  <p class="text-[11px] text-[#b8aa97]">.gbot atau .json, maks. 1 MB.</p>
                </template>
              </div>
              <p v-if="uploadError" class="rounded border border-red-700/70 bg-red-950/60 px-3 py-2 text-xs text-red-200">
                {{ uploadError }}
              </p>
            </div>
          </div>

          <!-- Mode notice only when simulator -->
          <div
            v-if="bot.engine_mode === 'simulator'"
            class="rounded-md border border-amber-600/60 bg-amber-950/40 px-3.5 py-2.5 text-xs text-amber-200 leading-relaxed"
          >
            Mode <strong>simulator</strong> aktif (data contoh). Isi <strong>Username AQW</strong> &amp; <strong>Password AQW</strong> lalu tekan <strong>Ambil daftar class</strong> untuk narik data asli.
          </div>

          <!-- Account Login (Direct AQW Username & Password + Optional Vault) -->
          <div class="space-y-3 rounded-md border border-[#5d4c32]/70 bg-black/30 p-3.5">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <span class="text-xs font-semibold uppercase tracking-wider text-[#f9db85]">Login Akun AQW</span>
              <select
                v-if="characters.length > 0"
                v-model="formCharacterId"
                class="rounded border border-[#5d4c32] bg-[#130f0c] px-2.5 py-1 text-xs text-[#f1eadb]"
                aria-label="Pilih dari Vault"
              >
                <option :value="null">Isi manual…</option>
                <option v-for="ch in characters" :key="ch.id" :value="ch.id">
                  Vault: {{ ch.username }}
                </option>
              </select>
            </div>

            <div class="grid gap-3 md:grid-cols-2">
              <div>
                <label for="aqw-username" class="mb-1 block text-xs text-[#b8aa97]">Username AQW</label>
                <input
                  id="aqw-username"
                  v-model="formUsername"
                  type="text"
                  class="field-input"
                  placeholder="NamaKarakterAQW"
                  autocomplete="off"
                />
              </div>

              <div>
                <label for="aqw-password" class="mb-1 block text-xs text-[#b8aa97]">Password AQW</label>
                <input
                  id="aqw-password"
                  v-model="formPassword"
                  type="password"
                  class="field-input"
                  placeholder="••••••••"
                  autocomplete="new-password"
                />
              </div>
            </div>

            <div class="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#b8aa97]">
              <label class="inline-flex items-center gap-2 cursor-pointer">
                <input v-model="formSaveToVault" type="checkbox" class="accent-[#e6b333]" />
                <span>Simpan password terenkripsi ke Vault Karakter lokal</span>
              </label>
              <span v-if="!formSaveToVault">Password tidak disimpan; dikosongkan setelah bot dimulai.</span>
            </div>
          </div>

          <!-- Server | Class + Ambil daftar class (2-col matching reference) -->
          <div class="grid gap-3 md:grid-cols-2 items-start">
            <div>
              <div class="mb-1 flex items-center justify-between gap-2">
                <label for="bot-server" class="block text-xs text-[#f1eadb]">Server</label>
                <button
                  type="button"
                  class="inline-flex items-center gap-1 text-[11px] text-[#f9db85] hover:underline cursor-pointer"
                  @click="refreshServerList"
                >
                  <RefreshCw class="h-3 w-3" />
                  <span>Refresh</span>
                </button>
              </div>
              <select id="bot-server" v-model="formServer" class="field-input">
                <option value="">Otomatis</option>
                <option
                  v-for="srv in servers"
                  :key="srv.name"
                  :value="srv.name"
                  :disabled="srv.live !== false && srv.count >= srv.max"
                >
                  {{ srv.name }}<template v-if="srv.live !== false"> ({{ srv.count }}/{{ srv.max }})</template>{{ srv.muted ? ' · muted' : '' }}{{ srv.member ? ' · member' : '' }}{{ srv.live !== false && srv.count >= srv.max ? ' · penuh' : '' }}
                </option>
              </select>
            </div>

            <div>
              <label for="bot-class" class="mb-1 block text-xs text-[#f1eadb]">Class</label>
              <div class="flex items-center gap-2">
                <select id="bot-class" v-model="formClass" class="field-input flex-1 min-w-0">
                  <option value="">Tidak diganti</option>
                  <option v-for="c in availableClasses" :key="c.name" :value="c.name">
                    {{ c.name }}{{ c.rank ? ` (Rank ${c.rank})` : '' }}{{ c.equipped ? ' · dipakai' : '' }}
                  </option>
                </select>
                <button
                  type="button"
                  class="btn-outline shrink-0 px-3 py-2 text-xs whitespace-nowrap"
                  :disabled="fetchingClasses"
                  @click="fetchClasses"
                >
                  <RefreshCw class="h-3.5 w-3.5" :class="{ 'animate-spin': fetchingClasses }" />
                  <span>{{ fetchingClasses ? 'Mengambil...' : 'Ambil daftar class' }}</span>
                </button>
              </div>
              <p v-if="classMsg" class="mt-1 text-[11px] text-[#f9db85]">{{ classMsg }}</p>
              <p v-else class="mt-1 text-[11px] text-[#b8aa97]">
                Isi username dan password AQW dulu. Script yang mengganti class sendiri tetap memakai pilihannya.
              </p>
            </div>
          </div>

          <!-- Stop Condition & Skill Mode -->
          <div class="grid gap-3 md:grid-cols-2">
            <div class="grid grid-cols-3 gap-2">
              <div class="col-span-2">
                <label for="stop-item" class="mb-1 block text-xs text-[#f1eadb]">Stop setelah dapat item</label>
                <input
                  id="stop-item"
                  v-model="formStopItem"
                  type="text"
                  class="field-input"
                  placeholder="opsional"
                />
              </div>
              <div>
                <label for="stop-qty" class="mb-1 block text-xs text-[#f1eadb]">Jumlah</label>
                <input
                  id="stop-qty"
                  v-model.number="formStopQty"
                  type="number"
                  min="1"
                  class="field-input"
                  placeholder="1"
                />
              </div>
            </div>

            <div>
              <label for="combat-mode" class="mb-1 block text-xs text-[#f1eadb]">Mode rotasi skill</label>
              <select id="combat-mode" v-model="formCombatMode" class="field-input">
                <option value="auto">Otomatis (deteksi Boss / Farm)</option>
                <option value="farm">Farming (AoE / DPS cepat)</option>
                <option value="boss">Boss (sustain / nuke / debuff)</option>
              </select>
              <p class="mt-1 text-[11px] text-[#b8aa97]">
                Rotasi &amp; cooldown skill otomatis disesuaikan dengan class yang dipakai (Ninja, LR, VHL, AP, SC, Shaman, dll.).
              </p>
            </div>
          </div>

          <!-- Auto-enhance checkbox -->
          <div class="rounded-md border border-[#5d4c32]/60 bg-black/25 p-3 space-y-2.5 text-xs">
            <label class="flex items-start gap-2.5 cursor-pointer">
              <input v-model="formAutoEnhance" type="checkbox" class="mt-0.5 accent-[#e6b333]" />
              <span>
                <strong class="block text-[#f1eadb]">Enhance gear otomatis sebelum mulai quest</strong>
                <span class="text-[#b8aa97]">
                  Mencoba enhance Class, Weapon, Helm &amp; Cape terpasang sebelum script berjalan (menggunakan gold akun).
                </span>
              </span>
            </label>
            <div v-if="formAutoEnhance" class="pl-6 max-w-xs">
              <label for="enhance-type" class="mb-1 block text-[11px] text-[#b8aa97]">Tipe Enhancement</label>
              <select id="enhance-type" v-model="formEnhanceType" class="field-input py-1.5 text-xs">
                <option value="auto">Otomatis sesuai class</option>
                <option value="Lucky">Lucky</option>
                <option value="Wizard">Wizard</option>
                <option value="Fighter">Fighter</option>
                <option value="Thief">Thief</option>
                <option value="Healer">Healer</option>
                <option value="Spellbreaker">Spellbreaker</option>
              </select>
            </div>
          </div>

          <!-- Toggles -->
          <div class="space-y-3 text-xs">
            <label class="flex items-start gap-2.5 cursor-pointer">
              <input v-model="formLoop" type="checkbox" class="mt-0.5 accent-[#e6b333]" />
              <span>
                <strong class="block text-[#f1eadb]">Ulangi script terus-menerus (loop)</strong>
                <span class="text-[#b8aa97]">
                  Cocok untuk farming. Matikan untuk script sekali jalan seperti story/misi: bot berhenti sendiri setelah script selesai.
                </span>
              </span>
            </label>

            <label class="flex items-start gap-2.5 cursor-pointer">
              <input v-model="formAllowSell" type="checkbox" class="mt-0.5 accent-[#e6b333]" />
              <span>
                <strong class="block text-[#f1eadb]">Izinkan script menjual item</strong>
                <span class="text-[#b8aa97]">
                  Hanya perlu kalau script punya perintah jual (CmdSell). Penjualan permanen dan tidak bisa dibatalkan. Item dipakai dan item AC tidak dijual.
                </span>
              </span>
            </label>

            <label class="flex items-start gap-2.5 cursor-pointer">
              <input v-model="formReconnect" type="checkbox" class="mt-0.5 accent-[#e6b333]" />
              <span>
                <strong class="block text-[#f1eadb]">Auto-reconnect jika terputus</strong>
                <span class="text-[#b8aa97]">Coba sambung ulang otomatis dengan backoff bila koneksi socket terputus.</span>
              </span>
            </label>
          </div>

          <!-- Smart Drop, Auto-Bank & Watchdog Controls -->
          <div class="rounded-md border border-[#5d4c32]/70 bg-black/35 p-4 space-y-3 text-xs">
            <h3 class="font-display text-xs font-bold uppercase tracking-wider text-[#f9db85]">
              Drop Filter, Auto-Bank &amp; Watchdog
            </h3>
            <div class="grid gap-3 md:grid-cols-2">
              <div>
                <label class="mb-1 block text-[11px] text-[#b8aa97]">Mode Drop Filter</label>
                <select v-model="formDropMode" class="field-input py-1.5 text-xs">
                  <option value="all">Ambil semua drop (kecuali blacklist)</option>
                  <option value="whitelist">Whitelist pintar (item script + daftar di bawah)</option>
                </select>
              </div>
              <div>
                <label class="mb-1 block text-[11px] text-[#b8aa97]">Watchdog Stuck Timeout (detik)</label>
                <input v-model.number="formWatchdogSec" type="number" min="30" max="1800" class="field-input py-1.5 text-xs" />
              </div>
              <div v-if="formDropMode === 'whitelist'">
                <label class="mb-1 block text-[11px] text-[#b8aa97]">Drop Whitelist (pisah koma / baris)</label>
                <textarea v-model="formDropWhitelist" rows="2" class="field-input py-1.5 text-xs" placeholder="Legion Token, Spirit Orb, Bone Dust" />
              </div>
              <div>
                <label class="mb-1 block text-[11px] text-[#b8aa97]">Drop Blacklist (selalu ditolak)</label>
                <textarea v-model="formDropBlacklist" rows="2" class="field-input py-1.5 text-xs" placeholder="Junk Item, Old Sword" />
              </div>
            </div>
            <div class="flex flex-wrap gap-x-6 gap-y-2 pt-1">
              <label class="flex items-center gap-2 cursor-pointer">
                <input v-model="formAutoBankAc" type="checkbox" class="accent-[#e6b333]" />
                <span class="text-[#f1eadb]">Auto-Bank item AC (kecuali equipped &amp; syarat script)</span>
              </label>
              <label class="flex items-center gap-2 cursor-pointer">
                <input v-model="formAutoServerHop" type="checkbox" class="accent-[#e6b333]" />
                <span class="text-[#f1eadb]">Auto Server-Hop jika stuck / logoutWarning berulang</span>
              </label>
            </div>
          </div>

          <section class="rounded-md border border-[#5d4c32]/70 bg-black/35 p-3">
            <h3 class="text-sm font-semibold text-[#f9db85]">Kesiapan sebelum Start</h3>
            <ul class="mt-2 space-y-1 text-sm">
              <li v-for="row in readiness" :key="row.label" :class="row.ready ? 'text-emerald-300' : 'text-amber-300'">
                {{ row.ready ? row.label + ' siap' : row.missing }}
              </li>
            </ul>
            <p class="mt-2 text-xs text-[#b8aa97]">Progres quest dan syarat karakter diverifikasi saat terhubung ke AQW.</p>
          </section>

          <button type="submit" class="btn-battle w-full sm:w-auto px-6 py-2.5 text-sm" :disabled="!canStart">
            <Play class="h-4 w-4" />
            <span>{{ busy ? 'Memulai...' : 'Start' }}</span>
          </button>
        </form>

        <!-- Hasil sesi ini -->
        <section v-if="bot.latest_run" class="panel p-5 space-y-4">
          <div class="text-center sm:text-left">
            <h2 class="plaque">Hasil sesi ini</h2>
          </div>

          <section
            v-if="!isRunning && (bot.latest_run.error || bot.latest_run.stop_reason)"
            class="rounded-md border border-[#5d4c32]/70 bg-black/35 p-3 text-sm"
          >
            <h3 class="font-semibold text-[#f9db85]">Diagnosis sesi terakhir</h3>
            <p class="mt-1 break-words">{{ bot.latest_run.error || bot.latest_run.stop_reason }}</p>
            <p v-if="stepCurrent" class="mt-1 text-xs text-[#b8aa97]">Langkah {{ stepCurrent }} dari {{ stepTotal }}</p>
            <p v-if="summary.stage" class="mt-1 break-words text-xs text-[#b8aa97]">{{ summary.stage }}</p>
          </section>

          <div
            v-if="summary.pending_purchase"
            role="alert"
            class="rounded-md border border-amber-500/80 bg-amber-950/60 p-4 space-y-3"
          >
            <div class="flex flex-wrap items-start justify-between gap-3">
              <div class="space-y-1">
                <div class="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-amber-300">
                  <AlertTriangle class="h-4 w-4 shrink-0" />
                  <span>Konfirmasi Pembelian AC Diperlukan</span>
                </div>
                <p class="text-sm text-[#f1eadb]">
                  Item: <strong class="text-[#f9db85]">{{ summary.pending_purchase.item }}</strong>
                  <span class="text-[#b8aa97]"> (Shop #{{ summary.pending_purchase.shop_id }})</span>
                </p>
                <p class="text-sm text-[#f1eadb]">
                  Harga aktual server:
                  <strong class="text-amber-300">{{ formatNumber(summary.pending_purchase.price) }} {{ summary.pending_purchase.currency || 'AC' }}</strong>
                </p>
                <p class="text-xs text-[#b8aa97]">
                  Persetujuan hanya berlaku untuk 1 pembelian pada sesi ini. Jika harga berubah saat verifikasi ulang, pembelian dibatalkan otomatis.
                </p>
              </div>
              <div class="flex items-center gap-2">
                <button
                  type="button"
                  class="rounded border border-emerald-500/80 bg-emerald-800/80 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                  :disabled="purchaseBusy"
                  @click="respondPurchase(true)"
                >
                  Setujui ({{ formatNumber(summary.pending_purchase.price) }} AC)
                </button>
                <button
                  type="button"
                  class="rounded border border-red-600/80 bg-red-900/70 px-4 py-2 text-xs font-semibold text-red-100 hover:bg-red-800 disabled:opacity-50"
                  :disabled="purchaseBusy"
                  @click="respondPurchase(false)"
                >
                  Batal
                </button>
              </div>
            </div>
          </div>

          <div v-if="summary.steps > 0" class="space-y-1.5">
            <div class="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span class="font-semibold text-[#f1eadb]">
                {{ summary.loop === false ? 'Progres misi' : 'Langkah script' }}
              </span>
              <span class="text-[#b8aa97]">
                Langkah {{ stepCurrent }} dari {{ stepTotal }} ({{ stepPercent }}%)
              </span>
            </div>
            <div class="h-2 w-full overflow-hidden rounded-full bg-black/40 border border-[#5d4c32]/50">
              <div
                class="h-full rounded-full bg-[#e6b333] transition-all duration-300"
                :style="{ width: `${stepPercent}%` }"
              />
            </div>
            <p v-if="summary.stage" class="text-xs text-[#b8aa97]">
              Bagian sekarang:
              <span class="text-[#f9db85]">{{ summary.stage }}</span>
            </p>
          </div>

          <div class="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-6 gap-3">
            <div class="rounded-md border border-[#5d4c32]/70 bg-black/35 p-3">
              <div class="text-xs text-[#b8aa97]">Gold</div>
              <div class="mt-0.5 text-lg font-semibold text-[#f9db85]">{{ formatNumber(summary.gold) }}</div>
            </div>
            <div class="rounded-md border border-[#5d4c32]/70 bg-black/35 p-3">
              <div class="text-xs text-[#b8aa97]">Level karakter</div>
              <div class="mt-0.5 text-lg font-semibold text-[#f1eadb]">{{ summary.player_level ?? '—' }}</div>
            </div>
            <div class="rounded-md border border-[#5d4c32]/70 bg-black/35 p-3">
              <div class="text-xs text-[#b8aa97]">EXP sesi</div>
              <div class="mt-0.5 text-lg font-semibold text-[#f1eadb]">{{ formatNumber(summary.exp) }}</div>
            </div>
            <div class="rounded-md border border-[#5d4c32]/70 bg-black/35 p-3">
              <div class="text-xs text-[#b8aa97]">Kill</div>
              <div class="mt-0.5 text-lg font-semibold text-[#f1eadb]">{{ formatNumber(summary.kills) }}</div>
            </div>
            <div class="rounded-md border border-[#5d4c32]/70 bg-black/35 p-3">
              <div class="text-xs text-[#b8aa97]">Mati</div>
              <div class="mt-0.5 text-lg font-semibold text-[#f1eadb]">{{ formatNumber(summary.deaths) }}</div>
            </div>
            <div class="rounded-md border border-[#5d4c32]/70 bg-black/35 p-3">
              <div class="text-xs text-[#b8aa97]">Quest</div>
              <div class="mt-0.5 text-lg font-semibold text-[#f1eadb]">{{ formatNumber(summary.quests_completed) }}</div>
            </div>
          </div>

          <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div class="rounded-md border border-[#5d4c32]/70 bg-black/35 p-3 space-y-2">
              <div class="flex items-center justify-between gap-2 text-xs">
                <span class="font-semibold text-[#f9db85]">EXP Player</span>
                <span class="text-[#b8aa97]">
                  Level <strong class="text-[#f1eadb]">{{ playerProgress.level ?? '—' }}</strong> ·
                  <strong class="text-[#f9db85]">{{ playerProgress.percent != null ? `${playerProgress.percent}%` : '—' }}</strong>
                </span>
              </div>
              <div class="grid grid-cols-2 gap-2 text-xs">
                <div>
                  <div class="text-[11px] text-[#b8aa97]">EXP saat ini</div>
                  <div class="font-semibold text-[#f1eadb]">{{ playerProgress.exp != null ? formatNumber(playerProgress.exp) : '—' }}</div>
                </div>
                <div>
                  <div class="text-[11px] text-[#b8aa97]">Target level berikutnya</div>
                  <div class="font-semibold text-[#f9db85]">{{ playerProgress.expToLevel != null ? formatNumber(playerProgress.expToLevel) : '—' }}</div>
                </div>
              </div>
              <div class="h-1.5 w-full overflow-hidden rounded-full bg-black/50">
                <div
                  class="h-full rounded-full bg-[#e6b333] transition-all"
                  :style="{ width: `${playerProgress.percent ?? 0}%` }"
                />
              </div>
              <div class="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#b8aa97]">
                <span v-if="playerProgress.remaining != null">Sisa: {{ formatNumber(playerProgress.remaining) }} EXP</span>
                <span v-else>Menunggu paket EXP dari server AQW</span>
                <span class="text-emerald-400">+{{ formatNumber(playerProgress.sessionExp) }} EXP sesi</span>
              </div>
            </div>

            <div class="rounded-md border border-[#5d4c32]/70 bg-black/35 p-3 space-y-2">
              <div class="flex items-center justify-between gap-2 text-xs">
                <span class="font-semibold text-[#f9db85] truncate">
                  Bar Lv. Class · {{ classProgress?.name || '—' }}
                </span>
                <span class="shrink-0 font-bold" :class="classProgress?.maxed ? 'text-emerald-400' : 'text-cyan-300'">
                  <template v-if="classProgress">
                    Rank {{ classProgress.rank }}/10 · {{ classProgress.percent }}%
                  </template>
                  <template v-else>—</template>
                </span>
              </div>
              <div class="grid grid-cols-2 gap-2 text-xs">
                <div>
                  <div class="text-[11px] text-[#b8aa97]">CP Rank ini</div>
                  <div class="font-semibold text-[#f1eadb]">
                    <template v-if="classProgress">{{ formatNumber(classProgress.current_cp) }} / {{ formatNumber(classProgress.required_cp) }}</template>
                    <template v-else>—</template>
                  </div>
                </div>
                <div>
                  <div class="text-[11px] text-[#b8aa97]">Total CP</div>
                  <div class="font-semibold text-cyan-300">
                    <template v-if="classProgress">{{ formatNumber(classProgress.cp) }} / 302.500</template>
                    <template v-else>—</template>
                  </div>
                </div>
              </div>
              <div class="h-1.5 w-full overflow-hidden rounded-full bg-black/50">
                <div
                  class="h-full rounded-full transition-all"
                  :class="classProgress?.maxed ? 'bg-emerald-400' : 'bg-cyan-400'"
                  :style="{ width: `${classProgress?.percent ?? 0}%` }"
                />
              </div>
              <div class="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#b8aa97]">
                <span v-if="classProgress?.maxed" class="text-emerald-400 font-medium">MAX RANK 10</span>
                <span v-else-if="classProgress">Kurang {{ formatNumber(classProgress.remaining_cp) }} CP ke Rank {{ classProgress.rank + 1 }}</span>
                <span v-else>Belum ada class aktif terbaca</span>
                <span v-if="classProgress && classProgress.gained > 0" class="text-emerald-400">
                  +{{ formatNumber(classProgress.gained) }} CP sesi
                </span>
              </div>
            </div>
          </div>

          <div class="flex flex-wrap gap-2 text-[11px] text-[#b8aa97]">
            <span class="rounded border border-[#5d4c32]/60 bg-black/35 px-2.5 py-1">
              Step di-skip (kondisi): <strong class="text-[#f9db85]">{{ summary.skipped_steps || 0 }}</strong>
            </span>
            <span class="rounded border border-[#5d4c32]/60 bg-black/35 px-2.5 py-1">
              Drop diterima/ditolak: <strong class="text-emerald-400">{{ summary.drops_accepted || 0 }}</strong> / <strong class="text-red-300">{{ summary.drops_rejected || 0 }}</strong>
            </span>
            <span class="rounded border border-[#5d4c32]/60 bg-black/35 px-2.5 py-1">
              Server hop: <strong class="text-amber-300">{{ summary.server_hops || 0 }}</strong>
            </span>
            <span v-if="summary.active_server" class="rounded border border-[#5d4c32]/60 bg-black/35 px-2.5 py-1">
              Server aktif: <strong class="text-[#f1eadb]">{{ summary.active_server }}</strong>
            </span>
          </div>

          <!-- Requirement Tracker -->
          <div v-if="sessionRequirements.length > 0" class="space-y-2 pt-1">
            <h3 class="text-xs font-semibold uppercase tracking-wider text-[#f9db85]">Requirement Tracker</h3>
            <div class="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              <div
                v-for="req in sessionRequirements"
                :key="req.id"
                class="rounded-md border px-3 py-2 text-xs"
                :class="req.done ? 'border-emerald-700/70 bg-emerald-950/35' : 'border-[#5d4c32]/60 bg-black/35'"
              >
                <div class="flex items-center justify-between gap-2">
                  <span class="truncate font-medium text-[#f1eadb]">{{ req.label }}</span>
                  <span
                    class="shrink-0 rounded px-1.5 py-0.5 text-[10px] font-bold uppercase"
                    :class="req.done ? 'bg-emerald-900/80 text-emerald-300' : (req.unknown ? 'bg-amber-900/80 text-amber-200' : 'bg-[#3c3120] text-[#f9db85]')"
                  >
                    {{ req.done ? 'DONE' : (req.unknown ? 'UNKNOWN' : `${req.current}/${req.required}`) }}
                  </span>
                </div>
                <div class="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-black/50">
                  <div
                    class="h-full rounded-full transition-all"
                    :class="req.done ? 'bg-emerald-400' : 'bg-[#e6b333]'"
                    :style="{ width: `${Math.min(100, Math.round((Number(req.current || 0) / Math.max(1, Number(req.required || 1))) * 100))}%` }"
                  />
                </div>
              </div>
            </div>
          </div>

          <!-- Session reputation gained -->
          <div v-if="sessionReps.length > 0" class="space-y-2 pt-1">
            <h3 class="text-xs font-semibold uppercase tracking-wider text-[#f9db85]">Reputation</h3>
            <div class="grid gap-2 sm:grid-cols-2">
              <div
                v-for="r in sessionReps"
                :key="r.name"
                class="flex items-center justify-between gap-2 rounded-md border border-[#5d4c32]/60 bg-black/35 px-3 py-2 text-xs"
              >
                <div>
                  <div class="font-medium text-[#f1eadb]">{{ r.name }}</div>
                  <div class="text-[11px] text-[#b8aa97]">
                    Rank {{ r.rank }} · total {{ formatNumber(r.total) }}
                  </div>
                </div>
                <span class="font-semibold text-emerald-400">+{{ formatNumber(r.gained) }}</span>
              </div>
            </div>
          </div>

          <!-- Session drops gained -->
          <div v-if="sessionDrops.length > 0" class="space-y-2 pt-1">
            <h3 class="text-xs font-semibold uppercase tracking-wider text-[#f9db85]">Item sesi ini</h3>
            <ul class="grid gap-1.5 sm:grid-cols-2 lg:grid-cols-3 text-xs">
              <li
                v-for="d in sessionDrops"
                :key="d.item_id || d.name"
                class="flex items-center justify-between gap-2 rounded border border-[#5d4c32]/60 bg-black/35 px-3 py-1.5"
              >
                <span class="truncate text-[#f1eadb]">{{ d.name || d.item_id }}</span>
                <span class="font-semibold text-[#f9db85]">×{{ formatNumber(d.quantity) }}</span>
              </li>
            </ul>
          </div>
        </section>

        <!-- Live Log -->
        <section v-if="bot.latest_run" class="panel p-5 space-y-3">
          <div class="flex items-center justify-between gap-2">
            <h2 class="plaque">
              <Terminal class="h-4 w-4 text-[#e6b333]" />
              <span>Log</span>
            </h2>
            <span class="text-xs text-[#b8aa97]">{{ logs.length }} baris (maks. 500)</span>
          </div>
          <pre
            ref="logEl"
            class="panel log-console h-80 overflow-auto p-3 whitespace-pre-wrap break-words"
          ><template v-if="logs.length === 0">[idle] Belum ada log pada sesi ini.</template><template v-for="line in logs" :key="line.seq">[{{ line.time }}] {{ line.text }}
</template></pre>
        </section>

        <!-- Gold dan ACs -->
        <section class="panel p-5 space-y-3">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <h2 class="plaque">
              <Coins class="h-4 w-4 text-[#e6b333]" />
              <span>Gold dan ACs</span>
            </h2>
            <button type="button" class="btn-outline px-3 py-1.5 text-xs" @click="loadInventory(true)">
              <RefreshCw class="h-3.5 w-3.5" :class="{ 'animate-spin': loadingInv }" />
              <span>Muat ulang</span>
            </button>
          </div>

          <p v-if="loadingInv" class="text-sm text-[#b8aa97]">Memuat gold dan ACs...</p>
          <p v-else-if="invError" class="text-sm text-red-300">Gold dan ACs gagal dimuat. Coba lagi.</p>
          <div v-else class="grid sm:grid-cols-3 gap-3">
            <div class="rounded-md border border-[#5d4c32]/70 bg-black/35 p-3">
              <div class="flex items-center justify-between text-xs text-[#b8aa97]">
                <span>Gold</span>
                <span :class="nearGoldCap ? 'text-red-400 font-bold' : ''">{{ goldCapPercent }}% cap</span>
              </div>
              <div class="mt-0.5 text-lg font-semibold text-[#f9db85]">{{ formatNumber(gold) }}</div>
              <div class="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[#2b221a]">
                <div class="h-full rounded-full" :class="nearGoldCap ? 'bg-red-500' : 'bg-[#e6b333]'" :style="{ width: `${goldCapPercent}%` }" />
              </div>
            </div>
            <div class="rounded-md border border-[#5d4c32]/70 bg-black/35 p-3">
              <div class="text-xs text-[#b8aa97]">ACs</div>
              <div class="mt-0.5 text-lg font-semibold text-cyan-300">{{ formatNumber(acs) }}</div>
            </div>
            <div class="rounded-md border border-[#5d4c32]/70 bg-black/35 p-3">
              <div class="flex items-center justify-between text-xs text-[#b8aa97]">
                <span>Bag &amp; Bank Slots</span>
                <span :class="nearBagFull ? 'text-amber-300 font-bold' : ''">{{ bagPercent }}%</span>
              </div>
              <div class="mt-0.5 text-sm font-semibold text-[#f1eadb]">
                Bag {{ items.length }}/{{ bagSlots }} · Bank {{ bankItems.length }}/{{ bankSlots }}
              </div>
              <div class="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[#2b221a]">
                <div class="h-full rounded-full" :class="nearBagFull ? 'bg-amber-400' : 'bg-emerald-500'" :style="{ width: `${bagPercent}%` }" />
              </div>
            </div>
          </div>
        </section>

        <!-- Semua reputation -->
        <section class="panel p-5 space-y-3">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <h2 class="plaque">
              <Shield class="h-4 w-4 text-[#e6b333]" />
              <span>Semua reputation ({{ reputation.length }})</span>
            </h2>
            <div class="flex items-center gap-2">
              <div class="relative">
                <Search class="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-[#b8aa97] pointer-events-none" />
                <input
                  v-model="repSearch"
                  type="text"
                  class="field-input pl-8 py-1.5 text-xs w-44 sm:w-56"
                  placeholder="Cari faction"
                />
              </div>
              <button type="button" class="btn-outline px-3 py-1.5 text-xs" @click="loadInventory(true)">
                <RefreshCw class="h-3.5 w-3.5" :class="{ 'animate-spin': loadingInv }" />
                <span>Muat ulang</span>
              </button>
            </div>
          </div>

          <p v-if="loadingInv" class="text-sm text-[#b8aa97]">Memuat reputation...</p>
          <p v-else-if="invError" class="text-sm text-red-300">Reputation gagal dimuat. Coba lagi.</p>
          <p v-else-if="reputation.length === 0" class="text-sm text-[#b8aa97]">Belum ada reputation.</p>
          <p v-else-if="filteredReputation.length === 0" class="text-sm text-[#b8aa97]">Tidak ada faction yang cocok.</p>
          <div v-else class="grid gap-2 sm:grid-cols-2 lg:grid-cols-3 max-h-96 overflow-auto pr-1">
            <div
              v-for="rep in filteredReputation"
              :key="rep.name"
              class="rounded-md border border-[#5d4c32]/60 bg-black/35 p-2.5"
            >
              <div class="flex items-center justify-between gap-2 text-xs">
                <span class="font-medium text-[#f1eadb] truncate">{{ rep.name }}</span>
                <span class="shrink-0 font-semibold" :class="rep.maxed ? 'text-[#e6b333]' : 'text-[#b8aa97]'">
                  Rank {{ rep.rank }}
                </span>
              </div>
              <div class="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[#2b221a]">
                <div
                  class="h-full rounded-full bg-[#e6b333]"
                  :style="{
                    width: `${rep.maxed ? 100 : Math.min(100, Math.round((rep.current_xp / (rep.required_xp || 1)) * 100))}%`,
                  }"
                />
              </div>
              <div class="mt-1 text-[10px] text-[#b8aa97]">
                <template v-if="rep.maxed">Maksimal</template>
                <template v-else>{{ formatNumber(rep.xp) }} / {{ formatNumber(rep.next_xp) }}</template>
              </div>
            </div>
          </div>
        </section>

        <!-- Inventory, Bank & Temp Storage -->
        <section class="panel p-5 space-y-3">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <h2 class="plaque">
              <Package class="h-4 w-4 text-[#e6b333]" />
              <span>Inventory ({{ items.length }}/{{ bagSlots }}) · Bank ({{ bankItems.length }})</span>
            </h2>
            <div class="flex flex-wrap items-center gap-2">
              <div class="relative">
                <Search class="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-[#b8aa97] pointer-events-none" />
                <input
                  v-model="invSearch"
                  type="text"
                  class="field-input pl-8 py-1.5 text-xs w-40 sm:w-52"
                  placeholder="Cari nama item"
                />
              </div>
              <button type="button" class="btn-outline px-3 py-1.5 text-xs" :disabled="bankBusy || !canMoveBank" @click="bankAction('auto_bank_ac')">
                Auto-Bank AC
              </button>
              <button type="button" class="btn-outline px-3 py-1.5 text-xs" :disabled="bankBusy" @click="bankAction('load_bank')">
                Sync Bank
              </button>
              <button type="button" class="btn-outline px-3 py-1.5 text-xs" @click="loadBankAndInventory()">
                <RefreshCw class="h-3.5 w-3.5" :class="{ 'animate-spin': loadingInv }" />
                <span>Muat ulang</span>
              </button>
            </div>
          </div>

          <div class="flex flex-wrap items-center gap-1.5 border-b border-[#5d4c32]/50 pb-2 text-xs">
            <button
              type="button"
              class="rounded px-3 py-1 font-semibold cursor-pointer"
              :class="invTab === 'inv' ? 'bg-[#e6b333] text-[#1c120c]' : 'bg-[#130f0c] text-[#b8aa97] hover:text-[#f1eadb]'"
              @click="invTab = 'inv'; invCategory = 'Semua'"
            >
              Inventory ({{ items.length }})
            </button>
            <button
              type="button"
              class="rounded px-3 py-1 font-semibold cursor-pointer"
              :class="invTab === 'bank' ? 'bg-[#e6b333] text-[#1c120c]' : 'bg-[#130f0c] text-[#b8aa97] hover:text-[#f1eadb]'"
              @click="invTab = 'bank'; invCategory = 'Semua'"
            >
              Bank ({{ bankItems.length }})
            </button>
            <button
              type="button"
              class="rounded px-3 py-1 font-semibold cursor-pointer"
              :class="invTab === 'temp' ? 'bg-[#e6b333] text-[#1c120c]' : 'bg-[#130f0c] text-[#b8aa97] hover:text-[#f1eadb]'"
              @click="invTab = 'temp'; invCategory = 'Semua'"
            >
              Temp ({{ tempItems.length }})
            </button>
          </div>

          <div v-if="itemCategories.length > 2" class="flex flex-wrap gap-1.5">
            <button
              v-for="cat in itemCategories"
              :key="cat"
              type="button"
              class="rounded-full border px-3 py-1 text-xs font-semibold transition-colors cursor-pointer"
              :class="
                invCategory === cat
                  ? 'border-[#e6b333] bg-[#e6b333] text-[#1c120c]'
                  : 'border-[#5d4c32]/70 bg-[#130f0c] text-[#b8aa97] hover:text-[#f1eadb]'
              "
              @click="invCategory = cat"
            >
              {{ cat }}
            </button>
          </div>

          <p v-if="loadingInv" class="text-sm text-[#b8aa97]">Memuat inventory...</p>
          <p v-else-if="invError" class="text-sm text-red-300">Inventory gagal dimuat. Coba lagi.</p>
          <p v-else-if="groupedInventory.length === 0" class="text-center text-xs text-[#b8aa97] py-4">
            Tidak ada item yang cocok dengan filter.
          </p>

          <div v-else class="sm:columns-2 lg:columns-3 gap-3 space-y-3">
            <div
              v-for="group in groupedInventory"
              :key="group.type"
              class="break-inside-avoid rounded-md border border-[#5d4c32]/70 bg-black/35 overflow-hidden"
            >
              <div class="flex items-center justify-between border-b border-[#5d4c32]/60 bg-[#1a1410] px-3 py-2 text-xs">
                <span class="font-display font-bold uppercase tracking-wider text-[#f9db85]">{{ group.type }}</span>
                <span class="text-[#b8aa97]">{{ group.items.length }}</span>
              </div>
              <ul class="max-h-80 overflow-auto divide-y divide-[#5d4c32]/30">
                <li
                  v-for="item in group.items"
                  :key="item.char_item_id"
                  class="flex items-center justify-between gap-2 px-3 py-2 text-xs"
                >
                  <div class="min-w-0">
                    <span
                      class="font-medium break-words"
                      :class="item.ac ? 'text-amber-400' : 'text-[#f1eadb]'"
                    >
                      {{ item.name }}
                    </span>
                    <div class="mt-0.5 flex flex-wrap gap-1.5 text-[10px]">
                      <span v-if="item.member" class="text-sky-300">member</span>
                      <span v-if="item.equipped" class="text-green-400">dipakai</span>
                    </div>
                  </div>
                  <div class="shrink-0 flex items-center gap-1.5 text-right font-semibold text-[#f1eadb]">
                    <template v-if="item.type === 'Class'">Rank {{ classRankFromValue(item.quantity) }}</template>
                    <template v-else-if="item.quantity > 1">×{{ formatNumber(item.quantity) }}</template>
                    <button
                      v-if="invTab === 'inv' && !item.equipped && item.char_item_id"
                      type="button"
                      class="rounded border border-[#5d4c32]/70 bg-black/50 px-1.5 py-0.5 text-[10px] text-[#f9db85] hover:bg-[#3c3120] cursor-pointer"
                      :disabled="bankBusy || !canMoveBank"
                      title="Simpan ke Bank"
                      @click="bankAction('to_bank', item)"
                    >
                      → Bank
                    </button>
                    <button
                      v-else-if="invTab === 'bank' && item.char_item_id"
                      type="button"
                      class="rounded border border-[#5d4c32]/70 bg-black/50 px-1.5 py-0.5 text-[10px] text-emerald-300 hover:bg-emerald-950/60 cursor-pointer"
                      :disabled="bankBusy || !canMoveBank"
                      title="Tarik ke Inventory"
                      @click="bankAction('to_inv', item)"
                    >
                      ← Bag
                    </button>
                  </div>
                </li>
              </ul>
            </div>
          </div>

          <p class="text-[11px] text-[#b8aa97]">Nama emas berarti item AC.</p>
        </section>
      </template>
    </div>
  </AppShell>
</template>
