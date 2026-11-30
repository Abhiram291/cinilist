import { Router } from 'express'
import { requireAuth } from '../middleware/auth.js'
import { ipLimiter } from '../lib/security.js'

const router = Router()

// All users share one TMDB key, so cap each IP at 100 TMDB calls a minute
// (normal browsing uses a handful) to stop one client exhausting it for everyone.
router.use(
  ipLimiter({
    name: 'tmdb',
    windowMs: 60 * 1000,
    limit: 100,
    message: 'Too many searches. Wait a minute and try again.',
  })
)
router.use(requireAuth) // only signed-in users can spend our TMDB quota

const TMDB_URL = 'https://api.themoviedb.org/3'

function httpError(status, message) {
  const err = new Error(message)
  err.status = status
  err.expose = true
  return err
}

// Calls TMDB with the server-side key. Accepts either a v3 "API Key"
// or a v4 "API Read Access Token" (a JWT, starts with "eyJ").
async function tmdb(path, params = {}) {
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

const yearOf = (date) => (date && /^\d{4}/.test(date) ? date.slice(0, 4) : null)

// GET /api/tmdb/search?q=dune&page=1
router.get('/search', async (req, res, next) => {
  try {
    const q = String(req.query.q ?? '').trim()
    if (!q) return res.status(400).json({ error: 'Query parameter "q" is required' })
    if (q.length > 100) return res.status(400).json({ error: 'Query is too long (max 100 characters)' })
    const page = Math.min(Math.max(parseInt(req.query.page, 10) || 1, 1), 500)

    const data = await tmdb('/search/movie', { query: q, page, include_adult: false })

    const results = (data.results ?? [])
      // Movie-only, no adult content, and skip entries missing core metadata.
      .filter((m) => !m.adult && m.title && m.release_date)
      .map((m) => ({
        tmdbId: m.id,
        title: m.title,
        releaseYear: yearOf(m.release_date),
        posterPath: m.poster_path,
        overview: m.overview,
        voteAverage: m.vote_average,
      }))

    res.json({ results, page: data.page, totalPages: data.total_pages })
  } catch (err) {
    next(err)
  }
})

// GET /api/tmdb/movie/:tmdbId
router.get('/movie/:tmdbId', async (req, res, next) => {
  try {
    if (!/^\d{1,10}$/.test(req.params.tmdbId)) {
      return res.status(400).json({ error: 'tmdbId must be a number' })
    }
    const m = await tmdb(`/movie/${req.params.tmdbId}`)
    if (m.adult) return res.status(404).json({ error: 'Movie not found' })

    res.json({
      movie: {
        tmdbId: m.id,
        title: m.title,
        tagline: m.tagline || null,
        overview: m.overview,
        releaseDate: m.release_date || null,
        releaseYear: yearOf(m.release_date),
        runtime: m.runtime || null,
        genres: (m.genres ?? []).map((g) => g.name),
        posterPath: m.poster_path,
        backdropPath: m.backdrop_path,
        voteAverage: m.vote_average,
      },
    })
  } catch (err) {
    next(err)
  }
})

export default router
