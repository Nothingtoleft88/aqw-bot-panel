<script setup>
import { ref, computed, onMounted, onBeforeUnmount, nextTick, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import {
  RefreshCw, Play, Square, Search, ArrowLeft, Terminal, Coins, Shield, Package,
  Upload, X, Check, AlertTriangle, FileCode, Zap, FlaskConical, Swords, ShoppingBag,
  Radio, TrendingUp, ExternalLink, Trash2, Pause, CheckCircle2, Compass, Layers, Clock,
  ChevronDown, ChevronRight, Maximize2, Star, RotateCcw,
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
const houseItems = ref([])
const houseSlots = ref(20)
const soldItems = ref([])
const tempItems = ref([])
const reputation = ref([])
const loadingInv = ref(true)
const invError = ref('')
const invTab = ref('inv') // 'inv' | 'bank' | 'house' | 'temp' | 'sold'
const acOnlyFilter = ref(false)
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
const scriptSubGroup = ref('Semua Grup')
const storySagas = ref([])
const categoryGroups = ref({})
const scriptFormatFilter = ref('all') // 'all' | 'akiwek-cs' | 'gbot'
const scriptF2pOnly = ref(false)
const collapsedPickGroups = ref({})
const scriptBrowserModal = ref(false)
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
const formAutoBoostXp = ref(false)
const formAutoBoostGold = ref(false)
const formAutoBoostRep = ref(false)
const formAutoBoostCp = ref(false)
const formPullBoostBank = ref(true)
const formAutoPotion = ref(false)
const formPotionName = ref('')
const formPotionHp = ref(55)
const formPotionCooldownSec = ref(15)
const formReactiveCombat = ref(true)
const formHealHp = ref(60)
const formPauseReflect = ref(true)
const formCombatRules = ref([])
const formPacketSniffer = ref(false)
const formRoomMode = ref('private')
const formPrivateRoomNum = ref('99999')
const formPacingJitter = ref(0)
const formAntiAfk = ref(true)
const formSafeRoomEvade = ref(false)
const formSafeRoomThreshold = ref(3)
const formTargetLevel = ref(0)
const formStopOnTargetLevel = ref(false)
const formResumeCheckpoint = ref(true)
const formStartStageLabel = ref('')
const formTaskQueue = ref([])
const newQueueScriptId = ref(null)
const newQueueStopItem = ref('')
const newQueueTargetLevel = ref(0)
const savingCfg = ref(false)

// Pre-start readiness (#1) & Class stages (#4)
const preChecks = ref([])
const loadingReadiness = ref(false)
const classRoutes = ref([])
const uploadAudit = ref(null)

// Bag Space Manager (#9) & Pause (#10)
const showBagManager = ref(false)
const bagSelectedIds = ref([])
const bagMoveBusy = ref(false)
const pauseBusy = ref(false)

// Merge Shop & Auto-Craft Planner state
const showShopPlanner = ref(false)
const shopIdInput = ref('')
const loadingShop = ref(false)
const shopData = ref(null)
const shopErr = ref('')
const craftingName = ref('')
const acConfirmItem = ref(null)

// Live Packet Sniffer state
const showSniffer = ref(false)
const snifferFilter = ref('ALL')
const snifferBusy = ref(false)

// Clean layout sub-tabs (v-show keeps all refs, inputs & validators mounted)
const configTab = ref('main') // 'main' | 'combat' | 'advanced'
const monitorTab = ref('summary') // 'summary' | 'log' | 'inventory' | 'tools'
let initializedMonitorTab = false

// File upload state
const fileInput = ref(null)
const dragOver = ref(false)
const uploadedFileName = ref('')
const uploadedFileSize = ref(0)
const uploadedFileRaw = ref('')
const uploadedInfo = ref(null)
const uploadError = ref('')
const checkingFile = ref(false)
const formAkiwekOptions = ref({})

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
const isAkiwekRun = computed(() =>
  summary.value.source_format === 'akiwek-cs' || bot.value?.script?.source_format === 'akiwek-cs',
)
const stepCurrent = computed(() => Number(summary.value.step) || 0)
const stepTotal = computed(() => Math.max(1, Number(summary.value.steps) || 1))
const stepPercent = computed(() => Math.min(100, Math.round((stepCurrent.value / stepTotal.value) * 100)))

const statusLabel = computed(() => {
  if (isRunning.value) return 'Berjalan'
  if (!bot.value?.latest_run) return 'Belum dijalankan'
  return 'Berhenti'
})

const SCRIPT_CATEGORY_ORDER = ['Story', 'Class', 'Reputation', 'Legion', 'Farming', 'Endgame', 'Daily', 'Custom']

function scriptSubGroupOf(sc) {
  const cat = sc?.category || 'Custom'
  const raw = sc?.sub_group || sc?.saga || sc?.akiwek_meta?.sub_group || sc?.akiwek_meta?.saga || ''
  if (raw) return raw
  if (cat === 'Story') return 'Side Stories & Zone'
  return cat || 'Umum'
}

function isMemberScript(sc) {
  return Boolean(sc?.member_only || sc?.akiwek_meta?.member_only || /\[(mem|member|upholder|\d+y\s*mem)\]/i.test(sc?.name || ''))
}

function scriptOptionCount(sc) {
  return Array.isArray(sc?.akiwek_meta?.options) ? sc.akiwek_meta.options.length : 0
}

function scriptCategoryBadgeClass(cat) {
  switch (cat) {
    case 'Story':
      return 'border-sky-600/60 bg-sky-950/60 text-sky-300'
    case 'Class':
      return 'border-purple-500/60 bg-purple-950/60 text-purple-300'
    case 'Reputation':
      return 'border-teal-500/60 bg-teal-950/60 text-teal-300'
    case 'Legion':
      return 'border-indigo-500/60 bg-indigo-950/60 text-indigo-300'
    case 'Farming':
      return 'border-emerald-600/60 bg-emerald-950/60 text-emerald-300'
    case 'Endgame':
      return 'border-amber-500/60 bg-amber-950/60 text-amber-300'
    case 'Daily':
      return 'border-cyan-600/60 bg-cyan-950/60 text-cyan-300'
    default:
      return 'border-[#5d4c32] bg-black/40 text-[#b8aa97]'
  }
}

function loadStoredNameList(key) {
  try {
    const raw = JSON.parse(localStorage.getItem(key) || '[]')
    return Array.isArray(raw) ? raw.map(String) : []
  } catch {
    return []
  }
}

const favoriteScriptNames = ref(loadStoredNameList('aqw_fav_scripts'))
const recentScriptNames = ref(loadStoredNameList('aqw_recent_scripts'))

function isFavoriteScript(sc) {
  return Boolean(sc?.name && favoriteScriptNames.value.includes(sc.name))
}

function toggleFavoriteScript(sc) {
  if (!sc?.name) return
  const idx = favoriteScriptNames.value.indexOf(sc.name)
  const next = idx === -1
    ? [sc.name, ...favoriteScriptNames.value]
    : favoriteScriptNames.value.filter((n) => n !== sc.name)
  favoriteScriptNames.value = next
  try { localStorage.setItem('aqw_fav_scripts', JSON.stringify(next)) } catch {}
}

function recordRecentScript(sc) {
  if (!sc?.name) return
  const next = [sc.name, ...recentScriptNames.value.filter((n) => n !== sc.name)].slice(0, 12)
  recentScriptNames.value = next
  try { localStorage.setItem('aqw_recent_scripts', JSON.stringify(next)) } catch {}
}

const scriptCategoryTabs = computed(() => {
  const counts = new Map()
  let favCount = 0
  let recentCount = 0
  for (const s of scripts.value) {
    const c = s.category || 'Custom'
    counts.set(c, (counts.get(c) || 0) + 1)
    if (favoriteScriptNames.value.includes(s.name)) favCount += 1
    if (recentScriptNames.value.includes(s.name)) recentCount += 1
  }
  const present = Array.from(counts.keys()).sort((a, b) => {
    const ia = SCRIPT_CATEGORY_ORDER.indexOf(a)
    const ib = SCRIPT_CATEGORY_ORDER.indexOf(b)
    if (ia !== -1 && ib !== -1) return ia - ib
    if (ia !== -1) return -1
    if (ib !== -1) return 1
    return a.localeCompare(b)
  })
  const tabs = [{ name: 'Semua', count: scripts.value.length }]
  if (favCount > 0) tabs.push({ name: 'Favorit', count: favCount })
  if (recentCount > 0) tabs.push({ name: 'Terakhir', count: recentCount })
  return [
    ...tabs,
    ...present.map((name) => ({ name, count: counts.get(name) || 0 })),
  ]
})

const availableSubGroups = computed(() => {
  if (['Semua', 'Favorit', 'Terakhir'].includes(scriptCategory.value)) return []
  const counts = new Map()
  for (const s of scripts.value) {
    if ((s.category || 'Custom') !== scriptCategory.value) continue
    const sg = scriptSubGroupOf(s)
    counts.set(sg, (counts.get(sg) || 0) + 1)
  }
  const refOrder = Array.isArray(categoryGroups.value[scriptCategory.value])
    ? categoryGroups.value[scriptCategory.value]
    : (scriptCategory.value === 'Story' ? storySagas.value : [])
  const ordered = refOrder.filter((sg) => counts.has(sg))
  for (const sg of Array.from(counts.keys()).sort((a, b) => a.localeCompare(b))) {
    if (!ordered.includes(sg)) ordered.push(sg)
  }
  return ordered.map((name) => ({ name, count: counts.get(name) || 0 }))
})

watch(scriptCategory, () => {
  scriptSubGroup.value = 'Semua Grup'
})

const filteredScripts = computed(() => {
  const q = scriptSearch.value.trim().toLowerCase()
  return scripts.value.filter((s) => {
    const cat = s.category || 'Custom'
    const sg = scriptSubGroupOf(s)
    const matchCat =
      scriptCategory.value === 'Semua' ||
      (scriptCategory.value === 'Favorit'
        ? favoriteScriptNames.value.includes(s.name)
        : scriptCategory.value === 'Terakhir'
          ? recentScriptNames.value.includes(s.name)
          : cat === scriptCategory.value)
    const matchSub =
      ['Semua', 'Favorit', 'Terakhir'].includes(scriptCategory.value) ||
      scriptSubGroup.value === 'Semua Grup' ||
      sg === scriptSubGroup.value
    const matchFormat =
      scriptFormatFilter.value === 'all' ||
      (scriptFormatFilter.value === 'akiwek-cs' ? s.source_format === 'akiwek-cs' : s.source_format !== 'akiwek-cs')
    const matchF2p = !scriptF2pOnly.value || !isMemberScript(s)
    const matchQ =
      !q ||
      s.name.toLowerCase().includes(q) ||
      cat.toLowerCase().includes(q) ||
      sg.toLowerCase().includes(q) ||
      (s.description || '').toLowerCase().includes(q)
    return matchCat && matchSub && matchFormat && matchF2p && matchQ
  })
})

const groupedPickerScripts = computed(() => {
  const bySection = new Map()
  for (const s of filteredScripts.value) {
    const cat = s.category || 'Custom'
    const sub = scriptSubGroupOf(s)
    const key = `${cat}::${sub}`
    if (!bySection.has(key)) bySection.set(key, { key, category: cat, subGroup: sub, scripts: [] })
    bySection.get(key).scripts.push(s)
  }
  const sections = Array.from(bySection.values())
  sections.sort((a, b) => {
    const ca = SCRIPT_CATEGORY_ORDER.indexOf(a.category)
    const cb = SCRIPT_CATEGORY_ORDER.indexOf(b.category)
    if (ca !== cb) {
      if (ca !== -1 && cb !== -1) return ca - cb
      if (ca !== -1) return -1
      if (cb !== -1) return 1
      return a.category.localeCompare(b.category)
    }
    const order = Array.isArray(categoryGroups.value[a.category])
      ? categoryGroups.value[a.category]
      : (a.category === 'Story' ? storySagas.value : [])
    const sa = order.indexOf(a.subGroup)
    const sb = order.indexOf(b.subGroup)
    if (sa !== sb) {
      if (sa !== -1 && sb !== -1) return sa - sb
      if (sa !== -1) return -1
      if (sb !== -1) return 1
    }
    return a.subGroup.localeCompare(b.subGroup)
  })
  for (const sec of sections) {
    sec.scripts.sort((a, b) => {
      const pa = a.akiwek_meta?.rel_path || ''
      const pb = b.akiwek_meta?.rel_path || ''
      if (pa && pb && pa !== pb) return pa.localeCompare(pb)
      return a.name.localeCompare(b.name)
    })
  }
  return sections
})

const selectedScriptRecord = computed(() => scripts.value.find((s) => s.id === formScriptId.value) || null)

function togglePickGroup(key) {
  collapsedPickGroups.value = {
    ...collapsedPickGroups.value,
    [key]: !collapsedPickGroups.value[key],
  }
}

function setAllPickGroupsCollapsed(collapsed) {
  const next = { ...collapsedPickGroups.value }
  for (const sec of groupedPickerScripts.value) next[sec.key] = collapsed
  collapsedPickGroups.value = next
}

function chooseTemplateScript(sc, closeModal = false) {
  formScriptId.value = sc.id
  recordRecentScript(sc)
  if (closeModal) scriptBrowserModal.value = false
}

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
  let list = items.value
  if (invTab.value === 'bank') list = bankItems.value
  else if (invTab.value === 'house') list = houseItems.value
  else if (invTab.value === 'temp') list = tempItems.value
  else if (invTab.value === 'sold') list = soldItems.value
  if (acOnlyFilter.value && ['inv', 'bank', 'house'].includes(invTab.value)) {
    return list.filter((i) => i.ac)
  }
  return list
})

const rates = computed(() => summary.value.rates || {})
const boostsInfo = computed(() => summary.value.boosts || {})
const combatState = computed(() => summary.value.combat_state || {})
const capturedPackets = computed(() => {
  const pkts = Array.isArray(summary.value.captured_packets) ? summary.value.captured_packets : []
  const rev = [...pkts].reverse()
  if (snifferFilter.value === 'TX') return rev.filter((p) => p.dir === 'TX')
  if (snifferFilter.value === 'RX') return rev.filter((p) => p.dir === 'RX')
  return rev
})

