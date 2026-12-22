import { useState, useContext, useEffect } from 'react'
import { useNavigate, useLocation } from 'react-router-dom'
import { KeyRound } from 'lucide-react'
import { AppContext } from '../../context/AppContext'
import { getSsoConfig, login, register, ssoStartUrl } from '../../utils/apiClient'

export default function LoginPage() {
  const { setUser, authRequired } = useContext(AppContext)
  const navigate = useNavigate()
  const location = useLocation()
  const [mode, setMode] = useState('login')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [name, setName] = useState('')
  const [error, setError] = useState(location.state?.ssoError || '')
  const [busy, setBusy] = useState(false)
  const [sso, setSso] = useState(null)

  useEffect(() => { if (authRequired) getSsoConfig().then(setSso) }, [authRequired])
  useEffect(() => { if (!authRequired) navigate('/', { replace: true }) }, [authRequired, navigate])
  if (!authRequired) return null

  const returnTo = location.state?.from?.pathname || '/'
  const passwordLogin = sso ? sso.passwordLogin !== false : true

  const submit = async (e) => {
    e.preventDefault()
    if (busy) return
    setBusy(true); setError('')
    try {
      const user = mode === 'login' ? await login(email, password) : await register(email, password, name)
      setUser(user)
      navigate(returnTo, { replace: true })
    } catch (err) {
      setError(err.message)
    } finally { setBusy(false) }
  }

  return (
    <main className="flex-1 w-full max-w-sm mx-auto px-4 py-16 flex flex-col gap-4 login-page">
      <h1 className="text-2xl font-bold" style={{ color: 'var(--text)' }}>
        {mode === 'login' ? 'Sign in to Semaje' : 'Create the first account'}
      </h1>

      {sso?.enabled && (
        <>
          <a className="primary-button justify-center" href={ssoStartUrl(returnTo)}>
            <KeyRound size={16} aria-hidden="true" /> Sign in with {sso.displayName}
          </a>
          {passwordLogin && <p className="text-xs text-center" style={{ color: 'var(--muted)' }}>or use an email and password</p>}
        </>
      )}

      {error && <p role="alert" className="text-sm" style={{ color: 'var(--danger)' }}>{error}</p>}

      {passwordLogin && (
        <form onSubmit={submit} className="flex flex-col gap-3" aria-label={mode === 'login' ? 'Sign in with email' : 'Create account'}>
          {mode === 'register' && (
            <label className="grid gap-1 text-sm">Display name
              <input className="field-input px-3" autoComplete="name" value={name} onChange={e => setName(e.target.value)} />
            </label>
          )}
          <label className="grid gap-1 text-sm">Email
            <input className="field-input px-3" type="email" required autoComplete="email" value={email} onChange={e => setEmail(e.target.value)} />
          </label>
          <label className="grid gap-1 text-sm">Password
            <input className="field-input px-3" type="password" required autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
              minLength={mode === 'register' ? 8 : 1} value={password} onChange={e => setPassword(e.target.value)} />
          </label>
          <button type="submit" disabled={busy} aria-busy={busy} className={sso?.enabled ? 'secondary-button justify-center' : 'primary-button justify-center'}>
            {busy ? 'Signing in…' : mode === 'login' ? 'Sign in' : 'Create account'}
          </button>
        </form>
      )}

      {passwordLogin && (
        <button type="button" onClick={() => { setMode(m => m === 'login' ? 'register' : 'login'); setError('') }}
          className="text-sm underline self-start" style={{ color: 'var(--muted)' }}>
          {mode === 'login' ? 'Setting up a new server? Create the first account' : 'Already have an account? Sign in'}
        </button>
      )}
      <p className="text-xs" style={{ color: 'var(--muted)' }}>
        Joining a team? Use the invite link from your workspace admin. After the first account, new people join by invite.
      </p>
    </main>
  )
}
