import { useState, useCallback, useEffect } from 'react'
import { loadTaskCatalog } from './useTaskCatalog'
import { defaultOptions } from '../utils/tasks'
import { ingestAudio, pollJob, getTranscript } from '../utils/apiClient'
import { jobStatusLabel, transcribeFailureMessage } from '../utils/serviceStatus'

const LANGUAGE_KEY = 'semaje_language'
const ENGINE_KEY = 'semaje_engine'

function stored(key, fallback) {
  try { return localStorage.getItem(key) || fallback } catch { return fallback }
}

export function useTranscribe() {
  const [transcript, setTranscript] = useState('')
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [task, setTask] = useState('transcription')
  const [options, setOptions] = useState({})
  const [savedId, setSavedId] = useState(null)
  const [jobId, setJobId] = useState(null)
  // '' = auto-detect. Any registry code/alias works: sw, kik_Latn, Yoruba, ...
  const [language, setLanguage] = useState(() => stored(LANGUAGE_KEY, ''))
  const [engine, setEngine] = useState(() => stored(ENGINE_KEY, 'auto'))

  useEffect(() => {
    try {
      if (language) localStorage.setItem(LANGUAGE_KEY, language)
      else localStorage.removeItem(LANGUAGE_KEY)
      localStorage.setItem(ENGINE_KEY, engine)
    } catch { /* storage unavailable (private mode) — keep in memory */ }
  }, [language, engine])

  // Defaults come from the server's task catalog (GET /api/tasks).
  useEffect(() => {
    loadTaskCatalog().then(({ tasks }) => setOptions(defaultOptions(tasks, 'transcription'))).catch(() => {})
  }, [])

  const changeTask = useCallback((newTask) => {
    setTask(newTask)
    loadTaskCatalog().then(({ tasks }) => setOptions(defaultOptions(tasks, newTask))).catch(() => setOptions({}))
  }, [])

  const handleFile = async (file) => {
    if (!file) return
    setLoading(true)
    setTranscript('')
    setError('')
    setSavedId(null)
    setJobId(null)

    let stage = 'upload'
    let lastJob = null
    try {
      setStatus(`Uploading ${file.name}…`)
      const { job } = await ingestAudio(file, {
        task,
        options: { ...options, ...(engine !== 'auto' ? { engine } : {}) },
        language: language || undefined,
        source: 'upload',
        title: file.name.replace(/\.[^.]+$/, ''),
        captureMeta: { client: 'web', lastModified: file.lastModified, size: file.size, type: file.type },
      })
      stage = 'job'
      lastJob = job
      setJobId(job.id)
      setStatus('Uploaded. Waiting to start…')
      const done = await pollJob(job.id, {
        onProgress: j => { lastJob = j; setStatus(`${jobStatusLabel(j)}…`) },
        onOutage: () => setStatus('Lost the connection to the server. Reconnecting…'),
      })
      if (done.status === 'canceled') throw new Error('This transcription was canceled.')
      if (done.status !== 'succeeded') throw new Error(done.error ? `Transcription failed: ${done.error}` : 'Transcription failed. You can retry it from Recent.')
      const t = await getTranscript(done.transcript_id)
      setSavedId(t.id)
      setTranscript(t.result ? String(t.result) : t.text)
      setStatus('Done')
    } catch (err) {
      setError(transcribeFailureMessage({ stage, error: err, lastJob }))
      setStatus('')
    } finally {
      setLoading(false)
    }
  }

  return {
    transcript, status, error, loading, task, changeTask, options, setOptions, handleFile, savedId, jobId,
    language, setLanguage, engine, setEngine,
  }
}
