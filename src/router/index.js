import { createRouter, createWebHistory } from 'vue-router'
import NProgress from 'nprogress'
import { ref } from 'vue'
import { apiFetch } from '@/lib/api'
import LoginView from '@/views/LoginView.vue'
import DashboardView from '@/views/DashboardView.vue'
import BotDetailView from '@/views/BotDetailView.vue'
import ScriptsView from '@/views/ScriptsView.vue'
import AutomationView from '@/views/AutomationView.vue'
import ProfileView from '@/views/ProfileView.vue'

NProgress.configure({ showSpinner: false, trickleSpeed: 120 })

export const currentUser = ref(null)
let authChecked = false

export async function refreshUser() {
  try {
    const res = await apiFetch('/api/auth/me')
    currentUser.value = res.user
  } catch {
    currentUser.value = null
  } finally {
    authChecked = true
  }
  return currentUser.value
}

const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/', redirect: '/dashboard' },
    { path: '/login', name: 'login', component: LoginView, meta: { public: true } },
    { path: '/dashboard', name: 'dashboard', component: DashboardView },
    { path: '/bots/:id', name: 'bot-detail', component: BotDetailView },
    { path: '/scripts', name: 'scripts', component: ScriptsView },
    { path: '/automation', name: 'automation', component: AutomationView },
    { path: '/settings/profile', name: 'profile', component: ProfileView },
    { path: '/:pathMatch(.*)*', redirect: '/dashboard' },
  ],
})

router.beforeEach(async (to) => {
  NProgress.start()
  if (!authChecked) {
    await refreshUser()
  }
  if (!to.meta.public && !currentUser.value) {
    return { name: 'login', query: { next: to.fullPath } }
  }
  if (to.name === 'login' && currentUser.value) {
    return { name: 'dashboard' }
  }
  return true
})

router.afterEach(() => {
  NProgress.done()
})

export default router
