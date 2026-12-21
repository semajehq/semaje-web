import { useCallback, useEffect, useState } from 'react'
import { listLanguages } from '../utils/apiClient'

/** GET /api/languages, cached by apiClient. `reload()` retries after a failure. */
export function useLanguageCatalog() {
  const [state, setState] = useState({ catalog: null, error: null, loading: true })
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let alive = true
    setState(current => ({ ...current, loading: true, error: null }))
    listLanguages()
      .then(catalog => { if (alive) setState({ catalog, error: null, loading: false }) })
      .catch(error => { if (alive) setState({ catalog: null, error, loading: false }) })
    return () => { alive = false }
  }, [attempt])

  const reload = useCallback(() => setAttempt(n => n + 1), [])
  return { ...state, reload }
}

/** Find a catalog entry by registry code, ISO 639-1 or Whisper code. */
export function findLanguage(catalog, code) {
  if (!catalog || !code) return null
  return catalog.languages.find(l => l.code === code || l.whisper === code || l.iso1 === code) || null
}
