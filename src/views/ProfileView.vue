<script setup>
import { ref, onMounted } from 'vue'
import { Save, Plus, Trash2, KeyRound, ShieldCheck } from 'lucide-vue-next'
import AppShell from '@/components/AppShell.vue'
import { apiFetch } from '@/lib/api'
import { currentUser } from '@/router'

const name = ref('')
const email = ref('')
const androidUpdater = ref(false)
const appUpdate = ref(null)
const profileMsg = ref('')
const profileErr = ref('')
const savingProfile = ref(false)

const currentPassword = ref('')
const newPassword = ref('')
const pwMsg = ref('')
const pwErr = ref('')
const savingPw = ref(false)

const characters = ref([])
const newCharUser = ref('')
const newCharPass = ref('')
const newCharNote = ref('')
const charErr = ref('')

onMounted(async () => {
  apiFetch('/api/auth/config').then((config) => {
    androidUpdater.value = config.android_updater === true
    appUpdate.value = config.app_update || null
  }).catch(() => {})
  name.value = currentUser.value?.name || ''
  email.value = currentUser.value?.email || ''
  await loadCharacters()
})

async function loadCharacters() {
  try {
    const res = await apiFetch('/api/characters')
    characters.value = res.characters || []
  } catch (err) {
    charErr.value = err.message
  }
}

async function saveProfile() {
  savingProfile.value = true
  profileMsg.value = ''
  profileErr.value = ''
  try {
    const res = await apiFetch('/api/auth/profile', {
      method: 'PATCH',
      body: JSON.stringify({ name: name.value, email: email.value }),
    })
    currentUser.value = res.user
    profileMsg.value = 'Profil berhasil diperbarui.'
  } catch (err) {
    profileErr.value = err.message
  } finally {
    savingProfile.value = false
  }
}

async function savePassword() {
  savingPw.value = true
  pwMsg.value = ''
  pwErr.value = ''
  try {
    await apiFetch('/api/auth/password', {
      method: 'PATCH',
      body: JSON.stringify({
        current_password: currentPassword.value,
        new_password: newPassword.value,
      }),
    })
    currentPassword.value = ''
    newPassword.value = ''
    pwMsg.value = 'Password panel diperbarui.'
  } catch (err) {
    pwErr.value = err.message
  } finally {
    savingPw.value = false
  }
}

async function addCharacter() {
  charErr.value = ''
  try {
    await apiFetch('/api/characters', {
      method: 'POST',
      body: JSON.stringify({
        username: newCharUser.value,
        password: newCharPass.value,
        note: newCharNote.value,
      }),
    })
    newCharUser.value = ''
    newCharPass.value = ''
    newCharNote.value = ''
    await loadCharacters()
  } catch (err) {
    charErr.value = err.message
  }
}

async function deleteCharacter(ch) {
  if (!window.confirm(`Hapus akun karakter "${ch.username}"?`)) return
  try {
    await apiFetch(`/api/characters/${ch.id}`, { method: 'DELETE' })
    await loadCharacters()
  } catch (err) {
    charErr.value = err.message
  }
}
</script>

