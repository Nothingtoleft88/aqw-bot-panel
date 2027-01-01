<script setup>
import { ref, onMounted, onBeforeUnmount } from 'vue'
import { useRouter } from 'vue-router'
import { Plus, Play, Square, Trash2, Server, ScrollText, Clock, X, RefreshCw } from 'lucide-vue-next'
import AppShell from '@/components/AppShell.vue'
import BotStage from '@/components/BotStage.vue'
import EmptyState from '@/components/EmptyState.vue'
import { apiFetch } from '@/lib/api'
import { formatDuration, formatNumber } from '@/lib/format'
import { pushToast } from '@/lib/toast'

const router = useRouter()
const bots = ref([])
const loading = ref(true)
const error = ref('')
const engineMode = ref('simulator')
const showCreateModal = ref(false)
const newLabel = ref('')
const newServer = ref('')
const creating = ref(false)
const servers = ref([])
const serversLive = ref(false)
const loadingServers = ref(false)
let pollTimer = null
function scheduleNextPoll() {
  if (pollTimer) clearTimeout(pollTimer)
  const anyRunning = bots.value.some((b) => b.status === 'running')
  pollTimer = setTimeout(async () => {
    await loadBots()
    scheduleNextPoll()
  }, anyRunning ? 3000 : 10000)
}

function formatServerOption(srv) {
  let label = srv.name
  if (srv.live) label += ` (${srv.count}/${srv.max})`
  if (srv.muted) label += ' · muted'
  if (srv.member) label += ' · member'
  if (srv.live && srv.online === false) label += ' · offline'
  else if (srv.live && srv.count >= srv.max) label += ' · penuh'
  return label
}

async function loadServers(force = false) {
  loadingServers.value = true
  try {
    const res = await apiFetch(`/api/servers${force ? '?refresh=1' : ''}`)
    servers.value = res.servers || []
    serversLive.value = Boolean(res.live)
  } catch {
    // keep previous list
  } finally {
    loadingServers.value = false
  }
}

function openCreateModal() {
  showCreateModal.value = true
  loadServers(false)
}

function statusLabel(bot) {
  if (bot.status === 'running') return 'Berjalan'
  if (!bot.latest_run) return 'Belum dijalankan'
  return 'Berhenti'
}

async function loadBots() {
  try {
    const res = await apiFetch('/api/bots')
    bots.value = res.bots || []
    engineMode.value = res.engine_mode || 'simulator'
  } catch (err) {
    error.value = err.message
  } finally {
    loading.value = false
  }
}

onMounted(() => {
  loadBots().finally(scheduleNextPoll)
  loadServers(false)
})

onBeforeUnmount(() => {
  if (pollTimer) clearTimeout(pollTimer)
})

async function createBot() {
  creating.value = true
  error.value = ''
  try {
    const res = await apiFetch('/api/bots', {
      method: 'POST',
      body: JSON.stringify({
        label: newLabel.value.trim() || `Bot ${bots.value.length + 1}`,
        server: newServer.value || 'Artix',
      }),
    })
    showCreateModal.value = false
    newLabel.value = ''
    pushToast(`${res.bot.label} berhasil dibuat.`)
    await loadBots()
    router.push(`/bots/${res.bot.id}`)
  } catch (err) {
    error.value = err.message
    pushToast(err.message, 'error')
  } finally {
    creating.value = false
  }
}

async function quickToggle(bot) {
  error.value = ''
  try {
    if (bot.status === 'running') {
      await apiFetch(`/api/bots/${bot.id}/stop`, { method: 'POST', body: JSON.stringify({}) })
      pushToast(`${bot.label} dihentikan.`)
    } else {
      await apiFetch(`/api/bots/${bot.id}/start`, { method: 'POST', body: JSON.stringify({}) })
      pushToast(`${bot.label} dimulai.`)
    }
    await loadBots()
  } catch (err) {
    error.value = err.message
    pushToast(err.message, 'error')
  }
}

async function removeBot(bot) {
  if (!window.confirm(`Hapus ${bot.label}? Riwayat sesinya ikut hilang dari dashboard.`)) return
  try {
    await apiFetch(`/api/bots/${bot.id}`, { method: 'DELETE' })
    pushToast(`${bot.label} dihapus.`)
    await loadBots()
  } catch (err) {
    error.value = err.message
    pushToast(err.message, 'error')
  }
}
</script>

