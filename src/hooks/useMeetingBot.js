import { useCallback, useEffect, useRef, useState } from 'react'
import {
  cancelMeetingBotRun, createMeetingBotRun, getMeetingBotStatus, isMeetingBotNotConfigured,
  listMeetingBotRuns, startMeetingBotRun,
} from '../utils/apiClient'
import { createAuthGeneration, isFatalListError, listShouldContinue, reconcileActionError, runTitle } from '../utils/meetingBot'
import { backoffDelay, createPoller } from '../utils/poller'

const pageHidden = () => typeof document !== 'undefined' && document.hidden

/**
 * Meeting bot status + runs with polling: every 5 s while any run can change and the page is
 * visible, one request at a time; failed list requests retry with backoff (5 s up to 60 s).
 * Local changes (create/start/cancel) bump an epoch so a list response already in flight cannot
 * overwrite them with older data. Every async callback checks the effect-local `alive` flag of the
 * effect that started it, so a Strict Mode replay cannot apply a stale first response.
 */
export function useMeetingBot() {
  const [status, setStatus] = useState(null)
  const [statusError, setStatusError] = useState('')
  const [runs, setRuns] = useState([])
  const [loaded, setLoaded] = useState(false)
  const [listError, setListError] = useState('')
  const [listFatal, setListFatal] = useState(false)
  const [notice, setNotice] = useState(null)
  const fatalRef = useRef(false)
  const runsRef = useRef([])
  const everLoadedRef = useRef(false)
  const epochRef = useRef(0)
  const pollerRef = useRef(null)
  const authRef = useRef(null)
  if (!authRef.current) authRef.current = createAuthGeneration()

  const applyRuns = useCallback(next => {
    runsRef.current = next
    setRuns(next)
  }, [])

  const markNotConfigured = useCallback(() => {
    setStatus(current => ({ reachable: false, googleSignedIn: false, busy: false, ...current, configured: false }))
  }, [])

  useEffect(() => {
    let alive = true
    everLoadedRef.current = false
    fatalRef.current = false
    const poller = createPoller({
      interval: backoffDelay,
      tick: async () => {
        const epoch = epochRef.current
        const data = await listMeetingBotRuns()
        if (!alive || epoch !== epochRef.current) return
        everLoadedRef.current = true
        applyRuns(data.runs)
        setLoaded(true)
        setListError('')
        if (data.botConfigured === false) markNotConfigured()
      },
      shouldContinue: ({ failures }) => listShouldContinue({
        everLoaded: everLoadedRef.current, failures, runs: runsRef.current, hidden: pageHidden(), fatal: fatalRef.current,
      }),
      onError: error => {
        if (!alive) return
        if (isFatalListError(error)) {
          // Access is gone: stop polling and stop showing meeting data the user can no longer see.
          fatalRef.current = true
          authRef.current.revoke()
          setListFatal(true)
          epochRef.current += 1
          applyRuns([])
        }
        setListError(error.message)
      },
      onSuccess: () => { if (alive) { fatalRef.current = false; setListFatal(false) } },
    })
    pollerRef.current = poller

    getMeetingBotStatus()
      .then(next => { if (alive) { setStatus(next); setStatusError('') } })
      .catch(error => { if (alive) setStatusError(error.message) })
    poller.now()

    const onVisibility = () => {
      if (pageHidden()) poller.pause()
      // One refresh on every return to the tab (a long-failed transcription can still recover);
      // after that, listShouldContinue decides whether periodic polling resumes.
      else if (!fatalRef.current) poller.now()
    }
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      alive = false
      poller.stop()
      if (pollerRef.current === poller) pollerRef.current = null
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [applyRuns, markNotConfigured])

  /** Fetch the list now (e.g. a calendar feed just created runs). Joins an in-flight request. */
  const refresh = useCallback(() => {
    epochRef.current += 1
    return pollerRef.current?.now()
  }, [])

  const upsertRun = useCallback(run => {
    if (!run) return
    epochRef.current += 1
    const exists = runsRef.current.some(item => item.id === run.id)
    applyRuns(exists ? runsRef.current.map(item => (item.id === run.id ? run : item)) : [run, ...runsRef.current])
    pollerRef.current?.poke()
  }, [applyRuns])

  /** Run an action; on failure fold what the error tells us into the list, then rethrow for the UI. */
  const act = useCallback(async (id, fn) => {
    const ticket = authRef.current.ticket()
    try {
      const run = await fn()
      // Access was lost while this request was in flight: do not restore the run on screen.
      if (authRef.current.isCurrent(ticket)) upsertRun(run)
      return run
    } catch (error) {
      if (!authRef.current.isCurrent(ticket)) throw error
      if (isMeetingBotNotConfigured(error)) markNotConfigured()
      if (id) {
        const gone = runsRef.current.find(run => run.id === id)
        const next = reconcileActionError(runsRef.current, id, error)
        if (next.runs !== runsRef.current) { epochRef.current += 1; applyRuns(next.runs) }
        if (error?.status === 404) {
          // A fresh id per removal so the live region and focus recovery fire every time.
          setNotice(current => ({ id: (current?.id || 0) + 1, text: `"${gone ? runTitle(gone) : 'That run'}" no longer exists, so it was removed from the list.` }))
        }
        if (next.refresh) refresh()
      }
      throw error
    }
  }, [applyRuns, markNotConfigured, refresh, upsertRun])

  const createRun = useCallback(input => act(null, () => createMeetingBotRun(input)), [act])
  const startRun = useCallback(id => act(id, () => startMeetingBotRun(id)), [act])
  const cancelRun = useCallback(id => act(id, () => cancelMeetingBotRun(id)), [act])

  return {
    status, statusError, runs, loaded, listError, listFatal, notice, createRun, startRun, cancelRun, refresh, markNotConfigured,
  }
}
