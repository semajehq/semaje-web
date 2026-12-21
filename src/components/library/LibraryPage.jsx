import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  ArrowUpRight, Bookmark, Bot, CalendarRange, Check, ChevronRight, Database,
  FileAudio, Filter, Folder, FolderPlus, Hash, LoaderCircle, Mic, Plus, Radio,
  Save, Search, Sparkles, Trash2, Users, X,
} from 'lucide-react'
import ReactMarkdown from 'react-markdown'
import {
  askKnowledge, deleteCollection, deleteSavedSearch, listCollections, listSavedSearches,
  saveCollection, saveSearch, searchKnowledge, updateTranscript,
} from '../../utils/apiClient'
import { EmptyState, ErrorState, Loading } from '../ui/States'
import { useContext } from 'react'
import { AppContext } from '../../context/AppContext'

const SOURCE_ICON = {
  upload: FileAudio, live: Radio, meeting: Users, dictation: Mic, folder: Folder,
  api: Database, desktop: Radio, extension: Mic,
}
const emptyFilters = { q: '', mode: 'keyword', source: '', task: '', speaker: '', tags: '', collectionId: '', dateFrom: '', dateTo: '' }

const formatTime = seconds => seconds == null ? '' : `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`

export default function LibraryPage() {
  const { server } = useContext(AppContext)
  const offline = server.state === 'offline'
  const [filters, setFilters] = useState(emptyFilters)
  const [rows, setRows] = useState([])
  const [collections, setCollections] = useState([])
  const [savedSearches, setSavedSearches] = useState([])
  const [selected, setSelected] = useState(new Set())
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [navError, setNavError] = useState(null)
  const [actionError, setActionError] = useState('')
  const [askError, setAskError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const [collectionName, setCollectionName] = useState('')
  const [saveName, setSaveName] = useState('')
  const [bulkCollection, setBulkCollection] = useState('')
  const [bulkTags, setBulkTags] = useState('')
  const [question, setQuestion] = useState('')
  const [answer, setAnswer] = useState(null)
  const [asking, setAsking] = useState(false)

  const reloadNavigation = async () => {
    const [nextCollections, nextSaved] = await Promise.all([listCollections(), listSavedSearches()])
    setCollections(nextCollections); setSavedSearches(nextSaved)
  }

  useEffect(() => { reloadNavigation().then(() => setNavError(null)).catch(setNavError) }, [attempt])

  useEffect(() => {
    let alive = true
    const timer = setTimeout(() => {
      setLoading(true); setError(null)
      searchKnowledge(filters)
        .then(next => { if (alive) setRows(next) })
        .catch(err => { if (alive) { setRows([]); setError(err) } })
        .finally(() => { if (alive) setLoading(false) })
    }, filters.q ? 280 : 0)
    return () => { alive = false; clearTimeout(timer) }
  }, [filters, attempt])

  const retry = () => setAttempt(n => n + 1)
  // When the server comes back, load again instead of leaving the error up.
  useEffect(() => { if (server.state !== 'offline' && server.state !== 'checking') setAttempt(n => n + 1) }, [server.state === 'offline']) // eslint-disable-line react-hooks/exhaustive-deps
  const filtered = Object.entries(filters).some(([key, value]) => key !== 'mode' && value)
  /** Run a sidebar/bulk action; show a short message instead of an unhandled rejection. */
  const act = fn => async (...args) => {
    setActionError('')
    try { await fn(...args) } catch (err) { setActionError(err.message) }
  }

  const selectedRows = useMemo(() => rows.filter(row => selected.has(row.id)), [rows, selected])

  const updateFilter = (key, value) => setFilters(current => ({ ...current, [key]: value }))
  const toggleSelected = id => setSelected(current => {
    const next = new Set(current)
    if (next.has(id)) next.delete(id); else next.add(id)
    return next
  })

  const createCollection = act(async event => {
    event.preventDefault()
    if (!collectionName.trim()) return
    await saveCollection(collectionName.trim())
    setCollectionName('')
    await reloadNavigation()
  })

  const removeCollection = act(async id => {
    await deleteCollection(id)
    if (filters.collectionId === id) updateFilter('collectionId', '')
    await reloadNavigation()
  })

  const createSavedSearch = act(async event => {
    event.preventDefault()
    if (!saveName.trim()) return
    await saveSearch(saveName.trim(), filters)
    setSaveName('')
    await reloadNavigation()
  })

  const applyBulk = act(async () => {
    const patch = {}
    if (bulkCollection) patch.collectionId = bulkCollection
    if (bulkTags.trim()) patch.tags = bulkTags.split(',').map(tag => tag.trim()).filter(Boolean)
    if (!Object.keys(patch).length || !selectedRows.length) return
    await Promise.all(selectedRows.map(row => updateTranscript(row.id, patch)))
    setSelected(new Set()); setBulkTags('')
    setRows(await searchKnowledge(filters)); await reloadNavigation()
  })

  const ask = async event => {
    event.preventDefault()
    if (!question.trim()) return
    setAsking(true); setAskError(''); setAnswer(null)
    try {
      setAnswer(await askKnowledge({
        question: question.trim(),
        transcriptIds: selected.size ? [...selected] : undefined,
        collectionId: !selected.size && filters.collectionId ? filters.collectionId : undefined,
      }))
    } catch (err) { setAskError(err.message) }
    finally { setAsking(false) }
  }

  return (
    <main className="page library-page">
      <section className="knowledge-main library-main">
        <header className="knowledge-header">
          <div>
            <h1>Library</h1>
            <p className="lede">Every transcript you've saved. Search the words, or search by meaning.</p>
          </div>
          <div className="search-mode" role="group" aria-label="Search type">
            {[['keyword', 'Exact words'], ['semantic', 'By meaning']].map(([mode, label]) => <button type="button" key={mode} aria-pressed={filters.mode === mode} data-active={filters.mode === mode} disabled={offline} onClick={() => updateFilter('mode', mode)}>{label}</button>)}
          </div>
        </header>

        <div className="knowledge-search">
          <Search size={19} aria-hidden="true" />
          <input type="search" disabled={offline} aria-label="Search transcripts" value={filters.q} onChange={event => updateFilter('q', event.target.value)} placeholder={filters.mode === 'semantic' ? 'Describe what was discussed…' : 'Search your transcripts…'} />
          {filters.q && <button type="button" aria-label="Clear search" onClick={() => updateFilter('q', '')}><X size={15} aria-hidden="true" /></button>}
        </div>

        <details className="library-filters">
          <summary>Filters{filtered ? ' (on)' : ''}</summary>
        <fieldset disabled={offline} className="filter-strip">
          <Filter size={14} aria-hidden="true" />
          <select aria-label="Source" value={filters.source} onChange={event => updateFilter('source', event.target.value)}><option value="">All sources</option><option value="meeting">Meetings</option><option value="upload">Uploads</option><option value="folder">Watch folder</option><option value="api">API</option><option value="extension">Extension</option><option value="desktop">Desktop</option><option value="dictation">Dictation</option><option value="live">Live</option></select>
          <select aria-label="Kind of transcript" value={filters.task} onChange={event => updateFilter('task', event.target.value)}><option value="">All tasks</option><option value="transcription">Transcript</option><option value="meeting">Meeting notes</option><option value="summary">Summary</option><option value="interview">Interview</option></select>
          <label><Users size={13} /><input aria-label="Speaker" value={filters.speaker} onChange={event => updateFilter('speaker', event.target.value)} placeholder="Speaker" /></label>
          <label><Hash size={13} /><input aria-label="Tags" value={filters.tags} onChange={event => updateFilter('tags', event.target.value)} placeholder="Tags" /></label>
          <label><CalendarRange size={13} /><input type="date" aria-label="From date" value={filters.dateFrom} onChange={event => updateFilter('dateFrom', event.target.value)} /></label>
          <button type="button" className="filter-clear" onClick={() => setFilters(emptyFilters)}>Clear filters</button>
        </fieldset>
        </details>

        {!!selected.size && (
          <div className="bulk-strip">
            <Check size={14} /><span>{selected.size} selected</span>
            <select value={bulkCollection} onChange={event => setBulkCollection(event.target.value)}><option value="">Move to collection</option>{collections.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select>
            <input value={bulkTags} onChange={event => setBulkTags(event.target.value)} placeholder="tag, tag" />
            <button onClick={applyBulk}>Apply</button>
          </div>
        )}

        {!error && !loading && rows.length > 0 && (
          <div className="result-summary" role="status"><span>{rows.length} transcript{rows.length === 1 ? '' : 's'}</span></div>
        )}

        <div className="knowledge-results">
          {loading && <Loading label="Searching your transcripts…" className="m-6" />}
          {!loading && error && <ErrorState error={error} what="Your transcripts" onRetry={retry} />}
          {!loading && !error && rows.length === 0 && (filtered
            ? <EmptyState icon={Search} title="No transcripts match" action={<button type="button" className="quiet-button" onClick={() => setFilters(emptyFilters)}>Clear filters</button>}>Try fewer words or remove a filter.</EmptyState>
            : <EmptyState icon={FileAudio} title="Your Library is empty" action={<Link to="/" className="primary-button">Transcribe a recording</Link>}>Transcripts appear here once you transcribe something.</EmptyState>)}
          {!loading && !error && rows.map(row => {
            const Icon = SOURCE_ICON[row.source] || FileAudio
            return (
              <article className="knowledge-result" key={row.id} data-selected={selected.has(row.id)}>
                <button className="result-check" onClick={() => toggleSelected(row.id)} aria-label={`Select ${row.title}`}>{selected.has(row.id) && <Check size={12} />}</button>
                <div className="result-source"><Icon size={15} /><span>{row.source}</span></div>
                <div className="result-copy">
                  <Link to={`/t/${row.id}${row.location?.startSec != null ? `?at=${row.location.startSec}` : ''}`}><h2>{row.title}</h2></Link>
                  <p>{row.location?.excerpt || row.text?.slice(0, 220)}</p>
                  <div>{row.collection_name && <span><Folder size={11} /> {row.collection_name}</span>}{(row.tags || []).map(tag => <span key={tag}>#{tag}</span>)}<time>{new Date(row.created_at).toLocaleDateString()}</time></div>
                </div>
                {row.location?.startSec != null && <Link className="result-time" to={`/t/${row.id}?at=${row.location.startSec}`}>{formatTime(row.location.startSec)} <ChevronRight size={12} /></Link>}
                <Link className="result-open" to={`/t/${row.id}`}><ArrowUpRight size={15} /></Link>
              </article>
            )
          })}
        </div>
      </section>

      <details className="card library-panel knowledge-nav">
        <summary>Collections and saved views</summary>
        <fieldset disabled={offline} className="library-fieldset">
        <button className="collection-link" data-active={!filters.collectionId} onClick={() => updateFilter('collectionId', '')}>
          <Folder size={14} aria-hidden="true" /><span>All transcripts</span>{!error && !loading && !filters.collectionId && <strong>{rows.length}</strong>}
        </button>
        <div className="nav-section-title">Collections</div>
        {collections.map(collection => (
          <div className="collection-row" key={collection.id}>
            <button className="collection-link" data-active={filters.collectionId === collection.id} onClick={() => updateFilter('collectionId', collection.id)}>
              <i style={{ background: collection.color }} /><span>{collection.name}</span><strong>{collection.transcript_count}</strong>
            </button>
            <button type="button" onClick={() => removeCollection(collection.id)} title="Delete collection" aria-label={`Delete collection ${collection.name}`}><X size={12} aria-hidden="true" /></button>
          </div>
        ))}
        <form className="nav-create" onSubmit={createCollection}>
          <FolderPlus size={14} aria-hidden="true" /><input aria-label="New collection name" value={collectionName} onChange={event => setCollectionName(event.target.value)} placeholder="New collection" />
          <button title="Create collection" aria-label="Create collection"><Plus size={13} aria-hidden="true" /></button>
        </form>

        <div className="nav-section-title">Saved views</div>
        {savedSearches.map(saved => (
          <div className="collection-row" key={saved.id}>
            <button className="collection-link" onClick={() => setFilters({ ...emptyFilters, ...saved.query })}>
              <Bookmark size={13} /><span>{saved.name}</span>
            </button>
            <button type="button" onClick={act(async () => { await deleteSavedSearch(saved.id); await reloadNavigation() })} title="Delete saved view" aria-label={`Delete saved view ${saved.name}`}><X size={12} aria-hidden="true" /></button>
          </div>
        ))}
        <form className="nav-create" onSubmit={createSavedSearch}>
          <Save size={14} aria-hidden="true" /><input aria-label="Name for this view" value={saveName} onChange={event => setSaveName(event.target.value)} placeholder="Save current view" />
          <button title="Save view" aria-label="Save view"><Plus size={13} aria-hidden="true" /></button>
        </form>
        </fieldset>
        {navError && <ErrorState error={navError} what="Collections" compact />}
        {actionError && <p className="field-hint is-warning" role="alert">{actionError}</p>}
      </details>

      <details className="card library-panel ask-panel">
        <summary>Ask a question about your transcripts</summary>
        <p className="field-hint">Answers come from the local AI model on your server and cite the transcripts they used.</p>
        <div className="ask-heading"><Bot size={17} aria-hidden="true" /><div><span>Ask about your transcripts</span><small>{selected.size ? `Using the ${selected.size} you selected` : filters.collectionId ? 'Using this collection' : 'Using the closest matches'}</small></div></div>
        <form onSubmit={ask}>
          <fieldset disabled={offline} className="library-fieldset">
          <textarea aria-label="Your question" value={question} onChange={event => setQuestion(event.target.value)} placeholder="What did we decide about the launch?" />
          <button disabled={asking || !question.trim() || !!error}>{asking ? <LoaderCircle className="animate-spin" size={15} aria-hidden="true" /> : <Sparkles size={15} aria-hidden="true" />} {asking ? 'Thinking…' : 'Ask'}</button>
          </fieldset>
        </form>
        {askError && <p className="field-hint is-warning" role="alert">{askError}</p>}
        {answer && (
          <div className="answer-sheet">
            <ReactMarkdown>{answer.answer}</ReactMarkdown>
            <div className="answer-citations">
              {answer.citations.map((citation, index) => (
                <Link key={`${citation.transcriptId}-${index}`} to={`/t/${citation.transcriptId}${citation.startSec != null ? `?at=${citation.startSec}` : ''}`}>
                  <span>[{index + 1}]</span><strong>{citation.title}</strong><small>{citation.startSec == null ? '' : formatTime(citation.startSec)}</small>
                </Link>
              ))}
            </div>
          </div>
        )}
      </details>
    </main>
  )
}
