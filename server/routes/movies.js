import { Router } from 'express'
import { query } from '../db/index.js'
import { requireAuth } from '../middleware/auth.js'
import { tmdb, yearOf } from '../lib/tmdb.js'

const router = Router()
router.use(requireAuth) // every route here is scoped to req.userId

const STATUSES = ['planning', 'watching', 'completed', 'dropped']
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const MAX_REVIEW = 2000
// Stops one account filling the free database (1 GB) for everyone (SEC-008).
// Far above what a real person adds.
const MAX_MOVIES = 5000
const COLUMNS = `id, tmdb_id, title, poster_path, release_year, status, rating, review,
                 completed_at, created_at, updated_at`

const toMovie = (r) => ({
  id: r.id,
  tmdbId: r.tmdb_id,
  title: r.title,
  posterPath: r.poster_path,
  releaseYear: r.release_year,
  status: r.status,
  rating: r.rating,
  review: r.review,
  completedAt: r.completed_at,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
})

const has = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key)

// Validates the editable fields that are present in body. Returns { errors, values }.
function checkEditable(body) {
  const errors = {}
  const values = {}
  if (has(body, 'status')) {
    if (!STATUSES.includes(body.status)) errors.status = `Status must be one of: ${STATUSES.join(', ')}`
    else values.status = body.status
  }
  if (has(body, 'rating')) {
    const r = body.rating
    if (r === null) values.rating = null
    else if (Number.isInteger(r) && r >= 1 && r <= 10) values.rating = r
    else errors.rating = 'Rating must be a whole number from 1 to 10, or null'
  }
  if (has(body, 'review')) {
    const v = body.review
    if (v === null || v === '') values.review = null
    else if (typeof v !== 'string') errors.review = 'Review must be text'
    else if (v.length > MAX_REVIEW) errors.review = `Review must be ${MAX_REVIEW} characters or fewer`
    else values.review = v
  }
  return { errors, values }
}

// GET /api/movies[?status=completed]
// Ordered so each status group is already sorted correctly:
// completed → completed_at DESC, everything else → created_at DESC.
router.get('/', async (req, res, next) => {
  try {
    const { status } = req.query
    if (status !== undefined && !STATUSES.includes(status)) {
      return res.status(400).json({ error: `Status must be one of: ${STATUSES.join(', ')}` })
    }
    const params = [req.userId]
    let where = 'user_id = $1'
    if (status) {
      params.push(status)
      where += ' AND status = $2'
    }
    const { rows } = await query(
      `SELECT ${COLUMNS} FROM user_movies WHERE ${where}
       ORDER BY COALESCE(completed_at, created_at) DESC`,
      params
    )
    res.json({ movies: rows.map(toMovie) })
  } catch (err) {
    next(err)
  }
})

// POST /api/movies  { tmdbId, status?, rating?, review? }
// Title, poster and year come from TMDB, not from the request (SEC-009), so a
// list can only ever show real TMDB data. Any title/posterPath/releaseYear in
// the body is ignored.
router.post('/', async (req, res, next) => {
  try {
    const body = req.body ?? {}
    const { errors, values } = checkEditable({ status: 'planning', ...body })

    const tmdbId = body.tmdbId
    if (!Number.isInteger(tmdbId) || tmdbId <= 0 || tmdbId > 2147483647) {
      errors.tmdbId = 'tmdbId must be a positive integer'
    }

    if (Object.keys(errors).length) {
      return res.status(400).json({ error: 'Validation failed', fields: errors })
    }

    const { rows: counted } = await query(
      'SELECT COUNT(*)::int AS n FROM user_movies WHERE user_id = $1',
      [req.userId]
    )
    if (counted[0].n >= MAX_MOVIES) {
      return res.status(403).json({
        error: `Your library is full (${MAX_MOVIES.toLocaleString('en')} movies). Remove some to add more.`,
      })
    }

    let m
    try {
      m = await tmdb(`/movie/${tmdbId}`)
    } catch (err) {
      if (err.status === 404) {
        return res.status(400).json({ error: 'Validation failed', fields: { tmdbId: 'No TMDB movie has this id' } })
      }
      throw err
    }
    if (m.adult || !m.title) {
      return res.status(400).json({ error: 'Validation failed', fields: { tmdbId: 'No TMDB movie has this id' } })
    }
    const title = m.title.slice(0, 255)
    const posterPath = typeof m.poster_path === 'string' && /^\/[\w.-]+$/.test(m.poster_path) ? m.poster_path : null
    const releaseYear = yearOf(m.release_date)
    const { runtime, genres } = statsFields(m)

    const { rows } = await query(
      `INSERT INTO user_movies
         (user_id, tmdb_id, title, poster_path, release_year, status, rating, review, completed_at,
          runtime_minutes, genres)
       VALUES ($1, $2, $3, $4, $5, $6::varchar, $7, $8,
               CASE WHEN $6::varchar = 'completed' THEN NOW() END, $9, $10)
       RETURNING ${COLUMNS}`,
      [
        req.userId, tmdbId, title, posterPath,
        releaseYear,
        values.status, values.rating ?? null, values.review ?? null,
        runtime, genres,
      ]
    )
    res.status(201).json({ movie: toMovie(rows[0]) })
  } catch (err) {
    if (err.code === '23505') {
      return res.status(409).json({ error: 'This movie is already in your library' })
    }
    // users row gone (account deleted) while its 15-minute access token lives on.
    if (err.code === '23503' && err.constraint?.startsWith('user_movies_user_id')) {
      return res.status(401).json({ error: 'User no longer exists' })
    }
    next(err)
  }
})

