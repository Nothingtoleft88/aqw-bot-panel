import { Router } from 'express'
import { getPublicNotificationSettings, saveNotificationSettings, sendTestNotification } from '../notifier.js'
import { requireAuth } from './auth.js'

const router = Router()
router.use(requireAuth)

router.get('/notifications', (req, res) => {
  res.json({ settings: getPublicNotificationSettings(req.user.id) })
})

router.put('/notifications', (req, res) => {
  try {
    const saved = saveNotificationSettings(req.user.id, req.body || {})
    res.json({ settings: saved })
  } catch (err) {
    res.status(400).json({ error: err.message })
  }
})

router.post('/notifications/test', async (req, res) => {
  const result = await sendTestNotification(req.user.id)
  res.json(result)
})

export default router
