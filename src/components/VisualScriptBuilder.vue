<script setup>
import { ref, watch } from 'vue'
import { ArrowUp, ArrowDown, Copy, Trash2, Plus } from 'lucide-vue-next'

const props = defineProps({
  modelValue: { type: String, default: '[]' },
})
const emit = defineEmits(['update:modelValue'])

const COMMAND_TYPES = [
  { type: 'join', label: 'Join Map' },
  { type: 'move', label: 'Move Cell' },
  { type: 'kill', label: 'Kill Monster' },
  { type: 'kill_for', label: 'Kill For Item' },
  { type: 'quest_accept', label: 'Accept Quest' },
  { type: 'quest_complete', label: 'Complete Quest' },
  { type: 'get_drop', label: 'Pickup Drop' },
  { type: 'get_map_item', label: 'Map Item' },
  { type: 'buy_item', label: 'Buy / Craft' },
  { type: 'use_boost', label: 'Use Boost' },
  { type: 'use_potion', label: 'Use Potion' },
  { type: 'sell_item', label: 'Sell Item' },
  { type: 'if_item', label: 'If Item Qty' },
  { type: 'if_quest', label: 'If Quest Done' },
  { type: 'if_rep', label: 'If Rep Rank' },
  { type: 'if_level', label: 'If Level' },
  { type: 'label', label: 'Label' },
  { type: 'goto', label: 'Goto Label' },
  { type: 'bank_load', label: 'Load Bank' },
  { type: 'bank_in', label: 'To Bank' },
  { type: 'bank_out', label: 'From Bank' },
  { type: 'delay', label: 'Delay (ms)' },
]

const steps = ref([])
const parseWarning = ref('')
let internalChange = false

function makeDefaultStep(type) {
  switch (type) {
    case 'join': return { type: 'join', map: 'battleon-99999', cell: 'Enter', pad: 'Spawn' }
    case 'move': return { type: 'move', cell: 'Enter', pad: 'Spawn' }
    case 'kill': return { type: 'kill', target: '*' }
    case 'kill_for': return { type: 'kill_for', target: '*', item: 'Bone Dust', qty: 10, scope: 'available' }
    case 'quest_accept': return { type: 'quest_accept', quest_id: 2857 }
    case 'quest_complete': return { type: 'quest_complete', quest_id: 2857 }
    case 'get_drop': return { type: 'get_drop', item: 'Legion Token' }
    case 'get_map_item': return { type: 'get_map_item', map_item_id: 1 }
    case 'buy_item': return { type: 'buy_item', shop_id: 1, item: 'Item Name', qty: 1 }
    case 'use_boost': return { type: 'use_boost', boost_type: 'xp', item: '' }
    case 'use_potion': return { type: 'use_potion', item: '' }
    case 'sell_item': return { type: 'sell_item', item: 'Old Item', qty: 1, allow_ac: false }
    case 'if_item': return { type: 'if_item', item: 'Bone Dust', op: '>=', qty: 10, scope: 'total', goto: 'next' }
    case 'if_quest': return { type: 'if_quest', quest_id: 2857, match: 'completed', goto: 'next' }
    case 'if_rep': return { type: 'if_rep', faction: 'Good', op: '>=', rank: 10, goto: 'done' }
    case 'if_level': return { type: 'if_level', op: '>=', level: 80, goto: 'next' }
    case 'label': return { type: 'label', name: 'loop' }
    case 'goto': return { type: 'goto', target: 'loop' }
    case 'bank_in': return { type: 'bank_in', item: 'Item Name' }
    case 'bank_out': return { type: 'bank_out', item: 'Item Name' }
    case 'bank_load': return { type: 'bank_load' }
    case 'delay': return { type: 'delay', ms: 600 }
    default: return { type }
  }
}

