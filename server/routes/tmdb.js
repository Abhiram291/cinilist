import { Router } from 'express'
import { requireAuth } from '../middleware/auth.js'
import { ipLimiter } from '../lib/security.js'
import { tmdb, yearOf } from '../lib/tmdb.js'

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

// TMDB image paths look like "/abc123.jpg"; anything else is dropped.
const imagePath = (p) => (typeof p === 'string' && /^\/[\w.-]+$/.test(p) ? p : null)

// "Where to watch" for one country, from TMDB's watch providers (data by
// JustWatch, which must be credited). link = TMDB's page with the offers.
function watchFor(m, region) {
  const r = m['watch/providers']?.results?.[region]
  const list = (items) =>
    (items ?? [])
      .slice(0, 8)
      .map((p) => ({ name: String(p.provider_name ?? '').slice(0, 60), logoPath: imagePath(p.logo_path) }))
      .filter((p) => p.name)
  const link = typeof r?.link === 'string' && r.link.startsWith('https://www.themoviedb.org/') ? r.link : null
  return { region, link, stream: list(r?.flatrate), rent: list(r?.rent), buy: list(r?.buy) }
}

// GET /api/tmdb/movie/:tmdbId[?region=IN]
// Details, plus where to watch it in `region` (2-letter country, default IN)
// and up to 12 similar movies (TMDB's recommendations). One TMDB call.
router.get('/movie/:tmdbId', async (req, res, next) => {
  try {
    if (!/^\d{1,10}$/.test(req.params.tmdbId)) {
      return res.status(400).json({ error: 'tmdbId must be a number' })
    }
    const region = String(req.query.region ?? 'IN').toUpperCase()
    if (!/^[A-Z]{2}$/.test(region)) {
      return res.status(400).json({ error: 'region must be a 2-letter country code' })
    }
    const m = await tmdb(`/movie/${req.params.tmdbId}`, { append_to_response: 'watch/providers,recommendations' })
    if (m.adult) return res.status(404).json({ error: 'Movie not found' })

    const similar = (m.recommendations?.results ?? [])
      .filter((r) => !r.adult && r.title && r.release_date)
      .slice(0, 12)
      .map((r) => ({
        tmdbId: r.id,
        title: r.title,
        releaseYear: yearOf(r.release_date),
        posterPath: imagePath(r.poster_path),
      }))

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
      watch: watchFor(m, region),
      similar,
    })
  } catch (err) {
    next(err)
  }
})

export default router
