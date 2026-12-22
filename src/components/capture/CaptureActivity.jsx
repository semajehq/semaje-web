import { useCallback, useContext, useEffect, useRef, useState } from 'react'
import { AppContext } from '../../context/AppContext'
import { Link } from 'react-router-dom'
import { AlertTriangle, Check, Clock3, LoaderCircle, RefreshCw } from 'lucide-react'
import { listJobs, retryJob } from '../../utils/apiClient'
import { backoffDelay, createPoller } from '../../utils/poller'
import { jobStatusLabel } from '../../utils/serviceStatus'
import { EmptyState, ErrorState, Loading } from '../ui/States'

const SOURCE = {
  folder: 'Watch folder', api: 'API', live: 'Microphone', dictation: 'Microphone', extension: 'Browser extension',
  upload: 'Upload', desktop: 'Desktop app', meeting: 'Meeting',
}

function StatusIcon({ status }) {
  if (status === 'succeeded') return <Check size={13} aria-hidden="true" />
  if (status === 'failed') return <AlertTriangle size={13} aria-hidden="true" />
  if (status === 'running') return <LoaderCircle size={13} className="animate-spin" aria-hidden="true" />
  return <Clock3 size={13} aria-hidden="true" />
}

/** Recent transcription jobs. Polls every 3 s while something is active, 15 s when idle, backs off on errors. */
export default function CaptureActivity({ activeJobId }) {
  const [jobs, setJobs] = useState(null)
  const [error, setError] = useState(null)
  const [retrying, setRetrying] = useState(null)
  const activeRef = useRef(false)
  const pollerRef = useRef(null)

  const load = useCallback(async () => {
    try {
      const next = await listJobs(20)
      setJobs(next); setError(null)
      activeRef.current = next.some(job => job.status === 'queued' || job.status === 'running')
    } catch (nextError) {
      setError(nextError)
      throw nextError
    }
  }, [])

  useEffect(() => {
    const poller = createPoller({
      tick: load,
      interval: failures => (failures ? backoffDelay(failures) : activeRef.current ? 3000 : 15000),
      shouldContinue: () => document.visibilityState !== 'hidden',
    })
    pollerRef.current = poller
    poller.now()
    const onVisibility = () => (document.visibilityState === 'hidden' ? poller.pause() : poller.now())
    document.addEventListener('visibilitychange', onVisibility)
    return () => { document.removeEventListener('visibilitychange', onVisibility); poller.stop() }
  }, [load])

  // Server back after an outage: refresh now rather than waiting out the error backoff.
  const { server } = useContext(AppContext)
  const serverUp = server.state !== 'offline' && server.state !== 'checking'
  useEffect(() => { if (serverUp) pollerRef.current?.now() }, [serverUp])

  // A new job from this page: look right away instead of waiting for the idle interval.
  useEffect(() => { if (activeJobId) pollerRef.current?.now() }, [activeJobId])

  const retry = async id => {
    setRetrying(id)
    try { await retryJob(id); await pollerRef.current?.now() }
    catch (nextError) { setError(nextError) }
    finally { setRetrying(null) }
  }

  return (
    <aside className="card recent" aria-labelledby="recent-title">
      <div className="recent-head">
        <h2 id="recent-title">Recent</h2>
        <button type="button" className="icon-button" onClick={() => pollerRef.current?.now()} aria-label="Refresh recent transcriptions" title="Refresh">
          <RefreshCw size={15} aria-hidden="true" />
        </button>
      </div>
      {jobs === null && !error && <Loading label="Loading recent transcriptions…" />}
      {error && <ErrorState error={error} what="Recent transcriptions" onRetry={() => pollerRef.current?.now()} compact />}
      {jobs && jobs.length === 0 && !error && (
        <EmptyState title="Nothing here yet">Recordings you transcribe show up here while they are worked on.</EmptyState>
      )}
      {jobs && jobs.length > 0 && (
        <ul className="recent-list">
          {jobs.map(job => {
            const input = job.input || {}
            return (
              <li key={job.id} className={`recent-item ${job.id === activeJobId ? 'is-current' : ''}`} aria-current={job.id === activeJobId ? 'true' : undefined}>
                <div className="recent-title">{input.title || 'Untitled recording'}</div>
                <div className="recent-meta">
                  <span className={`job-state state-${job.status}`}><StatusIcon status={job.status} /> {jobStatusLabel(job)}</span>
                  <span>{SOURCE[input.source] || 'Upload'}</span>
                  <time dateTime={job.created_at}>{new Date(job.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</time>
                </div>
                {job.status === 'running' && (
                  <div className="progress" role="progressbar" aria-label={`${input.title || 'Recording'} progress`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={job.progress || 0}>
                    <span style={{ width: `${Math.max(3, job.progress || 0)}%` }} />
                  </div>
                )}
                {job.error && <p className="recent-error">{job.error}</p>}
                <div className="recent-actions">
                  {job.status === 'failed' && (
                    <button type="button" className="link-button" onClick={() => retry(job.id)} disabled={retrying === job.id}>
                      {retrying === job.id ? 'Retrying…' : 'Try again'}
                    </button>
                  )}
                  {job.status === 'succeeded' && job.transcript_id && <Link to={`/t/${job.transcript_id}`}>Open transcript</Link>}
                </div>
              </li>
            )
          })}
        </ul>
      )}
    </aside>
  )
}
