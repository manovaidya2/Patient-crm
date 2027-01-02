// The Marketing API is mounted on the main backend.
const BASE = new URL('/marketing/api', import.meta.env.VITE_CRM_ORIGIN || window.location.origin).href
const TOKEN_KEY = 'mv_token'
export const embedded = window.parent !== window && new URLSearchParams(window.location.search).get('embedded') === '1'
let frameToken = null
const READ_TTL_MS = 30_000
const MAX_CACHED_READS = 100
const cachedReads = new Map()
const pendingReads = new Map()
let cacheToken = null

export const getToken = () => embedded ? frameToken : localStorage.getItem(TOKEN_KEY)
export const setToken = (token) => {
  if (embedded) frameToken = token
  else if (token) localStorage.setItem(TOKEN_KEY, token)
  else localStorage.removeItem(TOKEN_KEY)
  syncReadCache()
}

function clearReadCache() {
  cachedReads.clear()
  pendingReads.clear()
}

function syncReadCache() {
  const token = getToken()
  if (token !== cacheToken) {
    clearReadCache()
    cacheToken = token
  }
  return token
}

export class ApiError extends Error {
  constructor(message, status, body) {
    super(message)
    this.status = status
    this.body = body
  }
}

async function request(method, path, body, token = getToken()) {
  const headers = { 'Content-Type': path === '/admin/data/replace' ? 'application/vnd.manovaidya.backup+json' : 'application/json' }
  if (token) headers.Authorization = `Bearer ${token}`
  const res = await fetch(`${BASE}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) })
  let json = null
  try {
    json = await res.json()
  } catch {
    json = null
  }
  if (res.status === 401 && token && token === getToken()) {
    setToken(null)
    window.dispatchEvent(new Event('mv:logout'))
  }
  if (res.status === 403 && token && token === getToken() && json?.message === 'You do not have access to this page.') {
    window.dispatchEvent(new Event('mv:access-changed'))
  }
  if (!res.ok || json?.success === false) throw new ApiError(json?.message || `Request failed (${res.status})`, res.status, json)
  return json?.data ?? json
}

function peek(path) {
  if (!path || !cacheToken || cacheToken !== getToken()) return
  const entry = cachedReads.get(path)
  if (entry?.expiresAt > Date.now()) return entry.data
}

async function read(path, fresh = false) {
  const token = syncReadCache()
  if (!token) return request('GET', path)
  const cached = fresh ? undefined : peek(path)
  if (cached !== undefined) return cached
  if (pendingReads.has(path)) return pendingReads.get(path)

  const pending = request('GET', path, undefined, token).then((data) => {
    if (syncReadCache() !== token) throw new Error('Your session changed. Reload to get the latest data.')
    if (pendingReads.get(path) !== pending) return read(path)
    cachedReads.delete(path)
    cachedReads.set(path, { data, expiresAt: Date.now() + READ_TTL_MS })
    if (cachedReads.size > MAX_CACHED_READS) cachedReads.delete(cachedReads.keys().next().value)
    return data
  }).finally(() => {
    if (pendingReads.get(path) === pending) pendingReads.delete(path)
  })
  pendingReads.set(path, pending)
  return pending
}

async function write(method, path, body) {
  const token = getToken()
  try {
    return await request(method, path, body, token)
  } finally {
    if (token && syncReadCache() === token) clearReadCache()
  }
}

export const api = {
  get: (p) => request('GET', p),
  invalidateReads: clearReadCache,
  peek,
  read,
  post: (p, b = {}) => write('POST', p, b),
  put: (p, b = {}) => write('PUT', p, b),
  patch: (p, b = {}) => write('PATCH', p, b),
  del: (p) => write('DELETE', p),
}

export const qs = (o) => {
  const s = new URLSearchParams(Object.entries(o).filter(([, v]) => v !== undefined && v !== null && v !== '')).toString()
  return s ? `?${s}` : ''
}
