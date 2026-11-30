import { Router } from 'express'
import bcrypt from 'bcrypt'
import { rateLimit, ipKeyGenerator } from 'express-rate-limit'
import { query } from '../db/index.js'
import { requireAuth } from '../middleware/auth.js'
import { ipLimiter, maskEmail, securityLog } from '../lib/security.js'
import { breachCount } from '../lib/passwords.js'
import { issueSession, rotateSession, endSession, endAllSessions } from '../lib/sessions.js'

const router = Router()

// Stops password guessing: after 10 wrong passwords for the same email from
// the same IP within 15 minutes, login answers 429 until the window passes.
// Only wrong-password (401) responses count, so normal sign-ins are never limited.
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  keyGenerator: (req) =>
    `${ipKeyGenerator(req.ip)}:${String(req.body?.email ?? '').trim().toLowerCase()}`,
  requestWasSuccessful: (req, res) => res.statusCode !== 401,
  skipSuccessfulRequests: true,
  handler: (req, res) => {
    securityLog('rate_limited', req, { limiter: 'login', email: maskEmail(req.body?.email) })
    res.status(429).json({ error: 'Too many failed sign-in attempts. Try again in 15 minutes.' })
  },
})

// Stops mass sign-ups (spam accounts, CPU spent on bcrypt, and checking many
// emails through register): 10 attempts per IP per hour.
const registerLimiter = ipLimiter({
  name: 'register',
  windowMs: 60 * 60 * 1000,
  limit: 10,
  message: 'Too many sign-up attempts from this network. Try again in an hour.',
})

const SALT_ROUNDS = 12

// Login compares against this when the email doesn't exist, so a wrong email
// takes as long as a wrong password and timing can't reveal who has an account.
const DUMMY_HASH = bcrypt.hashSync('cinilist-timing-equaliser', SALT_ROUNDS)

// Same reply whether the email is taken or not quite right, so register can't be
// used to look up whether someone has an account. (A successful sign-up still
// shows the email was free; registerLimiter keeps that to 10 tries an hour.)
const EMAIL_TAKEN_MESSAGE =
  'Couldn’t create an account with these details. If you already have an account, sign in instead.'
const USERNAME_RE = /^[a-zA-Z0-9_]{3,30}$/
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const MIN_PASSWORD = 10 // was 8 before SEC-007; older accounts keep their passwords
const MAX_PASSWORD = 72 // bcrypt ignores bytes past 72

// Cookie-based endpoints (refresh, logout) also require this header. A plain
// form or link on another site can't add it, which is a second CSRF guard on
// top of the SameSite=Strict cookie.
function requireAppHeader(req, res, next) {
  if (req.get('X-Requested-With') !== 'cinilist') {
    securityLog('csrf_header_missing', req)
    return res.status(403).json({ error: 'Missing X-Requested-With header' })
  }
  next()
}

// Never send password_hash back to the client.
const publicUser = (row) => ({
  id: row.id,
  username: row.username,
  email: row.email,
  createdAt: row.created_at,
})

