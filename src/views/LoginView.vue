<script setup>
import { ref, onMounted } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { Shield, Terminal, ScrollText, Lock } from 'lucide-vue-next'
import { apiFetch } from '@/lib/api'
import { currentUser } from '@/router'

const route = useRoute()
const router = useRouter()

const mode = ref('login')
const allowRegister = ref(false)
const demoHint = ref(null)
const androidUpdater = ref(false)

const identity = ref('')
const password = ref('')
const regUsername = ref('')
const regEmail = ref('')
const regName = ref('')
const regPassword = ref('')
const loading = ref(false)
const error = ref('')

onMounted(async () => {
  try {
    const cfg = await apiFetch('/api/auth/config')
    allowRegister.value = Boolean(cfg.allow_register)
    androidUpdater.value = cfg.android_updater === true
    demoHint.value = cfg.demo_hint
    if (cfg.demo_hint) {
      identity.value = cfg.demo_hint.username
      password.value = cfg.demo_hint.password
    }
  } catch {
    // ignore
  }
})

async function submitLogin() {
  error.value = ''
  loading.value = true
  try {
    const res = await apiFetch('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ identity: identity.value, password: password.value }),
    })
    currentUser.value = res.user
    const next = typeof route.query.next === 'string' ? route.query.next : '/dashboard'
    router.push(next.startsWith('/') ? next : '/dashboard')
  } catch (err) {
    error.value = err.message
  } finally {
    loading.value = false
  }
}

async function submitRegister() {
  error.value = ''
  loading.value = true
  try {
    const res = await apiFetch('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        username: regUsername.value,
        email: regEmail.value,
        name: regName.value || regUsername.value,
        password: regPassword.value,
      }),
    })
    currentUser.value = res.user
    router.push('/dashboard')
  } catch (err) {
    error.value = err.message
  } finally {
    loading.value = false
  }
}
</script>

