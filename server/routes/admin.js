import { Router } from 'express'
import { randomInt } from 'node:crypto'
import bcrypt from 'bcrypt'
import { query, pool } from '../db/index.js'
import { requireAdmin } from '../middleware/admin.js'
import { ipLimiter, securityLog, requireAppHeader } from '../lib/security.js'
import { endAllSessions } from '../lib/sessions.js'
import { tmdb } from '../lib/tmdb.js'

// /api/admin/* — the admin page. Only accounts with users.is_admin = true;
// everyone else gets 404 (see middleware/admin.js). Read-only views plus two
// safe actions, each logged as "admin_action". Never returns password hashes
// or reviews.
const router = Router()
router.use(ipLimiter({ name: 'admin', windowMs: 60 * 1000, limit: 120, message: 'Too many admin requests. Wait a minute.' }))
router.use(requireAdmin)

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const NEON_FREE_BYTES = 1024 ** 3 // Neon free plan: 1 GB per project
const startedAt = new Date()

// GET /api/admin/overview
router.get('/overview', async (req, res, next) => {
  try {
    const [users, movies, statuses, top, sessions, size] = await Promise.all([
      query(`SELECT COUNT(*)::int AS total,
                    COUNT(*) FILTER (WHERE created_at > NOW() - INTERVAL '7 days')::int AS last7,
                    COUNT(*) FILTER (WHERE created_at > NOW() - INTERVAL '30 days')::int AS last30
               FROM users`),
      query(`SELECT COUNT(*)::int AS total,
                    COUNT(*) FILTER (WHERE created_at > NOW() - INTERVAL '7 days')::int AS last7
               FROM user_movies`),
      query('SELECT status, COUNT(*)::int AS n FROM user_movies GROUP BY status'),
      query(`SELECT tmdb_id, MIN(title) AS title, COUNT(*)::int AS n
               FROM user_movies GROUP BY tmdb_id ORDER BY n DESC, title LIMIT 10`),
      query(`SELECT COUNT(DISTINCT family_id)::int AS devices, COUNT(DISTINCT user_id)::int AS users
               FROM refresh_tokens
              WHERE revoked_at IS NULL AND used_at IS NULL AND expires_at > NOW()`),
      query('SELECT pg_database_size(current_database())::bigint AS bytes'),
    ])
    const byStatus = { planning: 0, watching: 0, completed: 0, dropped: 0 }
    for (const r of statuses.rows) byStatus[r.status] = r.n
    const bytes = Number(size.rows[0].bytes)
    res.json({
      users: users.rows[0],
      movies: { ...movies.rows[0], byStatus },
      topMovies: top.rows.map((r) => ({ tmdbId: r.tmdb_id, title: r.title, count: r.n })),
      activeSignIns: sessions.rows[0],
      database: { bytes, limitBytes: NEON_FREE_BYTES, percent: Math.round((bytes / NEON_FREE_BYTES) * 1000) / 10 },
    })
  } catch (err) {
    next(err)
  }
})

// GET /api/admin/users?q=
router.get('/users', async (req, res, next) => {
  try {
    const q = String(req.query.q ?? '').trim().slice(0, 100)
    const { rows } = await query(
      `SELECT u.id, u.username, u.email, u.created_at, u.is_admin,
              (SELECT COUNT(*)::int FROM user_movies m WHERE m.user_id = u.id) AS movies,
              (SELECT MAX(t.created_at) FROM refresh_tokens t WHERE t.user_id = u.id) AS last_active,
              (SELECT COUNT(DISTINCT t.family_id)::int FROM refresh_tokens t
                WHERE t.user_id = u.id AND t.revoked_at IS NULL AND t.used_at IS NULL AND t.expires_at > NOW()) AS devices
         FROM users u
        WHERE $1 = '' OR u.username ILIKE '%' || $1 || '%' OR u.email ILIKE '%' || $1 || '%'
        ORDER BY u.created_at DESC
        LIMIT 200`,
      [q.replace(/[%_\\]/g, '\\$&')]
    )
    res.json({
      users: rows.map((r) => ({
        id: r.id,
        username: r.username,
        email: r.email,
        createdAt: r.created_at,
        isAdmin: r.is_admin,
        movies: r.movies,
        lastActive: r.last_active,
        devices: r.devices,
      })),
    })
  } catch (err) {
    next(err)
  }
})

