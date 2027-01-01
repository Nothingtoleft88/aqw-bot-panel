<script setup>
import { ref, computed, onMounted, onBeforeUnmount } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ChevronDown, LogOut, User, Bot, ScrollText, Clock, X, Download } from 'lucide-vue-next'
import { currentUser } from '@/router'
import { apiFetch } from '@/lib/api'
import { toasts, dismissToast } from '@/lib/toast'

defineProps({
  title: { type: String, required: true },
  subtitle: { type: String, default: '' },
  narrow: { type: Boolean, default: false },
})

const route = useRoute()
const router = useRouter()
const menuOpen = ref(false)
const menuRef = ref(null)
const appUpdate = ref(null)
let updatePollTimer = null

async function pollAppUpdateStatus() {
  try {
    const cfg = await apiFetch('/api/auth/config')
    if (cfg?.android_updater && cfg?.app_update) {
      appUpdate.value = cfg.app_update
    }
  } catch {
    // ignore transient poll errors
  }
}

const initials = computed(() => {
  const raw = currentUser.value?.name || currentUser.value?.username || 'OP'
  return raw
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() || '')
    .join('')
})

const embers = Array.from({ length: 18 }, (_, i) => ({
  left: `${3 + ((i * 5.6) % 94)}%`,
  size: `${2 + (i % 3)}px`,
  duration: `${3.0 + (i % 5) * 0.65}s`,
  delay: `${(i * 0.29) % 4}s`,
}))

function onClickOutside(e) {
  if (menuRef.value && !menuRef.value.contains(e.target)) {
    menuOpen.value = false
  }
}

onMounted(() => {
  document.addEventListener('click', onClickOutside)
  void pollAppUpdateStatus()
  updatePollTimer = setInterval(pollAppUpdateStatus, 6000)
})
onBeforeUnmount(() => {
  document.removeEventListener('click', onClickOutside)
  if (updatePollTimer) clearInterval(updatePollTimer)
})

async function logout() {
  menuOpen.value = false
  try {
    await apiFetch('/api/auth/logout', { method: 'POST' })
  } catch {
    // ignore
  }
  currentUser.value = null
  router.push('/login')
}

function isActive(prefix) {
  return route.path === prefix || route.path.startsWith(`${prefix}/`)
}
</script>

