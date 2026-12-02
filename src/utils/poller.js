// Single-flight interval poller. At most one tick runs at a time and the next one is
// scheduled only after the previous finishes, so a slow API never piles up requests.
// shouldContinue({ failures }) is read before every schedule: return false to let polling lapse.
// interval may be a number or a function of the consecutive failure count (for backoff).
// Timers are injectable so tests can drive it without real time.

/** Delay before the next tick: 5 s normally; after 1, 2, 3, 4+ consecutive failures 5, 10, 20, 40, then 60 s cap. */
export function backoffDelay(failures, base = 5000, max = 60000) {
  return Math.min(base * 2 ** Math.max(0, (failures || 0) - 1), max)
}

export function createPoller({ tick, interval, shouldContinue, timers = globalThis, onError = () => {}, onSuccess = () => {} }) {
  let timer = null
  let inFlight = false
  let stopped = false
  let rerun = false
  let failures = 0

  const clear = () => {
    if (timer !== null) { timers.clearTimeout(timer); timer = null }
  }
  const delay = () => (typeof interval === 'function' ? interval(failures) : interval)

  async function run() {
    timer = null
    if (stopped) return
    if (inFlight) { rerun = true; return }
    inFlight = true
    try {
      await tick()
      failures = 0
      onSuccess()
    } catch (error) {
      failures += 1
      onError(error, failures)
    } finally { inFlight = false }
    if (rerun) { rerun = false; return run() }
    schedule()
  }

  function schedule() {
    if (stopped || inFlight || timer !== null) return
    if (!shouldContinue({ failures })) return
    timer = timers.setTimeout(run, delay())
  }

  return {
    /** Start the timer if polling should run and nothing is pending. Safe to call often. */
    poke: schedule,
    /** Tick right away (e.g. the page became visible). Joins an in-flight tick instead of doubling it. */
    now() { clear(); return run() },
    /** Drop the pending timer without stopping for good (page hidden). */
    pause: clear,
    /** Stop for good (unmount). */
    stop() { stopped = true; clear() },
    get inFlight() { return inFlight },
    get scheduled() { return timer !== null },
    get failures() { return failures },
  }
}
