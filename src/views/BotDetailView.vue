<script setup>
import { ref, computed, onMounted, onBeforeUnmount, nextTick, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { RefreshCw, Play, Square, Search, ArrowLeft, Terminal, Coins, Shield, Package } from 'lucide-vue-next'
import AppShell from '@/components/AppShell.vue'
import BotStage from '@/components/BotStage.vue'
import { apiFetch } from '@/lib/api'
import { formatDuration, formatNumber } from '@/lib/format'

const route = useRoute()
const router = useRouter()
const botId = computed(() => route.params.id)

const bot = ref(null)
const servers = ref([])
const scripts = ref([])
const characters = ref([])
const categories = ref([
  'Semua', 'Class', 'Armor', 'Helm', 'Cape', 'Sword', 'Axe', 'Dagger',
  'Mace', 'Polearm', 'Staff', 'Pet', 'Item', 'Quest Item', 'Resource',
])

const logs = ref([])
const lastSeq = ref(0)
const lastRunId = ref(null)
const logEl = ref(null)
const warning = ref(null)

const gold = ref(0)
const acs = ref(0)
const items = ref([])
const reputation = ref([])
const loadingInv = ref(true)

const repSearch = ref('')
const invSearch = ref('')
const invCategory = ref('Semua')

const formServer = ref('')
const formScriptId = ref(null)
const formCharacterId = ref(null)
const formLoop = ref(true)
const formReconnect = ref(true)

const busy = ref(false)
const error = ref('')
const loading = ref(true)
let liveTimer = null

const summary = computed(() => bot.value?.latest_run?.summary || {})
const stepCurrent = computed(() => Number(summary.value.step) || 0)
const stepTotal = computed(() => Math.max(1, Number(summary.value.steps) || 1))
const stepPercent = computed(() =>
  Math.min(100, Math.round((stepCurrent.value / stepTotal.value) * 100)),
)

const filteredReputation = computed(() => {
  const q = repSearch.value.trim().toLowerCase()
  if (!q) return reputation.value
  return reputation.value.filter((r) => r.name.toLowerCase().includes(q))
})

const filteredInventory = computed(() => {
  const q = invSearch.value.trim().toLowerCase()
  return items.value.filter((item) => {
    const matchCat = invCategory.value === 'Semua' || item.type === invCategory.value
    const matchQuery = !q || item.name.toLowerCase().includes(q)
    return matchCat && matchQuery
  })
})

function syncFormFromBot(b) {
  if (!b) return
  formServer.value = b.server || servers.value[0]?.name || 'Artix'
  formScriptId.value = b.script_id || scripts.value[0]?.id || null
  formCharacterId.value = b.character_id || characters.value[0]?.id || null
  formLoop.value = b.loop_script !== false
  formReconnect.value = b.auto_reconnect !== false
}

async function loadInitial() {
  loading.value = true
  error.value = ''
  try {
    const res = await apiFetch(`/api/bots/${botId.value}`)
    bot.value = res.bot
    servers.value = res.servers || []
    scripts.value = res.scripts || []
    characters.value = res.characters || []
    if (Array.isArray(res.categories) && res.categories.length > 0) {
      categories.value = res.categories
    }
    syncFormFromBot(res.bot)
    await Promise.all([pollLive(true), loadInventory()])
  } catch (err) {
    error.value = err.message
  } finally {
    loading.value = false
  }
}

async function pollLive(reset = false) {
  if (!bot.value && !reset) return
  try {
    const runParam = lastRunId.value ? `&run=${lastRunId.value}` : ''
    const afterVal = reset ? 0 : lastSeq.value
    const res = await apiFetch(`/api/bots/${botId.value}/live?after=${afterVal}${runParam}`)
    bot.value = res.bot
    warning.value = res.warning || null

    const runId = res.bot?.latest_run?.id || null
    if (reset || runId !== lastRunId.value) {
      logs.value = res.lines || []
      lastRunId.value = runId
    } else if (res.lines?.length) {
      logs.value.push(...res.lines)
      if (logs.value.length > 400) {
        logs.value = logs.value.slice(-400)
      }
    }
    lastSeq.value = res.next || afterVal

    if (res.lines?.length) {
      await nextTick()
      if (logEl.value) {
        logEl.value.scrollTop = logEl.value.scrollHeight
      }
    }
  } catch {
    // quiet retry on next poll
  }
}

async function loadInventory(askWorker = false) {
  loadingInv.value = true
  try {
    if (askWorker && bot.value?.engine_mode === 'external' && bot.value?.status === 'running') {
      await apiFetch(`/api/bots/${botId.value}/refresh-inventory`, { method: 'POST' }).catch(() => {})
      await new Promise((r) => setTimeout(r, 600))
    }
    const res = await apiFetch(`/api/bots/${botId.value}/inventory`)
    gold.value = res.gold || 0
    acs.value = res.acs || 0
    items.value = res.items || []
    reputation.value = res.reputation || []
  } catch (err) {
    error.value = err.message
  } finally {
    loadingInv.value = false
  }
}

async function start() {
  busy.value = true
  error.value = ''
  try {
    const res = await apiFetch(`/api/bots/${botId.value}/start`, {
      method: 'POST',
      body: JSON.stringify({
        server: formServer.value,
        script_id: formScriptId.value,
        character_id: formCharacterId.value,
        loop_script: formLoop.value,
        auto_reconnect: formReconnect.value,
      }),
    })
    bot.value = res.bot
    await pollLive(true)
  } catch (err) {
    error.value = err.message
  } finally {
    busy.value = false
  }
}

async function stop() {
  busy.value = true
  error.value = ''
  try {
    const res = await apiFetch(`/api/bots/${botId.value}/stop`, {
      method: 'POST',
      body: JSON.stringify({ reason: 'Dihentikan dari monitor panel' }),
    })
    bot.value = res.bot
    await pollLive(false)
  } catch (err) {
    error.value = err.message
  } finally {
    busy.value = false
  }
}

watch(botId, () => {
  lastSeq.value = 0
  lastRunId.value = null
  logs.value = []
  loadInitial()
})

onMounted(() => {
  loadInitial()
  liveTimer = setInterval(() => pollLive(false), 2500)
})

onBeforeUnmount(() => {
  if (liveTimer) clearInterval(liveTimer)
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
        <span class="text-xs text-[#b8aa97]">
          Mode engine: <code class="text-[#f9db85]">{{ bot?.engine_mode || 'simulator' }}</code>
        </span>
      </div>

      <p v-if="error" class="rounded border border-red-700/70 bg-red-950/60 px-3 py-2 text-sm text-red-200">
        {{ error }}
      </p>
      <p v-if="warning" class="rounded border border-amber-600/70 bg-amber-950/50 px-3 py-2 text-xs text-amber-200">
        {{ warning }}
      </p>

      <div v-if="loading" class="panel p-8 text-center text-sm text-[#b8aa97]">
        Memuat monitor bot...
      </div>

      <template v-else-if="bot">
        <!-- Status & Control Card -->
        <section class="panel p-5 space-y-4">
          <div class="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 class="font-display text-xl font-bold text-[#e6b333]">
                {{ bot.label }} — {{ bot.status === 'running' ? 'Berjalan' : 'Berhenti' }}
              </h2>
              <p class="mt-0.5 text-xs text-[#b8aa97]">
                <template v-if="bot.status === 'running'">
                  Aktif selama {{ formatDuration(bot.uptime_seconds) }} • Tanpa batas waktu
                </template>
                <template v-else>
                  Siap dijalankan • Pilih server, script, dan akun karakter
                </template>
              </p>
            </div>

            <div class="flex items-center gap-2">
              <button
                v-if="bot.status === 'running'"
                type="button"
                class="btn-danger px-4 py-2 text-sm font-semibold"
                :disabled="busy"
                @click="stop"
              >
                <Square class="h-4 w-4" />
                <span>Stop bot</span>
              </button>
              <button
                v-else
                type="button"
                class="btn-battle px-5 py-2 text-sm"
                :disabled="busy"
                @click="start"
              >
                <Play class="h-4 w-4" />
                <span>Start bot</span>
              </button>
            </div>
          </div>

          <BotStage :status="bot.status" :stage="summary.stage || ''" />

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
              <dd class="mt-0.5 font-semibold" :class="bot.status === 'running' ? 'text-emerald-400' : 'text-[#b8aa97]'">
                {{ bot.status }}
              </dd>
            </div>
          </dl>

          <!-- Start configuration when stopped -->
          <div v-if="bot.status !== 'running'" class="grid gap-3 md:grid-cols-3 pt-1">
            <div>
              <label class="mb-1 block text-xs text-[#b8aa97]">Server ({{ servers.length }})</label>
              <select v-model="formServer" class="field-input">
                <option v-for="srv in servers" :key="srv.name" :value="srv.name">
                  {{ srv.name }} ({{ srv.count }}/{{ srv.max }}){{ srv.member ? ' ★' : '' }}{{ srv.muted ? ' • muted' : '' }}
                </option>
              </select>
            </div>
            <div>
              <label class="mb-1 block text-xs text-[#b8aa97]">Script ({{ scripts.length }})</label>
              <select v-model="formScriptId" class="field-input">
                <option :value="null">— Tanpa script —</option>
                <option v-for="sc in scripts" :key="sc.id" :value="sc.id">
                  {{ sc.name }} ({{ sc.command_count }} step)
                </option>
              </select>
            </div>
            <div>
              <label class="mb-1 block text-xs text-[#b8aa97]">Akun Karakter ({{ characters.length }})</label>
              <select v-model="formCharacterId" class="field-input">
                <option :value="null">— Akun lokal default —</option>
                <option v-for="ch in characters" :key="ch.id" :value="ch.id">
                  {{ ch.username }}
                </option>
              </select>
            </div>
            <div class="md:col-span-3 flex flex-wrap items-center gap-5 text-xs text-[#b8aa97]">
              <label class="inline-flex items-center gap-2 cursor-pointer">
                <input v-model="formLoop" type="checkbox" class="accent-[#e6b333]" />
                <span>Loop script otomatis</span>
              </label>
              <label class="inline-flex items-center gap-2 cursor-pointer">
                <input v-model="formReconnect" type="checkbox" class="accent-[#e6b333]" />
                <span>Auto-reconnect jika terputus</span>
              </label>
              <router-link to="/scripts" class="ml-auto text-[#f9db85] hover:underline">
                Kelola / upload .gbot →
              </router-link>
            </div>
          </div>
        </section>

        <!-- Hasil sesi ini -->
        <section class="panel p-5 space-y-4">
          <div class="text-center sm:text-left">
            <h2 class="plaque">Hasil sesi ini</h2>
          </div>

          <div class="space-y-1.5">
            <div class="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span class="font-semibold text-[#f1eadb]">Progres misi</span>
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
            <p class="text-xs text-[#b8aa97]">
              Bagian sekarang:
              <span class="text-[#f9db85]">{{ summary.stage || 'Menunggu mulai...' }}</span>
            </p>
          </div>

          <div class="grid grid-cols-2 md:grid-cols-5 gap-3">
            <div class="rounded-md border border-[#5d4c32]/70 bg-black/35 p-3">
              <div class="text-xs text-[#b8aa97]">Gold</div>
              <div class="mt-0.5 text-lg font-semibold text-[#f9db85]">{{ formatNumber(summary.gold) }}</div>
            </div>
            <div class="rounded-md border border-[#5d4c32]/70 bg-black/35 p-3">
              <div class="text-xs text-[#b8aa97]">Exp</div>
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
            <div class="col-span-2 md:col-span-1 rounded-md border border-[#5d4c32]/70 bg-black/35 p-3">
              <div class="text-xs text-[#b8aa97]">Quest</div>
              <div class="mt-0.5 text-lg font-semibold text-[#f1eadb]">{{ formatNumber(summary.quests_completed) }}</div>
            </div>
          </div>
        </section>

        <!-- Live Log -->
        <section class="panel p-5 space-y-3">
          <div class="flex items-center justify-between gap-2">
            <h2 class="plaque">
              <Terminal class="h-4 w-4 text-[#e6b333]" />
              <span>Log</span>
            </h2>
            <span class="text-xs text-[#b8aa97]">{{ logs.length }} baris</span>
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
          <div v-else class="grid grid-cols-2 gap-3">
            <div class="rounded-md border border-[#5d4c32]/70 bg-black/35 p-3">
              <div class="text-xs text-[#b8aa97]">Gold</div>
              <div class="mt-0.5 text-lg font-semibold text-[#f9db85]">{{ formatNumber(gold) }}</div>
            </div>
            <div class="rounded-md border border-[#5d4c32]/70 bg-black/35 p-3">
              <div class="text-xs text-[#b8aa97]">ACs</div>
              <div class="mt-0.5 text-lg font-semibold text-cyan-300">{{ formatNumber(acs) }}</div>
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
          <div v-else class="grid gap-2 sm:grid-cols-2 lg:grid-cols-3 max-h-96 overflow-auto pr-1">
            <div
              v-for="rep in filteredReputation"
              :key="rep.name"
              class="rounded-md border border-[#5d4c32]/60 bg-black/35 p-2.5"
            >
              <div class="flex items-center justify-between gap-2 text-xs">
                <span class="font-medium text-[#f1eadb] truncate">{{ rep.name }}</span>
                <span
                  class="shrink-0 font-semibold"
                  :class="rep.maxed ? 'text-[#e6b333]' : 'text-[#b8aa97]'"
                >
                  {{ rep.maxed ? 'Maksimal' : `Rank ${rep.rank}` }}
                </span>
              </div>
              <div class="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-black/50">
                <div
                  class="h-full rounded-full bg-[#e6b333]"
                  :style="{
                    width: `${rep.maxed ? 100 : Math.min(100, Math.round((rep.current_xp / (rep.required_xp || 1)) * 100))}%`,
                  }"
                />
              </div>
              <div class="mt-1 text-[10px] text-[#b8aa97]">
                <template v-if="rep.maxed">Rank 10 • 302.500 XP</template>
                <template v-else>{{ formatNumber(rep.current_xp) }} / {{ formatNumber(rep.required_xp) }} XP</template>
              </div>
            </div>
          </div>
        </section>

        <!-- Inventory -->
        <section class="panel p-5 space-y-3">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <h2 class="plaque">
              <Package class="h-4 w-4 text-[#e6b333]" />
              <span>Inventory ({{ items.length }})</span>
            </h2>
            <div class="flex items-center gap-2">
              <div class="relative">
                <Search class="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-[#b8aa97] pointer-events-none" />
                <input
                  v-model="invSearch"
                  type="text"
                  class="field-input pl-8 py-1.5 text-xs w-44 sm:w-56"
                  placeholder="Cari nama item"
                />
              </div>
              <button type="button" class="btn-outline px-3 py-1.5 text-xs" @click="loadInventory(true)">
                <RefreshCw class="h-3.5 w-3.5" :class="{ 'animate-spin': loadingInv }" />
                <span>Muat ulang</span>
              </button>
            </div>
          </div>

          <div class="flex flex-wrap gap-1.5">
            <button
              v-for="cat in categories"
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
          <div v-else class="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            <div
              v-for="item in filteredInventory"
              :key="item.char_item_id"
              class="flex items-center justify-between gap-2 rounded-md border border-[#5d4c32]/60 bg-black/35 px-3 py-2 text-xs"
            >
              <div class="min-w-0">
                <div
                  class="font-medium truncate"
                  :class="item.ac ? 'text-[#f9db85]' : 'text-[#f1eadb]'"
                >
                  {{ item.name }}
                </div>
                <div class="mt-0.5 flex flex-wrap items-center gap-1.5 text-[10px] text-[#b8aa97]">
                  <span>{{ item.type }}</span>
                  <span v-if="item.equipped" class="rounded bg-emerald-950/80 px-1.5 py-0.5 text-emerald-300 border border-emerald-700/60">
                    dipakai
                  </span>
                  <span v-if="item.member" class="rounded bg-sky-950/80 px-1.5 py-0.5 text-sky-300 border border-sky-700/60">
                    member
                  </span>
                </div>
              </div>
              <div class="shrink-0 text-right font-semibold text-[#f1eadb]">
                <template v-if="item.type === 'Class'">Rank {{ item.quantity }}</template>
                <template v-else-if="item.quantity > 1">×{{ formatNumber(item.quantity) }}</template>
                <template v-else>—</template>
              </div>
            </div>
          </div>

          <p v-if="!loadingInv && filteredInventory.length === 0" class="text-center text-xs text-[#b8aa97] py-4">
            Tidak ada item yang cocok dengan filter.
          </p>

          <p class="text-[11px] text-[#b8aa97]">Nama emas berarti item AC.</p>
        </section>
      </template>
    </div>
  </AppShell>
</template>
