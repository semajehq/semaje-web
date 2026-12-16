import { createContext, useState, useEffect, useCallback, useMemo } from 'react'
import { me, clearTokens, getRefreshToken, platformStatus } from '../utils/apiClient'

export const AppContext = createContext(null)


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
    localStorage.getItem('theme') || 'dark'
  )
  const [onboarding, setOnboarding] = useState(readOnboarding)

  // ── Auth slice ─────────────────────────────────────────────
  const [user, setUser] = useState(null)
  const [authReady, setAuthReady] = useState(false)
  const [authRequired, setAuthRequired] = useState(true)
  const [unavailable, setUnavailable] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [speech, setSpeech] = useState('loading')

  useEffect(() => {
    let active = true
    setUnavailable(false)
    platformStatus().then(async status => {
      if (!active) return
      setAuthRequired(status.authRequired)
      setSpeech(status.speech)
      if (!status.authRequired) {
        clearTokens()
      } else if (getRefreshToken()) {
        try {
          const { principal } = await me()
          if (active) setUser({ id: principal.userId, orgId: principal.orgId, role: principal.role })
        } catch (err) {
          // A rejected refresh clears its own tokens. Keep them on connection errors.
          if (getRefreshToken()) throw err
        }
      }
      if (active) setAuthReady(true)
    }).catch(() => { if (active) setUnavailable(true) })
    return () => { active = false }
  }, [attempt])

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
  const workspaceName = onboarding.workspaceName || (authRequired ? 'Team workspace' : 'Self-host workspace')
  const account = useMemo(() => ({
    workspaceName,
    mode: authRequired ? 'team' : 'single-user',
    authRequired,
  }), [workspaceName, authRequired])

  if (!authReady) return (
    <main className="p-8 text-center" role="status">
      {unavailable ? <>
        <p>Could not connect to the workspace. Check that the Semaje API is running.</p>
        <button className="primary-button mt-4" onClick={() => setAttempt(n => n + 1)}>Try again</button>
        {authRequired && getRefreshToken() && (
          <button className="ml-4 underline" onClick={() => { signOut(); setAttempt(n => n + 1) }}>Sign in again</button>
        )}
      </> : 'Connecting to the workspace…'}
    </main>
  )

  return (
    <AppContext.Provider value={{
      speech, setSpeech,
      theme, toggleTheme,
      user, setUser, authReady, authRequired, signOut,
      onboarding, completeOnboarding, resetOnboarding, account,
    }}>
      {children}
    </AppContext.Provider>
  )
}
