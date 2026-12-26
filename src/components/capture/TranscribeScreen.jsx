import { useContext, useEffect, useId, useState } from 'react'
import { Link } from 'react-router-dom'
import { AppContext } from '../../context/AppContext'
import TaskSelector from '../TaskSelector'
import DropZone from '../DropZone'
import OptionsBar from '../OptionsBar'
import LanguagePicker from '../LanguagePicker'
import TranscriptOutput from '../TranscriptOutput'
import LiveTranscription from '../LiveTranscription'
import CaptureActivity from './CaptureActivity'
import { useTranscribe } from '../../hooks/useTranscribe'
import { useRealtimeTranscribe } from '../../hooks/useRealtimeTranscribe'
import { findLanguage, useLanguageCatalog } from '../../hooks/useLanguageCatalog'
import { languageAvailability } from '../../utils/serviceStatus'
import { speakerLabelState } from '../../utils/modelState'
import PageHead from '../ui/PageHead'

const ENGINE_LABELS = { whisper: 'Whisper', omnilingual: 'Omnilingual', mms: 'MMS' }

/** Why a new transcription can't start right now, in words a person can act on. '' when it can. */
export function uploadBlockedReason({ serverState, selected, language, canAutoDetect, catalogLoaded }) {
  if (serverState === 'offline') return 'Transcribing needs the Semaje server, and it is offline right now.'
  if (!catalogLoaded) return ''
  if (selected && !languageAvailability(selected).transcribe) return `This server can't transcribe ${selected.name} yet: no speech engine for it is installed.`
  if (!language && !canAutoDetect) return 'Choose the language spoken first. Automatic detection needs Whisper, which is not running here.'
  return ''
}

