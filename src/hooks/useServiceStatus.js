import { useCallback, useEffect, useRef, useState } from 'react'
import { getHealth } from '../utils/apiClient'
import { backoffDelay, createPoller } from '../utils/poller'
import { summarizeHealth } from '../utils/serviceStatus'

const HEALTHY_INTERVAL = 30_000

/**
 * One poller for GET /api/health, shared through AppContext.
 * Healthy: every 30 s. Failing: 5, 10, 20, 40, then every 60 s. Paused while the tab is hidden.
 * `recheck()` polls right away (the Retry button).
 */
export function useServiceStatus() {
  const [state, setState] = useState({ health: null, error: null, checkedAt: null })
  const pollerRef = useRef(null)

  useEffect(() => {
    const poller = createPoller({
      tick: async () => {
        try {
          const health = await getHealth()
          setState({ health, error: null, checkedAt: Date.now() })
        } catch (error) {
          setState({ health: null, error, checkedAt: Date.now() })
          throw error
        }
      },
      interval: failures => (failures ? backoffDelay(failures) : HEALTHY_INTERVAL),
      shouldContinue: () => typeof document === 'undefined' || document.visibilityState !== 'hidden',
    })
    pollerRef.current = poller
    poller.now()
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') poller.pause()
      else poller.now()
    }
    document.addEventListener('visibilitychange', onVisibility)
    return () => { document.removeEventListener('visibilitychange', onVisibility); poller.stop() }
  }, [])

  const recheck = useCallback(() => pollerRef.current?.now(), [])
  const summary = summarizeHealth(state.health, state.error)
  // The dev proxy explains which address it tried; production proxies send no hint.
  const hint = state.error?.body?.hint || ''
  return { ...summary, hint, health: state.health, checkedAt: state.checkedAt, recheck }
}
