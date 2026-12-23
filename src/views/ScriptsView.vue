<script setup>
import { ref, onMounted } from 'vue'
import { Plus, Upload, Trash2, Save, FileCode, X } from 'lucide-vue-next'
import AppShell from '@/components/AppShell.vue'
import { apiFetch } from '@/lib/api'

const scripts = ref([])
const loading = ref(true)
const error = ref('')
const message = ref('')

const editing = ref(null)
const formName = ref('')
const formDesc = ref('')
const formContent = ref('')
const saving = ref(false)
const fileInput = ref(null)

async function loadScripts() {
  loading.value = true
  try {
    const res = await apiFetch('/api/scripts')
    scripts.value = res.scripts || []
  } catch (err) {
    error.value = err.message
  } finally {
    loading.value = false
  }
}

onMounted(loadScripts)

function startNew() {
  editing.value = { id: null }
  formName.value = ''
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
    } else {
      const res = await apiFetch('/api/scripts', {
        method: 'POST',
        body: JSON.stringify(payload),
      })
      editing.value = res.script
      message.value = `Script "${res.script.name}" dibuat (${res.script.command_count} step).`
    }
    await loadScripts()
  } catch (err) {
    error.value = err.message
  } finally {
    saving.value = false
  }
}

async function deleteScript(script) {
  if (!window.confirm(`Hapus script "${script.name}"?`)) return
  try {
    await apiFetch(`/api/scripts/${script.id}`, { method: 'DELETE' })
    if (editing.value?.id === script.id) editing.value = null
    await loadScripts()
  } catch (err) {
    error.value = err.message
  }
}
</script>

<template>
  <AppShell title="Script .gbot" subtitle="Kelola script Grimoire JSON, simple JSON, atau DSL baris">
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

      <p v-if="error" class="rounded border border-red-700/70 bg-red-950/60 px-3 py-2 text-xs text-red-200">
        {{ error }}
      </p>
      <p v-if="message" class="rounded border border-emerald-700/70 bg-emerald-950/60 px-3 py-2 text-xs text-emerald-200">
        {{ message }}
      </p>

      <div class="grid gap-4 lg:grid-cols-12">
        <div class="lg:col-span-5 space-y-2">
          <div v-if="loading" class="panel p-6 text-center text-sm text-[#b8aa97]">Memuat script...</div>
          <div
            v-for="sc in scripts"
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
                <div class="mt-1.5 flex items-center gap-2 text-[10px] text-[#b8aa97]">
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
        </div>

        <div class="lg:col-span-7">
          <div v-if="!editing" class="panel p-10 text-center text-sm text-[#b8aa97]">
            Pilih script di kiri untuk edit, atau klik <strong class="text-[#f9db85]">Import .gbot</strong> / <strong class="text-[#f9db85]">Script Baru</strong>.
          </div>

          <form v-else class="panel p-5 space-y-4" @submit.prevent="saveScript">
            <div class="flex items-center justify-between gap-2">
              <h2 class="plaque">{{ editing.id ? 'Edit Script' : 'Script Baru' }}</h2>
              <button type="button" class="text-[#b8aa97] hover:text-[#f1eadb] cursor-pointer" @click="editing = null">
                <X class="h-5 w-5" />
              </button>
            </div>

            <div>
              <label class="mb-1 block text-xs text-[#b8aa97]">Nama Script</label>
              <input v-model="formName" type="text" class="field-input" placeholder="Legion Token Farm" required />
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
