import { useContext, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { AppContext } from '../../context/AppContext'
import { exchangeSsoHandoff } from '../../utils/apiClient'
import { Loading } from '../ui/States'
import PageHead from '../ui/PageHead'

// The API redirects here after the identity provider: /login/callback#handoff=…&return=… or #error=…
// The fragment never reaches a server; it is cleared from the address bar before anything else runs.
const safePath = p => (typeof p === 'string' && /^\/(?![/\\])/.test(p) ? p : '/')

export default function SsoCallbackPage() {
  const { setUser } = useContext(AppContext)
  const navigate = useNavigate()
  const [error, setError] = useState('')
  const ran = useRef(false)

  useEffect(() => {
    if (ran.current) return // the hand-off is single-use: never redeem twice (React StrictMode runs effects twice)
    ran.current = true
    const params = new URLSearchParams(window.location.hash.slice(1))
    window.history.replaceState(null, '', window.location.pathname)
    const failure = params.get('error'), handoff = params.get('handoff')
    if (failure || !handoff) { setError(failure || 'The sign-in did not finish. Start again.'); return }
    exchangeSsoHandoff(handoff)
      .then(user => { setUser(user); navigate(safePath(params.get('return')), { replace: true }) })
      .catch(err => setError(err.message))
  }, [navigate, setUser])

  return (
    <>
    <PageHead width="24rem" title={error ? "Sign-in didn't finish" : 'Signing you in'} />
    <main className="flex-1 w-full max-w-sm mx-auto px-4 py-8 flex flex-col gap-4">
      {!error && <Loading label="Finishing sign-in…" />}
      {error && (
        <>
          <p role="alert" className="text-sm" style={{ color: 'var(--danger)' }}>{error}</p>
          <button type="button" className="primary-button justify-center" onClick={() => navigate('/login', { replace: true })}>Back to sign in</button>
        </>
      )}
    </main>
    </>
  )
}
