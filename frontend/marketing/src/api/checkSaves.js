import { useSyncExternalStore } from 'react'
import { getToken } from './client.js'

const queued = new Map()
const listeners = new Set()
let snapshot = new Map()

const subscribe = (listener) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

const publish = () => {
  snapshot = new Map([...queued].map(([key, entry]) => [key, entry.desired]))
  for (const listener of listeners) listener()
}

async function drain(key, entry) {
  try {
    while (entry.token === getToken() && (entry.uncertain || entry.confirmed !== entry.desired)) {
      const { desired, persist } = entry
      try {
        const update = await persist(desired)
        entry.confirmed = desired
        entry.uncertain = false
        if (entry.token === getToken()) announceUpdate(entry.path, update)
      } catch (error) {
        // A lost response may mean the write reached the server. Send the latest
        // state if it changed, or refresh once to reconcile the current state.
        entry.uncertain = !error.status || error.status >= 500
        if (entry.desired === desired) throw error
      }
    }
  } catch (error) {
    if (entry.token === getToken()) {
      window.dispatchEvent(new CustomEvent('mv:toast', { detail: error.message }))
      if (entry.uncertain || error.status === 409) announceUpdate(entry.path)
    }
  } finally {
    queued.delete(key)
    publish()
  }
}

export function announceUpdate(path, update) {
  window.dispatchEvent(new CustomEvent('mv:save', { detail: { path, update } }))
}

export function useQueuedChecks(path) {
  const pending = useSyncExternalStore(subscribe, () => snapshot)
  const token = getToken()
  const keyFor = (id) => `${token}|${path}|${id}`
  return {
    value: (row) => pending.get(keyFor(row._id)) ?? row.done,
    saving: (id) => pending.has(keyFor(id)),
    save: (row, desired, persist) => {
      const key = keyFor(row._id)
      const existing = queued.get(key)
      if (existing) {
        existing.desired = desired
        existing.persist = persist
        publish()
        return
      }
      const entry = { token, path, desired, persist, confirmed: row.done }
      queued.set(key, entry)
      publish()
      void drain(key, entry)
    },
  }
}
