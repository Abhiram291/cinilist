// Shared TMDB client: used by the search routes and when adding a movie.
const TMDB_URL = 'https://api.themoviedb.org/3'

export function httpError(status, message) {
  const err = new Error(message)
  err.status = status
  err.expose = true
  return err
}

// Calls TMDB with the server-side key. Accepts either a v3 "API Key"
// or a v4 "API Read Access Token" (a JWT, starts with "eyJ").
export async function tmdb(path, params = {}) {
  const key = process.env.TMDB_API_KEY
  if (!key) throw httpError(503, 'Movie search is not configured: TMDB_API_KEY is missing on the server')

  const url = new URL(TMDB_URL + path)
  const headers = { Accept: 'application/json' }
  if (key.startsWith('eyJ')) headers.Authorization = `Bearer ${key}`
  else url.searchParams.set('api_key', key)
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, String(v))

  const res = await fetchWithRetry(url, { headers })
  if (res.status === 404) throw httpError(404, 'Movie not found')
  if (res.status === 401) throw httpError(502, 'TMDB rejected the API key')
  if (!res.ok) throw httpError(502, `TMDB request failed (${res.status})`)
  return res.json()
}

// Some networks randomly reset connections to TMDB ("Connection reset by peer").
// Retry only those network-level failures; a real HTTP answer (even an error
// like 401/404) is returned straight away.
const MAX_ATTEMPTS = 5
const ATTEMPT_TIMEOUT_MS = 5000

async function fetchWithRetry(url, options) {
  for (let attempt = 1; ; attempt++) {
    try {
      return await fetch(url, { ...options, signal: AbortSignal.timeout(ATTEMPT_TIMEOUT_MS) })
    } catch (err) {
      if (attempt === MAX_ATTEMPTS) {
        console.warn(`TMDB unreachable after ${attempt} attempts: ${err.cause?.code || err.name}`)
        throw httpError(502, 'Could not reach TMDB')
      }
      await new Promise((r) => setTimeout(r, 150 * attempt))
    }
  }
}

export const yearOf = (date) => (date && /^\d{4}/.test(date) ? date.slice(0, 4) : null)