export default function TranscribeScreen() {
  const { account, server } = useContext(AppContext)
  const languages = useLanguageCatalog()
  const {
    transcript, status, error, loading, task, changeTask, options, setOptions,
    handleFile, savedId, jobId, language, setLanguage, engine, setEngine,
  } = useTranscribe()
  const realtime = useRealtimeTranscribe()
  const [mode, setMode] = useState('upload')
  const tabsId = useId()

  // Engines this server actually runs, from the STT service via /api/languages.
  const installedKey = (languages.catalog?.available || server.engines.map(e => e.name)).join(',')
  const installed = installedKey ? installedKey.split(',') : []
  const canAutoDetect = installed.includes('whisper')
  const selected = findLanguage(languages.catalog, language)

  // A remembered engine that is no longer installed would silently fail; fall back to automatic.
  useEffect(() => {
    if (languages.catalog && engine !== 'auto' && !installed.includes(engine)) setEngine('auto')
  }, [languages.catalog, engine, installedKey, setEngine]) // eslint-disable-line react-hooks/exhaustive-deps

  // Server back after an outage: fetch the language list again instead of leaving the error up.
  const serverUp = server.state !== 'offline' && server.state !== 'checking'
  useEffect(() => { if (serverUp && languages.error) languages.reload() }, [serverUp]) // eslint-disable-line react-hooks/exhaustive-deps

  const blockedReason = uploadBlockedReason({
    serverState: server.state, selected, language, canAutoDetect, catalogLoaded: !!languages.catalog,
  })
  const labelsWanted = task === 'diarization' || options.speakerLabels === true
  const labelState = speakerLabelState(server.health)
  const speechWaiting = server.state === 'speech-offline'

  const live = {
    isRecording: realtime.isRecording,
    isProcessing: false,
    segments: realtime.segments,
    error: realtime.error,
    savedId: realtime.savedId,
    startRecording: () => realtime.start({ mode: 'dictation', title: `${account.workspaceName} dictation`, language }),
    stopRecording: realtime.stop,
    clearSegments: realtime.clear,
  }
  const switchMode = next => {
    if (next !== 'live' && live.isRecording) live.stopRecording()
    setMode(next)
  }

  const tab = (id, label) => (
    <button
      type="button" role="tab" id={`${tabsId}-${id}`} aria-controls={`${tabsId}-${id}-panel`}
      aria-selected={mode === id} tabIndex={mode === id ? 0 : -1} className="segmented-option"
      onClick={() => switchMode(id)}
      onKeyDown={event => {
        if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
          const next = mode === 'upload' ? 'live' : 'upload'
          switchMode(next)
          document.getElementById(`${tabsId}-${next}`)?.focus()
        }
      }}
    >{label}</button>
  )

  return (
    <>
    <PageHead id="transcribe-title" title="Transcribe" lede="Add a recording or talk into your microphone, and Semaje writes down what was said." />
    <main className="page">
      <div className="transcribe-layout">
        <section className="card transcribe-card" aria-labelledby="transcribe-title">
          <div className="segmented" role="tablist" aria-label="How to transcribe">
            {tab('upload', 'Upload a recording')}
            {tab('live', 'Use the microphone')}
          </div>

          {mode === 'upload' && (
            <div className="stack" role="tabpanel" id={`${tabsId}-upload-panel`} aria-labelledby={`${tabsId}-upload`}>
              <LanguagePicker languages={languages} language={language} onLanguage={setLanguage} canAutoDetect={canAutoDetect} disabled={loading} />
              <DropZone onFile={handleFile} busy={loading} disabled={!!blockedReason} blockedReason={blockedReason} />
              {speechWaiting && !blockedReason && (
                <p className="field-hint is-warning">The speech engine isn't answering yet. You can still upload; the transcription starts when it is back.</p>
              )}

              <details className="more-options">
                <summary>More options</summary>
                <div className="stack">
                  <TaskSelector task={task} onTaskChange={changeTask} />
                  <OptionsBar task={task} options={options} onChange={setOptions} />
                  {labelsWanted && labelState === 'off' && (
                    <p className="field-hint is-warning">This server can't tell speakers apart yet, so the transcript won't say who is talking. <Link className="underline" to="/settings/models?engine=diarization">Download a speaker model</Link></p>
                  )}
                  {labelsWanted && labelState === 'on' && (
                    <label className="field">
                      <span className="field-label">How many people speak?</span>
                      <select className="speaker-count" value={options.speakerCount || ''} disabled={loading}
                        onChange={event => setOptions(prev => ({ ...prev, speakerCount: event.target.value ? Number(event.target.value) : undefined }))}>
                        <option value="">Work it out</option>
                        {Array.from({ length: 9 }, (_, i) => i + 2).map(n => <option key={n} value={n}>{n}</option>)}
                      </select>
                      <span className="field-hint">Speaker labels are more reliable when you know the number.</span>
                    </label>
                  )}
                  {installed.length > 1 && (
                    <fieldset className="field">
                      <legend className="field-label">Speech engine</legend>
                      <div className="choice-row">
                        {['auto', ...installed].map(id => (
                          <label key={id} className="choice-pill">
                            <input type="radio" name="engine" value={id} checked={engine === id} onChange={() => setEngine(id)} disabled={loading} />
                            <span>{id === 'auto' ? 'Best for the language' : ENGINE_LABELS[id] || id}</span>
                          </label>
                        ))}
                      </div>
                    </fieldset>
                  )}
                </div>
              </details>

              {(loading || transcript || error) && (
                <TranscriptOutput transcript={transcript} status={status} error={error} loading={loading} savedId={savedId} />
              )}
            </div>
          )}

          {mode === 'live' && (
            <div role="tabpanel" id={`${tabsId}-live-panel`} aria-labelledby={`${tabsId}-live`}>
              <LiveTranscription liveTranscribe={live} blockedReason={server.state === 'offline' ? 'The microphone needs the Semaje server, and it is offline right now.' : ''} />
            </div>
          )}
        </section>
        <CaptureActivity activeJobId={jobId} />
      </div>
    </main>
    </>
  )
}
