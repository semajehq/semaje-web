// Dev-server proxy to the semaje API. Used only by `npm run dev` (vite.config.js).
// When the API is not running, answer with a JSON body the app understands instead
// of an empty 502, and say once in the terminal which address failed and how to fix it.

/** Where the dev server sends /api and /ws. SEMAJE_API_URL wins, then API_PORT, then PORT, then 3001. */
export function apiTarget(env = process.env) {
  if (env.SEMAJE_API_URL) return env.SEMAJE_API_URL.replace(/\/+$/, '')
  return `http://localhost:${env.API_PORT || env.PORT || 3001}`
}

export function unreachableBody(target) {
  return {
    error: 'api_unreachable',
    message: "Can't reach the Semaje server.",
    hint: `The dev server could not connect to the API at ${target}. Start it (npm start in semaje) or point the dev server at it with SEMAJE_API_URL or API_PORT.`,
  }
}

/** Build the proxy 'error' listener. `log` is injectable for tests. */
export function proxyErrorHandler(target, { log = console.warn, now = Date.now } = {}) {
  let lastLog = -Infinity
  return (error, _req, res) => {
    if (now() - lastLog > 10_000) {
      lastLog = now()
      log(`[semaje-web] API not reachable at ${target} (${error?.code || error?.message}). Set SEMAJE_API_URL or API_PORT if it runs elsewhere.`)
    }
    // WebSocket upgrades hand us a raw socket, not a response.
    if (!res || typeof res.writeHead !== 'function') { res?.destroy?.(); return }
    if (res.headersSent) { res.end(); return }
    res.writeHead(502, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
    res.end(JSON.stringify(unreachableBody(target)))
  }
}