function formatEta(sec) {
  if (sec == null || !Number.isFinite(Number(sec))) return '—'
  const s = Math.max(0, Math.round(Number(sec)))
  if (s < 60) return `${s}d`
  const m = Math.floor(s / 60)
  if (m < 60) return `${m}m`
  const h = Math.floor(m / 60)
  const rm = m % 60
  return rm > 0 ? `${h}j ${rm}m` : `${h}j`
}

const activeClassRouteStages = computed(() => {
  const sc = scripts.value.find((s) => s.id === formScriptId.value)
  if (!sc) return []
  const matched = classRoutes.value.find((r) => r.script_name === sc.name)
  return matched?.stages || []
})

const bagUsagePercent = computed(() =>
  Math.min(100, Math.round((items.value.length / Math.max(1, Number(bagSlots.value || 60))) * 100)),
)

const scriptProtectedItemNames = computed(() => {
  const set = new Set()
  const sc = scripts.value.find((s) => s.id === formScriptId.value)
  for (const c of sc?.commands || []) {
    if (c?.item) set.add(String(c.item).trim().toLowerCase())
    if (c?.target && c.type === 'require') set.add(String(c.target).trim().toLowerCase())
  }
  if (formStopItem.value.trim()) set.add(formStopItem.value.trim().toLowerCase())
  return set
})

const bagManagerRows = computed(() =>
  items.value.map((it) => {
    const low = String(it.name || '').toLowerCase()
    const isScriptNeeded = scriptProtectedItemNames.value.has(low)
    const protectedReason = it.equipped
      ? 'Dipakai (Equipped)'
      : (it.type === 'Class' ? 'Class' : (isScriptNeeded ? 'Terkait Script' : ''))
    return { ...it, isScriptNeeded, protectedReason }
  }),
)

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
  formAutoBoostXp.value = Boolean(b.auto_boost_xp)
  formAutoBoostGold.value = Boolean(b.auto_boost_gold)
  formAutoBoostRep.value = Boolean(b.auto_boost_rep)
  formAutoBoostCp.value = Boolean(b.auto_boost_cp)
  formPullBoostBank.value = b.pull_boost_from_bank !== false
  formAutoPotion.value = Boolean(b.auto_potion)
  formPotionName.value = b.potion_name || ''
  formPotionHp.value = Number(b.potion_hp_percent || 55)
  formPotionCooldownSec.value = Number(b.potion_cooldown_sec || 15)
  formReactiveCombat.value = b.reactive_combat !== false
  formHealHp.value = Number(b.heal_hp_percent || 60)
  formPauseReflect.value = b.pause_on_reflect !== false
  try {
    const parsed = typeof b.combat_rules_json === 'string' ? JSON.parse(b.combat_rules_json) : (b.combat_rules_json || b.combat_rules || [])
    formCombatRules.value = Array.isArray(parsed) ? parsed : []
  } catch {
    formCombatRules.value = []
  }
  formPacketSniffer.value = Boolean(b.packet_sniffer)
  formRoomMode.value = ['public', 'auto'].includes(b.room_mode) ? b.room_mode : 'private'
  formPrivateRoomNum.value = b.private_room_number || '99999'
  formPacingJitter.value = Number(b.pacing_jitter_ms || 0)
  formAntiAfk.value = b.anti_afk !== false
  formSafeRoomEvade.value = Boolean(b.safe_room_evade)
  formSafeRoomThreshold.value = Number(b.safe_room_threshold || 3)
  formTargetLevel.value = Number(b.target_level || 0)
  formStopOnTargetLevel.value = Boolean(b.stop_on_target_level)
  formResumeCheckpoint.value = b.resume_from_checkpoint !== false
  try {
    const tq = typeof b.task_queue_json === 'string' ? JSON.parse(b.task_queue_json) : (b.task_queue || [])
    formTaskQueue.value = Array.isArray(tq) ? tq : []
  } catch {
    formTaskQueue.value = []
  }
  if (b.akiwek_options && typeof b.akiwek_options === 'object') {
    formAkiwekOptions.value = { ...b.akiwek_options }
  }
  if (!newQueueScriptId.value && scripts.value.length > 0) newQueueScriptId.value = scripts.value[0].id
  if (scripts.value.length === 0) scriptMode.value = 'file'
}

async function fetchPreStartReadiness() {
  const scope = page
  if (!current(scope) || isRunning.value) return
  loadingReadiness.value = true
  try {
    const res = await apiFetch(`/api/bots/${scope.id}/readiness`, {
      signal: scope.signal,
      method: 'POST',
      body: JSON.stringify({
        script_id: scriptMode.value === 'saved' ? formScriptId.value : null,
        character_id: formCharacterId.value,
        inline_raw_content: scriptMode.value === 'file' ? uploadedFileRaw.value : '',
        inline_filename: uploadedFileName.value,
        stop_item: formStopItem.value.trim(),
        stop_qty: formStopQty.value,
      }),
    })
    if (current(scope)) preChecks.value = res.checks || []
  } catch {
    // ignore transient readiness lookup errors
  } finally {
    if (current(scope)) loadingReadiness.value = false
  }
}

watch([formScriptId, formCharacterId, scriptMode, uploadedFileRaw], () => {
  if (!loading.value && bot.value && !isRunning.value) void fetchPreStartReadiness()
})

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
    const s = data.summary || {}
    if (s.current_gold != null && Number.isFinite(Number(s.current_gold))) {
      gold.value = Number(s.current_gold)
      nearGoldCap.value = gold.value >= Math.floor(Number(goldCap.value || 100000000) * 0.9)
    }
    if (s.current_acs != null && Number.isFinite(Number(s.current_acs))) {
      acs.value = Number(s.current_acs)
    }
    bot.value = {
      ...bot.value,
      ...(s.player_level != null ? { player_level: s.player_level } : {}),
      ...(s.player_exp != null ? { player_exp: s.player_exp } : {}),
      ...(s.player_exp_to_level != null ? { player_exp_to_level: s.player_exp_to_level } : {}),
      ...(s.active_class ? { active_class: s.active_class } : {}),
      latest_run: { ...bot.value.latest_run, summary: s },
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
    houseItems.value = snapshot.house || []
    houseSlots.value = Number(snapshot.house_slots || 20)
    soldItems.value = snapshot.sold_items || []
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
  if (!current(scope) || bankBusy.value || (!['load_bank', 'load_house'].includes(action) && !canMoveBank.value)) return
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
    } else if (action === 'to_bank' || action === 'house_to_bank') {
      pushToast(`${item?.name || 'Item'} dipindah ke Bank.`)
    } else if (action === 'to_inv') {
      pushToast(`${item?.name || 'Item'} ditarik ke Inventory.`)
    } else if (action === 'bank_to_house') {
      pushToast(`${item?.name || 'Item'} ditarik dari Bank ke House/Bag.`)
    } else {
      pushToast(res.message || 'Storage diperbarui.')
    }
    await loadBankAndInventory(scope)
  } catch (err) {
    if (current(scope)) pushToast(err.message, 'error')
  } finally {
    if (current(scope)) bankBusy.value = false
  }
}

function addCombatRule() {
  formCombatRules.value.push({
    condition: 'self_hp_lt',
    value: '50',
    action: 'use_skill',
    skill_key: 'a2',
  })
}

function removeCombatRule(idx) {
  formCombatRules.value.splice(idx, 1)
}

function buildAdvancedPatchBody() {
  return {
    auto_reconnect: formReconnect.value,
    loop_script: formLoop.value,
    drop_mode: formDropMode.value,
    drop_whitelist: formDropWhitelist.value,
    drop_blacklist: formDropBlacklist.value,
    auto_bank_ac: formAutoBankAc.value,
    watchdog_timeout_sec: Math.max(30, Number(formWatchdogSec.value) || 180),
    auto_server_hop: formAutoServerHop.value,
    auto_boost_xp: formAutoBoostXp.value,
    auto_boost_gold: formAutoBoostGold.value,
    auto_boost_rep: formAutoBoostRep.value,
    auto_boost_cp: formAutoBoostCp.value,
    pull_boost_from_bank: formPullBoostBank.value,
    auto_potion: formAutoPotion.value,
    potion_name: formPotionName.value.trim(),
    potion_hp_percent: Math.max(10, Math.min(95, Number(formPotionHp.value) || 55)),
    potion_cooldown_sec: Math.max(3, Math.min(120, Number(formPotionCooldownSec.value) || 15)),
    reactive_combat: formReactiveCombat.value,
    heal_hp_percent: Math.max(10, Math.min(95, Number(formHealHp.value) || 60)),
    pause_on_reflect: formPauseReflect.value,
    combat_rules_json: JSON.stringify(formCombatRules.value || []),
    packet_sniffer: formPacketSniffer.value,
    room_mode: formRoomMode.value,
    private_room_number: String(formPrivateRoomNum.value || '99999').replace(/[^0-9]/g, '') || '99999',
    pacing_jitter_ms: Math.max(0, Math.min(2500, Number(formPacingJitter.value) || 0)),
    anti_afk: formAntiAfk.value,
    safe_room_evade: formSafeRoomEvade.value,
    safe_room_threshold: Math.max(1, Number(formSafeRoomThreshold.value) || 3),
    target_level: Math.min(100, Math.max(0, Number(formTargetLevel.value) || 0)),
    stop_on_target_level: formStopOnTargetLevel.value,
    resume_from_checkpoint: formResumeCheckpoint.value,
    task_queue_json: JSON.stringify(formTaskQueue.value || []),
  }
}

function addTaskQueueItem() {
  const sid = Number(newQueueScriptId.value || formScriptId.value || scripts.value[0]?.id)
  const sc = scripts.value.find((s) => s.id === sid)
  if (!sc) return
  formTaskQueue.value.push({
    id: `tq-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    script_id: sc.id,
    script_name: sc.name,
    source_format: sc.source_format || 'simple-json',
    akiwek_options: sc.source_format === 'akiwek-cs' ? { ...formAkiwekOptions.value } : undefined,
    stop_item: newQueueStopItem.value.trim(),
    stop_qty: 1,
    target_level: Math.max(0, Math.min(100, Number(newQueueTargetLevel.value) || 0)),
    status: 'pending',
  })
  newQueueStopItem.value = ''
  newQueueTargetLevel.value = 0
}

function removeTaskQueueItem(idx) {
  formTaskQueue.value.splice(idx, 1)
}

function resetTaskQueue() {
  formTaskQueue.value = formTaskQueue.value.map((t) => ({ ...t, status: 'pending' }))
}

async function togglePause() {
  const scope = page
  if (!current(scope) || !isRunning.value || pauseBusy.value) return
  pauseBusy.value = true
  try {
    const endpoint = summary.value.paused ? 'resume' : 'pause'
    const res = await apiFetch(`/api/bots/${scope.id}/${endpoint}`, { method: 'POST', body: JSON.stringify({}) })
    if (res?.ok) pushToast(res.paused ? 'Bot dijeda.' : 'Bot dilanjutkan.')
    await pollLive(scope, true)
  } catch (err) {
    pushToast(err.message, 'error')
  } finally {
    pauseBusy.value = false
  }
}

async function moveSelectedBagItems() {
  const list = bagSelectedIds.value
    .map((cid) => items.value.find((i) => i.char_item_id === cid))
    .filter((i) => i && !i.equipped)
  if (list.length === 0) return
  if (!window.confirm(`Pindahkan ${list.length} item terpilih ke Bank sekarang?`)) return
  bagMoveBusy.value = true
  try {
    const res = await apiFetch(`/api/bots/${page.id}/bag-move-batch`, {
      method: 'POST',
      body: JSON.stringify({ items: list.map((i) => ({ item_id: i.item_id, char_item_id: i.char_item_id, name: i.name })) }),
    })
    pushToast(`${res.moved || 0} item berhasil dipindah ke Bank.`)
    bagSelectedIds.value = []
    showBagManager.value = false
    await loadBankAndInventory(page)
  } catch (err) {
    pushToast(err.message, 'error')
  } finally {
    bagMoveBusy.value = false
  }
}

async function saveAdvancedConfig(quiet = false) {
  const scope = page
  if (!current(scope)) return
  savingCfg.value = true
  try {
    const res = await apiFetch(`/api/bots/${scope.id}`, {
      signal: scope.signal,
      method: 'PATCH',
      body: JSON.stringify(buildAdvancedPatchBody()),
    })
    if (res?.bot && !quiet) {
      bot.value = res.bot
      pushToast('Pengaturan lanjutan disimpan.')
    }
  } catch (err) {
    if (!quiet) pushToast(err.message, 'error')
  } finally {
    savingCfg.value = false
  }
}

async function toggleSnifferLive() {
  const scope = page
  if (!current(scope) || snifferBusy.value) return
  snifferBusy.value = true
  const next = !formPacketSniffer.value
  try {
    await apiFetch(`/api/bots/${scope.id}/sniffer`, {
      signal: scope.signal,
      method: 'POST',
      body: JSON.stringify({ enabled: next }),
    })
    formPacketSniffer.value = next
    pushToast(`Packet Sniffer ${next ? 'diaktifkan' : 'dimatikan'}.`)
  } catch (err) {
    pushToast(err.message, 'error')
  } finally {
    snifferBusy.value = false
  }
}

async function convertSnifferToScript() {
  const steps = []
  for (const pkt of [...capturedPackets.value].reverse()) {
    const raw = String(pkt.raw || '')
    if (pkt.kind !== 'xt' || !raw.startsWith('%xt%zm%')) continue
    const parts = raw.split('%')
    const cmd = parts[3]
    if (cmd === 'cmd' && parts[5] === 'tfer' && parts[7]) {
      steps.push({ type: 'join', map: parts[7], cell: 'Enter', pad: 'Spawn' })
    } else if (cmd === 'moveToCell' && parts[5]) {
      steps.push({ type: 'move', cell: parts[5], pad: parts[6] || 'Spawn' })
    } else if (cmd === 'acceptQuest' && Number(parts[5])) {
      steps.push({ type: 'quest_accept', quest_id: Number(parts[5]) })
    } else if (cmd === 'tryQuestComplete' && Number(parts[5])) {
      steps.push({ type: 'quest_complete', quest_id: Number(parts[5]) })
    } else if (cmd === 'getMapItem' && Number(parts[5])) {
      steps.push({ type: 'get_map_item', map_item_id: Number(parts[5]) })
    }
  }
  if (steps.length === 0) {
    pushToast('Belum ada paket TX aksi (tfer/move/quest/mapItem) untuk dikonversi.', 'error')
    return
  }
  try {
    const res = await apiFetch('/api/scripts', {
      method: 'POST',
      body: JSON.stringify({
        name: `Sniffer Record (${bot.value?.label || 'Bot'})`,
        category: 'Custom',
        description: `Hasil rekaman Packet Sniffer (${steps.length} step)`,
        raw_content: JSON.stringify(steps, null, 2),
      }),
    })
    scripts.value.unshift(res.script)
    pushToast(`Script "${res.script.name}" dibuat (${steps.length} step)!`)
  } catch (err) {
    pushToast(err.message, 'error')
  }
}

async function loadShopPlanner() {
  const scope = page
  const sid = Number(shopIdInput.value)
  if (!current(scope) || !Number.isFinite(sid) || sid <= 0) {
    shopErr.value = 'Masukkan Shop ID angka yang valid.'
    return
  }
  loadingShop.value = true
  shopErr.value = ''
  acConfirmItem.value = null
  try {
    const res = await apiFetch(`/api/bots/${scope.id}/shop`, {
      signal: scope.signal,
      method: 'POST',
      body: JSON.stringify({ shop_id: sid }),
    })
    shopData.value = res.shop
  } catch (err) {
    shopErr.value = err.message
  } finally {
    loadingShop.value = false
  }
}

async function craftShopItem(item, approveAc = false) {
  if (!shopData.value) return
  if (item.ac && item.cost > 0 && !approveAc) {
    acConfirmItem.value = item
    return
  }
  craftingName.value = item.name
  acConfirmItem.value = null
  try {
    const res = await apiFetch(`/api/bots/${page.id}/craft`, {
      method: 'POST',
      body: JSON.stringify({
        shop_id: shopData.value.shop_id,
        item: item.name,
        qty: 1,
        approve_ac: Boolean(approveAc),
      }),
    })
    pushToast(`Craft/Beli berhasil: ${res.item || item.name}`)
    await Promise.all([loadBankAndInventory(page), loadShopPlanner()])
  } catch (err) {
    pushToast(err.message, 'error')
  } finally {
    craftingName.value = ''
  }
}

async function createMissingMatsScript(item) {
  const missing = item.missing || []
  if (missing.length === 0) return
  const steps = []
  for (const m of missing) {
    steps.push({ type: 'kill_for', target: '*', item: m.name, qty: m.need, scope: 'available' })
  }
  steps.push({ type: 'buy_item', shop_id: shopData.value.shop_id, item: item.name, qty: 1 })
  try {
    const res = await apiFetch('/api/scripts', {
      method: 'POST',
      body: JSON.stringify({
        name: `Merge — ${item.name}`,
        category: 'Farming',
        description: `Auto-planner dari Shop #${shopData.value.shop_id} (${missing.length} bahan kurang)`,
        raw_content: JSON.stringify(steps, null, 2),
      }),
    })
    scripts.value.unshift(res.script)
    pushToast(`Script "${res.script.name}" disimpan ke Daftar Script!`)
  } catch (err) {
    pushToast(err.message, 'error')
  }
}

