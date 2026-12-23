import { ref } from 'vue'

export const toasts = ref([])
let nextId = 1

export function pushToast(message, type = 'success', durationMs = 4000) {
  const id = nextId++
  toasts.value.push({ id, message: String(message), type })
  if (durationMs > 0) {
    setTimeout(() => dismissToast(id), durationMs)
  }
  return id
}

export function dismissToast(id) {
  toasts.value = toasts.value.filter((t) => t.id !== id)
}