<template>
  <AppShell title="Bot Saya" :subtitle="`Engine aktif: ${engineMode} • Slot bebas tanpa batas`">
    <div class="flex flex-col gap-6">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div class="text-sm text-[#b8aa97]">
          Total <strong class="text-[#f9db85]">{{ bots.length }}</strong> bot •
          <strong class="text-emerald-400">{{ bots.filter((b) => b.status === 'running').length }}</strong> berjalan
        </div>

        <button
          type="button"
          class="btn-battle w-full md:w-auto px-4 py-2 text-xs sm:text-sm md:self-end"
          @click="openCreateModal"
        >
          <Plus class="h-4 w-4" />
          <span>Tambah bot</span>
        </button>
      </div>

      <p v-if="error" class="rounded border border-red-700/70 bg-red-950/60 px-3 py-2 text-sm text-red-200">
        {{ error }}
      </p>

      <div v-if="bots.some((b) => b.latest_run && b.status !== 'running')" class="panel p-4 space-y-2">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <h2 class="plaque text-xs">Ringkasan Sesi Terakhir / Farming Semalaman</h2>
          <span class="text-[11px] text-[#b8aa97]">
            {{ bots.filter((b) => b.latest_run && b.status !== 'running').length }} bot selesai / berhenti
          </span>
        </div>
        <div class="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          <div
            v-for="b in bots.filter((x) => x.latest_run && x.status !== 'running')"
            :key="'ov-' + b.id"
            class="rounded border border-[#5d4c32]/70 bg-black/40 p-2.5 text-xs space-y-1 cursor-pointer hover:border-[#e6b333]"
            @click="router.push(`/bots/${b.id}`)"
          >
            <div class="flex items-center justify-between gap-2">
              <strong class="text-[#f9db85] truncate">{{ b.label }}</strong>
              <span class="text-[10px] text-[#b8aa97]">{{ formatDuration(b.latest_run.summary?.duration_seconds) }}</span>
            </div>
            <div class="text-[11px] text-[#f1eadb] tabular">
              Gold +{{ formatNumber(b.latest_run.summary?.gold) }} · EXP +{{ formatNumber(b.latest_run.summary?.exp) }} · Kill {{ formatNumber(b.latest_run.summary?.kills) }} · Reconnect {{ b.latest_run.summary?.reconnects || 0 }}
            </div>
            <div class="text-[11px] truncate" :class="b.latest_run.error ? 'text-red-300' : 'text-emerald-300'">
              {{ b.latest_run.summary?.diagnosis?.title || b.latest_run.error || b.latest_run.stop_reason || 'Berhenti' }}
            </div>
          </div>
        </div>
      </div>

      <div v-if="loading" class="panel p-8 text-center text-sm text-[#b8aa97]">
        Memuat daftar bot...
      </div>

      <EmptyState v-else-if="bots.length === 0">
        <button type="button" class="btn-battle px-5 py-2 text-sm" @click="openCreateModal">
          <Plus class="h-4 w-4" />
          <span>Tambah bot</span>
        </button>
      </EmptyState>

      <div v-else class="grid gap-3 md:grid-cols-3">
        <article
          v-for="bot in bots"
          :key="bot.id"
          class="panel panel-hover flex flex-col gap-3 p-4 cursor-pointer"
          @click="router.push(`/bots/${bot.id}`)"
        >
          <BotStage
            :status="bot.status"
            :stage="bot.latest_run?.summary?.stage || ''"
            :has-run="Boolean(bot.latest_run)"
            compact
          />

          <div class="flex items-start justify-between gap-2">
            <div class="min-w-0">
              <h2 class="text-2xl font-semibold text-[#f1eadb] truncate">{{ bot.label }}</h2>
              <p class="text-sm text-[#f9db85] truncate">
                {{ bot.aqw_user !== '-' ? bot.aqw_user : 'Akun belum diisi' }}
              </p>
            </div>
            <span
              class="inline-flex items-center gap-1.5 shrink-0 rounded-full px-2.5 py-0.5 text-xs font-semibold border"
              :class="
                bot.status === 'running'
                  ? 'border-emerald-500/60 bg-emerald-950/70 text-emerald-300'
                  : 'border-[#5d4c32] bg-[#130f0c] text-[#b8aa97]'
              "
            >
              <span
                class="live-dot"
                :class="bot.status === 'running' ? 'bg-emerald-400' : 'bg-[#b8aa97] opacity-60'"
              />
              {{ statusLabel(bot) }}
            </span>
          </div>

          <dl class="space-y-1 text-xs text-[#b8aa97]">
            <div class="flex items-center gap-1.5">
              <Server class="h-3.5 w-3.5 text-[#e6b333]" />
              <span>{{ bot.server }}</span>
            </div>
            <div class="flex items-center gap-1.5 min-w-0">
              <ScrollText class="h-3.5 w-3.5 text-[#e6b333] shrink-0" />
              <span class="truncate">{{ bot.script_name }}</span>
            </div>
            <div class="flex items-center gap-1.5">
              <Clock class="h-3.5 w-3.5 text-[#e6b333]" />
              <span v-if="bot.status === 'running'">Uptime {{ formatDuration(bot.uptime_seconds) }}</span>
              <span v-else>Siap dijalankan</span>
            </div>
          </dl>

          <div
            v-if="bot.latest_run?.summary"
            class="space-y-2 rounded border border-[#5d4c32]/70 bg-black/35 p-2"
          >
            <div class="grid grid-cols-3 gap-2 text-center tabular">
              <div>
                <div class="text-[10px] uppercase text-[#b8aa97]">Gold</div>
                <div class="text-xs font-semibold text-[#f9db85]">{{ formatNumber(bot.latest_run.summary.gold) }}</div>
              </div>
              <div>
                <div class="text-[10px] uppercase text-[#b8aa97]">Kill</div>
                <div class="text-xs font-semibold text-[#f1eadb]">{{ formatNumber(bot.latest_run.summary.kills) }}</div>
              </div>
              <div>
                <div class="text-[10px] uppercase text-[#b8aa97]">Quest</div>
                <div class="text-xs font-semibold text-[#f1eadb]">{{ formatNumber(bot.latest_run.summary.quests_completed) }}</div>
              </div>
            </div>
            <div
              v-if="bot.player_level || bot.active_class"
              class="flex flex-wrap items-center justify-between gap-2 border-t border-[#5d4c32]/40 pt-1.5 text-[11px] text-[#b8aa97]"
            >
              <span>Lv. <strong class="text-[#f1eadb]">{{ bot.player_level ?? '—' }}</strong></span>
              <span v-if="bot.active_class" class="truncate text-cyan-300">
                {{ bot.active_class.name }} · R{{ bot.active_class.rank }}
              </span>
            </div>
          </div>

          <div class="mt-auto flex items-center gap-2 pt-1" @click.stop>
            <button
              type="button"
              class="flex-1 py-1.5 px-3 text-xs font-semibold"
              :class="bot.status === 'running' ? 'btn-danger' : 'btn-outline'"
              @click="quickToggle(bot)"
            >
              <Square v-if="bot.status === 'running'" class="h-3.5 w-3.5" />
              <Play v-else class="h-3.5 w-3.5" />
              <span>{{ bot.status === 'running' ? 'Stop' : 'Start' }}</span>
            </button>
            <button
              type="button"
              class="btn-outline px-2.5 py-1.5 text-xs text-red-300 hover:text-red-200"
              title="Hapus bot"
              @click="removeBot(bot)"
            >
              <Trash2 class="h-3.5 w-3.5" />
            </button>
          </div>
        </article>
      </div>
    </div>

    <div
      v-if="showCreateModal"
      class="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs"
      @click.self="showCreateModal = false"
    >
      <div class="panel w-full max-w-md p-6">
        <div class="flex items-center justify-between mb-4">
          <h2 class="font-display text-lg font-bold uppercase text-[#f9db85]">Tambah Bot Baru</h2>
          <button type="button" class="text-[#b8aa97] hover:text-[#f1eadb] cursor-pointer" @click="showCreateModal = false">
            <X class="h-5 w-5" />
          </button>
        </div>

        <form class="space-y-4" @submit.prevent="createBot">
          <div>
            <label class="mb-1.5 block text-sm font-medium">Nama Bot</label>
            <input
              v-model="newLabel"
              type="text"
              class="field-input"
              :placeholder="`Bot ${bots.length + 1}`"
            />
          </div>
          <div>
            <div class="mb-1.5 flex items-center justify-between gap-2">
              <label class="block text-sm font-medium">
                Server Awal
                <span v-if="serversLive" class="ml-1 text-[11px] font-normal text-emerald-400">• live</span>
              </label>
              <button
                type="button"
                class="inline-flex items-center gap-1 text-[11px] text-[#f9db85] hover:underline cursor-pointer"
                :disabled="loadingServers"
                @click="loadServers(true)"
              >
                <RefreshCw class="h-3 w-3" :class="{ 'animate-spin': loadingServers }" />
                <span>Refresh</span>
              </button>
            </div>
            <select v-model="newServer" class="field-input">
              <option value="">Otomatis</option>
              <option
                v-for="srv in servers"
                :key="srv.name"
                :value="srv.name"
                :disabled="srv.live && (srv.online === false || srv.count >= srv.max)"
              >
                {{ formatServerOption(srv) }}
              </option>
            </select>
          </div>
          <div class="flex justify-end gap-2 pt-2">
            <button type="button" class="btn-outline px-4 py-2 text-sm" @click="showCreateModal = false">
              Batal
            </button>
            <button type="submit" class="btn-battle px-5 py-2 text-sm" :disabled="creating">
              {{ creating ? 'Membuat...' : 'Buat Bot' }}
            </button>
          </div>
        </form>
      </div>
    </div>
  </AppShell>
</template>