async function loadInitial(scope) {
  try {
    const [res, routesRes] = await Promise.all([
      apiFetch(`/api/bots/${scope.id}`, { signal: scope.signal }),
      apiFetch('/api/scripts/class-routes', { signal: scope.signal }).catch(() => ({ routes: [] })),
    ])
    if (!current(scope)) return
    showBot(res.bot)
    servers.value = res.servers || []
    scripts.value = res.scripts || []
    storySagas.value = Array.isArray(res.story_sagas) ? res.story_sagas : []
    categoryGroups.value = res.category_groups && typeof res.category_groups === 'object' ? res.category_groups : {}
    characters.value = res.characters || []
    classRoutes.value = routesRes.routes || []
    syncFormFromBot(res.bot)
    await Promise.all([pollLive(scope, true), loadBankAndInventory(scope), fetchPreStartReadiness()])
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

const activeAkiwekOptionDefs = computed(() => {
  if (scriptMode.value === 'file') {
    return Array.isArray(uploadAudit.value?.options) ? uploadAudit.value.options : []
  }
  const sc = scripts.value.find((s) => s.id === formScriptId.value)
  return Array.isArray(sc?.akiwek_meta?.options) ? sc.akiwek_meta.options : []
})

watch(activeAkiwekOptionDefs, (defs) => {
  for (const opt of defs || []) {
    if (formAkiwekOptions.value[opt.Name ?? opt.name] === undefined) {
      const k = opt.Name ?? opt.name
      if (k) formAkiwekOptions.value[k] = opt.DefaultValue ?? opt.default ?? ''
    }
  }
}, { immediate: true })

function resetAkiwekOptions() {
  const next = {}
  for (const opt of activeAkiwekOptionDefs.value || []) {
    const k = opt.Name ?? opt.name
    if (k) next[k] = opt.DefaultValue ?? opt.default ?? ''
  }
  formAkiwekOptions.value = next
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

  if (!/\.(gbot|json|txt|cs)$/i.test(file.name)) {
    uploadError.value = 'Pilih file .gbot, .json, atau .cs.'
    return
  }
  if (file.size > 4 * 1024 * 1024) {
    uploadError.value = 'Ukuran file maksimal 4 MB.'
    return
  }

  checkingFile.value = true
  uploadAudit.value = null
  uploadedFileName.value = file.name
  uploadedFileSize.value = Math.max(1, Math.round(file.size / 1024))
  try {
    const raw = await file.text()
    if (!valid()) return
    const resp = await fetch('/api/scripts/check', {
      signal: scope.signal,
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ filename: file.name, raw_content: raw }),
    })
    const check = await resp.json().catch(() => ({}))
    if (!valid()) return
    uploadAudit.value = check
    if (!resp.ok || check.rejected || !check.ok) {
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

async function start(options = {}) {
  const scope = page
  if (!current(scope) || !canStart.value) return
  busy.value = true
  error.value = ''
  try {
    await saveAdvancedConfig(true)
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
      target_level: Math.min(100, Math.max(0, Number(formTargetLevel.value) || 0)),
      stop_on_target_level: formStopOnTargetLevel.value,
      resume_from_checkpoint: formResumeCheckpoint.value,
      resume_checkpoint_idx: Number(options?.resume_checkpoint_idx || 0),
      start_stage_label: options?.start_stage_label ?? formStartStageLabel.value,
      akiwek_options: formAkiwekOptions.value || {},
    }
    if (scriptMode.value === 'file') {
      body.inline_raw_content = uploadedFileRaw.value
      body.inline_filename = uploadedFileName.value
    } else {
      body.script_id = formScriptId.value
      const chosenSc = scripts.value.find((s) => s.id === formScriptId.value)
      if (chosenSc) recordRecentScript(chosenSc)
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

function onModalKeydown(e) {
  if (e.key === 'Escape' && scriptBrowserModal.value) {
    scriptBrowserModal.value = false
  }
}

watch(monitorTab, (tab) => {
  if (tab === 'log') {
    nextTick(() => {
      if (logEl.value) logEl.value.scrollTop = logEl.value.scrollHeight
    })
  }
})

watch(() => summary.value?.pending_purchase?.purchase_id, (id) => {
  if (id) monitorTab.value = 'summary'
})

watch(() => bot.value?.id, () => {
  initializedMonitorTab = false
})

watch(() => bot.value, (b) => {
  if (!b || initializedMonitorTab) return
  initializedMonitorTab = true
  monitorTab.value = b.latest_run ? 'summary' : 'inventory'
})

onMounted(() => window.addEventListener('keydown', onModalKeydown))
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onModalKeydown)
  closePage()
})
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
        <!-- Status Card (Compact Hero Header + 4-Stat Live Grid) -->
        <section class="panel p-4 sm:p-5 space-y-3.5">
          <div class="flex flex-wrap items-start justify-between gap-3">
            <div class="min-w-0 space-y-1">
              <div class="flex flex-wrap items-center gap-2">
                <h2 class="font-display text-xl font-bold text-[#e6b333] leading-tight truncate">
                  {{ bot.label }}
                </h2>
                <span
                  class="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold"
                  :class="
                    isRunning
                      ? 'border-emerald-500/60 bg-emerald-950/70 text-emerald-300'
                      : 'border-[#5d4c32] bg-[#130f0c] text-[#b8aa97]'
                  "
                >
                  <span
                    class="live-dot"
                    :class="isRunning ? 'bg-emerald-400' : 'bg-[#b8aa97] opacity-60'"
                  />
                  {{ statusLabel }}
                </span>
              </div>
              <div class="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#b8aa97]">
                <strong class="text-[#f1eadb] truncate max-w-[160px]">{{ bot.aqw_user }}</strong>
                <span aria-hidden="true">·</span>
                <span class="text-[#f9db85] truncate max-w-[240px]">{{ bot.script_name }}</span>
              </div>
              <p class="text-[11px] text-[#b8aa97] tabular">
                <template v-if="isRunning">
                  Aktif {{ formatDuration(bot.uptime_seconds) }} • {{ bot.latest_run?.state || bot.status }}
                </template>
                <template v-else-if="bot.latest_run?.stop_reason">
                  Terakhir berhenti: {{ bot.latest_run.stop_reason }}
                </template>
                <template v-else>
                  Siap dijalankan • Tanpa batas waktu
                </template>
              </p>
            </div>

            <div v-if="isRunning" class="flex items-center gap-2">
              <button
                type="button"
                class="btn-outline px-3.5 py-2 text-xs sm:text-sm font-semibold"
                :disabled="pauseBusy"
                @click="togglePause"
              >
                <Play v-if="summary.paused" class="h-4 w-4 text-emerald-400" />
                <Pause v-else class="h-4 w-4 text-amber-300" />
                <span>{{ summary.paused ? 'Lanjutkan' : 'Jeda' }}</span>
              </button>
              <button
                type="button"
                class="btn-danger px-3.5 py-2 text-xs sm:text-sm font-semibold"
                :disabled="busy"
                @click="stop"
              >
                <Square class="h-4 w-4" />
                <span>Stop bot</span>
              </button>
            </div>
          </div>

          <BotStage
            :status="bot.status"
            :stage="summary.stage || ''"
            :has-run="Boolean(bot.latest_run)"
            :warning="warning"
            :target="summary.target || null"
          />

          <div class="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
            <div class="rounded-md border border-[#5d4c32]/70 bg-black/35 px-3 py-2.5">
              <div class="flex items-center justify-between gap-1 text-[11px] text-[#b8aa97]">
                <span>Gold</span>
                <span v-if="nearGoldCap" class="text-[10px] font-bold text-red-400">CAP</span>
              </div>
              <div class="mt-0.5 text-base font-semibold text-[#f9db85] tabular truncate">
                {{ formatNumber(gold) }}
              </div>
              <div v-if="summary.gold > 0" class="mt-0.5 text-[10px] font-medium text-emerald-400 tabular truncate">
                +{{ formatNumber(summary.gold) }} sesi
              </div>
            </div>

            <div class="rounded-md border border-[#5d4c32]/70 bg-black/35 px-3 py-2.5">
              <div class="text-[11px] text-[#b8aa97]">ACs</div>
              <div class="mt-0.5 text-base font-semibold text-cyan-300 tabular truncate">
                {{ formatNumber(acs) }}
              </div>
              <div class="mt-0.5 text-[10px] text-[#b8aa97] tabular truncate">
                Bag {{ items.length }}/{{ bagSlots }}
              </div>
            </div>

            <div class="rounded-md border border-[#5d4c32]/70 bg-black/35 px-3 py-2.5">
              <div class="text-[11px] text-[#b8aa97]">Kill / Quest</div>
              <div class="mt-0.5 text-base font-semibold text-[#f1eadb] tabular truncate">
                {{ formatNumber(summary.kills || 0) }} / {{ formatNumber(summary.quests_completed || 0) }}
              </div>
              <div class="mt-0.5 text-[10px] text-[#b8aa97] tabular truncate">
                Mati {{ formatNumber(summary.deaths || 0) }}
              </div>
            </div>

            <div class="rounded-md border border-[#5d4c32]/70 bg-black/35 px-3 py-2.5">
              <div class="text-[11px] text-[#b8aa97]">Durasi / Rate</div>
              <div class="mt-0.5 text-base font-semibold text-[#f1eadb] tabular truncate">
                {{ formatDuration(isRunning ? bot.uptime_seconds : (summary.duration_seconds || 0)) }}
              </div>
              <div class="mt-0.5 text-[10px] text-[#f9db85] tabular truncate">
                {{ rates.gold_per_hour > 0 ? `${formatNumber(rates.gold_per_hour)} g/jam` : (summary.active_server || bot.server) }}
              </div>
            </div>
          </div>

          <!-- Always-visible Player EXP & Class Rank Progress Bars -->
          <div class="grid gap-3 sm:grid-cols-2">
            <div class="rounded-md border border-[#5d4c32]/70 bg-black/35 p-3 space-y-1.5">
              <div class="flex items-center justify-between gap-2">
                <span class="text-xs font-semibold text-[#f9db85]">EXP Player</span>
                <span class="rounded bg-[#3c3120] px-2 py-0.5 text-[11px] font-bold text-[#f9db85]">
                  Lv. {{ playerProgress.level ?? '—' }}
                </span>
              </div>
              <div class="flex items-baseline justify-between gap-2 text-xs tabular">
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
              <div class="flex items-baseline justify-between gap-2 text-xs tabular">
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
        <form v-if="!isRunning" class="panel p-4 sm:p-5 space-y-4" @submit.prevent="start">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <h2 class="plaque">Konfigurasi Start</h2>
            <span class="text-[11px] text-[#b8aa97]">
              Semua tab tersimpan otomatis saat Start
            </span>
          </div>

          <div class="subtab-bar" role="tablist" aria-label="Tab Konfigurasi Start">
            <button
              type="button"
              role="tab"
              :aria-selected="configTab === 'main'"
              class="subtab-btn"
              :class="configTab === 'main' ? 'subtab-btn-active' : ''"
              @click="configTab = 'main'"
            >
              <Compass class="h-3.5 w-3.5" />
              <span>Utama</span>
            </button>
            <button
              type="button"
              role="tab"
              :aria-selected="configTab === 'combat'"
              class="subtab-btn"
              :class="configTab === 'combat' ? 'subtab-btn-active' : ''"
              @click="configTab = 'combat'"
            >
              <Swords class="h-3.5 w-3.5" />
              <span>Combat &amp; Stop</span>
            </button>
            <button
              type="button"
              role="tab"
              :aria-selected="configTab === 'advanced'"
              class="subtab-btn"
              :class="configTab === 'advanced' ? 'subtab-btn-active' : ''"
              @click="configTab = 'advanced'"
            >
              <Layers class="h-3.5 w-3.5" />
              <span>Lanjutan</span>
            </button>
          </div>

          <!-- TAB 1: UTAMA (Script Picker + Login + Server/Class) -->
          <div v-show="configTab === 'main'" class="space-y-4">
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
            <div v-if="scriptMode === 'saved'" class="space-y-2.5">
              <!-- Active selected script summary -->
              <div
                v-if="selectedScriptRecord"
                class="rounded-md border border-[#e6b333]/60 bg-[#231a12] px-3 py-2.5 space-y-1"
              >
                <div class="flex flex-wrap items-center justify-between gap-2">
                  <div class="min-w-0 flex items-center gap-2">
                    <CheckCircle2 class="h-4 w-4 text-[#e6b333] shrink-0" />
                    <span class="font-semibold text-xs text-[#f9db85] truncate">{{ selectedScriptRecord.name }}</span>
                  </div>
                  <div class="flex items-center gap-1.5">
                    <button
                      type="button"
                      class="inline-flex items-center gap-1 rounded border border-[#5d4c32] bg-black/40 px-2 py-0.5 text-[11px] hover:border-[#e6b333] cursor-pointer"
                      :class="isFavoriteScript(selectedScriptRecord) ? 'text-[#e6b333]' : 'text-[#b8aa97]'"
                      :title="isFavoriteScript(selectedScriptRecord) ? 'Hapus dari Favorit' : 'Simpan ke Favorit'"
                      @click="toggleFavoriteScript(selectedScriptRecord)"
                    >
                      <Star class="h-3 w-3" :class="isFavoriteScript(selectedScriptRecord) ? 'fill-[#e6b333]' : ''" />
                      <span>Favorit</span>
                    </button>
                    <button
                      type="button"
                      class="inline-flex items-center gap-1 rounded border border-[#5d4c32] bg-black/40 px-2 py-0.5 text-[11px] text-[#f9db85] hover:border-[#e6b333] cursor-pointer"
                      @click="scriptBrowserModal = true"
                    >
                      <Maximize2 class="h-3 w-3" /> Browser Penuh
                    </button>
                  </div>
                </div>
                <div class="flex flex-wrap items-center gap-1.5 text-[10px]">
                  <span class="rounded border px-1.5 py-0.5 font-semibold" :class="scriptCategoryBadgeClass(selectedScriptRecord.category)">
                    {{ selectedScriptRecord.category }} • {{ scriptSubGroupOf(selectedScriptRecord) }}
                  </span>
                  <span
                    class="rounded border px-1.5 py-0.5 font-semibold"
                    :class="selectedScriptRecord.source_format === 'akiwek-cs' ? 'border-emerald-600/60 bg-emerald-950/60 text-emerald-300' : 'border-[#5d4c32] bg-black/40 text-[#b8aa97]'"
                  >
                    {{ selectedScriptRecord.source_format === 'akiwek-cs' ? 'AKIWEK .CS' : `${selectedScriptRecord.command_count} STEP` }}
                  </span>
                  <span
                    v-if="isMemberScript(selectedScriptRecord)"
                    class="rounded border border-amber-500/60 bg-amber-950/60 px-1.5 py-0.5 font-semibold text-amber-300"
                  >
                    Mem Only
                  </span>
                  <span
                    v-if="scriptOptionCount(selectedScriptRecord) > 0"
                    class="rounded border border-violet-500/60 bg-violet-950/60 px-1.5 py-0.5 font-semibold text-violet-300"
                  >
                    {{ scriptOptionCount(selectedScriptRecord) }} Opsi
                  </span>
                </div>
                <p v-if="selectedScriptRecord.description" class="text-[11px] text-[#b8aa97] line-clamp-2">
                  {{ selectedScriptRecord.description }}
                </p>
              </div>

              <!-- Level 1: Category tabs with counts -->
              <div v-if="scriptCategoryTabs.length > 2" class="flex flex-wrap gap-1.5">
                <button
                  v-for="tab in scriptCategoryTabs"
                  :key="tab.name"
                  type="button"
                  class="rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-colors cursor-pointer"
                  :class="
                    scriptCategory === tab.name
                      ? 'border-[#e6b333] bg-[#e6b333] text-[#1c120c]'
                      : 'border-[#5d4c32]/70 bg-[#130f0c] text-[#b8aa97] hover:text-[#f1eadb]'
                  "
                  @click="scriptCategory = tab.name"
                >
                  {{ tab.name }} ({{ tab.count }})
                </button>
              </div>

              <!-- Level 2: Sub-group filter chips + dropdown when a grouped category is selected -->
              <div v-if="availableSubGroups.length > 1" class="rounded-md border border-[#5d4c32]/50 bg-black/25 p-2 space-y-1.5">
                <div class="flex items-center justify-between gap-2">
                  <span class="text-[10px] font-semibold uppercase tracking-wider text-[#f9db85]">
                    Sub-grup {{ scriptCategory }} ({{ availableSubGroups.length }})
                  </span>
                  <button
                    v-if="scriptSubGroup !== 'Semua Grup'"
                    type="button"
                    class="text-[10px] text-[#f9db85] hover:underline cursor-pointer"
                    @click="scriptSubGroup = 'Semua Grup'"
                  >
                    Tampilkan semua
                  </button>
                </div>
                <div class="flex flex-wrap gap-1 max-h-24 overflow-auto">
                  <button
                    type="button"
                    class="rounded-full border px-2 py-0.5 text-[10px] font-semibold transition-colors cursor-pointer"
                    :class="
                      scriptSubGroup === 'Semua Grup'
                        ? 'border-[#e6b333] bg-[#e6b333]/20 text-[#f9db85]'
                        : 'border-[#5d4c32]/60 bg-[#130f0c] text-[#b8aa97] hover:text-[#f1eadb]'
                    "
                    @click="scriptSubGroup = 'Semua Grup'"
                  >
                    Semua Grup
                  </button>
                  <button
                    v-for="sg in availableSubGroups"
                    :key="sg.name"
                    type="button"
                    class="rounded-full border px-2 py-0.5 text-[10px] font-medium transition-colors cursor-pointer"
                    :class="
                      scriptSubGroup === sg.name
                        ? 'border-[#e6b333] bg-[#e6b333] text-[#1c120c] font-semibold'
                        : 'border-[#5d4c32]/60 bg-[#130f0c] text-[#b8aa97] hover:text-[#f1eadb]'
                    "
                    @click="scriptSubGroup = sg.name"
                  >
                    {{ sg.name }} ({{ sg.count }})
                  </button>
                </div>
              </div>

              <!-- Search + Format & F2P Quick Filters -->
              <div class="flex flex-col gap-2 sm:flex-row sm:items-center">
                <div class="relative flex-1">
                  <Search class="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-[#b8aa97] pointer-events-none" />
                  <input
                    v-model="scriptSearch"
                    type="text"
                    class="field-input pl-8 pr-8 py-2 text-xs"
                    placeholder="Cari nama, grup, atau deskripsi script..."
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
                <div class="flex flex-wrap items-center gap-1 shrink-0 text-[10px]">
                  <button
                    type="button"
                    class="rounded border px-2 py-1 font-semibold cursor-pointer"
                    :class="scriptFormatFilter === 'all' ? 'border-[#e6b333] bg-[#3c3120] text-[#f9db85]' : 'border-[#5d4c32]/60 bg-[#130f0c] text-[#b8aa97]'"
                    @click="scriptFormatFilter = 'all'"
                  >
                    Semua
                  </button>
                  <button
                    type="button"
                    class="rounded border px-2 py-1 font-semibold cursor-pointer"
                    :class="scriptFormatFilter === 'akiwek-cs' ? 'border-emerald-500 bg-emerald-950/60 text-emerald-300' : 'border-[#5d4c32]/60 bg-[#130f0c] text-[#b8aa97]'"
                    @click="scriptFormatFilter = scriptFormatFilter === 'akiwek-cs' ? 'all' : 'akiwek-cs'"
                  >
                    .CS
                  </button>
                  <button
                    type="button"
                    class="rounded border px-2 py-1 font-semibold cursor-pointer"
                    :class="scriptFormatFilter === 'gbot' ? 'border-[#e6b333] bg-[#3c3120] text-[#f9db85]' : 'border-[#5d4c32]/60 bg-[#130f0c] text-[#b8aa97]'"
                    @click="scriptFormatFilter = scriptFormatFilter === 'gbot' ? 'all' : 'gbot'"
                  >
                    .GBOT
                  </button>
                  <button
                    type="button"
                    class="rounded border px-2 py-1 font-semibold cursor-pointer"
                    :class="scriptF2pOnly ? 'border-sky-500 bg-sky-950/60 text-sky-300' : 'border-[#5d4c32]/60 bg-[#130f0c] text-[#b8aa97]'"
                    @click="scriptF2pOnly = !scriptF2pOnly"
                  >
                    F2P Only
                  </button>
                </div>
              </div>

              <!-- Grouped collapsible script list -->
              <div class="flex items-center justify-between text-[11px] text-[#b8aa97] px-0.5">
                <span>Menampilkan {{ filteredScripts.length }} script dalam {{ groupedPickerScripts.length }} grup</span>
                <div v-if="groupedPickerScripts.length > 1" class="flex items-center gap-2">
                  <button type="button" class="text-[#f9db85] hover:underline cursor-pointer" @click="setAllPickGroupsCollapsed(false)">Buka Semua</button>
                  <button type="button" class="hover:underline cursor-pointer" @click="setAllPickGroupsCollapsed(true)">Tutup Semua</button>
                </div>
              </div>

              <div class="max-h-80 overflow-auto rounded-md border border-[#5d4c32]/70 bg-black/35 p-2 space-y-2">
                <div
                  v-for="sec in groupedPickerScripts"
                  :key="sec.key"
                  class="rounded border border-[#5d4c32]/45 bg-[#120e0b]/90"
                >
                  <button
                    type="button"
                    class="flex w-full items-center justify-between gap-2 px-2.5 py-1.5 text-left text-xs font-semibold hover:bg-[#1e1711] cursor-pointer"
                    @click="togglePickGroup(sec.key)"
                  >
                    <span class="min-w-0 inline-flex items-center gap-1.5 truncate">
                      <ChevronRight v-if="collapsedPickGroups[sec.key]" class="h-3.5 w-3.5 text-[#b8aa97] shrink-0" />
                      <ChevronDown v-else class="h-3.5 w-3.5 text-[#e6b333] shrink-0" />
                      <span class="rounded border px-1.5 py-0.5 text-[10px]" :class="scriptCategoryBadgeClass(sec.category)">
                        {{ sec.category }}
                      </span>
                      <span class="text-[#f1eadb] truncate">{{ sec.subGroup }}</span>
                    </span>
                    <span class="shrink-0 text-[10px] text-[#b8aa97]">{{ sec.scripts.length }} script</span>
                  </button>

                  <div v-if="!collapsedPickGroups[sec.key]" class="border-t border-[#5d4c32]/30 p-1.5 space-y-1">
                    <div
                      v-for="sc in sec.scripts"
                      :key="sc.id"
                      class="flex w-full items-start justify-between gap-2 rounded px-2.5 py-2 text-left text-xs transition-colors"
                      :class="
                        formScriptId === sc.id
                          ? 'bg-[#3c3120] border border-[#e6b333]/85 text-[#f9db85]'
                          : 'border border-transparent bg-[#18130f]/80 text-[#f1eadb] hover:border-[#5d4c32]/70 hover:bg-[#221b15]'
                      "
                    >
                      <button
                        type="button"
                        class="min-w-0 flex-1 text-left space-y-0.5 cursor-pointer"
                        @click="chooseTemplateScript(sc, false)"
                      >
                        <div class="flex flex-wrap items-center gap-1.5">
                          <span class="font-semibold truncate">{{ sc.name }}</span>
                          <span
                            v-if="sc.source_format === 'akiwek-cs'"
                            class="shrink-0 rounded border border-emerald-600/60 bg-emerald-950/60 px-1 py-0.5 text-[9px] font-semibold text-emerald-300"
                          >
                            .CS
                          </span>
                          <span
                            v-else
                            class="shrink-0 rounded border border-[#5d4c32] bg-black/40 px-1 py-0.5 text-[9px] text-[#b8aa97]"
                          >
                            {{ sc.command_count }} step
                          </span>
                          <span
                            v-if="isMemberScript(sc)"
                            class="shrink-0 rounded border border-amber-500/60 bg-amber-950/60 px-1 py-0.5 text-[9px] font-semibold text-amber-300"
                          >
                            Mem
                          </span>
                          <span
                            v-if="scriptOptionCount(sc) > 0"
                            class="shrink-0 rounded border border-violet-500/60 bg-violet-950/60 px-1 py-0.5 text-[9px] font-semibold text-violet-300"
                          >
                            {{ scriptOptionCount(sc) }} Opsi
                          </span>
                        </div>
                        <p v-if="sc.description" class="text-[11px] text-[#b8aa97] line-clamp-1">
                          {{ sc.description }}
                        </p>
                      </button>
                      <div class="shrink-0 flex items-center gap-1.5 mt-0.5">
                        <button
                          type="button"
                          class="p-0.5 hover:text-[#e6b333] cursor-pointer"
                          :class="isFavoriteScript(sc) ? 'text-[#e6b333]' : 'text-[#7f705b]'"
                          :aria-label="isFavoriteScript(sc) ? 'Hapus favorit' : 'Tambah favorit'"
                          @click.stop="toggleFavoriteScript(sc)"
                        >
                          <Star class="h-3.5 w-3.5" :class="isFavoriteScript(sc) ? 'fill-[#e6b333]' : ''" />
                        </button>
                        <Check v-if="formScriptId === sc.id" class="h-4 w-4 text-[#e6b333]" />
                      </div>
                    </div>
                  </div>
                </div>

                <p v-if="filteredScripts.length === 0" class="p-4 text-center text-xs text-[#b8aa97]">
                  {{ scripts.length === 0 ? 'Belum ada template. Pakai file dari komputer.' : 'Tidak ada script yang cocok dengan filter.' }}
                </p>
              </div>

              <div class="flex items-center justify-between text-xs">
                <button
                  type="button"
                  class="text-[#b8aa97] hover:text-[#f9db85] hover:underline cursor-pointer"
                  @click="scriptBrowserModal = true"
                >
                  Buka pemilih layar penuh →
                </button>
                <router-link to="/scripts" class="text-[#f9db85] hover:underline">
                  Kelola template script →
                </router-link>
              </div>

              <!-- Fullscreen Script Browser Modal -->
              <div
                v-if="scriptBrowserModal"
                class="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-3 sm:p-5"
                @click.self="scriptBrowserModal = false"
              >
                <div class="panel w-full max-w-4xl max-h-[88vh] flex flex-col p-4 space-y-3 border-[#e6b333]/60">
                  <div class="flex items-center justify-between gap-2">
                    <div>
                      <h3 class="plaque text-sm">Pilih Script ({{ filteredScripts.length }} tersedia)</h3>
                      <p class="text-[11px] text-[#b8aa97]">Pilih kategori, sub-grup, atau cari script langsung.</p>
                    </div>
                    <button type="button" class="text-[#b8aa97] hover:text-[#f1eadb] p-1 cursor-pointer" @click="scriptBrowserModal = false">
                      <X class="h-5 w-5" />
                    </button>
                  </div>

                  <div class="flex flex-wrap gap-1.5">
                    <button
                      v-for="tab in scriptCategoryTabs"
                      :key="`modal-cat-${tab.name}`"
                      type="button"
                      class="rounded-full border px-2.5 py-1 text-[11px] font-semibold cursor-pointer"
                      :class="scriptCategory === tab.name ? 'border-[#e6b333] bg-[#e6b333] text-[#1c120c]' : 'border-[#5d4c32]/70 bg-[#130f0c] text-[#b8aa97]'"
                      @click="scriptCategory = tab.name"
                    >
                      {{ tab.name }} ({{ tab.count }})
                    </button>
                  </div>

                  <div v-if="availableSubGroups.length > 1" class="flex flex-wrap gap-1 max-h-20 overflow-auto">
                    <button
                      type="button"
                      class="rounded-full border px-2 py-0.5 text-[10px] font-semibold cursor-pointer"
                      :class="scriptSubGroup === 'Semua Grup' ? 'border-[#e6b333] bg-[#e6b333]/20 text-[#f9db85]' : 'border-[#5d4c32]/60 bg-[#130f0c] text-[#b8aa97]'"
                      @click="scriptSubGroup = 'Semua Grup'"
                    >
                      Semua Grup
                    </button>
                    <button
                      v-for="sg in availableSubGroups"
                      :key="`modal-sg-${sg.name}`"
                      type="button"
                      class="rounded-full border px-2 py-0.5 text-[10px] font-medium cursor-pointer"
                      :class="scriptSubGroup === sg.name ? 'border-[#e6b333] bg-[#e6b333] text-[#1c120c] font-semibold' : 'border-[#5d4c32]/60 bg-[#130f0c] text-[#b8aa97]'"
                      @click="scriptSubGroup = sg.name"
                    >
                      {{ sg.name }} ({{ sg.count }})
                    </button>
                  </div>

                  <div class="flex flex-wrap items-center gap-2">
                    <div class="relative flex-1 min-w-[180px]">
                      <Search class="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-[#b8aa97] pointer-events-none" />
                      <input
                        v-model="scriptSearch"
                        type="text"
                        class="field-input pl-8 py-1.5 text-xs"
                        placeholder="Cari script..."
                      />
                    </div>
                    <button
                      type="button"
                      class="rounded border px-2.5 py-1.5 text-[11px] font-semibold cursor-pointer"
                      :class="scriptF2pOnly ? 'border-sky-500 bg-sky-950/60 text-sky-300' : 'border-[#5d4c32]/60 bg-[#130f0c] text-[#b8aa97]'"
                      @click="scriptF2pOnly = !scriptF2pOnly"
                    >
                      F2P Only
                    </button>
                  </div>

                  <div class="flex-1 overflow-auto rounded border border-[#5d4c32]/60 bg-black/40 p-2 space-y-2">
                    <div v-for="sec in groupedPickerScripts" :key="`modal-sec-${sec.key}`" class="rounded border border-[#5d4c32]/40 bg-[#120e0b]">
                      <div class="flex items-center justify-between px-3 py-1.5 border-b border-[#5d4c32]/30 text-xs font-semibold">
                        <span class="inline-flex items-center gap-1.5">
                          <span class="rounded border px-1.5 py-0.5 text-[10px]" :class="scriptCategoryBadgeClass(sec.category)">
                            {{ sec.category }}
                          </span>
                          <span class="text-[#f9db85]">{{ sec.subGroup }}</span>
                        </span>
                        <span class="text-[11px] text-[#b8aa97]">{{ sec.scripts.length }}</span>
                      </div>
                      <div class="p-1.5 grid gap-1.5 sm:grid-cols-2">
                        <div
                          v-for="sc in sec.scripts"
                          :key="`modal-sc-${sc.id}`"
                          class="flex items-start justify-between gap-2 rounded p-2 text-left text-xs transition-colors"
                          :class="
                            formScriptId === sc.id
                              ? 'bg-[#3c3120] border border-[#e6b333] text-[#f9db85]'
                              : 'border border-[#5d4c32]/35 bg-[#18130f] text-[#f1eadb] hover:border-[#e6b333]/60'
                          "
                        >
                          <button type="button" class="min-w-0 flex-1 text-left cursor-pointer" @click="chooseTemplateScript(sc, true)">
                            <div class="font-semibold truncate">{{ sc.name }}</div>
                            <div class="mt-0.5 flex flex-wrap gap-1 text-[9px]">
                              <span class="rounded border px-1 py-0.5" :class="sc.source_format === 'akiwek-cs' ? 'border-emerald-600/60 text-emerald-300' : 'border-[#5d4c32] text-[#b8aa97]'">
                                {{ sc.source_format === 'akiwek-cs' ? 'AKIWEK .CS' : `${sc.command_count} step` }}
                              </span>
                              <span v-if="isMemberScript(sc)" class="rounded border border-amber-500/60 text-amber-300 px-1 py-0.5">Mem</span>
                              <span v-if="scriptOptionCount(sc) > 0" class="rounded border border-violet-500/60 text-violet-300 px-1 py-0.5">{{ scriptOptionCount(sc) }} Opsi</span>
                            </div>
                          </button>
                          <div class="shrink-0 flex items-center gap-1">
                            <button
                              type="button"
                              class="p-0.5 hover:text-[#e6b333] cursor-pointer"
                              :class="isFavoriteScript(sc) ? 'text-[#e6b333]' : 'text-[#7f705b]'"
                              @click.stop="toggleFavoriteScript(sc)"
                            >
                              <Star class="h-3.5 w-3.5" :class="isFavoriteScript(sc) ? 'fill-[#e6b333]' : ''" />
                            </button>
                            <Check v-if="formScriptId === sc.id" class="h-4 w-4 text-[#e6b333]" />
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <!-- FileDrop mode -->
            <div v-else class="space-y-2">
              <input
                ref="fileInput"
                type="file"
                accept=".gbot,.json,.txt,.cs"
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
                    <span>{{ uploadedFileName }} ({{ uploadedFileSize }} KB • {{ uploadedInfo.source_format === 'akiwek-cs' ? 'Akiwek C#' : `${uploadedInfo.command_count} command` }})</span>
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
                  <p class="text-[11px] text-[#b8aa97]">.gbot, .json, atau .cs (Akiwek), maks. 4 MB.</p>
                </template>
              </div>
              <p v-if="uploadError" class="rounded border border-red-700/70 bg-red-950/60 px-3 py-2 text-xs text-red-200 space-y-1">
                <strong class="block">{{ uploadError }}</strong>
                <span v-for="(u, i) in uploadAudit?.unsupported || []" :key="'up-' + i" class="block">
                  • Step #{{ u.index }} ({{ u.command }}): {{ u.fix_hint }}
                </span>
                <span v-for="(j, i) in uploadAudit?.broken_jumps || []" :key="'jmp-' + i" class="block">
                  • Step #{{ j.index }}: {{ j.reason }}
                </span>
                <span v-for="(d, i) in (uploadAudit?.diagnostics || []).filter((x) => x.severity === 'error').slice(0, 6)" :key="'cs-' + i" class="block font-mono">
                  • {{ d.id }} ({{ d.line }}:{{ d.column }}): {{ d.message }}
                </span>
              </p>
            </div>

            <!-- Dynamic Akiwek C# Script Options -->
            <div v-if="activeAkiwekOptionDefs.length > 0" class="mt-3 rounded border border-emerald-700/50 bg-emerald-950/20 p-3 space-y-2.5">
              <div class="flex items-center justify-between gap-2">
                <span class="text-xs font-semibold text-emerald-300">Opsi Script Akiwek (.cs) · {{ activeAkiwekOptionDefs.length }} opsi</span>
                <button
                  type="button"
                  class="inline-flex items-center gap-1 rounded border border-emerald-700/50 bg-black/40 px-2 py-0.5 text-[10px] text-emerald-200 hover:border-emerald-400 cursor-pointer"
                  @click="resetAkiwekOptions"
                >
                  <RotateCcw class="h-3 w-3" /> Reset Default
                </button>
              </div>
              <div class="grid gap-2.5 sm:grid-cols-2">
                <div v-for="opt in activeAkiwekOptionDefs" :key="(opt.Group || opt.group || 'Options') + ':' + (opt.Name || opt.name)" class="flex flex-col gap-1 text-xs rounded border border-emerald-900/40 bg-black/25 p-2">
                  <label class="text-[#f1eadb] font-medium">{{ opt.DisplayName || opt.displayName || opt.Name || opt.name }}</label>
                  <select
                    v-if="(opt.Type || opt.type) === 'enum'"
                    v-model="formAkiwekOptions[opt.Name || opt.name]"
                    class="field-input py-1 text-xs"
                  >
                    <option v-for="ev in (opt.EnumValues || opt.enumValues || [])" :key="ev" :value="ev">{{ ev }}</option>
                  </select>
                  <label v-else-if="(opt.Type || opt.type) === 'bool'" class="flex items-center gap-2 text-[#b8aa97] cursor-pointer">
                    <input
                      type="checkbox"
                      :checked="String(formAkiwekOptions[opt.Name || opt.name]) === 'true' || formAkiwekOptions[opt.Name || opt.name] === true"
                      class="accent-[#e6b333]"
                      @change="formAkiwekOptions[opt.Name || opt.name] = $event.target.checked ? 'true' : 'false'"
                    />
                    <span>{{ opt.Description || opt.description || 'Aktifkan' }}</span>
                  </label>
                  <input
                    v-else
                    v-model="formAkiwekOptions[opt.Name || opt.name]"
                    :type="(opt.Type || opt.type) === 'int' ? 'number' : 'text'"
                    class="field-input py-1 text-xs"
                    :placeholder="opt.Description || opt.description || ''"
                  />
                  <p v-if="(opt.Type || opt.type) !== 'bool' && (opt.Description || opt.description)" class="text-[10px] text-[#b8aa97] leading-snug">
                    {{ opt.Description || opt.description }}
                  </p>
                </div>
              </div>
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
          </div>

          <!-- TAB 2: COMBAT & STOP -->
          <div v-show="configTab === 'combat'" class="space-y-4">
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
          </div>

          <!-- TAB 3: LANJUTAN -->
          <div v-show="configTab === 'advanced'" class="space-y-4">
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

          <!-- Boost, Auto-Potion, Reactive Combat & Anti-AFK/Safety Config -->
          <div class="rounded-md border border-[#5d4c32]/70 bg-black/35 p-4 space-y-4 text-xs">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <h3 class="font-display text-xs font-bold uppercase tracking-wider text-[#f9db85]">
                Auto-Boost, Potion, Reactive Combat &amp; Room Safety
              </h3>
              <button type="button" class="btn-outline px-3 py-1 text-[11px]" :disabled="savingCfg" @click="saveAdvancedConfig(false)">
                {{ savingCfg ? 'Menyimpan...' : 'Simpan Pengaturan' }}
              </button>
            </div>

            <div class="grid gap-4 md:grid-cols-2">
              <!-- #1 Auto-Boost -->
              <div class="space-y-2 rounded border border-[#5d4c32]/50 bg-black/30 p-3">
                <div class="font-semibold text-[#f9db85] flex items-center gap-1.5">
                  <Zap class="h-3.5 w-3.5" /> Auto-Boost Manager
                </div>
                <div class="grid grid-cols-2 gap-1.5">
                  <label class="flex items-center gap-1.5 cursor-pointer"><input v-model="formAutoBoostXp" type="checkbox" class="accent-[#e6b333]" /> XP Boost</label>
                  <label class="flex items-center gap-1.5 cursor-pointer"><input v-model="formAutoBoostGold" type="checkbox" class="accent-[#e6b333]" /> Gold Boost</label>
                  <label class="flex items-center gap-1.5 cursor-pointer"><input v-model="formAutoBoostRep" type="checkbox" class="accent-[#e6b333]" /> Rep Boost</label>
                  <label class="flex items-center gap-1.5 cursor-pointer"><input v-model="formAutoBoostCp" type="checkbox" class="accent-[#e6b333]" /> CP Boost</label>
                </div>
                <label class="flex items-center gap-1.5 cursor-pointer text-[#b8aa97]">
                  <input v-model="formPullBoostBank" type="checkbox" class="accent-[#e6b333]" />
                  <span>Tarik Boost dari Bank otomatis bila di Bag habis</span>
                </label>
              </div>

              <!-- #2 Smart Auto-Potion -->
              <div class="space-y-2 rounded border border-[#5d4c32]/50 bg-black/30 p-3">
                <div class="flex items-center justify-between">
                  <span class="font-semibold text-[#f9db85] flex items-center gap-1.5">
                    <FlaskConical class="h-3.5 w-3.5" /> Auto-Potion / Tonic
                  </span>
                  <label class="flex items-center gap-1.5 cursor-pointer"><input v-model="formAutoPotion" type="checkbox" class="accent-[#e6b333]" /> Aktif</label>
                </div>
                <input v-model="formPotionName" type="text" class="field-input py-1 text-xs" placeholder="Nama Potion (kosong = otomatis pakai di Bag)" />
                <div class="grid grid-cols-2 gap-2">
                  <div>
                    <label class="block text-[10px] text-[#b8aa97]">Pakai saat HP &lt;= %</label>
                    <input v-model.number="formPotionHp" type="number" min="10" max="95" class="field-input py-1 text-xs" />
                  </div>
                  <div>
                    <label class="block text-[10px] text-[#b8aa97]">Cooldown (detik)</label>
                    <input v-model.number="formPotionCooldownSec" type="number" min="3" max="120" class="field-input py-1 text-xs" />
                  </div>
                </div>
              </div>

              <!-- #3 Reactive Combat -->
              <div class="space-y-2 rounded border border-[#5d4c32]/50 bg-black/30 p-3">
                <div class="font-semibold text-[#f9db85] flex items-center gap-1.5">
                  <Swords class="h-3.5 w-3.5" /> Reactive Combat &amp; Aura Hold
                </div>
                <div class="flex flex-wrap gap-3">
                  <label class="flex items-center gap-1.5 cursor-pointer"><input v-model="formReactiveCombat" type="checkbox" class="accent-[#e6b333]" /> Heal Priority</label>
                  <label class="flex items-center gap-1.5 cursor-pointer"><input v-model="formPauseReflect" type="checkbox" class="accent-[#e6b333]" /> Hold saat Reflect/Counter</label>
                </div>
                <div>
                  <label class="block text-[10px] text-[#b8aa97]">Heal priority saat HP &lt;= %</label>
                  <input v-model.number="formHealHp" type="number" min="10" max="95" class="field-input py-1 text-xs w-28" />
                </div>
                <div class="space-y-1.5 pt-1">
                  <div class="flex items-center justify-between">
                    <span class="text-[11px] text-[#b8aa97]">Aturan Reaktif Kustom</span>
                    <button type="button" class="text-[11px] text-[#f9db85] hover:underline cursor-pointer" @click="addCombatRule">+ Tambah Aturan</button>
                  </div>
                  <div v-for="(rule, rIdx) in formCombatRules" :key="rIdx" class="grid grid-cols-5 gap-1 items-center">
                    <select v-model="rule.condition" class="field-input py-1 text-[10px] col-span-2">
                      <option value="self_hp_lt">HP Sendiri &lt; %</option>
                      <option value="target_hp_gt">HP Musuh &gt; %</option>
                      <option value="target_aura">Aura Musuh</option>
                      <option value="self_aura">Aura Sendiri</option>
                    </select>
                    <input v-model="rule.value" class="field-input py-1 text-[10px]" placeholder="Val/Aura" />
                    <select v-model="rule.action" class="field-input py-1 text-[10px]">
                      <option value="use_skill">Skill</option>
                      <option value="heal">Heal</option>
                      <option value="use_potion">Potion</option>
                      <option value="hold">Hold</option>
                    </select>
                    <div class="flex items-center gap-1">
                      <input v-if="rule.action === 'use_skill'" v-model="rule.skill_key" class="field-input py-1 text-[10px] w-10" placeholder="a2" />
                      <button type="button" class="text-red-300 p-0.5 cursor-pointer" @click="removeCombatRule(rIdx)"><Trash2 class="h-3 w-3" /></button>
                    </div>
                  </div>
                </div>
              </div>

              <!-- #10 Room Safety, Anti-AFK & Sniffer -->
              <div class="space-y-2 rounded border border-[#5d4c32]/50 bg-black/30 p-3">
                <div class="font-semibold text-[#f9db85] flex items-center gap-1.5">
                  <Shield class="h-3.5 w-3.5" /> Room Safety, Anti-AFK &amp; Sniffer
                </div>
                <div class="grid grid-cols-2 gap-2">
                  <div>
                    <label class="block text-[10px] text-[#b8aa97]">Mode Room</label>
                    <select v-model="formRoomMode" class="field-input py-1 text-xs">
                      <option value="private">Private</option>
                      <option value="public">Public</option>
                      <option value="auto">Acak (Auto)</option>
                    </select>
                  </div>
                  <div>
                    <label class="block text-[10px] text-[#b8aa97]">Nomor Room Private</label>
                    <input v-model="formPrivateRoomNum" type="text" class="field-input py-1 text-xs" placeholder="99999" />
                  </div>
                  <div>
                    <label class="block text-[10px] text-[#b8aa97]">Pacing Jitter (ms)</label>
                    <input v-model.number="formPacingJitter" type="number" min="0" max="2500" class="field-input py-1 text-xs" />
                  </div>
                  <div>
                    <label class="block text-[10px] text-[#b8aa97]">Safe Evade &gt;= Player</label>
                    <input v-model.number="formSafeRoomThreshold" type="number" min="1" max="20" class="field-input py-1 text-xs" />
                  </div>
                </div>
                <div class="flex flex-wrap gap-3 pt-1">
                  <label class="flex items-center gap-1.5 cursor-pointer"><input v-model="formAntiAfk" type="checkbox" class="accent-[#e6b333]" /> Anti-AFK</label>
                  <label class="flex items-center gap-1.5 cursor-pointer"><input v-model="formSafeRoomEvade" type="checkbox" class="accent-[#e6b333]" /> Safe Room Evade</label>
                  <label class="flex items-center gap-1.5 cursor-pointer"><input v-model="formPacketSniffer" type="checkbox" class="accent-[#e6b333]" /> Sniffer</label>
                </div>
              </div>
            </div>
          </div>

          <!-- #6 Target Level, #2 Checkpoint & #4 Stage Picker, #8 Task Queue -->
          <div class="rounded-md border border-[#5d4c32]/70 bg-black/35 p-4 space-y-4 text-xs">
            <h3 class="font-display text-xs font-bold uppercase tracking-wider text-[#f9db85]">
              Target Level, Checkpoint, Stage Route &amp; Antrean Tugas
            </h3>
            <div class="grid gap-3 md:grid-cols-3">
              <div>
                <label class="mb-1 block text-[11px] text-[#b8aa97]">Target Level (0 = nonaktif)</label>
                <input v-model.number="formTargetLevel" type="number" min="0" max="100" class="field-input py-1.5 text-xs" />
                <label class="mt-1.5 flex items-center gap-1.5 cursor-pointer text-[#f1eadb]">
                  <input v-model="formStopOnTargetLevel" type="checkbox" class="accent-[#e6b333]" />
                  <span>Berhenti otomatis saat Target Level tercapai</span>
                </label>
              </div>
              <div>
                <label class="mb-1 block text-[11px] text-[#b8aa97]">Stage Rute / Checkpoint Reconnect</label>
                <select v-if="activeClassRouteStages.length" v-model="formStartStageLabel" class="field-input py-1.5 text-xs">
                  <option value="">Mulai dari Awal (Auto Skip)</option>
                  <option v-for="st in activeClassRouteStages" :key="st.id" :value="st.start_label">
                    {{ st.title }}
                  </option>
                </select>
                <input v-else v-model="formStartStageLabel" type="text" class="field-input py-1.5 text-xs" placeholder="Label stage awal (opsional)" />
                <label class="mt-1.5 flex items-center gap-1.5 cursor-pointer text-[#f1eadb]">
                  <input v-model="formResumeCheckpoint" type="checkbox" class="accent-[#e6b333]" />
                  <span>Lanjut dari checkpoint saat reconnect</span>
                </label>
              </div>
              <div>
                <label class="mb-1 block text-[11px] text-[#b8aa97]">Antrean Tugas Per Karakter (#8)</label>
                <div class="flex gap-1">
                  <select v-model="newQueueScriptId" class="field-input py-1 text-[11px] flex-1">
                    <option v-for="sc in scripts" :key="sc.id" :value="sc.id">{{ sc.name }}</option>
                  </select>
                  <input v-model.number="newQueueTargetLevel" type="number" min="0" max="100" class="field-input py-1 text-[11px] w-14" placeholder="Lv" title="Target Level" />
                  <button type="button" class="btn-outline px-2 py-1 text-[11px]" @click="addTaskQueueItem">+</button>
                </div>
                <div v-if="formTaskQueue.length" class="mt-2 space-y-1 max-h-28 overflow-auto">
                  <div v-for="(tq, qIdx) in formTaskQueue" :key="tq.id || qIdx" class="flex items-center justify-between gap-1 rounded border border-[#5d4c32]/60 bg-black/40 px-2 py-1 text-[11px]">
                    <span class="truncate text-[#f1eadb]">{{ qIdx + 1 }}. {{ tq.script_name }} <span v-if="tq.target_level">· Lv{{ tq.target_level }}</span></span>
                    <div class="flex items-center gap-1 shrink-0">
                      <span class="text-[10px]" :class="tq.status === 'done' ? 'text-emerald-400' : tq.status === 'running' ? 'text-cyan-300' : 'text-[#b8aa97]'">{{ tq.status }}</span>
                      <button type="button" class="text-red-300 cursor-pointer" @click="removeTaskQueueItem(qIdx)"><Trash2 class="h-3 w-3" /></button>
                    </div>
                  </div>
                  <button type="button" class="text-[10px] text-[#f9db85] hover:underline cursor-pointer" @click="resetTaskQueue">Reset status antrean</button>
                </div>
              </div>
            </div>
          </div>
          </div>

          <section class="rounded-md border border-[#5d4c32]/70 bg-black/35 p-3 space-y-2">
            <div class="flex items-center justify-between">
              <h3 class="text-sm font-semibold text-[#f9db85]">Cek Kesiapan sebelum Start</h3>
              <button type="button" class="text-xs text-[#f9db85] hover:underline cursor-pointer" @click="fetchPreStartReadiness">
                {{ loadingReadiness ? 'Memeriksa...' : 'Periksa Ulang' }}
              </button>
            </div>
            <ul class="space-y-1 text-sm">
              <li v-for="row in readiness" :key="row.label" :class="row.ready ? 'text-emerald-300' : 'text-amber-300'">
                {{ row.ready ? row.label + ' siap' : row.missing }}
              </li>
            </ul>
            <div v-if="preChecks.length > 0" class="grid gap-1.5 sm:grid-cols-2 pt-2 border-t border-[#5d4c32]/40 text-xs">
              <div v-for="(chk, ci) in preChecks" :key="ci" class="flex items-center justify-between gap-2 rounded border border-[#5d4c32]/50 bg-black/40 px-2.5 py-1.5">
                <div class="min-w-0">
                  <span class="text-[10px] uppercase text-[#b8aa97] mr-1.5">[{{ chk.category }}]</span>
                  <span class="text-[#f1eadb]">{{ chk.label }}</span>
                </div>
                <span
                  class="shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold"
                  :class="chk.status === 'ready' ? 'bg-emerald-950/70 text-emerald-300' : chk.status === 'missing' ? 'bg-red-950/70 text-red-300' : 'bg-amber-950/70 text-amber-300'"
                >
                  {{ chk.status === 'ready' ? 'Siap' : chk.status === 'missing' ? chk.detail : 'Verifikasi Login' }}
                </span>
              </div>
            </div>
          </section>

          <div class="sticky-action-bar flex flex-wrap items-center justify-between gap-2.5">
            <div class="hidden sm:flex items-center gap-2 text-xs text-[#b8aa97] min-w-0">
              <span class="truncate">
                Script: <strong class="text-[#f9db85]">{{ bot.script_name }}</strong>
              </span>
              <span v-if="readiness.some((r) => !r.ready)" class="shrink-0 rounded bg-amber-950/70 border border-amber-600/50 px-2 py-0.5 text-[10px] font-semibold text-amber-300">
                {{ readiness.filter((r) => !r.ready).length }} perlu dicek
              </span>
              <span v-else class="shrink-0 rounded bg-emerald-950/70 border border-emerald-600/50 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
                Siap Start
              </span>
            </div>
            <button type="submit" class="btn-battle w-full sm:w-auto px-6 py-2.5 text-sm" :disabled="!canStart">
              <Play class="h-4 w-4" />
              <span>{{ busy ? 'Memulai...' : 'Start' }}</span>
            </button>
          </div>
        </form>

        <!-- Monitor & Alat Tab Bar -->
        <div class="subtab-bar" role="tablist" aria-label="Tab Monitor dan Alat">
          <button
            type="button"
            role="tab"
            :aria-selected="monitorTab === 'summary'"
            class="subtab-btn"
            :class="monitorTab === 'summary' ? 'subtab-btn-active' : ''"
            @click="monitorTab = 'summary'"
          >
            <TrendingUp class="h-3.5 w-3.5" />
            <span>Ringkasan</span>
          </button>
          <button
            type="button"
            role="tab"
            :aria-selected="monitorTab === 'log'"
            class="subtab-btn"
            :class="monitorTab === 'log' ? 'subtab-btn-active' : ''"
            @click="monitorTab = 'log'"
          >
            <Terminal class="h-3.5 w-3.5" />
            <span>Log</span>
            <span class="rounded bg-black/25 px-1.5 py-0.5 text-[10px] tabular">{{ logs.length }}</span>
          </button>
          <button
            type="button"
            role="tab"
            :aria-selected="monitorTab === 'inventory'"
            class="subtab-btn"
            :class="monitorTab === 'inventory' ? 'subtab-btn-active' : ''"
            @click="monitorTab = 'inventory'"
          >
            <Package class="h-3.5 w-3.5" />
            <span>Inventori</span>
            <span class="rounded bg-black/25 px-1.5 py-0.5 text-[10px] tabular">{{ items.length }}/{{ bagSlots }}</span>
          </button>
          <button
            type="button"
            role="tab"
            :aria-selected="monitorTab === 'tools'"
            class="subtab-btn"
            :class="monitorTab === 'tools' ? 'subtab-btn-active' : ''"
            @click="monitorTab = 'tools'"
          >
            <ShoppingBag class="h-3.5 w-3.5" />
            <span>Alat</span>
            <span v-if="capturedPackets.length > 0" class="rounded bg-black/25 px-1.5 py-0.5 text-[10px] tabular">{{ capturedPackets.length }}</span>
          </button>
        </div>

        <!-- TAB: RINGKASAN -->
        <div v-show="monitorTab === 'summary'" class="space-y-4">
        <section v-if="!bot.latest_run" class="panel p-6 text-center text-xs text-[#b8aa97]">
          Belum ada sesi berjalan. Pilih script &amp; tekan <strong class="text-[#f9db85]">Start</strong> untuk melihat ringkasan live.
        </section>
        <!-- Hasil sesi ini -->
        <section v-if="bot.latest_run" class="panel p-4 sm:p-5 space-y-4">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <h2 class="plaque">Hasil sesi ini</h2>
            <span v-if="summary.checkpoint_idx > 0" class="text-xs text-[#b8aa97]">
              Checkpoint terakhir: <strong class="text-[#f9db85]">Step #{{ summary.checkpoint_idx + 1 }}</strong>
              <span v-if="summary.checkpoint_label"> ({{ summary.checkpoint_label }})</span>
            </span>
          </div>

          <section
            v-if="!isRunning && (bot.latest_run.error || bot.latest_run.stop_reason || summary.diagnosis)"
            class="rounded-md border p-3.5 text-sm space-y-2"
            :class="bot.latest_run.error || (summary.diagnosis?.code && summary.diagnosis.code !== 'completed') ? 'border-red-700/70 bg-red-950/35' : 'border-[#5d4c32]/70 bg-black/35'"
          >
            <div class="flex flex-wrap items-center justify-between gap-2">
              <h3 class="font-semibold text-[#f9db85]">
                {{ summary.diagnosis?.title || 'Diagnosis sesi terakhir' }}
              </h3>
              <span v-if="summary.diagnosis?.code" class="rounded bg-black/50 border border-[#5d4c32] px-2 py-0.5 text-[10px] font-mono uppercase text-[#f9db85]">
                {{ summary.diagnosis.code }}
              </span>
            </div>
            <p class="break-words text-xs text-[#f1eadb]">{{ summary.diagnosis?.cause || bot.latest_run.error || bot.latest_run.stop_reason }}</p>
            <div class="flex flex-wrap gap-3 text-xs text-[#b8aa97]">
              <span v-if="stepCurrent">Langkah {{ stepCurrent }} dari {{ stepTotal }}</span>
              <span v-if="summary.diagnosis?.map">Map: <strong class="text-[#f1eadb]">{{ summary.diagnosis.map }}</strong></span>
              <span v-if="summary.diagnosis?.target">Target: <strong class="text-[#f1eadb]">{{ summary.diagnosis.target }}</strong></span>
              <span>Reconnects: <strong class="text-[#f1eadb]">{{ summary.reconnects || 0 }}</strong></span>
              <span>Durasi: <strong class="text-[#f9db85]">{{ formatDuration(summary.duration_seconds) }}</strong></span>
            </div>
            <p v-if="summary.diagnosis?.action_hint" class="text-xs text-amber-300">
              Saran perbaikan: {{ summary.diagnosis.action_hint }}
            </p>
            <div class="flex flex-wrap gap-2 pt-1">
              <button
                v-if="summary.checkpoint_idx > 0 && canStart"
                type="button"
                class="btn-battle px-3 py-1.5 text-xs"
                @click="start({ resume_checkpoint_idx: summary.checkpoint_idx })"
              >
                <Play class="h-3.5 w-3.5" />
                <span>Lanjut dari Checkpoint (Step #{{ summary.checkpoint_idx + 1 }})</span>
              </button>
              <button type="button" class="btn-outline px-3 py-1.5 text-xs" @click="router.push('/scripts')">
                Perbaiki Script
              </button>
            </div>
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

          <div v-if="isAkiwekRun" class="space-y-1.5">
            <div class="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span class="font-semibold text-emerald-300">Progres Akiwek C#</span>
              <span class="text-[#b8aa97]">
                Tahap <strong class="text-[#f9db85]">{{ stepCurrent }}</strong> · {{ formatNumber(summary.akiwek_actions || 0) }} aksi
              </span>
            </div>
            <div class="h-2 w-full overflow-hidden rounded-full bg-black/40 border border-emerald-700/40">
              <div
                class="h-full rounded-full transition-all duration-300"
                :class="isRunning ? 'bg-emerald-400 animate-pulse w-full' : 'bg-[#e6b333] w-full'"
              />
            </div>
            <p v-if="summary.stage" class="text-xs text-[#b8aa97]">
              Aktivitas sekarang:
              <span class="text-[#f9db85]">{{ summary.stage }}</span>
            </p>
          </div>

          <div v-else-if="summary.steps > 0" class="space-y-1.5">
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

          <div class="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-6 gap-3 tabular">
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
            <span v-if="summary.room_players != null" class="rounded border border-[#5d4c32]/60 bg-black/35 px-2.5 py-1">
              Player di room: <strong class="text-[#f9db85]">{{ summary.room_players }}</strong>
            </span>
          </div>

          <!-- #7 Farming Rate & ETA Strip -->
          <div class="rounded-md border border-[#5d4c32]/70 bg-black/35 p-3 space-y-2 text-xs">
            <div class="flex items-center gap-1.5 font-semibold text-[#f9db85]">
              <TrendingUp class="h-3.5 w-3.5" /> Laju Farming &amp; ETA
            </div>
            <div class="grid grid-cols-2 sm:grid-cols-6 gap-2">
              <div><span class="block text-[10px] text-[#b8aa97]">Gold/jam</span><strong class="text-[#f9db85]">{{ formatNumber(rates.gold_per_hour || 0) }}</strong></div>
              <div><span class="block text-[10px] text-[#b8aa97]">EXP/jam</span><strong class="text-emerald-300">{{ formatNumber(rates.exp_per_hour || 0) }}</strong></div>
              <div><span class="block text-[10px] text-[#b8aa97]">CP/jam</span><strong class="text-cyan-300">{{ formatNumber(rates.cp_per_hour || 0) }}</strong></div>
              <div><span class="block text-[10px] text-[#b8aa97]">Kill/jam</span><strong class="text-[#f1eadb]">{{ formatNumber(rates.kills_per_hour || 0) }}</strong></div>
              <div><span class="block text-[10px] text-[#b8aa97]">ETA Next Level</span><strong class="text-[#f9db85]">{{ formatEta(rates.eta_level_sec) }}</strong></div>
              <div v-if="rates.target_level > 0"><span class="block text-[10px] text-[#b8aa97]">ETA Lv.{{ rates.target_level }}</span><strong class="text-emerald-300">{{ formatEta(rates.eta_target_level_sec) }}</strong></div>
              <div><span class="block text-[10px] text-[#b8aa97]">ETA Rank / R10</span><strong class="text-cyan-300">{{ formatEta(rates.eta_class_next_sec) }} / {{ formatEta(rates.eta_class_rank10_sec) }}</strong></div>
            </div>
          </div>

          <!-- #1 Live Boosts & #3 Combat Auras State -->
          <div v-if="boostsInfo.xp_sec || boostsInfo.gold_sec || boostsInfo.rep_sec || boostsInfo.cp_sec || combatState.hp_max || combatState.holding_reason" class="grid gap-3 sm:grid-cols-2 text-xs">
            <div class="rounded-md border border-[#5d4c32]/70 bg-black/35 p-3 space-y-1.5">
              <div class="font-semibold text-[#f9db85]">Boost Aktif &amp; Gear Bonus</div>
              <div class="flex flex-wrap gap-1.5">
                <span v-if="boostsInfo.xp_sec > 0" class="rounded bg-emerald-950/70 border border-emerald-600/50 px-2 py-0.5 text-emerald-300">XP {{ formatEta(boostsInfo.xp_sec) }}</span>
                <span v-if="boostsInfo.gold_sec > 0" class="rounded bg-amber-950/70 border border-amber-600/50 px-2 py-0.5 text-amber-300">Gold {{ formatEta(boostsInfo.gold_sec) }}</span>
                <span v-if="boostsInfo.rep_sec > 0" class="rounded bg-teal-950/70 border border-teal-600/50 px-2 py-0.5 text-teal-300">Rep {{ formatEta(boostsInfo.rep_sec) }}</span>
                <span v-if="boostsInfo.cp_sec > 0" class="rounded bg-cyan-950/70 border border-cyan-600/50 px-2 py-0.5 text-cyan-300">CP {{ formatEta(boostsInfo.cp_sec) }}</span>
                <span v-if="boostsInfo.gear?.dmgAll > 0" class="rounded bg-purple-950/70 border border-purple-600/50 px-2 py-0.5 text-purple-300">+{{ boostsInfo.gear.dmgAll }}% Dmg</span>
                <span v-if="boostsInfo.gear?.exp > 0" class="rounded bg-black/50 border border-[#5d4c32] px-2 py-0.5 text-[#b8aa97]">+{{ boostsInfo.gear.exp }}% Gear XP</span>
              </div>
            </div>

            <div class="rounded-md border border-[#5d4c32]/70 bg-black/35 p-3 space-y-1.5">
              <div class="flex items-center justify-between">
                <span class="font-semibold text-[#f9db85]">HP / MP &amp; Auras Live</span>
                <span v-if="combatState.hp_max" class="font-mono text-[11px] text-[#f1eadb]">
                  HP {{ combatState.hp }}/{{ combatState.hp_max }} · MP {{ combatState.mp || 0 }}/{{ combatState.mp_max || 100 }}
                </span>
              </div>
              <div v-if="combatState.holding_reason" class="rounded border border-red-600/70 bg-red-950/60 px-2 py-1 text-[11px] text-red-200 font-semibold">
                HOLD: {{ combatState.holding_reason }}
              </div>
              <div class="flex flex-wrap gap-1 text-[10px]">
                <span v-for="au in combatState.self_auras || []" :key="'s-' + au" class="rounded bg-emerald-950/70 border border-emerald-600/50 px-1.5 py-0.5 text-emerald-300">Self: {{ au }}</span>
                <span v-for="au in combatState.target_auras || []" :key="'t-' + au" class="rounded bg-red-950/70 border border-red-600/50 px-1.5 py-0.5 text-red-300">Musuh: {{ au }}</span>
              </div>
            </div>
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
        </div>

        <!-- TAB: LOG -->
        <div v-show="monitorTab === 'log'" class="space-y-4">
        <section v-if="!bot.latest_run" class="panel p-6 text-center text-xs text-[#b8aa97]">
          Belum ada log. Log live akan muncul otomatis begitu bot mulai berjalan.
        </section>
        <!-- Live Log -->
        <section v-if="bot.latest_run" class="panel p-4 sm:p-5 space-y-3">
          <div class="flex items-center justify-between gap-2">
            <h2 class="plaque">
              <Terminal class="h-4 w-4 text-[#e6b333]" />
              <span>Log</span>
            </h2>
            <span class="text-xs text-[#b8aa97] tabular">{{ logs.length }} baris (maks. 500)</span>
          </div>
          <pre
            ref="logEl"
            class="panel log-console h-80 overflow-auto p-3 whitespace-pre-wrap break-words"
          ><template v-if="logs.length === 0">[idle] Belum ada log pada sesi ini.</template><template v-for="line in logs" :key="line.seq">[{{ line.time }}] {{ line.text }}
</template></pre>
        </section>
        </div>

        <!-- TAB: ALAT -->
        <div v-show="monitorTab === 'tools'" class="space-y-4">
        <!-- Toolbars: Merge Shop Planner & Live Packet Sniffer -->
        <div class="flex flex-wrap gap-2">
          <button type="button" class="btn-outline px-3 py-1.5 text-xs" @click="showShopPlanner = !showShopPlanner">
            <ShoppingBag class="h-3.5 w-3.5 text-[#e6b333]" />
            <span>{{ showShopPlanner ? 'Tutup Merge Shop Planner' : 'Merge Shop & Craft Planner' }}</span>
          </button>
          <button type="button" class="btn-outline px-3 py-1.5 text-xs" @click="showSniffer = !showSniffer">
            <Radio class="h-3.5 w-3.5 text-cyan-300" />
            <span>{{ showSniffer ? 'Tutup Packet Sniffer' : `Packet Sniffer (${capturedPackets.length})` }}</span>
          </button>
        </div>

        <!-- #5 Merge Shop & Auto-Craft Planner -->
        <section v-if="showShopPlanner" class="panel p-5 space-y-3">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <h2 class="plaque"><ShoppingBag class="h-4 w-4 text-[#e6b333]" /><span>Merge Shop &amp; Auto-Craft Planner</span></h2>
            <button type="button" class="text-[#b8aa97] hover:text-[#f1eadb] cursor-pointer" @click="showShopPlanner = false"><X class="h-4 w-4" /></button>
          </div>
          <div class="flex flex-wrap items-center gap-2">
            <input v-model="shopIdInput" type="number" min="1" class="field-input py-1.5 text-xs w-40" placeholder="Shop ID (mis. 2002)" />
            <button type="button" class="btn-battle px-4 py-1.5 text-xs" :disabled="loadingShop" @click="loadShopPlanner">
              {{ loadingShop ? 'Memuat...' : 'Muat Shop AQW' }}
            </button>
            <button type="button" class="btn-outline px-2.5 py-1 text-[11px]" @click="shopIdInput = '2002'; loadShopPlanner()">Exalted (#2002)</button>
            <button type="button" class="btn-outline px-2.5 py-1 text-[11px]" @click="shopIdInput = '1841'; loadShopPlanner()">Legion (#1841)</button>
          </div>
          <p v-if="shopErr" class="rounded border border-red-700/70 bg-red-950/60 px-3 py-2 text-xs text-red-200">{{ shopErr }}</p>

          <div v-if="acConfirmItem" class="rounded border border-amber-500/80 bg-amber-950/70 p-3 text-xs space-y-2">
            <div class="font-semibold text-amber-200">
              Konfirmasi Belanja AC: Beli "{{ acConfirmItem.name }}" seharga {{ formatNumber(acConfirmItem.cost) }} AC?
            </div>
            <div class="flex gap-2">
              <button type="button" class="btn-battle px-3 py-1 text-xs" @click="craftShopItem(acConfirmItem, true)">Setujui Beli</button>
              <button type="button" class="btn-outline px-3 py-1 text-xs" @click="acConfirmItem = null">Batal</button>
            </div>
          </div>

          <div v-if="shopData" class="space-y-2">
            <div class="text-xs text-[#f9db85] font-semibold">{{ shopData.name }} (#{{ shopData.shop_id }}) · {{ shopData.items.length }} item</div>
            <div class="grid gap-2.5 sm:grid-cols-2 max-h-96 overflow-auto pr-1">
              <div v-for="si in shopData.items" :key="si.shop_item_id || si.item_id" class="rounded border border-[#5d4c32]/70 bg-black/40 p-3 text-xs space-y-2">
                <div class="flex items-start justify-between gap-2">
                  <div>
                    <div class="font-semibold" :class="si.ac ? 'text-amber-300' : 'text-[#f1eadb]'">{{ si.name }}</div>
                    <div class="text-[11px] text-[#b8aa97]">
                      {{ si.type }} · {{ formatNumber(si.cost) }} {{ si.ac ? 'AC' : 'Gold' }}
                    </div>
                  </div>
                  <div class="flex gap-1.5 shrink-0">
                    <button
                      v-if="si.can_craft"
                      type="button"
                      class="btn-battle px-2.5 py-1 text-[11px]"
                      :disabled="Boolean(craftingName)"
                      @click="craftShopItem(si, false)"
                    >
                      {{ craftingName === si.name ? 'Proses...' : 'Craft / Beli' }}
                    </button>
                    <button
                      v-if="si.missing?.length"
                      type="button"
                      class="btn-outline px-2.5 py-1 text-[11px]"
                      @click="createMissingMatsScript(si)"
                    >
                      Buat Script Kurang
                    </button>
                  </div>
                </div>
                <ul v-if="si.turnin?.length" class="space-y-1 border-t border-[#5d4c32]/40 pt-1.5 text-[11px]">
                  <li v-for="t in si.turnin" :key="t.name" class="flex justify-between gap-2">
                    <span class="text-[#b8aa97] truncate">{{ t.name }}</span>
                    <span :class="t.shortfall === 0 ? 'text-emerald-400 font-semibold' : 'text-amber-300'">
                      {{ formatNumber(t.have_inv) }}/{{ formatNumber(t.need) }}
                    </span>
                  </li>
                </ul>
              </div>
            </div>
          </div>
        </section>

        <!-- #6 Live Packet Sniffer & Recorder -->
        <section v-if="showSniffer" class="panel p-5 space-y-3">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <h2 class="plaque"><Radio class="h-4 w-4 text-cyan-300" /><span>Live Packet Sniffer</span></h2>
            <div class="flex flex-wrap items-center gap-2 text-xs">
              <button type="button" class="btn-outline px-3 py-1 text-xs" :disabled="snifferBusy" @click="toggleSnifferLive">
                {{ formPacketSniffer ? 'Matikan Sniffer' : 'Aktifkan Sniffer' }}
              </button>
              <select v-model="snifferFilter" class="field-input py-1 text-xs w-24">
                <option value="ALL">ALL</option>
                <option value="TX">TX Only</option>
                <option value="RX">RX Only</option>
              </select>
              <button type="button" class="btn-battle px-3 py-1 text-xs" @click="convertSnifferToScript">
                Konversi ke Script
              </button>
            </div>
          </div>
          <div class="panel log-console h-64 overflow-auto p-3 text-[11px] font-mono space-y-1">
            <div v-if="capturedPackets.length === 0" class="text-[#b8aa97]">[sniffer] Aktifkan Sniffer lalu jalankan bot untuk merekam paket TX/RX SmartFox.</div>
            <div v-for="(p, idx) in capturedPackets" :key="idx" class="break-all">
              <span :class="p.dir === 'TX' ? 'text-amber-300' : 'text-cyan-300'">[{{ p.dir }}:{{ p.kind }}]</span>
              <span class="text-[#f1eadb] ml-1">{{ p.raw }}</span>
            </div>
          </div>
        </section>
        <p v-if="!showShopPlanner && !showSniffer" class="panel p-4 text-xs text-[#b8aa97]">
          Pilih tombol di atas untuk membuka <strong class="text-[#f9db85]">Merge Shop &amp; Auto-Craft Planner</strong> atau <strong class="text-cyan-300">Live Packet Sniffer</strong>.
        </p>
        </div>

        <!-- TAB: INVENTORI -->
        <div v-show="monitorTab === 'inventory'" class="space-y-4">
        <!-- Gold dan ACs -->
        <section class="panel p-4 sm:p-5 space-y-3">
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

        <!-- Inventory, Bank, House, Temp & Sold Audit -->
        <section class="panel p-5 space-y-3">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <h2 class="plaque">
              <Package class="h-4 w-4 text-[#e6b333]" />
              <span>Bag ({{ items.length }}/{{ bagSlots }}) · Bank ({{ bankItems.length }}) · House ({{ houseItems.length }}/{{ houseSlots }})</span>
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
              <button
                type="button"
                class="btn-outline px-3 py-1.5 text-xs"
                :class="acOnlyFilter ? 'border-amber-400 text-amber-300' : ''"
                @click="acOnlyFilter = !acOnlyFilter"
              >
                {{ acOnlyFilter ? 'AC Vault: ON' : 'Filter AC Only' }}
              </button>
              <button
                type="button"
                class="btn-outline px-3 py-1.5 text-xs"
                :class="bagUsagePercent >= 85 ? 'border-amber-500 text-amber-300' : ''"
                @click="showBagManager = !showBagManager"
              >
                Kelola Ruang Bag ({{ bagUsagePercent }}%)
              </button>
              <button type="button" class="btn-outline px-3 py-1.5 text-xs" :disabled="bankBusy || !canMoveBank" @click="bankAction('auto_bank_ac')">
                Auto-Bank AC
              </button>
              <button type="button" class="btn-outline px-3 py-1.5 text-xs" :disabled="bankBusy" @click="bankAction('load_bank')">
                Sync Bank
              </button>
              <button type="button" class="btn-outline px-3 py-1.5 text-xs" :disabled="bankBusy" @click="bankAction('load_house')">
                Sync House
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
              :class="invTab === 'house' ? 'bg-[#e6b333] text-[#1c120c]' : 'bg-[#130f0c] text-[#b8aa97] hover:text-[#f1eadb]'"
              @click="invTab = 'house'; invCategory = 'Semua'"
            >
              House ({{ houseItems.length }})
            </button>
            <button
              type="button"
              class="rounded px-3 py-1 font-semibold cursor-pointer"
              :class="invTab === 'temp' ? 'bg-[#e6b333] text-[#1c120c]' : 'bg-[#130f0c] text-[#b8aa97] hover:text-[#f1eadb]'"
              @click="invTab = 'temp'; invCategory = 'Semua'"
            >
              Temp ({{ tempItems.length }})
            </button>
            <button
              type="button"
              class="rounded px-3 py-1 font-semibold cursor-pointer"
              :class="invTab === 'sold' ? 'bg-[#e6b333] text-[#1c120c]' : 'bg-[#130f0c] text-[#b8aa97] hover:text-[#f1eadb]'"
              @click="invTab = 'sold'; invCategory = 'Semua'"
            >
              Riwayat Jual &amp; BuyBack ({{ soldItems.length }})
            </button>
          </div>

          <!-- #9 Smart Bag Space Manager -->
          <div v-if="showBagManager" class="rounded-md border border-[#5d4c32]/80 bg-black/50 p-4 space-y-3 text-xs">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div>
                <strong class="text-sm text-[#f9db85]">Pengelola Ruang Inventori ({{ items.length }}/{{ bagSlots }} • {{ bagUsagePercent }}%)</strong>
                <p class="text-[11px] text-[#b8aa97]">Item berlabel <strong>Terkait Script / Dipakai</strong> dilindungi. Centang item aman di bawah untuk dipindah ke Bank.</p>
              </div>
              <button
                type="button"
                class="btn-battle px-3 py-1.5 text-xs"
                :disabled="bagMoveBusy || bagSelectedIds.length === 0 || !canMoveBank"
                @click="moveSelectedBagItems"
              >
                {{ bagMoveBusy ? 'Memindahkan...' : `Pindah ke Bank (${bagSelectedIds.length})` }}
              </button>
            </div>
            <div class="max-h-60 overflow-auto grid gap-1.5 sm:grid-cols-2">
              <label
                v-for="bm in bagManagerRows"
                :key="'bm-' + bm.char_item_id"
                class="flex items-center justify-between gap-2 rounded border px-2.5 py-1.5"
                :class="bm.protectedReason ? 'border-[#5d4c32]/40 bg-black/30 opacity-70' : 'border-[#5d4c32]/80 bg-black/50 cursor-pointer'"
              >
                <div class="flex items-center gap-2 min-w-0">
                  <input
                    v-model="bagSelectedIds"
                    type="checkbox"
                    :value="bm.char_item_id"
                    :disabled="Boolean(bm.protectedReason)"
                    class="accent-[#e6b333]"
                  />
                  <span class="truncate" :class="bm.ac ? 'text-amber-300' : 'text-[#f1eadb]'">{{ bm.name }}</span>
                </div>
                <span v-if="bm.protectedReason" class="shrink-0 rounded bg-sky-950/70 px-1.5 py-0.5 text-[10px] text-sky-300">{{ bm.protectedReason }}</span>
                <span v-else class="shrink-0 text-[10px] text-[#b8aa97]">×{{ bm.quantity }}</span>
              </label>
            </div>
          </div>

          <div v-if="invTab === 'sold'" class="space-y-3">
            <div class="flex flex-wrap items-center justify-between gap-2 rounded border border-[#5d4c32]/70 bg-black/35 p-3 text-xs">
              <span class="text-[#b8aa97]">
                AQW BuyBack Shop hanya tersedia melalui portal web resmi Artix Entertainment.
              </span>
              <a
                href="https://account.aq.com/AQW/BuyBack"
                target="_blank"
                rel="noopener noreferrer"
                class="btn-outline px-3 py-1.5 text-xs inline-flex items-center gap-1.5 text-[#f9db85]"
              >
                <ExternalLink class="h-3.5 w-3.5" />
                <span>Buka BuyBack Portal AQW</span>
              </a>
            </div>
            <p v-if="soldItems.length === 0" class="text-xs text-[#b8aa97] py-2">Belum ada riwayat item yang dijual oleh bot.</p>
            <div v-else class="overflow-auto rounded border border-[#5d4c32]/70 bg-black/40 max-h-72">
              <table class="w-full text-left text-xs">
                <thead class="bg-[#1a1410] text-[#f9db85] border-b border-[#5d4c32]/60">
                  <tr>
                    <th class="px-3 py-1.5">Item</th>
                    <th class="px-3 py-1.5">Qty</th>
                    <th class="px-3 py-1.5">Gold</th>
                    <th class="px-3 py-1.5">Tipe</th>
                    <th class="px-3 py-1.5">Waktu</th>
                  </tr>
                </thead>
                <tbody class="divide-y divide-[#5d4c32]/30">
                  <tr v-for="(si, sIdx) in soldItems" :key="sIdx">
                    <td class="px-3 py-1.5" :class="si.ac ? 'text-amber-300 font-semibold' : 'text-[#f1eadb]'">{{ si.name }}</td>
                    <td class="px-3 py-1.5 text-[#b8aa97]">{{ si.qty }}</td>
                    <td class="px-3 py-1.5 text-[#f9db85]">{{ formatNumber(si.gold || 0) }}</td>
                    <td class="px-3 py-1.5 text-[#b8aa97]">{{ si.ac ? 'AC' : 'Non-AC' }}</td>
                    <td class="px-3 py-1.5 text-[11px] text-[#b8aa97]">{{ si.sold_at }}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          <template v-else>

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
                    <button
                      v-if="invTab === 'bank' && item.char_item_id"
                      type="button"
                      class="rounded border border-[#5d4c32]/70 bg-black/50 px-1.5 py-0.5 text-[10px] text-cyan-300 hover:bg-cyan-950/60 cursor-pointer"
                      :disabled="bankBusy || !canMoveBank"
                      title="Tarik ke House/Bag"
                      @click="bankAction('bank_to_house', item)"
                    >
                      → House
                    </button>
                    <button
                      v-else-if="invTab === 'house' && !item.equipped && item.char_item_id"
                      type="button"
                      class="rounded border border-[#5d4c32]/70 bg-black/50 px-1.5 py-0.5 text-[10px] text-[#f9db85] hover:bg-[#3c3120] cursor-pointer"
                      :disabled="bankBusy || !canMoveBank"
                      title="Simpan House item ke Bank"
                      @click="bankAction('house_to_bank', item)"
                    >
                      → Bank
                    </button>
                  </div>
                </li>
              </ul>
            </div>
          </div>
          </template>

          <p class="text-[11px] text-[#b8aa97]">Nama emas berarti item AC.</p>
        </section>
        </div>
      </template>
    </div>
  </AppShell>
</template>