<template>
  <AppShell title="Profil" subtitle="Pengaturan akun panel & vault karakter terenkripsi" narrow>
    <div class="space-y-5">
      <section class="panel p-6 space-y-4">
        <h2 class="plaque">Profil</h2>
        <p class="text-xs text-[#b8aa97]">
          Username panel: <strong class="text-[#f9db85]">{{ currentUser?.username }}</strong>
        </p>

        <form class="space-y-3" @submit.prevent="saveProfile">
          <div>
            <label class="mb-1 block text-sm font-medium">Nama</label>
            <input v-model="name" type="text" class="field-input" required />
          </div>
          <div>
            <label class="mb-1 block text-sm font-medium">Email</label>
            <input v-model="email" type="email" class="field-input" required />
          </div>
          <div v-if="androidUpdater" class="flex flex-wrap items-center gap-4 text-xs text-[#f9db85]">
            <a v-if="appUpdate?.available" href="aqw-panel://update-now" class="rounded bg-[#e6b333] px-2.5 py-1 font-bold text-[#1c120c]">
              Update ke v{{ appUpdate.version_name }}
            </a>
            <a href="aqw-panel://updates">Periksa update APK</a>
            <a href="aqw-panel://battery">Bot saat layar mati</a>
          </div>
          <p v-if="profileErr" class="text-xs text-red-300">{{ profileErr }}</p>
          <p v-if="profileMsg" class="text-xs text-emerald-300">{{ profileMsg }}</p>
          <button type="submit" class="btn-battle px-5 py-2 text-xs sm:text-sm" :disabled="savingProfile">
            <Save class="h-4 w-4" />
            <span>Simpan</span>
          </button>
        </form>
      </section>

      <section class="panel p-6 space-y-4">
        <h2 class="plaque">
          <KeyRound class="h-4 w-4 text-[#e6b333]" />
          <span>Ubah Password</span>
        </h2>

        <form class="space-y-3" @submit.prevent="savePassword">
          <div>
            <label class="mb-1 block text-sm font-medium">Password Lama</label>
            <input v-model="currentPassword" type="password" class="field-input" required />
          </div>
          <div>
            <label class="mb-1 block text-sm font-medium">Password Baru</label>
            <input v-model="newPassword" type="password" class="field-input" placeholder="Minimal 6 karakter" required />
          </div>
          <p v-if="pwErr" class="text-xs text-red-300">{{ pwErr }}</p>
          <p v-if="pwMsg" class="text-xs text-emerald-300">{{ pwMsg }}</p>
          <button type="submit" class="btn-outline px-4 py-2 text-xs sm:text-sm" :disabled="savingPw">
            <span>Perbarui Password</span>
          </button>
        </form>
      </section>

      <section class="panel p-6 space-y-4">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <h2 class="plaque">
            <ShieldCheck class="h-4 w-4 text-[#e6b333]" />
            <span>Vault Karakter</span>
          </h2>
          <span class="text-[11px] text-[#b8aa97]">Terenkripsi AES-256-GCM lokal</span>
        </div>

        <div class="space-y-2">
          <div
            v-for="ch in characters"
            :key="ch.id"
            class="flex items-center justify-between gap-2 rounded-md border border-[#5d4c32]/70 bg-black/35 px-3 py-2 text-sm"
          >
            <div class="min-w-0">
              <div class="font-semibold text-[#f9db85] truncate">{{ ch.username }}</div>
              <div class="text-xs text-[#b8aa97] truncate">
                {{ ch.note || 'Tanpa catatan' }} • {{ ch.has_password ? 'Password tersimpan terenkripsi' : 'Tanpa password' }}
              </div>
            </div>
            <button
              type="button"
              class="text-[#b8aa97] hover:text-red-300 p-1 cursor-pointer"
              title="Hapus karakter"
              @click="deleteCharacter(ch)"
            >
              <Trash2 class="h-4 w-4" />
            </button>
          </div>
          <p v-if="characters.length === 0" class="text-xs text-[#b8aa97]">Belum ada karakter tersimpan.</p>
        </div>

        <form class="space-y-3 border-t border-[#5d4c32]/60 pt-4" @submit.prevent="addCharacter">
          <div class="grid gap-3 sm:grid-cols-2">
            <div>
              <label class="mb-1 block text-xs text-[#b8aa97]">Username AQW</label>
              <input v-model="newCharUser" type="text" class="field-input" placeholder="NamaKarakter" required />
            </div>
            <div>
              <label class="mb-1 block text-xs text-[#b8aa97]">Password (opsional, dienkripsi)</label>
              <input v-model="newCharPass" type="password" class="field-input" placeholder="••••••••" />
            </div>
          </div>
          <div>
            <label class="mb-1 block text-xs text-[#b8aa97]">Catatan</label>
            <input v-model="newCharNote" type="text" class="field-input" placeholder="Akun farm harian" />
          </div>
          <p v-if="charErr" class="text-xs text-red-300">{{ charErr }}</p>
          <button type="submit" class="btn-outline px-4 py-2 text-xs sm:text-sm">
            <Plus class="h-4 w-4" />
            <span>Tambah Karakter</span>
          </button>
        </form>
      </section>
    </div>
  </AppShell>
</template>
