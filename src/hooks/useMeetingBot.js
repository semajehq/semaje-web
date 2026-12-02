import { useCallback, useEffect, useRef, useState } from 'react'
import {
  cancelMeetingBotRun, createMeetingBotRun, getMeetingBotStatus, isMeetingBotNotConfigured,
  listMeetingBotRuns, startMeetingBotRun,
} from '../utils/apiClient'
import { POLL_INTERVAL_MS, shouldPoll } from '../utils/meetingBot'
import { createPoller } from '../utils/poller'

const pageHidden = () => typeof document !== 'undefined' && document.hidden

/**
 * Meeting bot status + runs with polling: every 5 s while any run is non-terminal and the page
 * is visible, one request at a time. Local changes (create/start/cancel) bump an epoch so a list
 * response that was already in flight cannot overwrite them with older data.
 */
export function useMeetingBot() {
  const [status, setStatus] = useState(null)
  const [statusError, setStatusError] = useState('')
  const [runs, setRuns] = useState([])
  const [loaded, setLoaded] = useState(false)
  const [listError, setListError] = useState('')
  const runsRef = useRef([])
  const epochRef = useRef(0)
  const pollerRef = useRef(null)
  const aliveRef = useRef(true)

  const applyRuns = useCallback(next => {
    runsRef.current = next
    setRuns(next)
  }, [])

  const markNotConfigured = useCallback(() => {
    setStatus(current => ({ reachable: false, googleSignedIn: false, busy: false, ...current, configured: false }))
  }, [])

  useEffect(() => {
    aliveRef.current = true
    const poller = createPoller({
      interval: POLL_INTERVAL_MS,
      tick: async () => {
        const epoch = epochRef.current
        const data = await listMeetingBotRuns()
        if (!aliveRef.current || epoch !== epochRef.current) return
        applyRuns(data.runs)
        setListError('')
        if (data.botConfigured === false) markNotConfigured()
      },
      shouldContinue: () => shouldPoll(runsRef.current, pageHidden()),
      onError: error => { if (aliveRef.current) setListError(error.message) },
    })
    pollerRef.current = poller

    getMeetingBotStatus()
      .then(next => { if (aliveRef.current) { setStatus(next); setStatusError('') } })
      .catch(error => { if (aliveRef.current) setStatusError(error.message) })
    poller.now().finally(() => { if (aliveRef.current) setLoaded(true) })

    const onVisibility = () => {
      if (pageHidden()) poller.pause()
      else if (shouldPoll(runsRef.current, false)) poller.now()
    }
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      aliveRef.current = false
      poller.stop()
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [applyRuns, markNotConfigured])

  const upsertRun = useCallback(run => {
    if (!run) return
    epochRef.current += 1
    const rest = runsRef.current.filter(item => item.id !== run.id)
    const exists = rest.length !== runsRef.current.length
    applyRuns(exists ? runsRef.current.map(item => (item.id === run.id ? run : item)) : [run, ...rest])
    pollerRef.current?.poke()
  }, [applyRuns])

  const withConfigCheck = useCallback(async fn => {
    try { return await fn() } catch (error) {
      if (isMeetingBotNotConfigured(error)) markNotConfigured()
      throw error
    }
  }, [markNotConfigured])

  const createRun = useCallback(input => withConfigCheck(async () => {
    const run = await createMeetingBotRun(input)
    upsertRun(run)
    return run
  }), [upsertRun, withConfigCheck])

  const startRun = useCallback(id => withConfigCheck(async () => {
    const run = await startMeetingBotRun(id)
    upsertRun(run)
    return run
  }), [upsertRun, withConfigCheck])

  const cancelRun = useCallback(id => withConfigCheck(async () => {
    const run = await cancelMeetingBotRun(id)
    upsertRun(run)
    return run
  }), [upsertRun, withConfigCheck])

  /** Fetch the list now (e.g. a calendar feed just created runs). Joins an in-flight request. */
  const refresh = useCallback(() => {
    epochRef.current += 1
    return pollerRef.current?.now()
  }, [])

  return { status, statusError, runs, loaded, listError, createRun, startRun, cancelRun, refresh }
}
