import { useId, useRef, useState } from 'react'
import { FileAudio, Upload } from 'lucide-react'

/**
 * Drag a file here or press the button to choose one. A real <button>, so keyboard and
 * screen-reader users get the same path. `blockedReason` explains why it is disabled.
 */
export default function DropZone({ onFile, disabled, busy = false, blockedReason = '' }) {
  const [dragging, setDragging] = useState(false)
  const [fileName, setFileName] = useState('')
  const inputRef = useRef(null)
  const hintId = useId()
  const off = disabled || busy

  const take = file => {
    if (!file || off) return
    setFileName(file.name)
    onFile(file)
  }

  return (
    <div
      className={`drop ${dragging ? 'is-dragging' : ''} ${off ? 'is-disabled' : ''}`}
      onDragOver={event => { event.preventDefault(); if (!off) setDragging(true) }}
      onDragLeave={() => setDragging(false)}
      onDrop={event => { event.preventDefault(); setDragging(false); take(event.dataTransfer.files[0]) }}
    >
      <input ref={inputRef} type="file" accept="audio/*,video/*" className="sr-only" tabIndex={-1} aria-hidden="true"
        onChange={event => { take(event.target.files[0]); event.target.value = '' }} />
      <span className="drop-icon" aria-hidden="true">{fileName ? <FileAudio size={22} /> : <Upload size={22} />}</span>
      <button type="button" className="primary-button" disabled={off} aria-describedby={hintId} onClick={() => inputRef.current?.click()}>
        {busy ? 'Working on it…' : fileName ? 'Choose another recording' : 'Choose a recording'}
      </button>
      <p id={hintId} className="drop-hint">
        {blockedReason || (fileName && !busy ? `Last file: ${fileName}` : 'or drag an audio or video file here (MP3, WAV, M4A, OGG, FLAC, MP4)')}
      </p>
    </div>
  )
}