// Runtime (minutes) and genre names from a TMDB movie, for the stats page.
// 0 / [] mean "TMDB doesn't know" (NULL means "not fetched yet").
function statsFields(m) {
  const runtime = Number.isInteger(m.runtime) && m.runtime > 0 && m.runtime < 32767 ? m.runtime : 0
  const genres = (m.genres ?? [])
    .map((g) => String(g?.name ?? '').slice(0, 40))
    .filter(Boolean)
    .slice(0, 10)
  return { runtime, genres }
}

// Movies added before the stats page have no runtime/genres yet. Each stats
// request fills in up to this many from TMDB (5 at a time), so a big old
// library is completed over a few visits without hammering TMDB.
const BACKFILL_PER_REQUEST = 40

async function backfill(userId) {
  const { rows } = await query(
    `SELECT id, tmdb_id FROM user_movies
      WHERE user_id = $1 AND (runtime_minutes IS NULL OR genres IS NULL)
      ORDER BY status = 'completed' DESC, created_at DESC
      LIMIT $2`,
    [userId, BACKFILL_PER_REQUEST]
  )
  for (let i = 0; i < rows.length; i += 5) {
    await Promise.all(
      rows.slice(i, i + 5).map(async (row) => {
        let fields = { runtime: 0, genres: [] }
        try {
          fields = statsFields(await tmdb(`/movie/${row.tmdb_id}`))
        } catch (err) {
          if (err.status !== 404) return // TMDB unreachable: try again next visit
        }
        await query('UPDATE user_movies SET runtime_minutes = $3, genres = $4 WHERE id = $1 AND user_id = $2', [
          row.id, userId, fields.runtime, fields.genres,
        ])
      })
    )
  }
}

