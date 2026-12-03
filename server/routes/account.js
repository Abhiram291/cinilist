import { Router } from 'express'
import bcrypt from 'bcrypt'
import { rateLimit } from 'express-rate-limit'
import { query } from '../db/index.js'
import { requireAuth } from '../middleware/auth.js'
import { maskEmail, securityLog, requireAppHeader } from '../lib/security.js'
import { newPasswordProblem, SALT_ROUNDS } from '../lib/passwords.js'
import { issueSession, endAllSessions, clearRefreshCookie } from '../lib/sessions.js'

// /api/account/* — the "My account" page. Everything here acts on the
// signed-in user only (req.userId from the access token).
const router = Router()
router.use(requireAuth)

// Changing the password and deleting the account both ask for the current
// password. 5 wrong ones per account in 15 minutes → 429, so a stolen access
// token can't be used to guess it.
const passwordLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  keyGenerator: (req) => `account:${req.userId}`,
  requestWasSuccessful: (req, res) => !res.locals.wrongPassword,
  skipSuccessfulRequests: true,
  handler: (req, res) => {
    securityLog('rate_limited', req, { limiter: 'account-password' })
    res.status(429).json({ error: 'Too many wrong passwords. Try again in 15 minutes.' })
  },
})

// Checks the current password. A wrong one is a 400 (not 401), so the website
// doesn't mistake it for an expired session.
async function currentPasswordOk(req, res, password) {
  const { rows } = await query('SELECT email, password_hash FROM users WHERE id = $1', [req.userId])
  if (!rows[0]) {
    res.status(401).json({ error: 'User no longer exists' })
    return null
  }
  if (!(await bcrypt.compare(String(password ?? ''), rows[0].password_hash))) {
    res.locals.wrongPassword = true
    securityLog('account_password_wrong', req)
    res.status(400).json({ error: 'Validation failed', fields: { currentPassword: 'That’s not your current password' } })
    return null
  }
  return rows[0]
}

// GET /api/account/export → everything stored about you, as a JSON file.
// Never includes the password hash or sign-in tokens.
router.get('/export', async (req, res, next) => {
  try {
    const [{ rows: users }, { rows: movies }] = await Promise.all([
      query('SELECT username, email, created_at FROM users WHERE id = $1', [req.userId]),
      query(
        `SELECT title, release_year, tmdb_id, status, rating, review, created_at, updated_at, completed_at
           FROM user_movies WHERE user_id = $1 ORDER BY created_at`,
        [req.userId]
      ),
    ])
    if (!users[0]) return res.status(401).json({ error: 'User no longer exists' })
    const u = users[0]
    res.set('Content-Disposition', `attachment; filename="cinilist-${u.username}.json"`)
    res.json({
      exportedAt: new Date().toISOString(),
      account: { username: u.username, email: u.email, createdAt: u.created_at },
      movies: movies.map((m) => ({
        title: m.title,
        releaseYear: m.release_year,
        tmdbId: m.tmdb_id,
        tmdbUrl: `https://www.themoviedb.org/movie/${m.tmdb_id}`,
        status: m.status,
        rating: m.rating,
        review: m.review,
        addedAt: m.created_at,
        updatedAt: m.updated_at,
        completedAt: m.completed_at,
      })),
    })
  } catch (err) {
    next(err)
  }
})

// POST /api/account/password  { currentPassword, newPassword }
// Signs every other device out; this one gets a fresh sign-in.
router.post('/password', requireAppHeader, passwordLimiter, async (req, res, next) => {
  try {
    const user = await currentPasswordOk(req, res, req.body?.currentPassword)
    if (!user) return

    const newPassword = String(req.body?.newPassword ?? '')
    const problem = await newPasswordProblem(newPassword, req)
    if (problem) return res.status(400).json({ error: 'Validation failed', fields: { newPassword: problem } })

    await query('UPDATE users SET password_hash = $2 WHERE id = $1', [req.userId, await bcrypt.hash(newPassword, SALT_ROUNDS)])
    await endAllSessions(req.userId)
    securityLog('password_changed', req)
    res.json({ token: await issueSession(req, res, req.userId) })
  } catch (err) {
    next(err)
  }
})

// DELETE /api/account  { password }
// Deletes the account and, through ON DELETE CASCADE, its movies, sign-ins and
// reset links. Can't be undone.
router.delete('/', requireAppHeader, passwordLimiter, async (req, res, next) => {
  try {
    const user = await currentPasswordOk(req, res, req.body?.password)
    if (!user) return
    await query('DELETE FROM users WHERE id = $1', [req.userId])
    clearRefreshCookie(req, res)
    securityLog('account_deleted', req, { email: maskEmail(user.email) })
    res.status(204).end()
  } catch (err) {
    next(err)
  }
})

export default router
