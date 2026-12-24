import { EventEmitter } from 'node:events'

const bus = new EventEmitter()
bus.setMaxListeners(100)

export function emitBotEvent(botId, eventName, payload) {
  bus.emit(`bot:${Number(botId)}`, { event: eventName, data: payload, ts: Date.now() })
}

export function emitUserEvent(userId, eventName, payload) {
  bus.emit(`user:${Number(userId)}`, { event: eventName, data: payload, ts: Date.now() })
}

export function subscribeBot(botId, handler) {
  const key = `bot:${Number(botId)}`
  bus.on(key, handler)
  return () => bus.off(key, handler)
}

export function subscribeUser(userId, handler) {
  const key = `user:${Number(userId)}`
  bus.on(key, handler)
  return () => bus.off(key, handler)
}

export function writeSse(res, event, data) {
  res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
}
