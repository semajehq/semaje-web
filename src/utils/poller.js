// Single-flight interval poller. At most one tick runs at a time and the next one is
// scheduled only after the previous finishes, so a slow API never piles up requests.
// shouldContinue() is read before every schedule: return false to let polling lapse.
// Timers are injectable so tests can drive it without real time.

export function createPoller({ tick, interval, shouldContinue, timers = globalThis, onError = () => {} }) {
  let timer = null
  let inFlight = false
  let stopped = false
  let rerun = false

  const clear = () => {
    if (timer !== null) { timers.clearTimeout(timer); timer = null }
  }

  async function run() {
    timer = null
    if (stopped) return
    if (inFlight) { rerun = true; return }
    inFlight = true
    try { await tick() } catch (error) { onError(error) } finally { inFlight = false }
    if (rerun) { rerun = false; return run() }
    schedule()
  }

  function schedule() {
    if (stopped || inFlight || timer !== null) return
    if (!shouldContinue()) return
    timer = timers.setTimeout(run, interval)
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
  }
}
