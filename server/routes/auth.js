import { Router } from 'express'
import bcrypt from 'bcrypt'
import jwt from 'jsonwebtoken'
import { rateLimit, ipKeyGenerator } from 'express-rate-limit'
import { query } from '../db/index.js'
import { requireAuth } from '../middleware/auth.js'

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
  message: { error: 'Too many failed sign-in attempts. Try again in 15 minutes.' },
})

const SALT_ROUNDS = 12
const USERNAME_RE = /^[a-zA-Z0-9_]{3,30}$/
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const MIN_PASSWORD = 8
const MAX_PASSWORD = 72 // bcrypt ignores bytes past 72

function signToken(userId) {
  return jwt.sign({ sub: userId }, process.env.JWT_SECRET, {
    expiresIn: process.env.JWT_EXPIRES_IN || '7d',
  })
}

// Never send password_hash back to the client.
const publicUser = (row) => ({
  id: row.id,
  username: row.username,
  email: row.email,
  createdAt: row.created_at,
})

// POST /api/auth/register  { username, email, password }
router.post('/register', async (req, res, next) => {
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

    const passwordHash = await bcrypt.hash(password, SALT_ROUNDS)

    const { rows } = await query(
      `INSERT INTO users (username, email, password_hash)
       VALUES ($1, $2, $3)
       RETURNING id, username, email, created_at`,
      [username, email, passwordHash]
    )

    const user = rows[0]
    res.status(201).json({ token: signToken(user.id), user: publicUser(user) })
  } catch (err) {
    // 23505 = unique_violation (username or email already taken)
    if (err.code === '23505') {
      const field = err.constraint?.includes('email') ? 'email' : 'username'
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
    const ok = user && (await bcrypt.compare(password, user.password_hash))
    if (!ok) {
      return res.status(401).json({ error: 'Invalid email or password' })
    }

    res.json({ token: signToken(user.id), user: publicUser(user) })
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

export default router
