import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import { api, embedded, getToken, setToken } from '../api/client.js'

const AuthCtx = createContext(null)
const ACCESS_EVENT = 'mv:access-changed'
const ACCESS_REFRESH_MS = 15000

export function AuthProvider({ children }) {
  const [session, setSession] = useState(null)
  const [loading, setLoading] = useState(embedded || !!getToken())
  const accessSnapshot = useRef('')
  const applySession = useCallback((next) => {
    const key = JSON.stringify([next.user.role, next.access])
    if (accessSnapshot.current !== key) {
      api.invalidateReads()
      accessSnapshot.current = key
    }
    setSession(next)
  }, [])

  const refresh = useCallback(async () => {
    const token = getToken()
    if (!token) {
      setSession(null)
      setLoading(false)
      return
    }
    try {
      const next = await api.read('/auth/me', true)
      if (getToken() === token) applySession(next)
    } catch (error) {
      if (error.status === 401 && !getToken()) setSession(null)
    } finally {
      setLoading(false)
    }
  }, [applySession])

  useEffect(() => {
    if (!embedded) refresh()
    const parentOrigin = embedded && document.referrer ? new URL(document.referrer).origin : null
    const receive = (event) => {
      if (event.source !== window.parent || event.origin !== parentOrigin || event.data?.type !== 'marketing:session') return
      if (typeof event.data.token !== 'string') return
      setToken(event.data.token)
      refresh()
    }
    if (parentOrigin) {
      window.addEventListener('message', receive)
      window.parent.postMessage({ type: 'marketing:ready' }, parentOrigin)
    }
    const out = () => setSession(null)
    const refreshVisible = () => { if (!document.hidden && getToken()) refresh() }
    const refreshOnStorage = (event) => { if (event.key === ACCESS_EVENT) refreshVisible() }
    const interval = window.setInterval(refreshVisible, ACCESS_REFRESH_MS)
    window.addEventListener('mv:logout', out)
    window.addEventListener('focus', refreshVisible)
    window.addEventListener('storage', refreshOnStorage)
    window.addEventListener(ACCESS_EVENT, refreshVisible)
    document.addEventListener('visibilitychange', refreshVisible)
    return () => {
      window.clearInterval(interval)
      window.removeEventListener('message', receive)
      window.removeEventListener('mv:logout', out)
      window.removeEventListener('focus', refreshVisible)
      window.removeEventListener('storage', refreshOnStorage)
      window.removeEventListener(ACCESS_EVENT, refreshVisible)
      document.removeEventListener('visibilitychange', refreshVisible)
    }
  }, [refresh])

  const notifyAccessChanged = () => {
    localStorage.setItem(ACCESS_EVENT, String(Date.now()))
    return refresh()
  }

  const login = async (identifier, password, onAuthenticated) => {
    const data = await api.post('/auth/login', { identifier, password })
    await onAuthenticated?.()
    setToken(data.token)
    applySession(data)
    return data
  }
  const viewAs = async (role) => {
    const current = getToken()
    if (!embedded || !current) throw new Error('Open Marketing from Super Admin to switch roles.')
    const { token, ...next } = await api.post('/auth/view-as', { role })
    if (current !== getToken()) return
    setToken(token)
    applySession(next)
    return next
  }
  const logout = () => {
    setToken(null)
    setSession(null)
    window.location.hash = ''
  }
  const level = (page) => session?.access?.[page] || 'n'
  const can = (page, l = 'v') => ['n', 'v', 'e', 'a'].indexOf(level(page)) >= ['n', 'v', 'e', 'a'].indexOf(l)

  return <AuthCtx.Provider value={{ session, loading, login, logout, viewAs, refresh, notifyAccessChanged, can, level, user: session?.user }}>{children}</AuthCtx.Provider>
}

// eslint-disable-next-line react-refresh/only-export-components
export const useAuth = () => useContext(AuthCtx)
