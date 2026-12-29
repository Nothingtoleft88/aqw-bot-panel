<script setup>
import { ref, computed, onMounted, watch } from 'vue'
import { Plus, Upload, Trash2, Save, FileCode, X, Search, ShieldCheck, CheckCircle2, XCircle, ListChecks, Layers, Compass, AlertTriangle, ChevronDown, ChevronRight, Star } from 'lucide-vue-next'
import AppShell from '@/components/AppShell.vue'
import VisualScriptBuilder from '@/components/VisualScriptBuilder.vue'
import { apiFetch } from '@/lib/api'
import { pushToast } from '@/lib/toast'

const CATEGORY_ORDER = ['Story', 'Class', 'Reputation', 'Legion', 'Farming', 'Endgame', 'Daily', 'Custom']

const scripts = ref([])
const categories = ref(CATEGORY_ORDER)
const storySagas = ref([])
const categoryGroups = ref({})
const activeCategory = ref('Semua')
const activeSubGroup = ref('Semua Grup')
const formatFilter = ref('all') // 'all' | 'akiwek-cs' | 'gbot'
const f2pOnly = ref(false)
const collapsedGroups = ref({})
const searchQuery = ref('')

const loading = ref(true)
const error = ref('')
const message = ref('')

const editing = ref(null)
const formName = ref('')
const formCategory = ref('Custom')
const formDesc = ref('')
const formContent = ref('')
const formSourceFormat = ref('')
const editorMode = ref('code') // 'code' | 'visual'
const saving = ref(false)
const fileInput = ref(null)
const akiwekLibInput = ref(null)
const showAkiwekLib = ref(false)
const akiwekLibFiles = ref([])
const loadingAkiwekLib = ref(false)
const akiwekLibPath = ref('')
const akiwekLibFolder = ref('Semua Folder')
const akiwekLibSearch = ref('')

// Daily / Weekly Checklist & Queue state
const showDailies = ref(false)
const dailies = ref([])
const loadingDailies = ref(false)
const selectedDailyIds = ref([])
const dailyQueueName = ref('Daily & Weekly Queue')
const creatingQueue = ref(false)
const dailyErr = ref('')

// Class Unlock Routes (#4) state
const showClassRoutes = ref(false)
const classRoutes = ref([])
const loadingRoutes = ref(false)

// Script Pre-Import Analyzer (#5) state
const scriptAudit = ref(null)
const auditing = ref(false)

// Live quest ID verifier state
const showVerifier = ref(false)
const questVerifierAvailable = ref(false)
const characters = ref([])
const verifyCharId = ref(null)
const verifyUser = ref('')
const verifyPass = ref('')
const verifyServer = ref('')
const verifying = ref(false)
const verifyErr = ref('')
const verifyReport = ref(null)

function loadFavScriptNames() {
  try {
    const raw = JSON.parse(localStorage.getItem('aqw_fav_scripts') || '[]')
    return Array.isArray(raw) ? raw.map(String) : []
  } catch {
    return []
  }
}

const favoriteScriptNames = ref(loadFavScriptNames())

function isFavoriteScript(sc) {
  return Boolean(sc?.name && favoriteScriptNames.value.includes(sc.name))
}

function toggleFavoriteScript(sc) {
  if (!sc?.name) return
  const next = favoriteScriptNames.value.includes(sc.name)
    ? favoriteScriptNames.value.filter((n) => n !== sc.name)
    : [sc.name, ...favoriteScriptNames.value]
  favoriteScriptNames.value = next
  try { localStorage.setItem('aqw_fav_scripts', JSON.stringify(next)) } catch {}
}

const categoryTabs = computed(() => {
  const counts = new Map()
  let favCount = 0
  for (const sc of scripts.value) {
    const c = sc.category || 'Custom'
    counts.set(c, (counts.get(c) || 0) + 1)
    if (favoriteScriptNames.value.includes(sc.name)) favCount += 1
  }
  const list = CATEGORY_ORDER.filter((c) => counts.has(c) || c === 'Custom')
  for (const c of counts.keys()) {
    if (!list.includes(c)) list.push(c)
  }
  const tabs = [{ name: 'Semua', count: scripts.value.length }]
  if (favCount > 0) tabs.push({ name: 'Favorit', count: favCount })
  return [
    ...tabs,
    ...list.map((name) => ({ name, count: counts.get(name) || 0 })),
  ]
})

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

const activeSubGroupTabs = computed(() => {
  if (['Semua', 'Favorit'].includes(activeCategory.value)) return []
  const counts = new Map()
  let total = 0
  for (const sc of scripts.value) {
    if ((sc.category || 'Custom') !== activeCategory.value) continue
    total += 1
    const sg = scriptSubGroupOf(sc)
    counts.set(sg, (counts.get(sg) || 0) + 1)
  }
  const refOrder = Array.isArray(categoryGroups.value[activeCategory.value])
    ? categoryGroups.value[activeCategory.value]
    : (activeCategory.value === 'Story' ? storySagas.value : [])
  const ordered = refOrder.filter((sg) => counts.has(sg))
  for (const sg of Array.from(counts.keys()).sort((a, b) => a.localeCompare(b))) {
    if (!ordered.includes(sg)) ordered.push(sg)
  }
  return [
    { name: 'Semua Grup', count: total },
    ...ordered.map((name) => ({ name, count: counts.get(name) || 0 })),
  ]
})

