import { Router } from 'express'
import { query } from '../db/index.js'
import { requireAuth } from '../middleware/auth.js'

const router = Router()
router.use(requireAuth) // every route here is scoped to req.userId

const STATUSES = ['planning', 'watching', 'completed', 'dropped']
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const MAX_REVIEW = 2000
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

// POST /api/movies  { tmdbId, title, posterPath?, releaseYear?, status?, rating?, review? }
router.post('/', async (req, res, next) => {
  try {
    const body = req.body ?? {}
    const { errors, values } = checkEditable({ status: 'planning', ...body })

    const tmdbId = body.tmdbId
    if (!Number.isInteger(tmdbId) || tmdbId <= 0) errors.tmdbId = 'tmdbId must be a positive integer'

    const title = typeof body.title === 'string' ? body.title.trim() : ''
    if (!title || title.length > 255) errors.title = 'Title is required (max 255 characters)'

    const posterPath = body.posterPath ?? null
    if (posterPath !== null && (typeof posterPath !== 'string' || !/^\/[\w.-]+$/.test(posterPath))) {
      errors.posterPath = 'posterPath must look like "/abc123.jpg" or be null'
    }

    const releaseYear = body.releaseYear ?? null
    if (releaseYear !== null && !/^\d{4}$/.test(String(releaseYear))) {
      errors.releaseYear = 'releaseYear must be a 4-digit year or null'
    }

    if (Object.keys(errors).length) {
      return res.status(400).json({ error: 'Validation failed', fields: errors })
    }

    const { rows } = await query(
      `INSERT INTO user_movies
         (user_id, tmdb_id, title, poster_path, release_year, status, rating, review, completed_at)
       VALUES ($1, $2, $3, $4, $5, $6::varchar, $7, $8,
               CASE WHEN $6::varchar = 'completed' THEN NOW() END)
       RETURNING ${COLUMNS}`,
      [
        req.userId, tmdbId, title, posterPath,
        releaseYear === null ? null : String(releaseYear),
        values.status, values.rating ?? null, values.review ?? null,
      ]
    )
    res.status(201).json({ movie: toMovie(rows[0]) })
  } catch (err) {
    if (err.code === '23505') {
      return res.status(409).json({ error: 'This movie is already in your library' })
    }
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
