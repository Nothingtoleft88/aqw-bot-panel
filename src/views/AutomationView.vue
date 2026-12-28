<script setup>
import { ref, onMounted, onBeforeUnmount } from 'vue'
import {
  Clock, Bell, Plus, Trash2, Play, Send, CheckCircle2, AlertTriangle, RefreshCw,
} from 'lucide-vue-next'
import AppShell from '@/components/AppShell.vue'
import { apiFetch } from '@/lib/api'
import { pushToast } from '@/lib/toast'

const DAYS = [
  { value: 0, label: 'Minggu' },
  { value: 1, label: 'Senin' },
  { value: 2, label: 'Selasa' },
  { value: 3, label: 'Rabu' },
  { value: 4, label: 'Kamis' },
  { value: 5, label: 'Jumat' },
  { value: 6, label: 'Sabtu' },
]

const EVENT_LABELS = [
  { key: 'class_unlocked', label: 'Class berhasil unlock' },
  { key: 'rank10', label: 'Reputation mencapai Rank 10' },
  { key: 'rare_drop', label: 'Drop item AC / langka / stop-item' },
  { key: 'watchdog_hop', label: 'Watchdog stuck & Auto Server-Hop' },
  { key: 'gold_cap', label: 'Gold mendekati cap (95M+)' },
  { key: 'bag_full', label: 'Slot bag hampir penuh' },
  { key: 'bot_stopped', label: 'Bot berhenti' },
  { key: 'schedule_started', label: 'Bot dimulai oleh jadwal' },
]

const loading = ref(true)
const schedules = ref([])
const bots = ref([])
const scripts = ref([])

// New schedule form
const schName = ref('')
const schBotId = ref(null)
const schScriptId = ref('')
const schType = ref('daily')
const schTime = ref('05:00')
const schDay = ref(1)
const schInterval = ref(60)
const savingSch = ref(false)

// Webhook settings
const notif = ref({
  has_discord: false,
  discord_preview: '',
  has_telegram: false,
  telegram_preview: '',
  telegram_chat_id: '',
  events: {},
})
const discordUrlInput = ref('')
const telegramTokenInput = ref('')
const telegramChatInput = ref('')
const savingNotif = ref(false)
const testingNotif = ref(false)
const testResult = ref(null)
const controller = new AbortController()
const pending = ref(new Set())
let scheduleTimer = null
let scheduleRevision = 0
let refreshing = false

async function refreshSchedules() {
  if (refreshing || savingSch.value || pending.value.size || controller.signal.aborted) return
  refreshing = true
  const revision = scheduleRevision
  try {
    const res = await apiFetch('/api/schedules', { signal: controller.signal })
    if (!controller.signal.aborted && revision === scheduleRevision) schedules.value = res.schedules || []
  } catch (err) {
    if (!controller.signal.aborted) pushToast(err.message, 'error')
  } finally {
    refreshing = false
  }
}

function beginSchedule(id) {
  if (pending.value.has(id)) return false
  pending.value.add(id)
  scheduleRevision++
  return true
}

function finishSchedule(id) {
  pending.value.delete(id)
  scheduleRevision++
}

async function loadAll() {
  loading.value = true
  try {
    const [schRes, botRes, scrRes, notifRes] = await Promise.all([
      apiFetch('/api/schedules', { signal: controller.signal }),
      apiFetch('/api/bots', { signal: controller.signal }),
      apiFetch('/api/scripts', { signal: controller.signal }),
      apiFetch('/api/settings/notifications', { signal: controller.signal }),
    ])
    if (controller.signal.aborted) return
    schedules.value = schRes.schedules || []
    bots.value = botRes.bots || []
    scripts.value = scrRes.scripts || []
    if (!schBotId.value && bots.value.length > 0) schBotId.value = bots.value[0].id
    notif.value = notifRes.settings || notif.value
    telegramChatInput.value = notif.value.telegram_chat_id || ''
  } catch (err) {
    pushToast(err.message, 'error')
  } finally {
    loading.value = false
  }
}