<template>
  <div class="min-h-svh flex flex-col">
    <header class="h-[58px] bg-black/95 border-b-2 border-[#e6b333]">
      <div class="mx-auto flex h-full max-w-6xl items-center gap-2 px-4">
        <img src="/img/logo.svg" alt="AQW Bot" class="h-9 w-9" />
        <span class="font-display text-base font-bold uppercase tracking-wider text-[#f9db85]">
          AQW Bot
        </span>
        <span class="ml-auto text-xs text-[#b8aa97] uppercase tracking-wider font-display">
          Self-Hosted Panel
        </span>
      </div>
    </header>

    <section class="relative h-36 sm:h-48 w-full overflow-hidden border-b border-[#82622b]/70">
      <img src="/img/scene.svg" alt="" class="absolute inset-0 h-full w-full object-cover" />
      <div class="absolute inset-0 bg-gradient-to-t from-[#130f0c] via-black/25 to-transparent" />
      <div class="relative mx-auto flex h-full max-w-6xl items-center justify-between px-4">
        <img src="/img/knight.svg" alt="" class="hidden sm:block h-32 w-32 object-contain" />
        <div class="mx-auto text-center rounded-md bg-black/70 border border-[#82622b]/70 px-6 py-3">
          <h1 class="title-gold text-3xl sm:text-4xl">AQW Bot Panel</h1>
          <p class="mt-1 text-xs sm:text-sm text-[#b8aa97]">
            Kontrol bot, script <code class="text-[#f9db85]">.gbot</code>, dan log langsung dari browser.
          </p>
        </div>
        <img src="/img/dragon.svg" alt="" class="hidden sm:block h-32 w-36 object-contain" />
      </div>
    </section>

    <main class="mx-auto flex w-full max-w-4xl flex-1 flex-col gap-6 px-4 py-8">
      <div class="mx-auto w-full max-w-md panel p-6">
        <div class="mb-5 text-center">
          <div class="plaque mb-3">
            <Lock class="h-4 w-4 text-[#e6b333]" />
            <span>{{ mode === 'login' ? 'Masuk Panel' : 'Buat Akun Lokal' }}</span>
          </div>
          <p class="text-xs text-[#b8aa97]">
            Login lokal tanpa WhatsApp &amp; tanpa biaya langganan.
          </p>
        </div>

        <div
          v-if="allowRegister"
          class="mb-4 grid grid-cols-2 gap-1 rounded-md border border-[#5d4c32] bg-[#130f0c] p-1"
        >
          <button
            type="button"
            class="rounded px-3 py-1.5 text-xs font-semibold uppercase tracking-wider cursor-pointer"
            :class="mode === 'login' ? 'bg-[#e6b333] text-[#1c120c]' : 'text-[#b8aa97] hover:text-[#f1eadb]'"
            @click="mode = 'login'; error = ''"
          >
            Masuk
          </button>
          <button
            type="button"
            class="rounded px-3 py-1.5 text-xs font-semibold uppercase tracking-wider cursor-pointer"
            :class="mode === 'register' ? 'bg-[#e6b333] text-[#1c120c]' : 'text-[#b8aa97] hover:text-[#f1eadb]'"
            @click="mode = 'register'; error = ''"
          >
            Daftar
          </button>
        </div>

        <form v-if="mode === 'login'" class="space-y-4" @submit.prevent="submitLogin">
          <div>
            <label for="identity" class="mb-1.5 block text-sm font-medium text-[#f1eadb]">
              Username atau Email
            </label>
            <input
              id="identity"
              v-model="identity"
              type="text"
              class="field-input"
              placeholder="operator"
              autocomplete="username"
              required
            />
          </div>

          <div>
            <label for="password" class="mb-1.5 block text-sm font-medium text-[#f1eadb]">
              Password
            </label>
            <input
              id="password"
              v-model="password"
              type="password"
              class="field-input"
              placeholder="••••••••"
              autocomplete="current-password"
              required
            />
          </div>

          <p v-if="error" class="rounded border border-red-700/70 bg-red-950/60 px-3 py-2 text-xs text-red-200">
            {{ error }}
          </p>

          <button type="submit" class="btn-battle w-full py-2.5 text-sm" :disabled="loading">
            {{ loading ? 'Memeriksa...' : 'Lanjut' }}
          </button>

          <a v-if="androidUpdater" href="aqw-panel://updates" class="block text-center text-xs text-[#f9db85]">
            Pengaturan update APK
          </a>
          <p v-if="demoHint" class="text-center text-xs text-[#b8aa97]">
            Default lokal: <code class="text-[#f9db85]">{{ demoHint.username }}</code> /
            <code class="text-[#f9db85]">{{ demoHint.password }}</code> (ubah di Profil).
          </p>
        </form>

        <form v-else class="space-y-3" @submit.prevent="submitRegister">
          <div>
            <label class="mb-1 block text-sm font-medium">Username</label>
            <input v-model="regUsername" type="text" class="field-input" placeholder="operator2" required />
          </div>
          <div>
            <label class="mb-1 block text-sm font-medium">Email</label>
            <input v-model="regEmail" type="email" class="field-input" placeholder="op@local.dev" required />
          </div>
          <div>
            <label class="mb-1 block text-sm font-medium">Nama Tampilan</label>
            <input v-model="regName" type="text" class="field-input" placeholder="Operator" />
          </div>
          <div>
            <label class="mb-1 block text-sm font-medium">Password</label>
            <input v-model="regPassword" type="password" class="field-input" placeholder="Minimal 6 karakter" required />
          </div>

          <p v-if="error" class="rounded border border-red-700/70 bg-red-950/60 px-3 py-2 text-xs text-red-200">
            {{ error }}
          </p>

          <button type="submit" class="btn-battle w-full py-2.5 text-sm" :disabled="loading">
            {{ loading ? 'Membuat...' : 'Daftar & Masuk' }}
          </button>
        </form>
      </div>

      <section class="space-y-4">
        <div class="text-center">
          <h2 class="plaque">Kemampuan</h2>
        </div>
        <div class="grid gap-3 md:grid-cols-3">
          <div class="panel p-4">
            <Shield class="h-5 w-5 text-[#e6b333] mb-2" />
            <h3 class="font-display text-base font-bold text-[#f9db85]">Farming Otomatis</h3>
            <p class="mt-1 text-xs text-[#b8aa97] leading-relaxed">
              Kelola banyak slot bot tanpa batas durasi, auto-reconnect, dan loop script dari satu dashboard.
            </p>
          </div>
          <div class="panel p-4">
            <ScrollText class="h-5 w-5 text-[#e6b333] mb-2" />
            <h3 class="font-display text-base font-bold text-[#f9db85]">Script Sendiri</h3>
            <p class="mt-1 text-xs text-[#b8aa97] leading-relaxed">
              Import file <code class="text-[#f1eadb]">.gbot</code> Grimoire, JSON sederhana, atau tulis DSL baris langsung di panel.
            </p>
          </div>
          <div class="panel p-4">
            <Terminal class="h-5 w-5 text-[#e6b333] mb-2" />
            <h3 class="font-display text-base font-bold text-[#f9db85]">Pantau Langsung</h3>
            <p class="mt-1 text-xs text-[#b8aa97] leading-relaxed">
              Monitor live log konsol, progres step, Gold/Exp/Kill/Quest, 41 faction reputation, dan 15 kategori inventory.
            </p>
          </div>
        </div>
      </section>
    </main>

    <footer class="mt-auto border-t-2 border-[#82622b] bg-black/90 px-4 py-4 text-center text-xs text-[#b8aa97]">
      AQW Bot Panel — project pribadi self-hosted. Tidak berafiliasi dengan Artix Entertainment.
    </footer>
  </div>
</template>