// GET /api/admin/events?event=&ip=&since=24h|7d|30d
const SINCE = { '1h': '1 hour', '24h': '24 hours', '7d': '7 days', '30d': '30 days' }
router.get('/events', async (req, res, next) => {
  try {
    const event = String(req.query.event ?? '').slice(0, 40)
    const ip = String(req.query.ip ?? '').slice(0, 64)
    const since = SINCE[req.query.since] ?? SINCE['7d']
    const [list, counts] = await Promise.all([
      query(
        `SELECT id, created_at, event, ip, method, path, details FROM security_events
          WHERE created_at > NOW() - $1::interval
            AND ($2 = '' OR event = $2)
            AND ($3 = '' OR ip = $3)
          ORDER BY created_at DESC LIMIT 200`,
        [since, event, ip]
      ),
      query(
        `SELECT event,
                COUNT(*) FILTER (WHERE created_at > NOW() - INTERVAL '24 hours')::int AS last24h,
                COUNT(*)::int AS last7d
           FROM security_events WHERE created_at > NOW() - INTERVAL '7 days'
          GROUP BY event ORDER BY last7d DESC`
      ),
    ])
    res.json({
      events: list.rows.map((r) => ({
        id: Number(r.id), time: r.created_at, event: r.event, ip: r.ip, method: r.method, path: r.path, details: r.details,
      })),
      counts: counts.rows,
    })
  } catch (err) {
    next(err)
  }
})

// GET /api/admin/health
router.get('/health', async (req, res, next) => {
  try {
    const t0 = performance.now()
    await pool.query('SELECT 1')
    const dbMs = Math.round(performance.now() - t0)

    let tmdbStatus = { ok: true }
    const t1 = performance.now()
    try {
      await tmdb('/configuration')
    } catch (err) {
      tmdbStatus = { ok: false, error: err.message }
    }
    tmdbStatus.ms = Math.round(performance.now() - t1)

    res.json({
      api: { ok: true, startedAt, uptimeSeconds: Math.round(process.uptime()), node: process.version,
             version: (process.env.RENDER_GIT_COMMIT ?? 'local').slice(0, 7) },
      database: { ok: true, ms: dbMs },
      tmdb: tmdbStatus,
    })
  } catch (err) {
    next(err)
  }
})

async function findUser(req, res) {
  if (!UUID_RE.test(req.params.id)) {
    res.status(404).json({ error: 'User not found' })
    return null
  }
  const { rows } = await query('SELECT id, username FROM users WHERE id = $1', [req.params.id])
  if (!rows[0]) res.status(404).json({ error: 'User not found' })
  return rows[0] ?? null
}

// POST /api/admin/users/:id/sign-out  — signs the user out on every device
router.post('/users/:id/sign-out', requireAppHeader, async (req, res, next) => {
  try {
    const user = await findUser(req, res)
    if (!user) return
    await endAllSessions(user.id)
    securityLog('admin_action', req, { action: 'sign_out_everywhere', target: user.username })
    res.status(204).end()
  } catch (err) {
    next(err)
  }
})

// Easy to read aloud, no look-alike characters (0/O, 1/l/I). 3 groups of 4 = 12
// characters from 54 symbols ≈ 69 bits: random, so it's never in a breach list.
const ALPHABET = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789'
const tempPassword = () =>
  Array.from({ length: 3 }, () => Array.from({ length: 4 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('')).join('-')

// POST /api/admin/users/:id/temp-password — for a friend who forgot their
// password. Sets a random password, signs them out everywhere, and returns the
// password once for the admin to pass on privately. Never logged.
router.post('/users/:id/temp-password', requireAppHeader, async (req, res, next) => {
  try {
    const user = await findUser(req, res)
    if (!user) return
    const password = tempPassword()
    await query('UPDATE users SET password_hash = $1 WHERE id = $2', [await bcrypt.hash(password, 12), user.id])
    await endAllSessions(user.id)
    securityLog('admin_action', req, { action: 'temp_password', target: user.username })
    res.json({ password })
  } catch (err) {
    next(err)
  }
})

export default router
