import { Router } from 'express'
import { ipLimiter } from '../lib/security.js'
import { tmdb, yearOf } from '../lib/tmdb.js'

// /api/public/* — open to anyone, no sign-in. Keep what's here tiny.
const router = Router()

// GET /api/public/posters
// Poster cards for the sign-in page: 15 random films straight from TMDB
// (The Movie Database), mixed from this week's trending, a random page of
// popular films and a random page of top-rated ones. Nothing comes from
// Cinilist's own database, so no member data is involved.
const POSTER_COUNT = 15
const CACHE_MS = 10 * 60 * 1000 // a fresh random pick at most every 10 minutes
// TMDB poster paths look like "/abc123XYZ.jpg"; anything else is left out.
const POSTER_PATH = /^\/[A-Za-z0-9_-]+\.(jpg|jpeg|png|webp)$/

let cached = { at: 0, films: [] }
let genreNames = null // TMDB genre id → name, fetched once

const pageBetween = (lo, hi) => lo + Math.floor(Math.random() * (hi - lo + 1))

function shuffle(list) {
  const a = [...list]
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}

async function pickFilms() {
  if (!genreNames) {
    const { genres = [] } = await tmdb('/genre/movie/list')
    genreNames = new Map(genres.map((g) => [g.id, g.name]))
  }
  const lists = await Promise.all([
    tmdb('/trending/movie/week'),
    tmdb('/movie/popular', { page: pageBetween(1, 10) }),
    tmdb('/movie/top_rated', { page: pageBetween(1, 20) }),
  ])
  const seen = new Set()
  const films = []
  for (const m of shuffle(lists.flatMap((l) => l.results ?? []))) {
    if (m.adult || !m.title || !POSTER_PATH.test(m.poster_path ?? '') || seen.has(m.id)) continue
    seen.add(m.id)
    films.push({
      title: m.title,
      year: yearOf(m.release_date) ?? '',
      genres: (m.genre_ids ?? []).map((id) => genreNames.get(id)).filter(Boolean).slice(0, 2),
      posterPath: m.poster_path,
    })
    if (films.length === POSTER_COUNT) break
  }
  return films
}

router.get(
  '/posters',
  ipLimiter({ name: 'public-posters', windowMs: 60 * 1000, limit: 30, message: 'Too many requests. Try again in a minute.' }),
  async (req, res, next) => {
    try {
      if (Date.now() - cached.at > CACHE_MS) cached = { at: Date.now(), films: await pickFilms() }
      res.json({ films: cached.films })
    } catch (err) {
      next(err)
    }
  }
)

export default router