async function createSchedule() {
  if (savingSch.value || !schName.value.trim() || !schBotId.value) return
  savingSch.value = true
  scheduleRevision++
  try {
    const res = await apiFetch('/api/schedules', {
      signal: controller.signal,
      method: 'POST',
      body: JSON.stringify({
        name: schName.value.trim(),
        bot_id: Number(schBotId.value),
        script_id: schScriptId.value ? Number(schScriptId.value) : null,
        schedule_type: schType.value,
        run_time: schTime.value,
        day_of_week: schType.value === 'weekly' ? Number(schDay.value) : null,
        interval_minutes: schType.value === 'interval' ? Number(schInterval.value) : null,
        enabled: true,
      }),
    })
    schedules.value.unshift(res.schedule)
    schName.value = ''
    pushToast('Jadwal berhasil dibuat.')
  } catch (err) {
    pushToast(err.message, 'error')
  } finally {
    savingSch.value = false
    scheduleRevision++
  }
}

async function toggleSchedule(s) {
  if (!beginSchedule(s.id)) return
  try {
    const res = await apiFetch(`/api/schedules/${s.id}`, {
      signal: controller.signal,
      method: 'PATCH',
      body: JSON.stringify({ enabled: !s.enabled }),
    })
    const idx = schedules.value.findIndex((x) => x.id === s.id)
    if (idx !== -1) schedules.value[idx] = res.schedule
  } catch (err) {
    if (!controller.signal.aborted) pushToast(err.message, 'error')
  } finally {
    finishSchedule(s.id)
  }
}

async function runNow(s) {
  if (!beginSchedule(s.id)) return
  try {
    const res = await apiFetch(`/api/schedules/${s.id}/run-now`, { method: 'POST', signal: controller.signal })
    const idx = schedules.value.findIndex((x) => x.id === s.id)
    if (idx !== -1) schedules.value[idx] = res.schedule
    if (res.ok) pushToast(`Jadwal "${s.name}" dijalankan.`)
    else pushToast(res.error || res.status || 'Gagal menjalankan jadwal.', 'error')
  } catch (err) {
    if (!controller.signal.aborted) pushToast(err.message, 'error')
  } finally {
    finishSchedule(s.id)
  }
}

async function deleteSchedule(s) {
  if (!beginSchedule(s.id)) return
  try {
    await apiFetch(`/api/schedules/${s.id}`, { method: 'DELETE', signal: controller.signal })
    schedules.value = schedules.value.filter((x) => x.id !== s.id)
    pushToast(`Jadwal "${s.name}" dihapus.`)
  } catch (err) {
    if (!controller.signal.aborted) pushToast(err.message, 'error')
  } finally {
    finishSchedule(s.id)
  }
}

async function saveNotifications(extra = {}) {
  savingNotif.value = true
  try {
    const res = await apiFetch('/api/settings/notifications', {
      method: 'PUT',
      signal: controller.signal,
      body: JSON.stringify({
        discord_webhook_url: discordUrlInput.value.trim(),
        telegram_bot_token: telegramTokenInput.value.trim(),
        telegram_chat_id: telegramChatInput.value.trim(),
        events: notif.value.events,
        ...extra,
      }),
    })
    notif.value = res.settings
    discordUrlInput.value = ''
    telegramTokenInput.value = ''
    telegramChatInput.value = notif.value.telegram_chat_id || ''
    pushToast('Pengaturan webhook tersimpan.')
  } catch (err) {
    pushToast(err.message, 'error')
  } finally {
    savingNotif.value = false
  }
}

async function sendTest() {
  testingNotif.value = true
  testResult.value = null
  try {
    const res = await apiFetch('/api/settings/notifications/test', { method: 'POST', signal: controller.signal })
    testResult.value = res
    if (res.sent) pushToast('Test alert terkirim!')
    else pushToast(res.error || 'Tidak ada channel webhook aktif atau pengiriman gagal.', 'warning')
  } catch (err) {
    pushToast(err.message, 'error')
  } finally {
    testingNotif.value = false
  }
}

function fmtIso(iso) {
  if (!iso) return '-'
  try {
    return new Date(iso).toLocaleString('id-ID', {
      day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'UTC', timeZoneName: 'short',
    })
  } catch {
    return iso
  }
}

onMounted(async () => {
  await loadAll()
  if (controller.signal.aborted) return
  scheduleTimer = setInterval(() => {
    if (document.visibilityState === 'visible') void refreshSchedules()
  }, 15000)
})
onBeforeUnmount(() => {
  controller.abort()
  clearInterval(scheduleTimer)
})
</script>

