<script setup>
import { ref, computed, onMounted } from 'vue'
import { Plus, Upload, Trash2, Save, FileCode, X, Search, ShieldCheck, CheckCircle2, XCircle } from 'lucide-vue-next'
import AppShell from '@/components/AppShell.vue'
import { apiFetch } from '@/lib/api'
import { pushToast } from '@/lib/toast'

const CATEGORY_ORDER = ['Story', 'Class', 'Reputation', 'Farming', 'Endgame', 'Daily', 'Custom']

const scripts = ref([])
const categories = ref(CATEGORY_ORDER)
const activeCategory = ref('Semua')
const searchQuery = ref('')

const loading = ref(true)
const error = ref('')
const message = ref('')

const editing = ref(null)
const formName = ref('')
const formCategory = ref('Custom')
const formDesc = ref('')
const formContent = ref('')
const saving = ref(false)
const fileInput = ref(null)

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

const categoryTabs = computed(() => {
  const counts = new Map()
  for (const sc of scripts.value) {
    const c = sc.category || 'Custom'
    counts.set(c, (counts.get(c) || 0) + 1)
  }
  const list = CATEGORY_ORDER.filter((c) => counts.has(c) || c === 'Custom')
  for (const c of counts.keys()) {
    if (!list.includes(c)) list.push(c)
  }
  return [
    { name: 'Semua', count: scripts.value.length },
    ...list.map((name) => ({ name, count: counts.get(name) || 0 })),
  ]
})

const groupedScripts = computed(() => {
  const q = searchQuery.value.trim().toLowerCase()
  const filtered = scripts.value.filter((sc) => {
    const cat = sc.category || 'Custom'
    const matchCat = activeCategory.value === 'Semua' || cat === activeCategory.value
    const matchQ =
      !q ||
      sc.name.toLowerCase().includes(q) ||
      (sc.description || '').toLowerCase().includes(q) ||
      cat.toLowerCase().includes(q)
    return matchCat && matchQ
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
    .map(([category, list]) => ({
      category,
      scripts: list.sort((a, b) => a.name.localeCompare(b.name)),
    }))
})

function badgeClass(cat) {
  switch (cat) {
    case 'Story':
      return 'border-sky-600/60 bg-sky-950/60 text-sky-300'
    case 'Class':
      return 'border-purple-500/60 bg-purple-950/60 text-purple-300'
    case 'Reputation':
      return 'border-teal-500/60 bg-teal-950/60 text-teal-300'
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
  editing.value = { id: null }
  formName.value = file.name.replace(/\.(gbot|json|txt)$/i, '')
  formCategory.value = activeCategory.value !== 'Semua' ? activeCategory.value : 'Custom'
  formDesc.value = `Diimport dari ${file.name}`
  formContent.value = text
  e.target.value = ''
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
</script>

<template>
  <AppShell title="Script .gbot" subtitle="Pengelompokan Story, Class, Reputation, Farming, Endgame, Daily & Custom">
    <div class="flex flex-col gap-4">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <p class="text-sm text-[#b8aa97]">
          Total <strong class="text-[#f9db85]">{{ scripts.length }}</strong> script tersimpan lokal
        </p>
        <div class="flex items-center gap-2">
          <input
            ref="fileInput"
            type="file"
            accept=".gbot,.json,.txt"
            class="hidden"
            @change="handleFileUpload"
          />
          <button v-if="questVerifierAvailable" type="button" class="btn-outline px-3 py-2 text-xs" @click="showVerifier = !showVerifier">
            <ShieldCheck class="h-3.5 w-3.5 text-[#e6b333]" />
            <span>Uji Quest ID Live</span>
          </button>
          <button type="button" class="btn-outline px-3 py-2 text-xs" @click="triggerUpload">
            <Upload class="h-3.5 w-3.5" />
            <span>Import .gbot</span>
          </button>
          <button type="button" class="btn-battle px-4 py-2 text-xs" @click="startNew">
            <Plus class="h-4 w-4" />
            <span>Script Baru</span>
          </button>
        </div>
      </div>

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

      <!-- Category filter pills + search -->
      <div class="panel p-3.5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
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

        <div class="relative shrink-0">
          <Search class="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-[#b8aa97] pointer-events-none" />
          <input
            v-model="searchQuery"
            type="text"
            class="field-input pl-8 py-1.5 text-xs w-full sm:w-56"
            placeholder="Cari script..."
          />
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
              <span class="text-[11px] text-[#b8aa97]">{{ group.scripts.length }} script</span>
            </div>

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
                    <span class="rounded border border-[#5d4c32] bg-black/40 px-1.5 py-0.5 text-[#f9db85]">
                      {{ sc.source_format }}
                    </span>
                    <span>{{ sc.command_count }} step</span>
                  </div>
                </div>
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
              <label class="mb-1 block text-xs text-[#b8aa97]">
                Isi Script (Grimoire <code>.gbot</code> JSON / array JSON / DSL baris: <code>join</code>, <code>kill</code>, <code>quest</code>, <code>complete</code>, <code>drop</code>, <code>delay</code>)
              </label>
              <textarea
                v-model="formContent"
                rows="12"
                class="field-input font-mono text-xs leading-relaxed"
                spellcheck="false"
                required
              />
            </div>

            <div class="flex justify-end gap-2">
              <button type="submit" class="btn-battle px-5 py-2 text-xs sm:text-sm" :disabled="saving">
                <Save class="h-4 w-4" />
                <span>{{ saving ? 'Menyimpan...' : 'Simpan Script' }}</span>
              </button>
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