// POST /api/auth/register  { username, email, password }
router.post('/register', registerLimiter, async (req, res, next) => {
  try {
    const username = String(req.body?.username ?? '').trim()
    const email = String(req.body?.email ?? '').trim().toLowerCase()
    const password = String(req.body?.password ?? '')

    const errors = {}
    if (!USERNAME_RE.test(username)) {
      errors.username = 'Username must be 3–30 characters: letters, numbers, underscores'
    }
    if (!EMAIL_RE.test(email) || email.length > 255) {
      errors.email = 'Enter a valid email address'
    }
    if (password.length < MIN_PASSWORD || Buffer.byteLength(password) > MAX_PASSWORD) {
      errors.password = `Password must be ${MIN_PASSWORD}–${MAX_PASSWORD} characters`
    }
    if (Object.keys(errors).length) {
      return res.status(400).json({ error: 'Validation failed', fields: errors })
    }

    // Refuse passwords that already appear in public breach lists: attackers
    // try those first. (If HIBP can't be reached, the sign-up goes ahead.)
    const breaches = await breachCount(password)
    if (breaches === null) securityLog('breach_check_unavailable', req)
    if (breaches > 0) {
      const message = 'This password has appeared in a data breach. Choose a different one.'
      return res.status(400).json({ error: 'Validation failed', fields: { password: message } })
    }

    const passwordHash = await bcrypt.hash(password, SALT_ROUNDS)

    const { rows } = await query(
      `INSERT INTO users (username, email, password_hash)
       VALUES ($1, $2, $3)
       RETURNING id, username, email, created_at`,
      [username, email, passwordHash]
    )

    const user = rows[0]
    res.status(201).json({ token: await issueSession(req, res, user.id), user: publicUser(user) })
  } catch (err) {
    // 23505 = unique_violation (username or email already taken)
    if (err.code === '23505') {
      const field = err.constraint?.includes('email') ? 'email' : 'username'
      if (field === 'email') {
        securityLog('register_email_taken', req, { email: maskEmail(req.body?.email) })
        return res.status(409).json({ error: EMAIL_TAKEN_MESSAGE })
      }
      return res.status(409).json({
        error: `That ${field} is already taken`,
        fields: { [field]: `That ${field} is already taken` },
      })
    }
    next(err)
  }
})

// POST /api/auth/login  { email, password }
router.post('/login', loginLimiter, async (req, res, next) => {
  try {
    const email = String(req.body?.email ?? '').trim().toLowerCase()
    const password = String(req.body?.password ?? '')

    if (!email || !password) {
      return res.status(400).json({ error: 'Email and password are required' })
    }

    const { rows } = await query(
      'SELECT id, username, email, password_hash, created_at FROM users WHERE email = $1',
      [email]
    )
    const user = rows[0]

    // Same message for "no such user" and "wrong password" so attackers
    // can't use this endpoint to discover which emails are registered.
    // Always run bcrypt (against a dummy hash if there's no such user), so both
    // cases take the same time.
    const ok = await bcrypt.compare(password, user?.password_hash ?? DUMMY_HASH)
    if (!user || !ok) {
      securityLog('login_failed', req, { email: maskEmail(email) })
      return res.status(401).json({ error: 'Invalid email or password' })
    }

    res.json({ token: await issueSession(req, res, user.id), user: publicUser(user) })
  } catch (err) {
    next(err)
  }
})

// GET /api/auth/me  (requires Bearer token)
router.get('/me', requireAuth, async (req, res, next) => {
  try {
    const { rows } = await query(
      'SELECT id, username, email, created_at FROM users WHERE id = $1',
      [req.userId]
    )
    if (!rows[0]) return res.status(401).json({ error: 'User no longer exists' })
    res.json({ user: publicUser(rows[0]) })
  } catch (err) {
    next(err)
  }
})

// POST /api/auth/refresh  (refresh cookie + X-Requested-With: cinilist)
// Swaps the refresh cookie for a new one and returns a new 15-minute access token.
router.post('/refresh', requireAppHeader, async (req, res, next) => {
  try {
    const result = await rotateSession(req, res)
    if (!result.accessToken) {
      return res.status(result.status).json({ error: result.error, ...(result.retry && { retry: true }) })
    }
    const { rows } = await query('SELECT id, username, email, created_at FROM users WHERE id = $1', [
      result.userId,
    ])
    if (!rows[0]) return res.status(401).json({ error: 'User no longer exists' })
    res.json({ token: result.accessToken, user: publicUser(rows[0]) })
  } catch (err) {
    next(err)
  }
})

// POST /api/auth/logout  (refresh cookie + X-Requested-With: cinilist)
// Revokes this device's refresh tokens and clears the cookie. Always 204.
router.post('/logout', requireAppHeader, async (req, res, next) => {
  try {
    await endSession(req, res)
    res.status(204).end()
  } catch (err) {
    next(err)
  }
})

// POST /api/auth/logout-all  (requires Bearer token)
// Signs the account out on every device.
router.post('/logout-all', requireAuth, requireAppHeader, async (req, res, next) => {
  try {
    await endAllSessions(req.userId)
    res.status(204).end()
  } catch (err) {
    next(err)
  }
})

export default router
