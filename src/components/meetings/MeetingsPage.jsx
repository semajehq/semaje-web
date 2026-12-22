import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Bot, CalendarPlus, CheckCircle2, Clock, FileAudio, Search, Sparkles, Users } from 'lucide-react'
import { EmptyState, ErrorState, Loading } from '../ui/States'
import { useContext } from 'react'
import { AppContext } from '../../context/AppContext'
import { listTranscripts } from '../../utils/apiClient'
import { useMeetingBot } from '../../hooks/useMeetingBot'
import BotInviteForm, { BotNotConfigured, BotStatusNotes } from './BotInviteForm'
import BotRunList from './BotRunList'
import CalendarFeedsPanel from './CalendarFeedsPanel'

function looksLikeMeeting(row) {
  return row.source === 'meeting' || row.task === 'meeting' || /meeting|standup|sync|call|review/i.test(row.title || '')
}

export default function MeetingsPage() {
  const { server } = useContext(AppContext)
  const offline = server.state === 'offline'
  const [q, setQ] = useState('')
  const [rows, setRows] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [attempt, setAttempt] = useState(0)
  const bot = useMeetingBot()
  const botOff = bot.status?.configured === false
  const completedRuns = bot.runs.filter(run => run.state === 'complete').length

  // Reload the notebook when a bot run finishes so its transcript shows up without a page refresh.
  useEffect(() => {
    let alive = true
    setLoading(true); setError(null)
    listTranscripts({ q, limit: 60 })
      .then(items => { if (alive) setRows(items.filter(looksLikeMeeting)) })
      .catch(err => { if (alive) { setRows([]); setError(err) } })
      .finally(() => { if (alive) setLoading(false) })
    return () => { alive = false }
  }, [q, completedRuns, attempt, offline])

  const stats = useMemo(() => {
    const total = rows.length
    const completed = rows.filter(row => row.status === 'complete').length
    const thisWeek = rows.filter(row => Date.now() - new Date(row.created_at).getTime() < 7 * 86400_000).length
    return { total, completed, thisWeek }
  }, [rows])

  return (
    <main className="flex-1 w-full max-w-7xl mx-auto px-4 sm:px-6 py-6 lg:py-8">
      <section className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_20rem] items-start">
        <div className="app-panel signal-card p-5 sm:p-6 reveal-in">
          <div className="flex flex-col md:flex-row md:items-start md:justify-between gap-4">
            <div>
              <h1 className="text-3xl font-semibold tracking-tight">Meetings</h1>
              <p className="mt-2 text-sm muted max-w-2xl">
                Transcripts of your calls in one place. Upload a recording, or invite the meeting bot if it is set up.
              </p>
            </div>
            <Link to="/" className="primary-button">
              <CalendarPlus size={16} aria-hidden="true" /> Upload a meeting
            </Link>
          </div>

          {!error && !loading && <div className="mt-5 grid gap-3 sm:grid-cols-3">
            {[
              ['Meetings', stats.total, Users],
              ['Completed notes', stats.completed, CheckCircle2],
              ['This week', stats.thisWeek, Clock],
            ].map(([label, value, Icon]) => (
              <div key={label} className="soft-panel p-4">
                <Icon size={17} style={{ color: 'var(--accent)' }} />
                <div className="mt-3 text-2xl font-semibold">{value}</div>
                <div className="text-xs muted">{label}</div>
              </div>
            ))}
          </div>}

          <div className="mt-5 flex flex-col md:flex-row gap-3">
            <div className="field-row flex-1">
              <Search size={16} style={{ color: 'var(--muted)' }} aria-hidden="true" />
              <input type="search" disabled={offline} aria-label="Search meetings" className="field-input" placeholder="Search meeting transcripts…" value={q} onChange={e => setQ(e.target.value)} />
            </div>
          </div>
        </div>

        <aside className="app-panel p-4 reveal-in stagger-1" aria-labelledby="bot-invite-heading">
          <h2 id="bot-invite-heading" className="flex items-center gap-2 text-sm font-semibold"><Bot size={16} aria-hidden="true" /> Meeting bot</h2>
          {offline ? <p className="mt-2 text-sm muted">The meeting bot can't be checked or invited while the server is offline.</p> : botOff ? <BotNotConfigured /> : (
            <>
              <p className="mt-2 text-xs muted">
                Send a visible notetaker to a Meet, Teams, or Zoom call. The host admits it, it records the audio, and semaje transcribes it here.
              </p>
              <BotStatusNotes status={bot.status} statusError={bot.statusError} />
              <BotInviteForm status={bot.status} onCreate={bot.createRun} />
            </>
          )}
        </aside>
      </section>

      {!offline && <section className="mt-5 grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] items-start empty:hidden">
        {(!botOff || bot.runs.length > 0 || bot.notice || bot.listFatal) && (
          <section className="app-panel p-5 reveal-in" aria-labelledby="bot-runs-heading">
            <h2 id="bot-runs-heading" className="font-semibold mb-3">Bot runs</h2>
            <BotRunList runs={bot.runs} loaded={bot.loaded} error={bot.listError} fatal={bot.listFatal} notice={bot.notice} onStart={bot.startRun} onCancel={bot.cancelRun} />
          </section>
        )}
        {/* Same read access as runs: unmount on 401/403 so cached feeds go away; remounting refetches. */}
        {!bot.listFatal && <CalendarFeedsPanel canAdd={!botOff} onRunsChanged={bot.refresh} onNotConfigured={bot.markNotConfigured} />}
      </section>}

      <section className="mt-5 grid gap-3">
        {loading && <Loading label="Loading meeting transcripts…" />}
        {!loading && error && <ErrorState error={error} what="Meeting transcripts" onRetry={() => setAttempt(n => n + 1)} />}
        {!loading && !error && rows.length === 0 && (
          <EmptyState icon={FileAudio} title={q ? 'No meetings match your search' : 'No meeting transcripts yet'}>
            {q ? 'Try other words.' : 'Upload a meeting recording to see it here.'}
          </EmptyState>
        )}
        {rows.map(row => (
          <Link key={row.id} to={`/t/${row.id}`} className="app-panel p-4 grid gap-3 md:grid-cols-[1fr_auto] md:items-center reveal-in">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <Sparkles size={15} style={{ color: 'var(--accent)' }} aria-hidden="true" />
                <h2 className="font-semibold truncate">{row.title}</h2>
              </div>
              <p className="text-sm muted mt-1 truncate">{row.preview}</p>
              <p className="text-xs muted mt-2">{row.task} · {row.source} · {new Date(row.created_at).toLocaleString()}</p>
            </div>

          </Link>
        ))}
      </section>
    </main>
  )
}
