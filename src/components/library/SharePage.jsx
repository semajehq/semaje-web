// Public read-only share view — no auth; the token is the credential.
import { useState, useEffect } from 'react'
import { useParams } from 'react-router-dom'
import { getShared } from '../../utils/apiClient'
import PageHead from '../ui/PageHead'

export default function SharePage() {
  const { token } = useParams()
  const [t, setT] = useState(null)
  const [error, setError] = useState('')

  useEffect(() => {
    getShared(token).then(setT).catch(e => setError(e.message))
  }, [token])

  if (error) return <main className="flex-1 max-w-2xl mx-auto px-4 py-12"><p style={{ color: '#f87171' }}>{error}</p></main>
  if (!t) return <main className="flex-1 max-w-2xl mx-auto px-4 py-12"><p style={{ color: 'var(--muted)' }}>Loading…</p></main>

  return (
    <>
    <PageHead width="42rem" title={t.title} lede={`Shared transcript · ${t.language || '-'} · ${new Date(t.created_at).toLocaleString()}`} />
    <main className="flex-1 w-full max-w-2xl mx-auto px-4 py-8 flex flex-col gap-4">
      <article
        className="p-5 rounded-xl text-sm leading-relaxed whitespace-pre-wrap"
        style={{ background: 'var(--card)', border: '1px solid var(--border)', color: 'var(--text)' }}
      >
        {t.text}
      </article>
    </main>
    </>
  )
}