function parseDslToArray(raw) {
  const txt = String(raw || '').trim()
  if (!txt) return []
  if (txt.startsWith('[')) {
    const parsed = JSON.parse(txt)
    if (Array.isArray(parsed)) return parsed
  }
  if (txt.startsWith('{')) {
    const parsed = JSON.parse(txt)
    const list = parsed?.Commands?.$values || parsed?.commands
    if (Array.isArray(list)) {
      parseWarning.value = 'Format .gbot asli dimuat sebagai read-only di mode kode, atau simpan ulang ke JSON.'
      return []
    }
  }
  const out = []
  for (const line of txt.split(/\r?\n/)) {
    const clean = line.trim()
    if (!clean || clean.startsWith('#') || clean.startsWith('//')) continue
    const [head, ...rest] = clean.split(/\s+/)
    const arg = rest.join(' ')
    const k = head.toLowerCase()
    if (k === 'join') out.push({ type: 'join', map: arg || 'battleon-99999', cell: 'Enter', pad: 'Spawn' })
    else if (k === 'kill') out.push({ type: 'kill', target: arg || '*' })
    else if (k === 'quest' || k === 'accept') out.push({ type: 'quest_accept', quest_id: Number(arg) || 0 })
    else if (k === 'complete') out.push({ type: 'quest_complete', quest_id: Number(arg) || 0 })
    else if (k === 'drop') out.push({ type: 'get_drop', item: arg })
    else if (k === 'delay') out.push({ type: 'delay', ms: Number(arg) || 600 })
    else if (k === 'move') out.push({ type: 'move', cell: arg || 'Enter', pad: 'Spawn' })
  }
  return out
}

function loadFromRaw() {
  parseWarning.value = ''
  try {
    steps.value = parseDslToArray(props.modelValue)
  } catch (err) {
    parseWarning.value = err.message
  }
}

watch(
  () => props.modelValue,
  () => {
    if (internalChange) {
      internalChange = false
      return
    }
    loadFromRaw()
  },
  { immediate: true },
)

function syncOut() {
  internalChange = true
  emit('update:modelValue', JSON.stringify(steps.value, null, 2))
}

function addStep(type) {
  steps.value.push(makeDefaultStep(type))
  syncOut()
}

function moveStep(idx, delta) {
  const next = idx + delta
  if (next < 0 || next >= steps.value.length) return
  const [item] = steps.value.splice(idx, 1)
  steps.value.splice(next, 0, item)
  syncOut()
}

function duplicateStep(idx) {
  steps.value.splice(idx + 1, 0, JSON.parse(JSON.stringify(steps.value[idx])))
  syncOut()
}

function removeStep(idx) {
  steps.value.splice(idx, 1)
  syncOut()
}
</script>

