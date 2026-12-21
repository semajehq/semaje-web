import { useId, useMemo, useRef, useState } from 'react'
import { ChevronDown, Search } from 'lucide-react'
import { ErrorState, Loading } from './ui/States'
import { catalogSummary, languageAvailability, searchLanguages } from '../utils/serviceStatus'
import { findLanguage } from '../hooks/useLanguageCatalog'

const AUTO = { code: '', name: 'Detect automatically' }

/**
 * Spoken-language chooser. Keyboard: type to filter, ↑/↓ to move, Enter to choose, Esc to close.
 * It never claims more than the server reports: each language shows whether it can be
 * transcribed here, and the list says how many of the listed languages that is.
 */
export default function LanguagePicker({ languages, language, onLanguage, canAutoDetect, disabled }) {
  const { catalog, error, loading, reload } = languages
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const inputRef = useRef(null)
  const id = useId()
  const listId = `${id}-list`
  const hintId = `${id}-hint`

  const selected = findLanguage(catalog, language)
  const summary = catalogSummary(catalog)
  const options = useMemo(() => {
    const found = searchLanguages(catalog?.languages, query, 60)
    return canAutoDetect && !query ? [AUTO, ...found] : found
  }, [catalog, query, canAutoDetect])

  if (loading) return <div className="field"><span className="field-label">Language spoken</span><Loading label="Loading the language list…" /></div>
  if (error) {
    return (
      <div className="field">
        <span className="field-label">Language spoken</span>
        <ErrorState error={error} what="The language list" onRetry={reload} compact />
      </div>
    )
  }

  const choose = option => {
    onLanguage(option.code)
    setOpen(false)
    setQuery('')
  }
  const onKeyDown = event => {
    if (event.key === 'ArrowDown') { event.preventDefault(); setOpen(true); setActive(i => Math.min(i + 1, options.length - 1)) }
    else if (event.key === 'ArrowUp') { event.preventDefault(); setActive(i => Math.max(i - 1, 0)) }
    else if (event.key === 'Enter' && open && options[active]) { event.preventDefault(); choose(options[active]) }
    else if (event.key === 'Escape') { setOpen(false); setQuery('') }
  }

  const availability = languageAvailability(selected)
  const shown = selected ? selected.name : canAutoDetect ? AUTO.name : ''

  return (
    <div className="field">
      <label className="field-label" htmlFor={id}>Language spoken</label>
      <div className="combo">
        <Search size={15} className="combo-icon" aria-hidden="true" />
        <input
          ref={inputRef}
          id={id}
          className="combo-input"
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-describedby={hintId}
          aria-activedescendant={open && options[active] ? `${id}-opt-${active}` : undefined}
          placeholder={canAutoDetect ? 'Detect automatically' : 'Choose a language'}
          value={open ? query : shown}
          disabled={disabled}
          onFocus={() => { setOpen(true); setQuery(''); setActive(0) }}
          onBlur={() => setTimeout(() => setOpen(false), 120)}
          onChange={event => { setQuery(event.target.value); setActive(0); setOpen(true) }}
          onKeyDown={onKeyDown}
        />
        <ChevronDown size={15} className="combo-caret" aria-hidden="true" />
        {open && (
          <ul id={listId} className="combo-list" role="listbox" aria-label="Languages">
            {options.map((option, index) => {
              const runnable = option === AUTO || (option.engines || []).length > 0
              return (
                <li
                  key={option.code || 'auto'}
                  id={`${id}-opt-${index}`}
                  role="option"
                  aria-selected={option.code === (selected?.code || '')}
                  className={`combo-option ${index === active ? 'is-active' : ''} ${runnable ? '' : 'is-unavailable'}`}
                  onMouseDown={event => { event.preventDefault(); choose(option) }}
                  onMouseEnter={() => setActive(index)}
                >
                  <span>{option.name}</span>
                  <small>{option === AUTO ? 'Whisper guesses the language' : runnable ? '' : 'Not installed here'}</small>
                </li>
              )
            })}
            {!options.length && <li className="combo-empty" role="option" aria-disabled="true" aria-selected="false">No language called “{query}”. Try another spelling or its code.</li>}
          </ul>
        )}
      </div>
      <p id={hintId} className={`field-hint ${selected && !availability.transcribe ? 'is-warning' : ''}`}>
        {selected && !availability.transcribe
          ? `${selected.name} is in the language list, but this server has no speech engine installed for it, so it can't be transcribed here yet.`
          : selected
            ? `${availability.label}.`
            : canAutoDetect
              ? `Pick the language if you know it; detection only works for languages Whisper knows. ${summary.transcribable.toLocaleString()} of ${summary.listed.toLocaleString()} listed languages can be transcribed on this server.`
              : `Choose the language. ${summary.transcribable.toLocaleString()} of ${summary.listed.toLocaleString()} listed languages can be transcribed on this server.`}
      </p>
    </div>
  )
}