function akiwekFolderOf(file) {
  const rel = String(file?.rel_path || file?.path || '').replace(/^Scripts\//i, '')
  const parts = rel.split('/').filter(Boolean)
  if (parts.length <= 1) return 'Root / Core'
  if (parts[0].toLowerCase() === 'story' && parts.length >= 3) return `Story / ${parts[1]}`
  if (parts[0].toLowerCase() === 'story') return 'Story / Utama'
  return parts[0]
}

const akiwekLibFolders = computed(() => {
  const counts = new Map()
  for (const f of akiwekLibFiles.value) {
    const folder = akiwekFolderOf(f)
    counts.set(folder, (counts.get(folder) || 0) + 1)
  }
  const sorted = Array.from(counts.keys()).sort((a, b) => a.localeCompare(b))
  return [
    { name: 'Semua Folder', count: akiwekLibFiles.value.length },
    ...sorted.map((name) => ({ name, count: counts.get(name) || 0 })),
  ]
})

const filteredAkiwekLibFiles = computed(() => {
  const q = akiwekLibSearch.value.trim().toLowerCase()
  return akiwekLibFiles.value.filter((f) => {
    const folderOk = akiwekLibFolder.value === 'Semua Folder' || akiwekFolderOf(f) === akiwekLibFolder.value
    const pathStr = String(f.path || f.rel_path || '').toLowerCase()
    const matchQ = !q || pathStr.includes(q)
    return folderOk && matchQ
  })
})

watch(activeCategory, () => {
  activeSubGroup.value = 'Semua Grup'
})

function toggleGroupCollapse(groupKey) {
  collapsedGroups.value = {
    ...collapsedGroups.value,
    [groupKey]: !collapsedGroups.value[groupKey],
  }
}

function setAllGroupsCollapsed(category, subGroups, collapsed) {
  const next = { ...collapsedGroups.value }
  for (const sg of subGroups) next[`${category}::${sg.subGroup}`] = collapsed
  collapsedGroups.value = next
}

const groupedScripts = computed(() => {
  const q = searchQuery.value.trim().toLowerCase()
  const filtered = scripts.value.filter((sc) => {
    const cat = sc.category || 'Custom'
    const sg = scriptSubGroupOf(sc)
    const matchCat =
      activeCategory.value === 'Semua' ||
      (activeCategory.value === 'Favorit' ? favoriteScriptNames.value.includes(sc.name) : cat === activeCategory.value)
    const matchSub =
      ['Semua', 'Favorit'].includes(activeCategory.value) ||
      activeSubGroup.value === 'Semua Grup' ||
      sg === activeSubGroup.value
    const matchFormat =
      formatFilter.value === 'all' ||
      (formatFilter.value === 'akiwek-cs' ? sc.source_format === 'akiwek-cs' : sc.source_format !== 'akiwek-cs')
    const matchF2p = !f2pOnly.value || !isMemberScript(sc)
    const matchQ =
      !q ||
      sc.name.toLowerCase().includes(q) ||
      (sc.description || '').toLowerCase().includes(q) ||
      cat.toLowerCase().includes(q) ||
      sg.toLowerCase().includes(q) ||
      String(sc.akiwek_meta?.rel_path || '').toLowerCase().includes(q)
    return matchCat && matchSub && matchFormat && matchF2p && matchQ
  })

  const map = new Map()
  for (const sc of filtered) {
    const cat = sc.category || 'Custom'
    if (!map.has(cat)) map.set(cat, [])
    map.get(cat).push(sc)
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
    .map(([category, list]) => {
      const sorted = [...list].sort((a, b) => a.name.localeCompare(b.name))
      const bySub = new Map()
      for (const sc of sorted) {
        const sg = scriptSubGroupOf(sc)
        if (!bySub.has(sg)) bySub.set(sg, [])
        bySub.get(sg).push(sc)
      }
      const order = Array.isArray(categoryGroups.value[category])
        ? categoryGroups.value[category]
        : (category === 'Story' ? storySagas.value : [])
      const subGroups = Array.from(bySub.entries())
        .sort(([a], [b]) => {
          const ia = order.indexOf(a)
          const ib = order.indexOf(b)
          if (ia !== -1 && ib !== -1) return ia - ib
          if (ia !== -1) return -1
          if (ib !== -1) return 1
          return a.localeCompare(b)
        })
        .map(([subGroup, items]) => ({
          key: `${category}::${subGroup}`,
          subGroup,
          scripts: items.sort((a, b) => {
            const pa = a.akiwek_meta?.rel_path || ''
            const pb = b.akiwek_meta?.rel_path || ''
            if (pa && pb && pa !== pb) return pa.localeCompare(pb)
            return a.name.localeCompare(b.name)
          }),
        }))
      const useSubGroups = subGroups.length > 1 || (subGroups.length === 1 && subGroups[0].subGroup !== category)
      return { category, scripts: sorted, subGroups: useSubGroups ? subGroups : null }
    })
})

function badgeClass(cat) {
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

async function loadScripts() {
  loading.value = true
  try {
    const [res, chRes, capabilities] = await Promise.all([
      apiFetch('/api/scripts'),
      apiFetch('/api/characters').catch(() => ({ characters: [] })),
      apiFetch('/api/auth/config'),
    ])
    questVerifierAvailable.value = capabilities.quest_verifier !== false
    scripts.value = res.scripts || []
    characters.value = chRes.characters || []
    if (!verifyCharId.value && characters.value.length > 0) {
      const withPass = characters.value.find((c) => c.has_password)
      if (withPass) {
        verifyCharId.value = withPass.id
        verifyUser.value = withPass.username
      }
    }
    if (Array.isArray(res.categories) && res.categories.length > 0) {
      categories.value = res.categories
    }
    if (Array.isArray(res.story_sagas) && res.story_sagas.length > 0) {
      storySagas.value = res.story_sagas
    }
    if (res.category_groups && typeof res.category_groups === 'object') {
      categoryGroups.value = res.category_groups
    }
  } catch (err) {
    error.value = err.message
  } finally {
    loading.value = false
  }
}

async function runQuestVerification() {
  verifying.value = true
  verifyErr.value = ''
  verifyReport.value = null
  try {
    const res = await apiFetch('/api/scripts/verify-quests', {
      method: 'POST',
      body: JSON.stringify({
        character_id: verifyCharId.value,
        username: verifyUser.value.trim(),
        password: verifyPass.value,
        server: verifyServer.value,
      }),
    })
    verifyReport.value = res
    verifyPass.value = ''
    pushToast(`Verifikasi selesai: ${res.found_count}/${res.total} quest ID valid di ${res.server}.`)
  } catch (err) {
    verifyErr.value = err.message
    pushToast(err.message, 'error')
  } finally {
    verifying.value = false
  }
}

onMounted(loadScripts)

function startNew() {
  editing.value = { id: null }
  formName.value = ''
  formCategory.value = activeCategory.value !== 'Semua' ? activeCategory.value : 'Custom'
  formDesc.value = ''
  formContent.value = `join battleon-1e99\nquest 2857\nkill *\ndrop Relic of Chaos\ncomplete 2857\ndelay 600`
  error.value = ''
  message.value = ''
}

async function selectScript(script) {
  error.value = ''
  message.value = ''
  try {
    const res = await apiFetch(`/api/scripts/${script.id}`)
    editing.value = res.script
    formName.value = res.script.name
    formCategory.value = res.script.category || 'Custom'
    formDesc.value = res.script.description || ''
    formContent.value = res.script.raw_content || ''
    formSourceFormat.value = res.script.source_format || ''
    scriptAudit.value = null
  } catch (err) {
    error.value = err.message
  }
}

function triggerUpload() {
  fileInput.value?.click()
}

async function handleFileUpload(e) {
  const file = e.target.files?.[0]
  if (!file) return
  const text = await file.text()
  const isCs = /\.cs$/i.test(file.name)
  editing.value = { id: null }
  formName.value = file.name.replace(/\.(gbot|json|txt|cs)$/i, '')
  formCategory.value = activeCategory.value !== 'Semua' ? activeCategory.value : 'Custom'
  formDesc.value = `Diimport dari ${file.name}`
  formContent.value = text
  formSourceFormat.value = isCs ? 'akiwek-cs' : ''
  e.target.value = ''
  await inspectEditorScript(isCs ? `${formName.value}.cs` : `${formName.value}.gbot`)
}

async function inspectEditorScript(overrideFilename = '') {
  if (!formContent.value.trim()) return
  auditing.value = true
  scriptAudit.value = null
  const fn = overrideFilename || (formSourceFormat.value === 'akiwek-cs' || /\/\/cs_include|ScriptMain\s*\(\s*IScriptInterface/i.test(formContent.value)
    ? `${formName.value || 'script'}.cs`
    : `${formName.value || 'script'}.gbot`)
  try {
    const res = await fetch('/api/scripts/check', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ filename: fn, raw_content: formContent.value }),
    })
    const data = await res.json().catch(() => ({}))
    scriptAudit.value = data
    if (data.source_format === 'akiwek-cs') formSourceFormat.value = 'akiwek-cs'
  } catch (err) {
    scriptAudit.value = { ok: false, reason: err.message, unsupported: [], broken_jumps: [], warnings: [], suggestions: [] }
  } finally {
    auditing.value = false
  }
}

async function toggleAkiwekLibrary() {
  showAkiwekLib.value = !showAkiwekLib.value
  if (showAkiwekLib.value) await loadAkiwekLibrary()
}

async function loadAkiwekLibrary() {
  loadingAkiwekLib.value = true
  try {
    const res = await apiFetch('/api/scripts/library')
    akiwekLibFiles.value = res.files || []
  } catch (err) {
    pushToast(err.message, 'error')
  } finally {
    loadingAkiwekLib.value = false
  }
}

async function handleAkiwekLibUpload(e) {
  const files = Array.from(e.target.files || [])
  if (!files.length) return
  try {
    for (const f of files) {
      const content = await f.text()
      const rel = akiwekLibPath.value.trim() && files.length === 1
        ? akiwekLibPath.value.trim()
        : (f.webkitRelativePath ? f.webkitRelativePath.replace(/^[^/]+\//, '') : f.name)
      await apiFetch('/api/scripts/library', {
        method: 'POST',
        body: JSON.stringify({ path: rel, content }),
      })
    }
    akiwekLibPath.value = ''
    pushToast(`${files.length} file .cs ditambahkan ke Library Akiwek.`)
    await loadAkiwekLibrary()
  } catch (err) {
    pushToast(err.message, 'error')
  } finally {
    e.target.value = ''
  }
}

async function importFromAkiwekLib(fileEntry) {
  try {
    const res = await apiFetch('/api/scripts/library/import', {
      method: 'POST',
      body: JSON.stringify({ path: fileEntry.rel_path }),
    })
    const relLower = String(fileEntry.rel_path || '').toLowerCase()
    editing.value = { id: null }
    formName.value = res.name
    formCategory.value = relLower.includes('story') ? 'Story' : (relLower.includes('legion') ? 'Class' : 'Custom')
    formDesc.value = `Akiwek C# (${fileEntry.path})`
    formContent.value = res.content
    formSourceFormat.value = 'akiwek-cs'
    scriptAudit.value = res.check || null
    showAkiwekLib.value = false
    pushToast(`${fileEntry.path} dimuat ke editor.`)
  } catch (err) {
    pushToast(err.message, 'error')
  }
}

async function deleteFromAkiwekLib(fileEntry) {
  if (!window.confirm(`Hapus ${fileEntry.path} dari Library C#?`)) return
  try {
    await apiFetch(`/api/scripts/library?path=${encodeURIComponent(fileEntry.rel_path)}`, { method: 'DELETE' })
    await loadAkiwekLibrary()
  } catch (err) {
    pushToast(err.message, 'error')
  }
}

async function toggleClassRoutes() {
  showClassRoutes.value = !showClassRoutes.value
  if (!showClassRoutes.value || classRoutes.value.length > 0) return
  loadingRoutes.value = true
  try {
    const res = await apiFetch('/api/scripts/class-routes')
    classRoutes.value = res.routes || []
  } catch (err) {
    error.value = err.message
  } finally {
    loadingRoutes.value = false
  }
}

async function loadClassRouteIntoEditor(route, stageLabel = '') {
  try {
    const res = await apiFetch('/api/scripts/class-route', {
      method: 'POST',
      body: JSON.stringify({ route_id: route.id, start_stage_label: stageLabel }),
    })
    if (res.script) {
      editing.value = res.script
      formName.value = res.script.name
      formCategory.value = res.script.category || 'Class'
      formDesc.value = res.script.description || ''
      formContent.value = res.script.raw_content || ''
      scriptAudit.value = null
      pushToast(stageLabel ? `Rute ${route.name} dibuka (stage "${stageLabel}").` : `Rute ${route.name} dibuka di editor.`)
    }
  } catch (err) {
    pushToast(err.message, 'error')
  }
}

async function saveScript() {
  saving.value = true
  error.value = ''
  message.value = ''
  try {
    const payload = {
      name: formName.value.trim(),
      category: formCategory.value,
      description: formDesc.value.trim(),
      raw_content: formContent.value,
      ...(formSourceFormat.value ? { source_format: formSourceFormat.value } : {}),
    }
    if (editing.value?.id) {
      const res = await apiFetch(`/api/scripts/${editing.value.id}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      })
      editing.value = res.script
      message.value = `Script "${res.script.name}" tersimpan (${res.script.command_count} step).`
      pushToast('Script diperbarui.')
    } else {
      const res = await apiFetch('/api/scripts', {
        method: 'POST',
        body: JSON.stringify(payload),
      })
      editing.value = res.script
      message.value = `Script "${res.script.name}" dibuat (${res.script.command_count} step).`
      pushToast('Script baru dibuat.')
    }
    await loadScripts()
  } catch (err) {
    error.value = err.message
    pushToast(err.message, 'error')
  } finally {
    saving.value = false
  }
}

async function deleteScript(script) {
  if (!window.confirm(`Hapus script "${script.name}"?`)) return
  try {
    await apiFetch(`/api/scripts/${script.id}`, { method: 'DELETE' })
    if (editing.value?.id === script.id) editing.value = null
    pushToast(`Script "${script.name}" dihapus.`)
    await loadScripts()
  } catch (err) {
    error.value = err.message
    pushToast(err.message, 'error')
  }
}

async function openDailiesPanel() {
  showDailies.value = !showDailies.value
  if (!showDailies.value || dailies.value.length > 0) return
  loadingDailies.value = true
  dailyErr.value = ''
  try {
    const res = await apiFetch('/api/scripts/dailies')
    dailies.value = res.dailies || []
    selectedDailyIds.value = dailies.value.filter((d) => d.period === 'daily').map((d) => d.id)
  } catch (err) {
    dailyErr.value = err.message
  } finally {
    loadingDailies.value = false
  }
}

function selectDailyGroup(mode) {
  if (mode === 'none') { selectedDailyIds.value = []; return }
  if (mode === 'all') { selectedDailyIds.value = dailies.value.map((d) => d.id); return }
  selectedDailyIds.value = dailies.value.filter((d) => d.period === mode).map((d) => d.id)
}

async function createDailyQueueScript() {
  if (selectedDailyIds.value.length === 0) return
  creatingQueue.value = true
  dailyErr.value = ''
  try {
    const res = await apiFetch('/api/scripts/daily-queue', {
      method: 'POST',
      body: JSON.stringify({
        ids: selectedDailyIds.value,
        name: dailyQueueName.value.trim() || 'Daily & Weekly Queue',
      }),
    })
    await loadScripts()
    if (res.script) {
      editing.value = res.script
      formName.value = res.script.name
      formCategory.value = res.script.category || 'Daily'
      formDesc.value = res.script.description || ''
      formContent.value = res.script.raw_content || ''
    }
    pushToast(`Antrean "${res.script?.name}" disimpan (${res.script?.command_count || 0} step).`)
  } catch (err) {
    dailyErr.value = err.message
    pushToast(err.message, 'error')
  } finally {
    creatingQueue.value = false
  }
}
</script>

<template>
  <AppShell title="Script .gbot & Akiwek .cs" subtitle="Pengelompokan Story, Class, Reputation, Farming, Endgame, Daily &amp; Custom (.gbot / .cs)">
    <div class="flex flex-col gap-4">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <p class="text-sm text-[#b8aa97]">
          Total <strong class="text-[#f9db85]">{{ scripts.length }}</strong> script tersimpan lokal
        </p>
        <div class="flex flex-wrap items-center gap-2">
          <input
            ref="fileInput"
            type="file"
            accept=".gbot,.json,.txt,.cs"
            class="hidden"
            @change="handleFileUpload"
          />
          <input
            ref="akiwekLibInput"
            type="file"
            accept=".cs"
            multiple
            class="hidden"
            @change="handleAkiwekLibUpload"
          />
          <button type="button" class="btn-outline px-3 py-2 text-xs" @click="toggleAkiwekLibrary">
            <FileCode class="h-3.5 w-3.5 text-emerald-300" />
            <span>Library Akiwek (.cs)</span>
          </button>
          <button type="button" class="btn-outline px-3 py-2 text-xs" @click="toggleClassRoutes">
            <Compass class="h-3.5 w-3.5 text-purple-300" />
            <span>Rute Unlock Class</span>
          </button>
          <button type="button" class="btn-outline px-3 py-2 text-xs" @click="openDailiesPanel">
            <ListChecks class="h-3.5 w-3.5 text-cyan-300" />
            <span>Checklist Daily &amp; Weekly</span>
          </button>
          <button v-if="questVerifierAvailable" type="button" class="btn-outline px-3 py-2 text-xs" @click="showVerifier = !showVerifier">
            <ShieldCheck class="h-3.5 w-3.5 text-[#e6b333]" />
            <span>Uji Quest ID Live</span>
          </button>
          <button type="button" class="btn-outline px-3 py-2 text-xs" @click="triggerUpload">
            <Upload class="h-3.5 w-3.5" />
            <span>Import .gbot / .cs</span>
          </button>
          <button type="button" class="btn-battle px-4 py-2 text-xs" @click="startNew">
            <Plus class="h-4 w-4" />
            <span>Script Baru</span>
          </button>
        </div>
      </div>

      <!-- Akiwek C# Library & Include Manager -->
      <section v-if="showAkiwekLib" class="panel p-4 space-y-3">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <h2 class="plaque">Library C# Akiwek (<code>//cs_include Scripts/...</code>)</h2>
          <button type="button" class="text-[#b8aa97] hover:text-[#f1eadb] cursor-pointer" @click="showAkiwekLib = false">
            <X class="h-4 w-4" />
          </button>
        </div>
        <p class="text-xs text-[#b8aa97]">
          Semua script <code>.cs</code> dan file dependensi (mis. <code>CoreBots.cs</code>, <code>CoreLR.cs</code>) disimpan lokal untuk compiler Roslyn di PC dan APK Android.
        </p>
        <div class="flex flex-col sm:flex-row gap-2 text-xs">
          <input v-model="akiwekLibPath" type="text" class="field-input py-1.5 text-xs sm:flex-1" placeholder="Path opsional (mis. Custom/CoreCustom.cs) jika upload 1 file" />
          <button type="button" class="btn-battle px-3 py-1.5 text-xs" @click="akiwekLibInput?.click()">
            <Upload class="h-3.5 w-3.5" />
            <span>Upload Helper .cs</span>
          </button>
        </div>
        <p v-if="loadingAkiwekLib" class="text-xs text-[#b8aa97]">Memuat daftar file .cs...</p>
        <div v-else class="space-y-2.5">
          <div class="flex flex-col sm:flex-row gap-2">
            <select v-model="akiwekLibFolder" class="field-input py-1.5 text-xs sm:w-56">
              <option v-for="fld in akiwekLibFolders" :key="fld.name" :value="fld.name">
                {{ fld.name }} ({{ fld.count }})
              </option>
            </select>
            <div class="relative flex-1">
              <Search class="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-[#b8aa97] pointer-events-none" />
              <input v-model="akiwekLibSearch" type="text" class="field-input pl-8 py-1.5 text-xs" placeholder="Cari file .cs di Library..." />
            </div>
          </div>
          <div class="grid gap-2 sm:grid-cols-2 lg:grid-cols-3 max-h-64 overflow-auto pr-1">
            <div v-for="f in filteredAkiwekLibFiles" :key="f.path" class="flex items-center justify-between gap-2 rounded border border-[#5d4c32]/70 bg-black/40 p-2 text-xs">
              <div class="min-w-0">
                <div class="font-mono text-[#f1eadb] truncate">{{ f.path }}</div>
                <div class="text-[10px] text-[#b8aa97]">{{ Math.max(1, Math.round((f.size || 0) / 1024)) }} KB</div>
              </div>
              <div class="flex items-center gap-1 shrink-0">
                <button type="button" class="btn-outline px-2 py-1 text-[10px]" @click="importFromAkiwekLib(f)">Pakai</button>
                <button type="button" class="text-red-400 hover:text-red-300 px-1" title="Hapus file" @click="deleteFromAkiwekLib(f)">
                  <Trash2 class="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          </div>
        </div>
      </section>

      <!-- Class Unlock Routes Planner (#4 + Legion Revenant Stages) -->
      <section v-if="showClassRoutes" class="panel p-4 space-y-3">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <h2 class="plaque">Rute Unlock Class &amp; Stage Legion Revenant</h2>
          <button type="button" class="text-[#b8aa97] hover:text-[#f1eadb] cursor-pointer" @click="showClassRoutes = false">
            <X class="h-4 w-4" />
          </button>
        </div>
        <p v-if="loadingRoutes" class="text-xs text-[#b8aa97]">Memuat rute unlock class...</p>
        <div v-else class="space-y-3">
          <div v-for="rt in classRoutes" :key="rt.id" class="rounded border border-[#5d4c32]/70 bg-black/40 p-3 text-xs space-y-2">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div>
                <strong class="text-sm text-[#f9db85]">{{ rt.name }}</strong>
                <span class="ml-2 rounded border border-purple-500/50 bg-purple-950/60 px-2 py-0.5 text-[10px] text-purple-200">{{ rt.tier }}</span>
                <p class="mt-0.5 text-[#b8aa97]">{{ rt.summary }}</p>
              </div>
              <button type="button" class="btn-battle px-3 py-1.5 text-xs" @click="loadClassRouteIntoEditor(rt)">
                Buka Rute di Editor
              </button>
            </div>
            <div v-if="rt.stages?.length" class="grid gap-1.5 sm:grid-cols-2 lg:grid-cols-4 pt-1 border-t border-[#5d4c32]/40">
              <div v-for="st in rt.stages" :key="st.id" class="rounded border border-[#5d4c32]/60 bg-black/40 p-2 space-y-1">
                <div class="font-semibold text-[#f1eadb]">{{ st.title }}</div>
                <div class="text-[10px] text-[#b8aa97]">{{ st.note }}</div>
                <button
                  type="button"
                  class="text-[10px] text-cyan-300 hover:underline font-mono cursor-pointer"
                  @click="loadClassRouteIntoEditor(rt, st.start_label)"
                >
                  Stage: {{ st.start_label }}
                </button>
              </div>
            </div>
          </div>
        </div>
      </section>

      <!-- Daily & Weekly Checklist Queue Builder -->
      <section v-if="showDailies" class="panel p-4 space-y-3">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <h2 class="plaque">Checklist Misi Daily &amp; Weekly</h2>
          <button type="button" class="text-[#b8aa97] hover:text-[#f1eadb] cursor-pointer" @click="showDailies = false">
            <X class="h-4 w-4" />
          </button>
        </div>
        <p class="text-xs text-[#b8aa97]">
          Centang misi yang ingin digabung menjadi 1 script antrean. Engine otomatis cek <code>strQuests</code> &amp; achievement bitmask AQW agar misi yang sudah selesai dilewati.
        </p>

        <div class="flex flex-wrap items-center gap-2 text-xs">
          <button type="button" class="btn-outline px-2.5 py-1 text-xs" @click="selectDailyGroup('daily')">Pilih Semua Daily</button>
          <button type="button" class="btn-outline px-2.5 py-1 text-xs" @click="selectDailyGroup('weekly')">Pilih Semua Weekly</button>
          <button type="button" class="btn-outline px-2.5 py-1 text-xs" @click="selectDailyGroup('all')">Semua</button>
          <button type="button" class="btn-outline px-2.5 py-1 text-xs" @click="selectDailyGroup('none')">Kosongkan</button>
        </div>

        <p v-if="dailyErr" class="rounded border border-red-700/70 bg-red-950/60 px-3 py-2 text-xs text-red-200">{{ dailyErr }}</p>
        <p v-if="loadingDailies" class="text-xs text-[#b8aa97]">Memuat katalog Daily/Weekly...</p>

        <div v-else class="grid gap-2 sm:grid-cols-2 lg:grid-cols-3 max-h-72 overflow-auto pr-1">
          <label
            v-for="d in dailies"
            :key="d.id"
            class="flex items-start gap-2.5 rounded border border-[#5d4c32]/70 bg-black/40 p-2.5 text-xs cursor-pointer hover:border-[#e6b333]/70"
          >
            <input v-model="selectedDailyIds" type="checkbox" :value="d.id" class="mt-0.5 accent-[#e6b333]" />
            <div class="min-w-0">
              <div class="flex items-center gap-1.5 flex-wrap">
                <strong class="text-[#f1eadb]">{{ d.name }}</strong>
                <span
                  class="rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase"
                  :class="d.period === 'weekly' ? 'bg-amber-950/70 text-amber-300 border border-amber-600/50' : 'bg-cyan-950/70 text-cyan-300 border border-cyan-600/50'"
                >
                  {{ d.period }}
                </span>
              </div>
              <div class="mt-0.5 text-[11px] text-[#b8aa97]">{{ d.reward }}</div>
              <div class="mt-0.5 text-[10px] text-[#b8aa97]/80 font-mono">
                Map: {{ d.map }} · Quest #{{ d.quest_id }}
              </div>
            </div>
          </label>
        </div>

        <div class="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 pt-1">
          <input v-model="dailyQueueName" type="text" class="field-input py-1.5 text-xs sm:flex-1" placeholder="Nama script antrean" />
          <button
            type="button"
            class="btn-battle px-4 py-2 text-xs"
            :disabled="creatingQueue || selectedDailyIds.length === 0"
            @click="createDailyQueueScript"
          >
            <ListChecks class="h-3.5 w-3.5" />
            <span>{{ creatingQueue ? 'Menyusun...' : `Buat & Simpan Antrean (${selectedDailyIds.length})` }}</span>
          </button>
        </div>
      </section>

      <!-- Live Quest ID Verifier Panel -->
      <section v-if="questVerifierAvailable && showVerifier" class="panel p-4 space-y-3">
        <div class="flex items-center justify-between gap-2">
          <h2 class="plaque">Verifikasi Quest ID (Live Server)</h2>
          <button type="button" class="text-[#b8aa97] hover:text-[#f1eadb] cursor-pointer" @click="showVerifier = false">
            <X class="h-4 w-4" />
          </button>
        </div>
        <p class="text-xs text-[#b8aa97]">
          Login sebentar ke server AQW asli lalu uji semua <code>quest_id</code> dari script tersimpan via paket <code>getQuests</code>. Password tidak disimpan.
        </p>

        <form class="grid gap-2.5 sm:grid-cols-4 items-end" @submit.prevent="runQuestVerification">
          <div>
            <label class="mb-1 block text-[11px] text-[#b8aa97]">Karakter Vault</label>
            <select v-model="verifyCharId" class="field-input py-1.5 text-xs">
              <option :value="null">Manual…</option>
              <option v-for="ch in characters" :key="ch.id" :value="ch.id">
                {{ ch.username }}{{ ch.has_password ? ' (saved)' : '' }}
              </option>
            </select>
          </div>
          <div>
            <label class="mb-1 block text-[11px] text-[#b8aa97]">Username AQW</label>
            <input v-model="verifyUser" type="text" class="field-input py-1.5 text-xs" placeholder="Opsional jika Vault" />
          </div>
          <div>
            <label class="mb-1 block text-[11px] text-[#b8aa97]">Password AQW</label>
            <input v-model="verifyPass" type="password" class="field-input py-1.5 text-xs" placeholder="••••••••" autocomplete="new-password" />
          </div>
          <button type="submit" class="btn-battle py-2 text-xs" :disabled="verifying">
            <ShieldCheck class="h-3.5 w-3.5" />
            <span>{{ verifying ? 'Menguji...' : 'Uji Semua Quest ID' }}</span>
          </button>
        </form>

        <p v-if="verifyErr" class="rounded border border-red-700/70 bg-red-950/60 px-3 py-2 text-xs text-red-200">
          {{ verifyErr }}
        </p>

        <div v-if="verifyReport" class="space-y-2">
          <div class="text-xs text-[#b8aa97]">
            Server: <strong class="text-[#f9db85]">{{ verifyReport.server }}</strong> •
            Valid: <strong class="text-emerald-400">{{ verifyReport.found_count }}</strong> •
            Tidak ditemukan: <strong class="text-red-400">{{ verifyReport.missing_count }}</strong>
          </div>
          <div class="overflow-auto rounded border border-[#5d4c32]/70 bg-black/40 max-h-64">
            <table class="w-full text-left text-xs">
              <thead class="bg-[#1a1410] text-[#f9db85] border-b border-[#5d4c32]/60">
                <tr>
                  <th class="px-2.5 py-1.5">ID</th>
                  <th class="px-2.5 py-1.5">Status</th>
                  <th class="px-2.5 py-1.5">Nama Quest</th>
                  <th class="px-2.5 py-1.5">Faction</th>
                  <th class="px-2.5 py-1.5">Rep / Gold / Exp</th>
                  <th class="px-2.5 py-1.5">Script</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-[#5d4c32]/30">
                <tr v-for="r in verifyReport.results" :key="r.quest_id">
                  <td class="px-2.5 py-1.5 font-mono text-[#f9db85]">{{ r.quest_id }}</td>
                  <td class="px-2.5 py-1.5">
                    <span v-if="r.found" class="inline-flex items-center gap-1 text-emerald-400 font-semibold">
                      <CheckCircle2 class="h-3.5 w-3.5" /> VALID
                    </span>
                    <span v-else class="inline-flex items-center gap-1 text-red-400 font-semibold">
                      <XCircle class="h-3.5 w-3.5" /> SALAH
                    </span>
                  </td>
                  <td class="px-2.5 py-1.5 text-[#f1eadb]">{{ r.name || '-' }}</td>
                  <td class="px-2.5 py-1.5 text-[#b8aa97]">{{ r.faction || '-' }}</td>
                  <td class="px-2.5 py-1.5 text-[#b8aa97]">
                    <template v-if="r.found">+{{ r.rep }} / {{ r.gold }} / {{ r.exp }}</template>
                    <template v-else>-</template>
                  </td>
                  <td class="px-2.5 py-1.5 text-[11px] text-[#b8aa97] max-w-[200px] truncate">{{ r.used_in.join(', ') }}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </section>

      <!-- Category filter pills + format/F2P + search -->
      <div class="panel p-3.5 space-y-2.5">
        <div class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div class="flex flex-wrap gap-1.5">
            <button
              v-for="tab in categoryTabs"
              :key="tab.name"
              type="button"
              class="rounded-full border px-3 py-1 text-xs font-semibold transition-colors cursor-pointer"
              :class="
                activeCategory === tab.name
                  ? 'border-[#e6b333] bg-[#e6b333] text-[#1c120c]'
                  : 'border-[#5d4c32]/70 bg-[#130f0c] text-[#b8aa97] hover:text-[#f1eadb]'
              "
              @click="activeCategory = tab.name"
            >
              {{ tab.name }} ({{ tab.count }})
            </button>
          </div>

          <div class="flex flex-wrap items-center gap-1.5 shrink-0">
            <button
              type="button"
              class="rounded border px-2 py-1 text-[11px] font-semibold cursor-pointer"
              :class="formatFilter === 'akiwek-cs' ? 'border-emerald-500 bg-emerald-950/60 text-emerald-300' : 'border-[#5d4c32]/70 bg-[#130f0c] text-[#b8aa97]'"
              @click="formatFilter = formatFilter === 'akiwek-cs' ? 'all' : 'akiwek-cs'"
            >
              .CS
            </button>
            <button
              type="button"
              class="rounded border px-2 py-1 text-[11px] font-semibold cursor-pointer"
              :class="formatFilter === 'gbot' ? 'border-[#e6b333] bg-[#3c3120] text-[#f9db85]' : 'border-[#5d4c32]/70 bg-[#130f0c] text-[#b8aa97]'"
              @click="formatFilter = formatFilter === 'gbot' ? 'all' : 'gbot'"
            >
              .GBOT
            </button>
            <button
              type="button"
              class="rounded border px-2 py-1 text-[11px] font-semibold cursor-pointer"
              :class="f2pOnly ? 'border-sky-500 bg-sky-950/60 text-sky-300' : 'border-[#5d4c32]/70 bg-[#130f0c] text-[#b8aa97]'"
              @click="f2pOnly = !f2pOnly"
            >
              F2P Only
            </button>
            <div class="relative">
              <Search class="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-[#b8aa97] pointer-events-none" />
              <input
                v-model="searchQuery"
                type="text"
                class="field-input pl-8 py-1.5 text-xs w-full sm:w-52"
                placeholder="Cari script..."
              />
            </div>
          </div>
        </div>
      </div>

      <!-- Universal Sub-group Filter -->
      <div v-if="activeSubGroupTabs.length > 2" class="panel p-3 space-y-2">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <span class="text-[11px] font-semibold uppercase tracking-wider text-[#f9db85]">
            Sub-grup {{ activeCategory }} ({{ activeSubGroupTabs.length - 1 }} Grup)
          </span>
          <button v-if="activeSubGroup !== 'Semua Grup'" type="button" class="text-[11px] text-[#f9db85] hover:underline cursor-pointer" @click="activeSubGroup = 'Semua Grup'">
            Reset Sub-grup
          </button>
        </div>
        <div class="flex flex-wrap gap-1.5 max-h-28 overflow-auto">
          <button
            v-for="sg in activeSubGroupTabs"
            :key="sg.name"
            type="button"
            class="rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition-colors cursor-pointer"
            :class="
              activeSubGroup === sg.name
                ? 'border-[#e6b333] bg-[#e6b333] text-[#1c120c] font-semibold'
                : 'border-[#5d4c32]/70 bg-[#130f0c] text-[#b8aa97] hover:text-[#f1eadb]'
            "
            @click="activeSubGroup = sg.name"
          >
            {{ sg.name }} ({{ sg.count }})
          </button>
        </div>
      </div>

      <p v-if="error" class="rounded border border-red-700/70 bg-red-950/60 px-3 py-2 text-xs text-red-200">
        {{ error }}
      </p>
      <p v-if="message" class="rounded border border-emerald-700/70 bg-emerald-950/60 px-3 py-2 text-xs text-emerald-200">
        {{ message }}
      </p>

      <div class="grid gap-4 lg:grid-cols-12">
        <div class="lg:col-span-5 space-y-4 max-h-[70vh] overflow-auto pr-1">
          <div v-if="loading" class="panel p-6 text-center text-sm text-[#b8aa97]">Memuat script...</div>
          <div v-else-if="groupedScripts.length === 0" class="panel p-6 text-center text-xs text-[#b8aa97]">
            Tidak ada script yang cocok dengan filter.
          </div>

          <section v-for="group in groupedScripts" :key="group.category" class="space-y-2">
            <div class="flex items-center justify-between px-1">
              <h2 class="font-display text-xs font-bold uppercase tracking-wider text-[#f9db85]">
                {{ group.category }}
              </h2>
              <div class="flex items-center gap-2">
                <template v-if="group.subGroups && group.subGroups.length > 1">
                  <button type="button" class="text-[11px] text-[#f9db85] hover:underline cursor-pointer" @click="setAllGroupsCollapsed(group.category, group.subGroups, false)">Buka</button>
                  <button type="button" class="text-[11px] text-[#b8aa97] hover:underline cursor-pointer" @click="setAllGroupsCollapsed(group.category, group.subGroups, true)">Tutup</button>
                </template>
                <span class="text-[11px] text-[#b8aa97]">{{ group.scripts.length }} script</span>
              </div>
            </div>

            <template v-if="group.subGroups">
              <div v-for="sg in group.subGroups" :key="sg.key" class="space-y-1.5 rounded border border-[#5d4c32]/50 bg-black/25 p-2">
                <button
                  type="button"
                  class="flex w-full items-center justify-between text-left px-1 py-0.5 cursor-pointer"
                  @click="toggleGroupCollapse(sg.key)"
                >
                  <span class="inline-flex items-center gap-1.5 text-xs font-semibold text-[#f1eadb]">
                    <ChevronRight v-if="collapsedGroups[sg.key]" class="h-3.5 w-3.5 text-[#b8aa97]" />
                    <ChevronDown v-else class="h-3.5 w-3.5 text-[#e6b333]" />
                    <span class="rounded border px-1.5 py-0.5 text-[10px]" :class="badgeClass(group.category)">{{ sg.subGroup }}</span>
                  </span>
                  <span class="text-[11px] text-[#b8aa97]">{{ sg.scripts.length }} script</span>
                </button>
                <div v-if="!collapsedGroups[sg.key]" class="space-y-1.5 pt-1">
                  <div
                    v-for="sc in sg.scripts"
                    :key="sc.id"
                    class="panel p-3 cursor-pointer transition-colors"
                    :class="editing?.id === sc.id ? 'border-[#e6b333]' : 'hover:border-[#e6b333]/70'"
                    @click="selectScript(sc)"
                  >
                    <div class="flex items-start justify-between gap-2">
                      <div class="min-w-0">
                        <div class="flex items-center gap-1.5">
                          <FileCode class="h-4 w-4 text-[#e6b333] shrink-0" />
                          <h3 class="font-semibold text-sm text-[#f1eadb] truncate">{{ sc.name }}</h3>
                        </div>
                        <p v-if="sc.description" class="mt-0.5 text-xs text-[#b8aa97] line-clamp-2">
                          {{ sc.description }}
                        </p>
                        <div class="mt-1.5 flex flex-wrap items-center gap-1.5 text-[10px] text-[#b8aa97]">
                          <span class="rounded border px-1.5 py-0.5 font-semibold" :class="badgeClass(sc.category)">
                            {{ sg.subGroup }}
                          </span>
                          <span
                            class="rounded border px-1.5 py-0.5"
                            :class="sc.source_format === 'akiwek-cs' ? 'border-emerald-600/60 bg-emerald-950/60 text-emerald-300 font-semibold' : 'border-[#5d4c32] bg-black/40 text-[#f9db85]'"
                          >
                            {{ sc.source_format === 'akiwek-cs' ? 'AKIWEK .CS' : sc.source_format }}
                          </span>
                          <span v-if="isMemberScript(sc)" class="rounded border border-amber-500/60 bg-amber-950/60 px-1.5 py-0.5 font-semibold text-amber-300">Mem</span>
                          <span v-if="scriptOptionCount(sc) > 0" class="rounded border border-violet-500/60 bg-violet-950/60 px-1.5 py-0.5 font-semibold text-violet-300">{{ scriptOptionCount(sc) }} Opsi</span>
                          <span v-if="sc.source_format !== 'akiwek-cs'">{{ sc.command_count }} step</span>
                        </div>
                      </div>
                      <div class="shrink-0 flex items-center gap-1">
                        <button
                          type="button"
                          class="p-1 hover:text-[#e6b333] cursor-pointer"
                          :class="isFavoriteScript(sc) ? 'text-[#e6b333]' : 'text-[#7f705b]'"
                          title="Favorit"
                          @click.stop="toggleFavoriteScript(sc)"
                        >
                          <Star class="h-4 w-4" :class="isFavoriteScript(sc) ? 'fill-[#e6b333]' : ''" />
                        </button>
                        <button
                          type="button"
                          class="text-[#b8aa97] hover:text-red-300 p-1 cursor-pointer"
                          title="Hapus"
                          @click.stop="deleteScript(sc)"
                        >
                          <Trash2 class="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </template>

            <template v-else>
              <div
                v-for="sc in group.scripts"
                :key="sc.id"
                class="panel p-3.5 cursor-pointer transition-colors"
                :class="editing?.id === sc.id ? 'border-[#e6b333]' : 'hover:border-[#e6b333]/70'"
                @click="selectScript(sc)"
              >
                <div class="flex items-start justify-between gap-2">
                  <div class="min-w-0">
                    <div class="flex items-center gap-1.5">
                      <FileCode class="h-4 w-4 text-[#e6b333] shrink-0" />
                      <h3 class="font-semibold text-sm text-[#f1eadb] truncate">{{ sc.name }}</h3>
                    </div>
                    <p v-if="sc.description" class="mt-0.5 text-xs text-[#b8aa97] line-clamp-2">
                      {{ sc.description }}
                    </p>
                    <div class="mt-1.5 flex flex-wrap items-center gap-1.5 text-[10px] text-[#b8aa97]">
                      <span class="rounded border px-1.5 py-0.5 font-semibold" :class="badgeClass(sc.category)">
                        {{ sc.category }}
                      </span>
                      <span
                        class="rounded border px-1.5 py-0.5"
                        :class="sc.source_format === 'akiwek-cs' ? 'border-emerald-600/60 bg-emerald-950/60 text-emerald-300 font-semibold' : 'border-[#5d4c32] bg-black/40 text-[#f9db85]'"
                      >
                        {{ sc.source_format === 'akiwek-cs' ? 'AKIWEK .CS' : sc.source_format }}
                      </span>
                      <span v-if="isMemberScript(sc)" class="rounded border border-amber-500/60 bg-amber-950/60 px-1.5 py-0.5 font-semibold text-amber-300">Mem</span>
                      <span v-if="scriptOptionCount(sc) > 0" class="rounded border border-violet-500/60 bg-violet-950/60 px-1.5 py-0.5 font-semibold text-violet-300">{{ scriptOptionCount(sc) }} Opsi</span>
                      <span v-if="sc.source_format !== 'akiwek-cs'">{{ sc.command_count }} step</span>
                    </div>
                  </div>
                  <div class="shrink-0 flex items-center gap-1">
                    <button
                      type="button"
                      class="p-1 hover:text-[#e6b333] cursor-pointer"
                      :class="isFavoriteScript(sc) ? 'text-[#e6b333]' : 'text-[#7f705b]'"
                      title="Favorit"
                      @click.stop="toggleFavoriteScript(sc)"
                    >
                      <Star class="h-4 w-4" :class="isFavoriteScript(sc) ? 'fill-[#e6b333]' : ''" />
                    </button>
                    <button
                      type="button"
                      class="text-[#b8aa97] hover:text-red-300 p-1 cursor-pointer"
                      title="Hapus"
                      @click.stop="deleteScript(sc)"
                    >
                      <Trash2 class="h-4 w-4" />
                    </button>
                  </div>
                </div>
              </div>
            </template>
          </section>
        </div>

        <div class="lg:col-span-7">
          <div v-if="!editing" class="panel p-10 text-center text-sm text-[#b8aa97]">
            Pilih script di kiri untuk edit, atau klik <strong class="text-[#f9db85]">Import .gbot</strong> / <strong class="text-[#f9db85]">Script Baru</strong>.
          </div>

          <form v-else class="panel p-5 space-y-4 sticky top-20" @submit.prevent="saveScript">
            <div class="flex items-center justify-between gap-2">
              <h2 class="plaque">{{ editing.id ? 'Edit Script' : 'Script Baru' }}</h2>
              <button type="button" class="text-[#b8aa97] hover:text-[#f1eadb] cursor-pointer" @click="editing = null">
                <X class="h-5 w-5" />
              </button>
            </div>

            <div class="grid gap-3 sm:grid-cols-3">
              <div class="sm:col-span-2">
                <label class="mb-1 block text-xs text-[#b8aa97]">Nama Script</label>
                <input v-model="formName" type="text" class="field-input" placeholder="Legion Token Farm" required />
              </div>
              <div>
                <label class="mb-1 block text-xs text-[#b8aa97]">Kategori</label>
                <select v-model="formCategory" class="field-input">
                  <option v-for="cat in categories" :key="cat" :value="cat">{{ cat }}</option>
                </select>
              </div>
            </div>

            <div>
              <label class="mb-1 block text-xs text-[#b8aa97]">Deskripsi (opsional)</label>
              <input v-model="formDesc" type="text" class="field-input" placeholder="Catatan singkat script" />
            </div>

            <div>
              <div class="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                <label class="text-xs text-[#b8aa97]">
                  Editor Script
                </label>
                <div class="inline-flex rounded border border-[#5d4c32]/70 bg-black/50 p-0.5 text-[11px]">
                  <button
                    type="button"
                    class="rounded px-2.5 py-1 font-semibold cursor-pointer"
                    :class="editorMode === 'visual' ? 'bg-[#e6b333] text-[#1c120c]' : 'text-[#b8aa97] hover:text-[#f1eadb]'"
                    @click="editorMode = 'visual'"
                  >
                    <Layers class="inline h-3 w-3 mr-1" />Visual Builder
                  </button>
                  <button
                    type="button"
                    class="rounded px-2.5 py-1 font-semibold cursor-pointer"
                    :class="editorMode === 'code' ? 'bg-[#e6b333] text-[#1c120c]' : 'text-[#b8aa97] hover:text-[#f1eadb]'"
                    @click="editorMode = 'code'"
                  >
                    Kode JSON / DSL
                  </button>
                </div>
              </div>
              <VisualScriptBuilder v-if="editorMode === 'visual'" v-model="formContent" />
              <textarea
                v-else
                v-model="formContent"
                rows="12"
                class="field-input font-mono text-xs leading-relaxed"
                spellcheck="false"
                required
              />
            </div>

            <div class="flex flex-wrap justify-between gap-2">
              <button type="button" class="btn-outline px-4 py-2 text-xs" :disabled="auditing" @click="inspectEditorScript">
                <AlertTriangle class="h-3.5 w-3.5 text-amber-300" />
                <span>{{ auditing ? 'Memeriksa...' : 'Periksa Script (.gbot Analyzer)' }}</span>
              </button>
              <button type="submit" class="btn-battle px-5 py-2 text-xs sm:text-sm" :disabled="saving">
                <Save class="h-4 w-4" />
                <span>{{ saving ? 'Menyimpan...' : 'Simpan Script' }}</span>
              </button>
            </div>

            <div v-if="scriptAudit" class="rounded border p-3 text-xs space-y-2" :class="scriptAudit.ok ? 'border-emerald-700/70 bg-emerald-950/30' : 'border-red-700/70 bg-red-950/40'">
              <div class="font-semibold" :class="scriptAudit.ok ? 'text-emerald-300' : 'text-red-300'">
                {{ scriptAudit.ok
                  ? (scriptAudit.source_format === 'akiwek-cs'
                    ? `Compile Sukses (Akiwek C# • Main: ${scriptAudit.mainType || 'ScriptMain'} • ${scriptAudit.includes?.length || 0} include • ${scriptAudit.options?.length || 0} opsi)`
                    : `Lolos Pemeriksaan (${scriptAudit.format} • ${scriptAudit.command_count} step)`)
                  : (scriptAudit.reason || 'Script memiliki masalah:') }}
              </div>
              <ul v-if="scriptAudit.diagnostics?.length && !scriptAudit.ok" class="space-y-1 text-red-200 font-mono text-[11px]">
                <li v-for="(d, i) in scriptAudit.diagnostics.filter((x) => x.severity === 'error').slice(0, 8)" :key="'d-' + i">
                  • {{ d.id }} ({{ d.line }}:{{ d.column }}): {{ d.message }}
                </li>
              </ul>
              <ul v-if="scriptAudit.unsupported?.length" class="space-y-1 text-red-200">
                <li v-for="(u, i) in scriptAudit.unsupported" :key="'u-' + i">
                  <strong>Step #{{ u.index }} ({{ u.command }}):</strong> {{ u.reason }} — <span class="text-amber-300">{{ u.fix_hint }}</span>
                </li>
              </ul>
              <ul v-if="scriptAudit.broken_jumps?.length" class="space-y-1 text-red-200">
                <li v-for="(j, i) in scriptAudit.broken_jumps" :key="'j-' + i">
                  <strong>Step #{{ j.index }} ({{ j.type }}):</strong> {{ j.reason }}
                </li>
              </ul>
              <ul v-if="scriptAudit.warnings?.length" class="space-y-1 text-amber-200">
                <li v-for="(w, i) in scriptAudit.warnings" :key="'w-' + i">• {{ typeof w === 'string' ? w : w.message }}</li>
              </ul>
              <div v-if="scriptAudit.includes?.length" class="text-[11px] text-[#b8aa97]">
                Includes: <span class="font-mono text-[#f1eadb]">{{ scriptAudit.includes.join(', ') }}</span>
              </div>
            </div>

            <div v-if="editing.commands?.length" class="pt-2 border-t border-[#5d4c32]/60">
              <h3 class="text-xs font-semibold uppercase tracking-wider text-[#f9db85] mb-2">
                Preview Parsed Steps ({{ editing.commands.length }})
              </h3>
              <ol class="max-h-48 overflow-auto space-y-1 text-xs font-mono text-[#b8aa97]">
                <li v-for="cmd in editing.commands" :key="cmd.id" class="flex gap-2">
                  <span class="text-[#e6b333] w-6 shrink-0">{{ cmd.id }}.</span>
                  <span class="text-[#f1eadb]">{{ cmd.label }}</span>
                </li>
              </ol>
            </div>
          </form>
        </div>
      </div>
    </div>
  </AppShell>
</template>
