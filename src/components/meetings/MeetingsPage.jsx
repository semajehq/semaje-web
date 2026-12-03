import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Bot, CalendarPlus, CheckCircle2, Clock, FileAudio, Search, Sparkles, Users } from 'lucide-react'
import { listTranscripts } from '../../utils/apiClient'
import { useMeetingBot } from '../../hooks/useMeetingBot'
import BotInviteForm, { BotNotConfigured, BotStatusNotes } from './BotInviteForm'
import BotRunList from './BotRunList'
import CalendarFeedsPanel from './CalendarFeedsPanel'

const channels = ['All', 'Sales', 'Customer calls', 'Internal', 'Research']

function looksLikeMeeting(row) {
  return row.source === 'meeting' || row.task === 'meeting' || /meeting|standup|sync|call|review/i.test(row.title || '')
}

export default function MeetingsPage() {
  const [q, setQ] = useState('')
  const [channel, setChannel] = useState('All')
  const [rows, setRows] = useState([])
  const [loading, setLoading] = useState(true)
  const bot = useMeetingBot()
  const botOff = bot.status?.configured === false
  const completedRuns = bot.runs.filter(run => run.state === 'complete').length

  // Reload the notebook when a bot run finishes so its transcript shows up without a page refresh.
  useEffect(() => {
    let alive = true
    setLoading(true)
    listTranscripts({ q, limit: 60 })
      .then(items => { if (alive) setRows(items.filter(looksLikeMeeting)) })
      .catch(() => {})
      .finally(() => { if (alive) setLoading(false) })
    return () => { alive = false }
  }, [q, completedRuns])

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
              <p className="eyebrow">Meetings</p>
              <h1 className="mt-2 text-3xl font-semibold tracking-tight">Meeting notebook</h1>
              <p className="mt-2 text-sm muted max-w-2xl">
                Capture calls, turn them into summaries and action items, then route notes to the right channel.
              </p>
            </div>
            <Link to="/" className="primary-button">
              <CalendarPlus size={16} /> Capture meeting
            </Link>
          </div>

          <div className="mt-5 grid gap-3 sm:grid-cols-3">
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
          </div>

          <div className="mt-5 flex flex-col md:flex-row gap-3">
            <div className="field-row flex-1">
              <Search size={16} style={{ color: 'var(--muted)' }} />
              <input className="field-input" placeholder="Search meetings, decisions, customers..." value={q} onChange={e => setQ(e.target.value)} />
            </div>
            <div className="flex gap-2 overflow-x-auto">
              {channels.map(item => (
                <button
                  key={item}
                  className="secondary-button whitespace-nowrap"
                  style={item === channel ? { borderColor: 'var(--accent)', color: 'var(--accent)' } : null}
                  onClick={() => setChannel(item)}
                >
                  {item}
                </button>
              ))}
            </div>
          </div>
        </div>

        <aside className="app-panel p-4 reveal-in stagger-1" aria-labelledby="bot-invite-heading">
          <div className="bot-radar mb-4" aria-hidden="true">
            <div className="bot-core">
              <Bot size={20} />
            </div>
          </div>
          <h2 id="bot-invite-heading" className="flex items-center gap-2 text-sm font-semibold"><Bot size={16} aria-hidden="true" /> Meeting bot</h2>
          {botOff ? <BotNotConfigured /> : (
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

      <section className="mt-5 grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] items-start empty:hidden">
        {(!botOff || bot.runs.length > 0 || bot.notice || bot.listFatal) && (
          <section className="app-panel p-5 reveal-in" aria-labelledby="bot-runs-heading">
            <h2 id="bot-runs-heading" className="font-semibold mb-3">Bot runs</h2>
            <BotRunList runs={bot.runs} loaded={bot.loaded} error={bot.listError} fatal={bot.listFatal} notice={bot.notice} onStart={bot.startRun} onCancel={bot.cancelRun} />
          </section>
        )}
        {/* Same read access as runs: unmount on 401/403 so cached feeds go away; remounting refetches. */}
        {!bot.listFatal && <CalendarFeedsPanel canAdd={!botOff} onRunsChanged={bot.refresh} onNotConfigured={bot.markNotConfigured} />}
      </section>

      <section className="mt-5 grid gap-3">
        {loading && <p className="text-sm muted">Loading meetings...</p>}
        {!loading && rows.length === 0 && (
          <div className="soft-panel p-8 text-center">
            <FileAudio size={28} className="mx-auto mb-3" style={{ color: 'var(--accent)' }} />
            <p className="text-sm muted">No meeting transcripts yet. Capture or upload a meeting to start building your notebook.</p>
          </div>
        )}
        {rows.map(row => (
          <Link key={row.id} to={`/t/${row.id}`} className="app-panel p-4 grid gap-3 md:grid-cols-[1fr_auto] md:items-center reveal-in">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <Sparkles size={15} style={{ color: 'var(--accent)' }} />
                <h2 className="font-semibold truncate">{row.title}</h2>
              </div>
              <p className="text-sm muted mt-1 truncate">{row.preview}</p>
              <p className="text-xs muted mt-2">{row.task} · {row.source} · {new Date(row.created_at).toLocaleString()}</p>
            </div>
            <div className="flex gap-2">
              <span className="secondary-button">Summary</span>
              <span className="secondary-button">Actions</span>
            </div>
          </Link>
        ))}
      </section>
    </main>
  )
}
