import { useState, useEffect, useRef } from 'react'
import { KeyRound, Trash2, Copy, Check } from 'lucide-react'
import { listApiKeys, createApiKey, revokeApiKey } from '../../utils/apiClient'

const SCOPES = [
  ['transcribe', 'Upload audio and start transcriptions'],
  ['read', 'Read transcripts and jobs'],
  ['write', 'Edit and delete transcripts'],
  ['export', 'Download exports'],
  ['share', 'Create share links'],
  ['admin', 'Manage workspace settings'],
]

export default function ApiKeysPage() {
  const [keys, setKeys] = useState([])
  const [loaded, setLoaded] = useState(false)
  const [loadError, setLoadError] = useState('')
  const [name, setName] = useState('')
  const [nameError, setNameError] = useState('')
  const [scopes, setScopes] = useState(['transcribe', 'read'])
  const [busy, setBusy] = useState(false)
  const [createError, setCreateError] = useState('')
  const [newKey, setNewKey] = useState(null) // { name, token }
  const [copied, setCopied] = useState(false)
  const [confirming, setConfirming] = useState(null) // key id awaiting revoke confirmation
  const [revokeError, setRevokeError] = useState('')
  const nameRef = useRef(null)

  const refresh = () => listApiKeys()
    .then(list => { setKeys(list || []); setLoadError(''); setLoaded(true) })
    .catch(e => { setLoadError(e.message); setLoaded(true) })
  useEffect(() => { refresh() }, [])

  const create = async (e) => {
    e.preventDefault()
    if (busy) return
    const trimmed = name.trim()
    if (!trimmed) {
      setNameError('Give the key a name, such as the script or device that will use it.')
      nameRef.current?.focus()
      return
    }
    if (!scopes.length) return
    setBusy(true); setCreateError(''); setNameError('')
    try {
      const { token } = await createApiKey(trimmed, scopes)
      setNewKey({ name: trimmed, token }); setCopied(false)
      setName('')
      refresh()
    } catch (err) {
      setCreateError(err.message || 'The key was not created.')
    } finally { setBusy(false) }
  }

  const copy = async () => {
    try { await navigator.clipboard.writeText(newKey.token); setCopied(true) } catch { setCopied(false) }
  }

  const revoke = async (id) => {
    setRevokeError('')
    try {
      await revokeApiKey(id)
      setConfirming(null)
      refresh()
    } catch (err) { setRevokeError(err.message || 'The key was not revoked.') }
  }

  const nameInvalid = Boolean(nameError)
  return (
    <main className="flex-1 w-full max-w-5xl mx-auto px-4 sm:px-6 py-6 lg:py-8 flex flex-col gap-5">
      <section className="app-panel p-5 sm:p-6">
        <p className="eyebrow">Developer access</p>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight" style={{ color: 'var(--text)' }}>
          API keys
        </h1>
        <p className="mt-2 text-sm" style={{ color: 'var(--muted)' }}>
          Use API keys for scripts, extension clients, or native helpers:
          <code className="mx-1 px-1 rounded" style={{ background: 'var(--card)' }}>Authorization: Bearer smj_...</code>
          A key can never do more than your own role allows.
        </p>
      </section>

      <form onSubmit={create} className="app-panel p-4 grid gap-3" noValidate aria-labelledby="new-key-heading">
        <h2 id="new-key-heading" className="text-base font-semibold" style={{ color: 'var(--text)' }}>New key</h2>
        <div className="grid gap-1">
          <label htmlFor="api-key-name" className="text-sm font-medium" style={{ color: 'var(--text)' }}>
            Name <span aria-hidden="true" style={{ color: 'var(--danger, #b91c1c)' }}>*</span>
            <span className="sr-only"> (required)</span>
          </label>
          <div className="flex gap-2 flex-wrap">
            <input
              id="api-key-name" ref={nameRef}
              className="field-input px-3 flex-1 min-w-[12rem]" style={{ background: 'transparent', color: 'var(--text)' }}
              placeholder="e.g. Nightly export script" maxLength={120} required aria-required="true"
              aria-invalid={nameInvalid} aria-describedby={nameInvalid ? 'api-key-name-error' : undefined}
              value={name} onChange={e => { setName(e.target.value); if (nameError && e.target.value.trim()) setNameError('') }}
            />
            <button type="submit" className="primary-button" disabled={busy || !scopes.length} aria-busy={busy}>
              {busy ? 'Creating…' : 'Create key'}
            </button>
          </div>
          {nameInvalid && <p id="api-key-name-error" role="alert" className="text-sm" style={{ color: 'var(--danger, #b91c1c)' }}>{nameError}</p>}
        </div>
        <fieldset className="scope-picker">
          <legend>Scopes</legend>
          {SCOPES.map(([scope, hint]) => (
            <label key={scope} title={hint}>
              <input type="checkbox" checked={scopes.includes(scope)}
                onChange={() => setScopes(current => current.includes(scope) ? current.filter(item => item !== scope) : [...current, scope])} />
              <span>{scope}</span>
            </label>
          ))}
        </fieldset>
        {!scopes.length && <p className="text-sm" role="status" style={{ color: 'var(--muted)' }}>Choose at least one scope.</p>}
        {createError && <p role="alert" className="text-sm" style={{ color: 'var(--danger, #b91c1c)' }}>Couldn't create the key: {createError}</p>}
      </form>

      {newKey && (
        <div role="status" className="p-3 rounded-lg text-sm grid gap-2"
             style={{ background: 'var(--card)', border: '1px solid var(--accent)', color: 'var(--text)' }}>
          <p><b>{newKey.name}</b> was created. Copy the key now; it will not be shown again.</p>
          <code className="break-all text-xs" data-testid="new-api-key">{newKey.token}</code>
          <div className="flex gap-2">
            <button type="button" className="secondary-button" onClick={copy}>
              {copied ? <><Check size={14} aria-hidden="true" /> Copied</> : <><Copy size={14} aria-hidden="true" /> Copy key</>}
            </button>
            <button type="button" className="secondary-button" onClick={() => setNewKey(null)}>I've saved it</button>
          </div>
        </div>
      )}

      <section aria-labelledby="existing-keys-heading" className="flex flex-col gap-2">
        <h2 id="existing-keys-heading" className="text-base font-semibold" style={{ color: 'var(--text)' }}>Existing keys</h2>
        {loadError && <p role="alert" className="text-sm" style={{ color: 'var(--danger, #b91c1c)' }}>Couldn't load keys: {loadError}</p>}
        {revokeError && <p role="alert" className="text-sm" style={{ color: 'var(--danger, #b91c1c)' }}>Couldn't revoke the key: {revokeError}</p>}
        {loaded && !loadError && keys.length === 0 && <p className="text-sm" style={{ color: 'var(--muted)' }}>No keys yet.</p>}
        {keys.map(k => (
          <div key={k.id} className="flex items-center gap-3 p-3 rounded-lg flex-wrap"
               style={{ background: 'var(--card)', border: '1px solid var(--border)' }}>
            <KeyRound size={16} style={{ color: 'var(--muted)' }} aria-hidden="true" />
            <div className="flex-1 min-w-0">
              <div className="text-sm font-semibold" style={{ color: 'var(--text)' }}>{k.name}</div>
              <div className="text-xs" style={{ color: 'var(--muted)' }}>
                smj_{k.key_prefix}_... · created {new Date(k.created_at).toLocaleDateString()}
                {k.last_used_at ? ` · last used ${new Date(k.last_used_at).toLocaleDateString()}` : ' · never used'}
              </div>
              <div className="key-scopes">{(k.scopes || []).map(scope => <span key={scope}>{scope}</span>)}</div>
            </div>
            {confirming === k.id ? (
              <div className="flex gap-2 items-center">
                <span className="text-xs" style={{ color: 'var(--text)' }}>Revoke? Anything using it stops working.</span>
                <button type="button" className="danger-button" onClick={() => revoke(k.id)}>Revoke</button>
                <button type="button" className="secondary-button" onClick={() => setConfirming(null)}>Cancel</button>
              </div>
            ) : (
              <button type="button" onClick={() => setConfirming(k.id)} aria-label={`Revoke key ${k.name}`} title="Revoke">
                <Trash2 size={15} style={{ color: 'var(--danger, #b91c1c)' }} aria-hidden="true" />
              </button>
            )}
          </div>
        ))}
      </section>
    </main>
  )
}
