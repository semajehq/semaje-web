import { createContext, useState, useEffect, useCallback, useMemo } from 'react'
import { me, clearTokens, getRefreshToken } from '../utils/apiClient'
import { useServiceStatus } from '../hooks/useServiceStatus'

export const AppContext = createContext(null)

// The server says which auth mode it runs (GET /api/health → mode). This build-time value is only the
// fallback for when the server can't be reached yet, so an offline team build still asks for sign-in.
const BUILD_AUTH_MODE = import.meta.env.VITE_AUTH_MODE || 'single-user'
const ONBOARDING_KEY = 'semaje_onboarding'

const defaultOnboarding = {
  completed: false,
  workspaceName: '',
  primaryUse: 'meetings',
  captureSources: ['uploads', 'dictation'],
  extensionInterest: true,
}

function readOnboarding() {
  try {
    return { ...defaultOnboarding, ...JSON.parse(localStorage.getItem(ONBOARDING_KEY) || '{}') }
  } catch {
    return defaultOnboarding
  }
}

export function AppProvider({ children }) {
  const [theme, setTheme] = useState(() =>
    localStorage.getItem('theme') || (window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')
  )
  const [onboarding, setOnboarding] = useState(readOnboarding)

  // ── Auth slice ─────────────────────────────────────────────
  const [user, setUser] = useState(null)
  const [authReady, setAuthReady] = useState(false)
  const [authRequired, setAuthRequired] = useState(BUILD_AUTH_MODE !== 'single-user')
  const server = useServiceStatus()
  // An older API without `mode` in its health answer: use the build-time mode.
  const serverMode = server.health ? (server.health.mode || BUILD_AUTH_MODE) : null
  const serverOffline = server.state === 'offline'

  // Auth mode comes from the live server once it answers. While it is unreachable the app still opens
  // (with honest offline states) using the build-time mode; when the server comes back, this runs again.
  useEffect(() => {
    let active = true
    if (!serverMode) {
      if (serverOffline) setAuthReady(true)
      return
    }
    const required = serverMode !== 'single-user'
    setAuthRequired(required)
    if (!required) { clearTokens(); setUser(null); setAuthReady(true); return }
    if (!getRefreshToken()) { setAuthReady(true); return }
    me()
      .then(data => { if (active) setUser({ id: data.principal.userId, orgId: data.principal.orgId, role: data.principal.role }) })
      .catch(() => { /* a rejected refresh clears its own tokens; keep them on connection errors */ })
      .finally(() => { if (active) setAuthReady(true) })
    return () => { active = false }
  }, [serverMode, serverOffline])

  const signOut = useCallback(() => { clearTokens(); setUser(null) }, [])
  const completeOnboarding = useCallback((next) => {
    setOnboarding(prev => ({ ...prev, ...next, completed: true }))
  }, [])
  const resetOnboarding = useCallback(() => {
    setOnboarding(defaultOnboarding)
  }, [])

  // Apply theme class to <html>
  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark')
    localStorage.setItem('theme', theme)
  }, [theme])

  useEffect(() => {
    localStorage.setItem(ONBOARDING_KEY, JSON.stringify(onboarding))
  }, [onboarding])

  const toggleTheme = () => setTheme(t => t === 'dark' ? 'light' : 'dark')
  const workspaceName = onboarding.workspaceName || (authRequired ? 'Team workspace' : 'My workspace')
  const account = useMemo(() => ({
    workspaceName,
    mode: authRequired ? 'team' : 'single-user',
    authRequired,
  }), [workspaceName, authRequired])

  return (
    <AppContext.Provider value={{
      theme, toggleTheme,
      user, setUser, authReady, authRequired, signOut,
      onboarding, completeOnboarding, resetOnboarding, account, server,
    }}>
      {children}
    </AppContext.Provider>
  )
}
