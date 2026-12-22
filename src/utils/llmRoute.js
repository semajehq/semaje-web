// Pure helpers for Settings → Local AI (unit-tested in tests/llmRoute.test.js).

export const ADAPTER_DEFAULTS = {
  ollama: { endpoint: 'http://127.0.0.1:11434', model: '' },
  'llama-cpp': { endpoint: 'http://127.0.0.1:8081', model: '' },
  'claude-local': { endpoint: undefined, model: 'claude-local' },
}

/** Identity of a route: a test result only belongs to the route it was run against. */
export function routeKey(config) {
  if (!config) return ''
  return [config.adapter, config.adapter === 'claude-local' ? '' : (config.endpoint || '').replace(/\/$/, ''), config.adapter === 'claude-local' ? '' : config.model || ''].join('|')
}

/** The test result to show for the current route, or null when it was for a different (or edited) route. */
export function resultForRoute(result, config) {
  if (!result?.tested) return null
  return routeKey(result.tested) === routeKey(config) ? result : null
}

/** Switching adapters keeps nothing from the old route, so no old model or endpoint leaks across. */
export function switchAdapter(config, adapter) {
  const d = ADAPTER_DEFAULTS[adapter] || { endpoint: undefined, model: '' }
  return { ...config, adapter, endpoint: d.endpoint, model: d.model }
}

export function routeProblems(config) {
  const problems = []
  if (config.adapter !== 'claude-local') {
    if (!config.endpoint?.trim()) problems.push('Enter the server address.')
    else {
      let ok = false
      try { ok = /^https?:$/.test(new URL(config.endpoint).protocol) } catch { ok = false }
      if (!ok) problems.push('The server address must be a full URL, such as http://127.0.0.1:11434.')
    }
    if (!config.model?.trim()) problems.push('Choose or type a model.')
  }
  return problems
}

export function formatBytes(n) {
  if (!n) return ''
  const gb = n / 1e9
  return gb >= 1 ? `${gb.toFixed(1)} GB` : `${Math.round(n / 1e6)} MB`
}