<template>
  <div class="space-y-3">
    <div class="flex flex-wrap gap-1.5 rounded border border-[#5d4c32]/70 bg-black/40 p-2">
      <button
        v-for="cmd in COMMAND_TYPES"
        :key="cmd.type"
        type="button"
        class="inline-flex items-center gap-1 rounded border border-[#5d4c32]/70 bg-[#1a1410] px-2 py-1 text-[11px] text-[#f9db85] hover:border-[#e6b333] hover:bg-[#2b2016] cursor-pointer"
        @click="addStep(cmd.type)"
      >
        <Plus class="h-3 w-3" />
        <span>{{ cmd.label }}</span>
      </button>
    </div>

    <p v-if="parseWarning" class="rounded border border-amber-700/70 bg-amber-950/50 px-3 py-1.5 text-xs text-amber-200">
      {{ parseWarning }}
    </p>

    <div v-if="steps.length === 0" class="rounded border border-[#5d4c32]/50 bg-black/30 p-4 text-center text-xs text-[#b8aa97]">
      Belum ada step. Klik tombol command di atas untuk menyusun script secara visual.
    </div>

    <div v-else class="space-y-2 max-h-96 overflow-auto pr-1">
      <div
        v-for="(st, idx) in steps"
        :key="idx"
        class="rounded border border-[#5d4c32]/70 bg-black/45 p-2.5 text-xs space-y-2"
      >
        <div class="flex items-center justify-between gap-2">
          <div class="flex items-center gap-2">
            <span class="font-mono text-[#e6b333] font-bold">#{{ idx + 1 }}</span>
            <span class="rounded bg-[#2b221a] px-2 py-0.5 font-mono text-[11px] text-[#f9db85]">{{ st.type }}</span>
          </div>
          <div class="flex items-center gap-1">
            <button type="button" class="p-1 text-[#b8aa97] hover:text-[#f1eadb] cursor-pointer" title="Naik" @click="moveStep(idx, -1)">
              <ArrowUp class="h-3.5 w-3.5" />
            </button>
            <button type="button" class="p-1 text-[#b8aa97] hover:text-[#f1eadb] cursor-pointer" title="Turun" @click="moveStep(idx, 1)">
              <ArrowDown class="h-3.5 w-3.5" />
            </button>
            <button type="button" class="p-1 text-[#b8aa97] hover:text-[#f9db85] cursor-pointer" title="Duplikat" @click="duplicateStep(idx)">
              <Copy class="h-3.5 w-3.5" />
            </button>
            <button type="button" class="p-1 text-[#b8aa97] hover:text-red-300 cursor-pointer" title="Hapus" @click="removeStep(idx)">
              <Trash2 class="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        <div class="grid gap-2 sm:grid-cols-4">
          <template v-if="st.type === 'join'">
            <input v-model="st.map" class="field-input py-1 text-xs sm:col-span-2" placeholder="map-99999" @input="syncOut" />
            <input v-model="st.cell" class="field-input py-1 text-xs" placeholder="Cell" @input="syncOut" />
            <input v-model="st.pad" class="field-input py-1 text-xs" placeholder="Pad" @input="syncOut" />
          </template>
          <template v-else-if="st.type === 'move'">
            <input v-model="st.cell" class="field-input py-1 text-xs sm:col-span-2" placeholder="Cell" @input="syncOut" />
            <input v-model="st.pad" class="field-input py-1 text-xs sm:col-span-2" placeholder="Pad" @input="syncOut" />
          </template>
          <template v-else-if="st.type === 'kill'">
            <input v-model="st.target" class="field-input py-1 text-xs sm:col-span-4" placeholder="Nama monster atau *" @input="syncOut" />
          </template>
          <template v-else-if="st.type === 'kill_for'">
            <input v-model="st.item" class="field-input py-1 text-xs sm:col-span-2" placeholder="Nama item" @input="syncOut" />
            <input v-model.number="st.qty" type="number" min="1" class="field-input py-1 text-xs" placeholder="Qty" @input="syncOut" />
            <input v-model="st.target" class="field-input py-1 text-xs" placeholder="Monster / *" @input="syncOut" />
          </template>
          <template v-else-if="st.type === 'quest_accept' || st.type === 'quest_complete'">
            <input v-model.number="st.quest_id" type="number" min="1" class="field-input py-1 text-xs sm:col-span-4" placeholder="Quest ID" @input="syncOut" />
          </template>
          <template v-else-if="st.type === 'get_drop' || st.type === 'use_potion' || st.type === 'bank_in' || st.type === 'bank_out'">
            <input v-model="st.item" class="field-input py-1 text-xs sm:col-span-4" placeholder="Nama item" @input="syncOut" />
          </template>
          <template v-else-if="st.type === 'get_map_item'">
            <input v-model.number="st.map_item_id" type="number" min="1" class="field-input py-1 text-xs sm:col-span-4" placeholder="Map Item ID" @input="syncOut" />
          </template>
          <template v-else-if="st.type === 'buy_item'">
            <input v-model.number="st.shop_id" type="number" min="1" class="field-input py-1 text-xs" placeholder="Shop ID" @input="syncOut" />
            <input v-model="st.item" class="field-input py-1 text-xs sm:col-span-2" placeholder="Nama item" @input="syncOut" />
            <input v-model.number="st.qty" type="number" min="1" class="field-input py-1 text-xs" placeholder="Qty" @input="syncOut" />
          </template>
          <template v-else-if="st.type === 'use_boost'">
            <select v-model="st.boost_type" class="field-input py-1 text-xs" @change="syncOut">
              <option value="xp">XP</option>
              <option value="gold">Gold</option>
              <option value="rep">Rep</option>
              <option value="cp">Class Points</option>
            </select>
            <input v-model="st.item" class="field-input py-1 text-xs sm:col-span-3" placeholder="Nama boost spesifik (opsional)" @input="syncOut" />
          </template>
          <template v-else-if="st.type === 'sell_item'">
            <input v-model="st.item" class="field-input py-1 text-xs sm:col-span-2" placeholder="Nama item" @input="syncOut" />
            <input v-model.number="st.qty" type="number" min="1" class="field-input py-1 text-xs" placeholder="Qty" @input="syncOut" />
            <label class="flex items-center gap-1.5 text-[11px] text-[#b8aa97]">
              <input v-model="st.allow_ac" type="checkbox" class="accent-[#e6b333]" @change="syncOut" />
              <span>Allow AC</span>
            </label>
          </template>
          <template v-else-if="st.type === 'if_item'">
            <input v-model="st.item" class="field-input py-1 text-xs" placeholder="Item" @input="syncOut" />
            <select v-model="st.op" class="field-input py-1 text-xs" @change="syncOut">
              <option value=">=">&gt;=</option>
              <option value="<">&lt;</option>
              <option value="==">==</option>
            </select>
            <input v-model.number="st.qty" type="number" class="field-input py-1 text-xs" placeholder="Qty" @input="syncOut" />
            <input v-model="st.goto" class="field-input py-1 text-xs" placeholder="Goto label" @input="syncOut" />
          </template>
          <template v-else-if="st.type === 'if_quest'">
            <input v-model.number="st.quest_id" type="number" class="field-input py-1 text-xs" placeholder="Quest ID" @input="syncOut" />
            <select v-model="st.match" class="field-input py-1 text-xs" @change="syncOut">
              <option value="completed">completed</option>
              <option value="incomplete">incomplete</option>
            </select>
            <input v-model.number="st.slot" type="number" class="field-input py-1 text-xs" placeholder="Slot (-1 auto)" @input="syncOut" />
            <input v-model="st.goto" class="field-input py-1 text-xs" placeholder="Goto label" @input="syncOut" />
          </template>
          <template v-else-if="st.type === 'if_rep'">
            <input v-model="st.faction" class="field-input py-1 text-xs sm:col-span-2" placeholder="Faction" @input="syncOut" />
            <input v-model.number="st.rank" type="number" min="1" max="10" class="field-input py-1 text-xs" placeholder="Rank" @input="syncOut" />
            <input v-model="st.goto" class="field-input py-1 text-xs" placeholder="Goto label" @input="syncOut" />
          </template>
          <template v-else-if="st.type === 'if_level'">
            <input v-model.number="st.level" type="number" min="1" max="100" class="field-input py-1 text-xs sm:col-span-2" placeholder="Level" @input="syncOut" />
            <input v-model="st.goto" class="field-input py-1 text-xs sm:col-span-2" placeholder="Goto label" @input="syncOut" />
          </template>
          <template v-else-if="st.type === 'label'">
            <input v-model="st.name" class="field-input py-1 text-xs sm:col-span-4" placeholder="Nama label" @input="syncOut" />
          </template>
          <template v-else-if="st.type === 'goto'">
            <input v-model="st.target" class="field-input py-1 text-xs sm:col-span-4" placeholder="Target label" @input="syncOut" />
          </template>
          <template v-else-if="st.type === 'delay'">
            <input v-model.number="st.ms" type="number" min="50" max="10000" class="field-input py-1 text-xs sm:col-span-4" placeholder="Milidetik" @input="syncOut" />
          </template>
        </div>
      </div>
    </div>
  </div>
</template>