<template>
  <AppShell title="Otomasi & Alert" subtitle="Scheduler reset harian/mingguan dan notifikasi Discord / Telegram">
    <div v-if="loading" class="panel p-8 text-center text-sm text-[#b8aa97]">
      Memuat pengaturan otomasi...
    </div>

    <div v-else class="space-y-6">
      <!-- Scheduler Section -->
      <section class="panel p-5 space-y-4">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <h2 class="plaque">
            <Clock class="h-4 w-4 text-[#e6b333]" />
            <span>Scheduler Reset &amp; Auto-Run ({{ schedules.length }})</span>
          </h2>
          <button type="button" class="btn-outline px-3 py-1.5 text-xs" @click="refreshSchedules">
            <RefreshCw class="h-3.5 w-3.5" />
            <span>Refresh</span>
          </button>
        </div>

        <form class="grid gap-3 rounded-md border border-[#5d4c32]/70 bg-black/35 p-4 md:grid-cols-6" @submit.prevent="createSchedule">
          <div class="md:col-span-2">
            <label class="mb-1 block text-[11px] text-[#b8aa97]">Nama Jadwal</label>
            <input v-model="schName" type="text" class="field-input py-1.5 text-xs" placeholder="mis. Daily Reset Jam 12 WIB" required />
          </div>
          <div>
            <label class="mb-1 block text-[11px] text-[#b8aa97]">Bot</label>
            <select v-model="schBotId" class="field-input py-1.5 text-xs" required>
              <option v-for="b in bots" :key="b.id" :value="b.id">{{ b.label }}</option>
            </select>
          </div>
          <div>
            <label class="mb-1 block text-[11px] text-[#b8aa97]">Script</label>
            <select v-model="schScriptId" class="field-input py-1.5 text-xs">
              <option value="">(script aktif bot)</option>
              <option v-for="s in scripts" :key="s.id" :value="s.id">{{ s.name }}</option>
            </select>
          </div>
          <div>
            <label class="mb-1 block text-[11px] text-[#b8aa97]">Tipe</label>
            <select v-model="schType" class="field-input py-1.5 text-xs">
              <option value="daily">Harian (UTC)</option>
              <option value="weekly">Mingguan (UTC)</option>
              <option value="interval">Interval (menit)</option>
            </select>
          </div>
          <div v-if="schType !== 'interval'">
            <label class="mb-1 block text-[11px] text-[#b8aa97]">Jam (UTC)</label>
            <input v-model="schTime" type="time" class="field-input py-1.5 text-xs" />
          </div>
          <div v-else>
            <label class="mb-1 block text-[11px] text-[#b8aa97]">Menit</label>
            <input v-model.number="schInterval" type="number" min="5" class="field-input py-1.5 text-xs" />
          </div>

          <div v-if="schType === 'weekly'" class="md:col-span-2">
            <label class="mb-1 block text-[11px] text-[#b8aa97]">Hari (UTC)</label>
            <select v-model.number="schDay" class="field-input py-1.5 text-xs">
              <option v-for="d in DAYS" :key="d.value" :value="d.value">{{ d.label }}</option>
            </select>
          </div>

          <div class="flex items-end md:col-span-2">
            <button type="submit" class="btn-battle px-4 py-2 text-xs" :disabled="savingSch || !schName.trim()">
              <Plus class="h-3.5 w-3.5" />
              <span>{{ savingSch ? 'Menyimpan...' : 'Tambah Jadwal' }}</span>
            </button>
          </div>
        </form>

        <p v-if="schedules.length === 0" class="text-xs text-[#b8aa97]">
          Belum ada jadwal otomatis. Catatan: reset harian server AQW biasanya jam 05:00 UTC (12:00 WIB).
        </p>

        <div v-else class="overflow-x-auto">
          <table class="schedule-table w-full text-left text-xs" role="table">
            <thead class="border-b border-[#5d4c32]/70 text-[#b8aa97] max-sm:sr-only">
              <tr>
                <th class="py-2 pr-3">Jadwal</th>
                <th class="py-2 pr-3">Bot / Script</th>
                <th class="py-2 pr-3">Aturan</th>
                <th class="py-2 pr-3">Next Run</th>
                <th class="py-2 pr-3">Status Terakhir</th>
                <th class="py-2 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-[#5d4c32]/30" role="rowgroup">
              <tr v-for="s in schedules" :key="s.id" role="row">
                <td role="cell" class="py-2.5 pr-3 font-medium text-[#f1eadb]">{{ s.name }}</td>
                <td role="cell" class="py-2.5 pr-3">
                  <div class="text-[#f9db85]">{{ s.bot_label }}</div>
                  <div class="text-[11px] text-[#b8aa97] max-w-[200px] truncate">{{ s.script_name }}</div>
                </td>
                <td role="cell" class="py-2.5 pr-3 text-[#b8aa97]">
                  <template v-if="s.schedule_type === 'interval'">Tiap {{ s.interval_minutes }}m</template>
                  <template v-else-if="s.schedule_type === 'weekly'">{{ DAYS[s.day_of_week ?? 1]?.label }} {{ s.run_time }} UTC</template>
                  <template v-else>Harian {{ s.run_time }} UTC</template>
                </td>
                <td role="cell" class="py-2.5 pr-3 text-[#f1eadb]"><span class="sm:hidden">Berikutnya · </span>{{ fmtIso(s.next_run_at) }}</td>
                <td role="cell" class="py-2.5 pr-3 text-[11px] text-[#b8aa97]"><span class="sm:hidden">Status · </span>{{ s.last_status || '-' }}</td>
                <td role="cell" class="py-2.5 text-right whitespace-nowrap space-x-1.5">
                  <button
                    type="button"
                    class="rounded border px-2 py-1 text-[11px] font-semibold cursor-pointer"
                    :class="s.enabled ? 'border-emerald-600/70 bg-emerald-950/60 text-emerald-300' : 'border-[#5d4c32] bg-black/40 text-[#b8aa97]'"
                    :disabled="pending.has(s.id)" @click="toggleSchedule(s)"
                  >
                    {{ s.enabled ? 'Aktif' : 'Off' }}
                  </button>
                  <button type="button" class="btn-outline px-2 py-1 text-[11px]" :disabled="pending.has(s.id)" @click="runNow(s)" title="Jalankan sekarang" aria-label="Jalankan sekarang">
                    <Play class="h-3 w-3" />
                  </button>
                  <button type="button" class="rounded border border-red-800/70 bg-red-950/40 px-2 py-1 text-[11px] text-red-300 hover:bg-red-900/60 cursor-pointer" :disabled="pending.has(s.id)" @click="deleteSchedule(s)" title="Hapus" aria-label="Hapus jadwal">
                    <Trash2 class="h-3 w-3" />
                  </button>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <!-- Webhook Alert Section -->
      <section class="panel p-5 space-y-4">
        <h2 class="plaque">
          <Bell class="h-4 w-4 text-[#e6b333]" />
          <span>Webhook Alert (Discord &amp; Telegram)</span>
        </h2>
        <p class="text-xs text-[#b8aa97]">
          Webhook URL dan Bot Token disimpan terenkripsi (AES-256-GCM) di database lokal dan tidak pernah ditampilkan penuh lagi.
        </p>

        <form class="space-y-4" @submit.prevent="saveNotifications()">
          <div class="grid gap-4 md:grid-cols-2">
            <div class="rounded-md border border-[#5d4c32]/70 bg-black/35 p-4 space-y-2">
              <div class="flex items-center justify-between">
                <span class="text-sm font-semibold text-[#f1eadb]">Discord Webhook</span>
                <span v-if="notif.has_discord" class="text-[11px] text-emerald-400 flex items-center gap-1">
                  <CheckCircle2 class="h-3.5 w-3.5" /> Tersimpan
                </span>
              </div>
              <p v-if="notif.discord_preview" class="text-[11px] text-[#b8aa97] font-mono break-all">{{ notif.discord_preview }}</p>
              <input
                v-model="discordUrlInput"
                type="password"
                class="field-input py-1.5 text-xs"
                placeholder="https://discord.com/api/webhooks/..."
                autocomplete="off"
              />
              <button
                v-if="notif.has_discord"
                type="button"
                class="text-[11px] text-red-300 hover:text-red-200 cursor-pointer"
                @click="saveNotifications({ clear_discord: true })"
              >
                Hapus Discord Webhook
              </button>
            </div>

            <div class="rounded-md border border-[#5d4c32]/70 bg-black/35 p-4 space-y-2">
              <div class="flex items-center justify-between">
                <span class="text-sm font-semibold text-[#f1eadb]">Telegram Bot Alert</span>
                <span v-if="notif.has_telegram" class="text-[11px] text-emerald-400 flex items-center gap-1">
                  <CheckCircle2 class="h-3.5 w-3.5" /> Tersimpan
                </span>
              </div>
              <p v-if="notif.telegram_preview" class="text-[11px] text-[#b8aa97] font-mono">{{ notif.telegram_preview }}</p>
              <input
                v-model="telegramTokenInput"
                type="password"
                class="field-input py-1.5 text-xs"
                placeholder="Bot Token (dari @BotFather)"
                autocomplete="off"
              />
              <input
                v-model="telegramChatInput"
                type="text"
                class="field-input py-1.5 text-xs"
                placeholder="Chat ID (angka)"
              />
              <button
                v-if="notif.has_telegram"
                type="button"
                class="text-[11px] text-red-300 hover:text-red-200 cursor-pointer"
                @click="saveNotifications({ clear_telegram: true })"
              >
                Hapus Telegram Alert
              </button>
            </div>
          </div>

          <div class="space-y-2">
            <h3 class="text-xs font-semibold uppercase tracking-wider text-[#f9db85]">Event yang Dikirim</h3>
            <div class="grid gap-2 sm:grid-cols-2 lg:grid-cols-3 text-xs">
              <label
                v-for="ev in EVENT_LABELS"
                :key="ev.key"
                class="flex items-center gap-2 rounded border border-[#5d4c32]/60 bg-black/35 px-3 py-2 cursor-pointer"
              >
                <input v-model="notif.events[ev.key]" type="checkbox" class="accent-[#e6b333]" />
                <span class="text-[#f1eadb]">{{ ev.label }}</span>
              </label>
            </div>
          </div>

          <div class="flex flex-wrap items-center gap-2">
            <button type="submit" class="btn-battle px-5 py-2 text-xs" :disabled="savingNotif">
              {{ savingNotif ? 'Menyimpan...' : 'Simpan Pengaturan' }}
            </button>
            <button type="button" class="btn-outline px-4 py-2 text-xs" :disabled="testingNotif" @click="sendTest">
              <Send class="h-3.5 w-3.5" />
              <span>{{ testingNotif ? 'Mengirim...' : 'Kirim Test Alert' }}</span>
            </button>
          </div>
        </form>

        <div v-if="testResult" class="rounded-md border border-[#5d4c32]/70 bg-black/45 p-3 text-xs space-y-1">
          <div class="flex items-center gap-1.5 font-semibold" :class="testResult.sent ? 'text-emerald-400' : 'text-amber-300'">
            <CheckCircle2 v-if="testResult.sent" class="h-4 w-4" />
            <AlertTriangle v-else class="h-4 w-4" />
            <span>{{ testResult.sent ? 'Berhasil terkirim' : `Belum terkirim (${testResult.skipped || 'gagal'})` }}</span>
          </div>
          <p v-if="testResult.discord?.attempted" class="text-[#b8aa97]">
            Discord: {{ testResult.discord.ok ? 'OK' : testResult.discord.error }}
          </p>
          <p v-if="testResult.telegram?.attempted" class="text-[#b8aa97]">
            Telegram: {{ testResult.telegram.ok ? 'OK' : testResult.telegram.error }}
          </p>
        </div>
      </section>
    </div>
  </AppShell>
</template>

<style scoped>
@media (width < 640px) {
  .schedule-table,
  .schedule-table tbody {
    display: block;
  }
  .schedule-table tbody tr {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    padding-block: .75rem;
  }
  .schedule-table td {
    padding: .2rem 0;
    overflow-wrap: anywhere;
  }
  .schedule-table td:last-child {
    text-align: start;
    padding-top: .5rem;
  }
  .schedule-table button {
    min-height: 2.25rem;
    min-width: 2.25rem;
    display: inline-flex;
    align-items: center;
    justify-content: center;
  }
}
</style>