<template>
  <div class="min-h-svh flex flex-col pb-16 sm:pb-0">
    <header class="sticky top-0 z-20 h-[58px] bg-black/95 border-b-2 border-[#e6b333] backdrop-blur">
      <nav class="mx-auto flex h-full w-full max-w-6xl items-center gap-2 px-3">
        <router-link to="/dashboard" class="flex items-center gap-2 mr-3 shrink-0 group">
          <img src="/img/logo.svg" alt="AQW Bot" class="h-9 w-9 transition-transform group-hover:scale-105" />
          <span class="font-display text-base font-bold uppercase tracking-wider text-[#f9db85]">
            AQW Bot
          </span>
          <span
            v-if="appUpdate?.current_version_name"
            class="inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-semibold tabular"
            :class="appUpdate.available ? 'border-amber-500/80 bg-amber-950/70 text-amber-300' : 'border-[#5d4c32]/80 bg-[#130f0c] text-[#b8aa97]'"
            :title="appUpdate.available ? `Update v${appUpdate.version_name} tersedia` : `Versi terpasang v${appUpdate.current_version_name}`"
          >
            <span v-if="appUpdate.available" class="h-1.5 w-1.5 rounded-full bg-amber-400 animate-pulse" />
            v{{ appUpdate.current_version_name }}
          </span>
        </router-link>

        <router-link
          to="/dashboard"
          class="hidden sm:inline-flex items-center gap-1.5 rounded px-3 py-1.5 font-display text-sm font-bold uppercase tracking-wider transition-colors"
          :class="isActive('/dashboard') || isActive('/bots') ? 'bg-[#3c3120] text-[#f9db85]' : 'text-[#b8aa97] hover:text-[#f1eadb] hover:bg-[#1f1914]'"
        >
          <Bot class="h-4 w-4" />
          <span>Bot</span>
        </router-link>

        <router-link
          to="/scripts"
          class="hidden sm:inline-flex items-center gap-1.5 rounded px-3 py-1.5 font-display text-sm font-bold uppercase tracking-wider transition-colors"
          :class="isActive('/scripts') ? 'bg-[#3c3120] text-[#f9db85]' : 'text-[#b8aa97] hover:text-[#f1eadb] hover:bg-[#1f1914]'"
        >
          <ScrollText class="h-4 w-4" />
          <span>Script</span>
        </router-link>

        <router-link
          to="/automation"
          class="hidden sm:inline-flex items-center gap-1.5 rounded px-3 py-1.5 font-display text-sm font-bold uppercase tracking-wider transition-colors"
          :class="isActive('/automation') ? 'bg-[#3c3120] text-[#f9db85]' : 'text-[#b8aa97] hover:text-[#f1eadb] hover:bg-[#1f1914]'"
        >
          <Clock class="h-4 w-4" />
          <span>Otomasi</span>
        </router-link>

        <div ref="menuRef" class="relative ml-auto">
          <button
            type="button"
            class="inline-flex items-center gap-2 rounded border border-[#5d4c32] bg-[#130f0c] px-2.5 sm:px-3 py-1.5 text-sm text-[#f1eadb] hover:bg-[#3c3120] hover:text-[#f9db85] transition-colors cursor-pointer"
            @click="menuOpen = !menuOpen"
            aria-label="Menu akun"
          >
            <User class="h-4 w-4 sm:hidden" />
            <span class="hidden sm:inline max-w-[140px] truncate">{{ currentUser?.name || currentUser?.username || 'Akun' }}</span>
            <ChevronDown class="hidden sm:inline h-4 w-4" />
          </button>

          <div
            v-if="menuOpen"
            class="panel absolute right-0 mt-2 w-56 overflow-hidden p-1.5 z-30"
          >
            <div class="flex items-center gap-2.5 px-2.5 py-2 border-b border-[#5d4c32]/60 mb-1">
              <div class="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#3c3120] border border-[#e6b333]/60 font-display text-xs font-bold text-[#f9db85]">
                {{ initials }}
              </div>
              <div class="min-w-0">
                <div class="truncate text-sm font-semibold text-[#f1eadb]">{{ currentUser?.name || 'Operator' }}</div>
                <div class="truncate text-xs text-[#b8aa97]">{{ currentUser?.username || '' }}</div>
              </div>
            </div>
            <router-link
              to="/settings/profile"
              class="flex w-full items-center justify-between gap-2 rounded px-3 py-2 text-sm text-[#f1eadb] hover:bg-[#3c3120] hover:text-[#f9db85]"
              @click="menuOpen = false"
            >
              <span class="inline-flex items-center gap-2">
                <User class="h-4 w-4" />
                <span>Pengaturan &amp; Akun</span>
              </span>
              <span v-if="appUpdate?.available" class="rounded bg-[#e6b333] px-1.5 py-0.5 text-[9px] font-bold text-[#1c120c]">
                Update
              </span>
              <span v-else-if="appUpdate?.current_version_name" class="text-[10px] text-[#b8aa97] tabular">
                v{{ appUpdate.current_version_name }}
              </span>
            </router-link>
            <button
              type="button"
              class="flex w-full items-center gap-2 rounded px-3 py-2 text-sm text-red-300 hover:bg-red-950/60 hover:text-red-200 cursor-pointer"
              @click="logout"
            >
              <LogOut class="h-4 w-4" />
              <span>Keluar</span>
            </button>
          </div>
        </div>
      </nav>
    </header>

    <!-- In-app APK update notification banner (Android) -->
    <div
      v-if="appUpdate?.available || appUpdate?.downloading"
      class="border-b border-[#e6b333]/60 bg-gradient-to-r from-[#241b12] via-[#2c2115] to-[#241b12] px-3 py-2 text-xs"
    >
      <div class="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-2">
        <div class="flex items-center gap-2 min-w-0">
          <span class="relative flex h-2.5 w-2.5 shrink-0">
            <span class="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#e6b333] opacity-75" />
            <span class="relative inline-flex rounded-full h-2.5 w-2.5 bg-[#e6b333]" />
          </span>
          <span v-if="appUpdate.downloading" class="font-medium text-[#f9db85] truncate">
            Mengunduh APK v{{ appUpdate.version_name }} ({{ appUpdate.progress || 0 }}%)...
          </span>
          <span v-else class="font-medium text-[#f9db85] truncate">
            Update APK <strong>v{{ appUpdate.version_name }}</strong> tersedia
          </span>
        </div>
        <a
          href="aqw-panel://update-now"
          class="inline-flex items-center gap-1.5 rounded bg-[#e6b333] px-3 py-1 text-[11px] font-bold text-[#1c120c] hover:bg-[#f9db85] transition-colors shrink-0"
        >
          <Download class="h-3.5 w-3.5" />
          <span>{{ appUpdate.downloading ? 'Lihat Progress' : 'Update Sekarang' }}</span>
        </a>
      </div>
      <div v-if="appUpdate.downloading" class="mx-auto mt-1.5 h-1.5 w-full max-w-6xl overflow-hidden rounded-full bg-[#3a2d20]">
        <div
          class="h-full rounded-full bg-[#e6b333] transition-all duration-300"
          :class="(appUpdate.progress || 0) <= 0 ? 'w-1/3 animate-pulse' : ''"
          :style="(appUpdate.progress || 0) > 0 ? { width: `${Math.min(100, appUpdate.progress)}%` } : {}"
        />
      </div>
    </div>

    <section class="relative h-24 sm:h-36 w-full overflow-hidden border-b border-[#82622b]/70 select-none">
      <img
        src="/img/scene.svg"
        alt=""
        class="absolute inset-0 h-full w-full object-cover object-center"
      />
      <div class="absolute inset-0 bg-gradient-to-t from-[#130f0c] via-black/15 to-transparent" />
      <span
        v-for="(ember, idx) in embers"
        :key="idx"
        class="ember motion-reduce:hidden"
        :style="{
          left: ember.left,
          width: ember.size,
          height: ember.size,
          animationDuration: ember.duration,
          animationDelay: ember.delay,
        }"
      />

      <div class="relative mx-auto flex h-full w-full max-w-6xl items-center justify-between px-4">
        <img
          src="/img/knight.svg"
          alt=""
          class="hidden sm:block h-28 w-28 object-contain drop-shadow-[0_6px_12px_rgba(0,0,0,0.7)] hero-float"
        />

        <div class="mx-auto text-center rounded-md bg-black/70 border border-[#82622b]/60 px-6 py-2.5 backdrop-blur-[2px]">
          <h1 class="title-gold text-2xl sm:text-4xl leading-tight">{{ title }}</h1>
          <p v-if="subtitle" class="mt-0.5 text-xs text-[#b8aa97]">{{ subtitle }}</p>
        </div>

        <img
          src="/img/dragon.svg"
          alt=""
          class="hidden sm:block h-28 w-32 object-contain drop-shadow-[0_6px_12px_rgba(0,0,0,0.7)] hero-float-late"
        />
      </div>
    </section>

    <main
      class="mx-auto w-full flex-1 px-4 py-6"
      :class="narrow ? 'max-w-2xl' : 'max-w-6xl'"
    >
      <slot />
    </main>

    <footer class="mt-auto border-t-2 border-[#82622b] bg-black/90 px-4 py-4 text-center text-xs text-[#b8aa97]">
      AQW Bot Panel
      <span v-if="appUpdate?.current_version_name" class="text-[#f9db85] font-semibold tabular">v{{ appUpdate.current_version_name }}</span>
      <span v-if="appUpdate?.current_version_name && appUpdate.last_status === 'up_to_date'" class="text-emerald-400"> (terbaru)</span>
      <span v-else-if="appUpdate?.available" class="text-amber-300"> (update v{{ appUpdate.version_name }} tersedia)</span>
      — versi self-hosted pribadi. Tidak berafiliasi dengan Artix Entertainment.
    </footer>

    <!-- Mobile bottom nav -->
    <nav
      aria-label="Menu utama"
      class="fixed bottom-0 inset-x-0 z-20 flex sm:hidden h-16 items-center justify-around bg-black/95 border-t-2 border-[#e6b333] backdrop-blur-md shadow-[0_-6px_20px_rgba(0,0,0,0.6)]"
    >
      <router-link
        to="/dashboard"
        class="flex flex-col items-center gap-1 px-5 py-1 text-[11px] font-display uppercase tracking-wider"
        :class="isActive('/dashboard') || isActive('/bots') ? 'text-[#f9db85]' : 'text-[#b8aa97]'"
      >
        <Bot class="h-5 w-5" />
        <span>Bot</span>
      </router-link>
      <router-link
        to="/scripts"
        class="flex flex-col items-center gap-1 px-5 py-1 text-[11px] font-display uppercase tracking-wider"
        :class="isActive('/scripts') ? 'text-[#f9db85]' : 'text-[#b8aa97]'"
      >
        <ScrollText class="h-5 w-5" />
        <span>Script</span>
      </router-link>
      <router-link
        to="/automation"
        class="flex flex-col items-center gap-1 px-5 py-1 text-[11px] font-display uppercase tracking-wider"
        :class="isActive('/automation') ? 'text-[#f9db85]' : 'text-[#b8aa97]'"
      >
        <Clock class="h-5 w-5" />
        <span>Otomasi</span>
      </router-link>
    </nav>

    <!-- Toast notifications -->
    <Teleport to="body">
      <div
        aria-live="polite"
        class="fixed bottom-20 sm:bottom-5 right-4 z-50 flex flex-col gap-2 max-w-xs w-full pointer-events-none"
      >
        <div
          v-for="t in toasts"
          :key="t.id"
          class="pointer-events-auto flex items-start justify-between gap-2 rounded-md border px-3.5 py-2.5 text-xs shadow-xl"
          :class="
            t.type === 'error'
              ? 'border-red-600/80 bg-[#2a0f0e] text-red-100'
              : t.type === 'warning'
                ? 'border-amber-500/80 bg-[#2a1d0b] text-amber-100'
                : 'border-[#e6b333]/80 bg-[#1f1914] text-[#fef3c7]'
          "
        >
          <span class="leading-snug">{{ t.message }}</span>
          <button
            type="button"
            class="shrink-0 text-[#b8aa97] hover:text-white cursor-pointer"
            aria-label="Tutup"
            @click="dismissToast(t.id)"
          >
            <X class="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </Teleport>
  </div>
</template>

<style scoped>
@keyframes hero-bob {
  0%, 100% { transform: translateY(0); }
  50% { transform: translateY(-6px); }
}
.hero-float {
  animation: hero-bob 4.2s ease-in-out infinite;
}
.hero-float-late {
  animation: hero-bob 4.8s ease-in-out infinite;
  animation-delay: 1.1s;
}
@media (prefers-reduced-motion: reduce) {
  .hero-float, .hero-float-late { animation: none; }
}
</style>
