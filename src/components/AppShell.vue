<script setup>
import { ref, onMounted, onBeforeUnmount } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ChevronDown, LogOut, User, Bot, ScrollText } from 'lucide-vue-next'
import { currentUser } from '@/router'
import { apiFetch } from '@/lib/api'

defineProps({
  title: { type: String, required: true },
  subtitle: { type: String, default: '' },
  narrow: { type: Boolean, default: false },
})

const route = useRoute()
const router = useRouter()
const menuOpen = ref(false)
const menuRef = ref(null)

const embers = Array.from({ length: 14 }, (_, i) => ({
  left: `${4 + ((i * 7.3) % 92)}%`,
  size: `${2 + (i % 3)}px`,
  duration: `${3.2 + (i % 5) * 0.7}s`,
  delay: `${(i * 0.37) % 4}s`,
}))

function onClickOutside(e) {
  if (menuRef.value && !menuRef.value.contains(e.target)) {
    menuOpen.value = false
  }
}

onMounted(() => document.addEventListener('click', onClickOutside))
onBeforeUnmount(() => document.removeEventListener('click', onClickOutside))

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
  <div class="min-h-svh flex flex-col">
    <header class="sticky top-0 z-20 h-[58px] bg-black/95 border-b-2 border-[#e6b333] backdrop-blur">
      <nav class="mx-auto flex h-full w-full max-w-6xl items-center gap-2 px-3">
        <router-link to="/dashboard" class="flex items-center gap-2 mr-3 shrink-0 group">
          <img src="/img/logo.svg" alt="AQW Bot" class="h-9 w-9 transition-transform group-hover:scale-105" />
          <span class="font-display text-base font-bold uppercase tracking-wider text-[#f9db85]">
            AQW Bot
          </span>
        </router-link>

        <router-link
          to="/dashboard"
          class="inline-flex items-center gap-1.5 rounded px-3 py-1.5 font-display text-sm font-bold uppercase tracking-wider transition-colors"
          :class="isActive('/dashboard') || isActive('/bots') ? 'bg-[#3c3120] text-[#f9db85]' : 'text-[#b8aa97] hover:text-[#f1eadb] hover:bg-[#1f1914]'"
        >
          <Bot class="h-4 w-4" />
          <span>Bot</span>
        </router-link>

        <router-link
          to="/scripts"
          class="inline-flex items-center gap-1.5 rounded px-3 py-1.5 font-display text-sm font-bold uppercase tracking-wider transition-colors"
          :class="isActive('/scripts') ? 'bg-[#3c3120] text-[#f9db85]' : 'text-[#b8aa97] hover:text-[#f1eadb] hover:bg-[#1f1914]'"
        >
          <ScrollText class="h-4 w-4" />
          <span>Script</span>
        </router-link>

        <div ref="menuRef" class="relative ml-auto">
          <button
            type="button"
            class="inline-flex items-center gap-2 rounded border border-[#5d4c32] bg-[#130f0c] px-3 py-1.5 text-sm text-[#f1eadb] hover:bg-[#3c3120] hover:text-[#f9db85] transition-colors cursor-pointer"
            @click="menuOpen = !menuOpen"
            aria-label="Menu akun"
          >
            <span class="max-w-[140px] truncate">{{ currentUser?.name || currentUser?.username || 'Akun' }}</span>
            <ChevronDown class="h-4 w-4" />
          </button>

          <div
            v-if="menuOpen"
            class="panel absolute right-0 mt-2 w-48 overflow-hidden p-1 z-30"
          >
            <router-link
              to="/settings/profile"
              class="flex w-full items-center gap-2 rounded px-3 py-2 text-sm text-[#f1eadb] hover:bg-[#3c3120] hover:text-[#f9db85]"
              @click="menuOpen = false"
            >
              <User class="h-4 w-4" />
              <span>Profil &amp; Akun</span>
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
        class="ember"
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
          class="hidden sm:block h-28 w-28 object-contain drop-shadow-[0_6px_12px_rgba(0,0,0,0.7)]"
        />

        <div class="mx-auto text-center rounded-md bg-black/70 border border-[#82622b]/60 px-6 py-2.5 backdrop-blur-[2px]">
          <h1 class="title-gold text-2xl sm:text-4xl leading-tight">{{ title }}</h1>
          <p v-if="subtitle" class="mt-0.5 text-xs text-[#b8aa97]">{{ subtitle }}</p>
        </div>

        <img
          src="/img/dragon.svg"
          alt=""
          class="hidden sm:block h-28 w-32 object-contain drop-shadow-[0_6px_12px_rgba(0,0,0,0.7)]"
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
      AQW Bot Panel — versi self-hosted pribadi. Tidak berafiliasi dengan Artix Entertainment.
    </footer>
  </div>
</template>