// GET /api/movies/stats → numbers for the stats page, from your library only.
// Hours and genres count completed movies.
router.get('/stats', async (req, res, next) => {
  try {
    await backfill(req.userId)
    const uid = [req.userId]
    const [status, completed, ratings, months, genres, pending] = await Promise.all([
      query('SELECT status, COUNT(*)::int AS n FROM user_movies WHERE user_id = $1 GROUP BY status', uid),
      query(
        `SELECT COUNT(*)::int AS n,
                COALESCE(SUM(runtime_minutes), 0)::int AS minutes,
                COUNT(*) FILTER (WHERE completed_at >= date_trunc('year', NOW()))::int AS this_year
           FROM user_movies WHERE user_id = $1 AND status = 'completed'`,
        uid
      ),
      query('SELECT rating, COUNT(*)::int AS n FROM user_movies WHERE user_id = $1 AND rating IS NOT NULL GROUP BY rating', uid),
      query(
        `SELECT to_char(m, 'YYYY-MM') AS month, COUNT(u.id)::int AS n
           FROM generate_series(date_trunc('month', NOW()) - INTERVAL '11 months', date_trunc('month', NOW()), INTERVAL '1 month') AS m
           LEFT JOIN user_movies u
             ON u.user_id = $1 AND u.status = 'completed' AND date_trunc('month', u.completed_at) = m
          GROUP BY m ORDER BY m`,
        uid
      ),
      query(
        `SELECT g AS genre, COUNT(*)::int AS n
           FROM user_movies, unnest(genres) AS g
          WHERE user_id = $1 AND status = 'completed'
          GROUP BY g ORDER BY n DESC, g LIMIT 8`,
        uid
      ),
      query(
        'SELECT COUNT(*)::int AS n FROM user_movies WHERE user_id = $1 AND (runtime_minutes IS NULL OR genres IS NULL)',
        uid
      ),
    ])

    const byStatus = { planning: 0, watching: 0, completed: 0, dropped: 0 }
    for (const r of status.rows) byStatus[r.status] = r.n
    const ratingCounts = Array.from({ length: 10 }, (_, i) => ({ rating: i + 1, count: 0 }))
    let rated = 0
    let ratingSum = 0
    for (const r of ratings.rows) {
      ratingCounts[r.rating - 1].count = r.n
      rated += r.n
      ratingSum += r.rating * r.n
    }

    res.json({
      total: Object.values(byStatus).reduce((a, b) => a + b, 0),
      byStatus,
      completed: {
        count: completed.rows[0].n,
        thisYear: completed.rows[0].this_year,
        hours: Math.round((completed.rows[0].minutes / 60) * 10) / 10,
      },
      ratings: { rated, average: rated ? Math.round((ratingSum / rated) * 10) / 10 : null, counts: ratingCounts },
      perMonth: months.rows.map((r) => ({ month: r.month, count: r.n })),
      topGenres: genres.rows.map((r) => ({ genre: r.genre, count: r.n })),
      stillLoading: pending.rows[0].n,
    })
  } catch (err) {
    next(err)
  }
})

// PATCH /api/movies/:id  { status?, rating?, review? }
router.patch('/:id', async (req, res, next) => {
  try {
    if (!UUID_RE.test(req.params.id)) return res.status(404).json({ error: 'Movie not found' })

    const { errors, values } = checkEditable(req.body ?? {})
    if (Object.keys(errors).length) {
      return res.status(400).json({ error: 'Validation failed', fields: errors })
    }
    if (!Object.keys(values).length) {
      return res.status(400).json({ error: 'Send at least one of: status, rating, review' })
    }

    const params = [req.params.id, req.userId]
    const sets = ['updated_at = NOW()']
    if (has(values, 'status')) {
      params.push(values.status)
      const p = `$${params.length}::varchar`
      sets.push(`status = ${p}`)
      // Stamp completed_at only when the movie *becomes* completed (old status
      // is still visible here), so editing a review doesn't reorder the row.
      // Leaving completed clears it.
      sets.push(`completed_at = CASE
                   WHEN ${p} <> 'completed' THEN NULL
                   WHEN status = 'completed' THEN completed_at
                   ELSE NOW() END`)
    }
    for (const field of ['rating', 'review']) {
      if (has(values, field)) {
        params.push(values[field])
        sets.push(`${field} = $${params.length}`)
      }
    }

    const { rows } = await query(
      `UPDATE user_movies SET ${sets.join(', ')}
       WHERE id = $1 AND user_id = $2
       RETURNING ${COLUMNS}`,
      params
    )
    if (!rows[0]) return res.status(404).json({ error: 'Movie not found' })
    res.json({ movie: toMovie(rows[0]) })
  } catch (err) {
    next(err)
  }
})

// DELETE /api/movies/:id
router.delete('/:id', async (req, res, next) => {
  try {
    if (!UUID_RE.test(req.params.id)) return res.status(404).json({ error: 'Movie not found' })
    const { rowCount } = await query('DELETE FROM user_movies WHERE id = $1 AND user_id = $2', [
      req.params.id,
      req.userId,
    ])
    if (!rowCount) return res.status(404).json({ error: 'Movie not found' })
    res.status(204).end()
  } catch (err) {
    next(err)
  }
})

export default router
