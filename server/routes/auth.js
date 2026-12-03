import { Router } from 'express'
import bcrypt from 'bcrypt'
import { rateLimit, ipKeyGenerator } from 'express-rate-limit'
import { query } from '../db/index.js'
import { requireAuth } from '../middleware/auth.js'
import { ipLimiter, maskEmail, securityLog, requireAppHeader } from '../lib/security.js'
import { createHash, randomBytes } from 'node:crypto'
import { newPasswordProblem, lengthProblem, SALT_ROUNDS } from '../lib/passwords.js'
import { issueSession, rotateSession, endSession, endAllSessions } from '../lib/sessions.js'
import { sendMail, escapeHtml } from '../lib/mail.js'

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

// Never send password_hash back to the client.
const publicUser = (row) => ({
  id: row.id,
  username: row.username,
  email: row.email,
  createdAt: row.created_at,
  isAdmin: row.is_admin === true,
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
    const tooShort = lengthProblem(password)
    if (tooShort) errors.password = tooShort
    if (Object.keys(errors).length) {
      return res.status(400).json({ error: 'Validation failed', fields: errors })
    }

    // Refuse passwords that already appear in public breach lists: attackers
    // try those first. (If HIBP can't be reached, the sign-up goes ahead.)
    const problem = await newPasswordProblem(password, req)
    if (problem) {
      return res.status(400).json({ error: 'Validation failed', fields: { password: problem } })
    }

    const passwordHash = await bcrypt.hash(password, SALT_ROUNDS)

    const { rows } = await query(
      `INSERT INTO users (username, email, password_hash)
       VALUES ($1, $2, $3)
       RETURNING id, username, email, created_at, is_admin`,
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
      'SELECT id, username, email, password_hash, created_at, is_admin FROM users WHERE email = $1',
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
      'SELECT id, username, email, created_at, is_admin FROM users WHERE id = $1',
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
    const { rows } = await query('SELECT id, username, email, created_at, is_admin FROM users WHERE id = $1', [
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

// ── Forgot password ───────────────────────────────────────────────
// 1. POST /forgot-password { email } always answers the same 200, whether the
//    email has an account or not (no enumeration). If it does, a one-time link
//    is emailed: <site>/reset-password#token=… . The token is 32 random bytes;
//    only its SHA-256 hash is stored, it works once, for 30 minutes, and asking
//    again replaces any older link. The email is sent after the answer, so the
//    response time doesn't depend on whether the account exists.
// 2. POST /reset-password { token, password } sets the new password (same rules
//    as sign-up) and signs the account out everywhere.
// The token sits in the URL's #fragment, which browsers never send to servers,
// so it doesn't end up in Vercel's or Render's request logs.
const RESET_MINUTES = 30
const RESET_RESEND_SECONDS = 60 // one email per account per minute, at most
const sha256 = (value) => createHash('sha256').update(value).digest('hex')
const appUrl = () => (process.env.APP_URL || process.env.CLIENT_ORIGIN || 'http://localhost:5173').replace(/\/$/, '')
const FORGOT_MESSAGE =
  'If an account uses that email, we’ve sent it a link to reset the password. The link works for 30 minutes.'

const forgotLimiter = ipLimiter({
  name: 'forgot',
  windowMs: 60 * 60 * 1000,
  limit: 10,
  message: 'Too many password reset requests from this network. Try again in an hour.',
})
const resetLimiter = ipLimiter({
  name: 'reset',
  windowMs: 15 * 60 * 1000,
  limit: 20,
  message: 'Too many attempts. Try again in 15 minutes.',
})

async function emailResetLink(user, token, req) {
  const link = `${appUrl()}/reset-password#token=${token}`
  try {
    await sendMail({
      to: user.email,
      subject: 'Reset your Cinilist password',
      text:
        `Hi ${user.username},\n\nSomeone (hopefully you) asked to reset your Cinilist password.\n` +
        `Open this link within ${RESET_MINUTES} minutes to choose a new one:\n\n${link}\n\n` +
        `If it wasn't you, ignore this email: your password stays the same.\n`,
      html:
        `<p>Hi ${escapeHtml(user.username)},</p>` +
        `<p>Someone (hopefully you) asked to reset your Cinilist password. ` +
        `Open this link within ${RESET_MINUTES} minutes to choose a new one:</p>` +
        `<p><a href="${link}">Reset my password</a></p>` +
        `<p>If it wasn't you, ignore this email: your password stays the same.</p>`,
    })
  } catch (err) {
    securityLog('reset_email_failed', req, { error: err.message })
  }
}

router.post('/forgot-password', forgotLimiter, async (req, res, next) => {
  try {
    const email = String(req.body?.email ?? '').trim().toLowerCase()
    if (!EMAIL_RE.test(email) || email.length > 255) {
      return res.status(400).json({ error: 'Validation failed', fields: { email: 'Enter a valid email address' } })
    }

    const { rows } = await query('SELECT id, username, email FROM users WHERE email = $1', [email])
    const user = rows[0]
    securityLog('password_reset_requested', req, { email: maskEmail(email), account: Boolean(user) })
    res.json({ message: FORGOT_MESSAGE })

    if (!user) return
    // Throttle per account so the form can't be used to flood someone's inbox.
    const recent = await query(
      'SELECT 1 FROM password_resets WHERE user_id = $1 AND created_at > NOW() - make_interval(secs => $2)',
      [user.id, RESET_RESEND_SECONDS]
    )
    if (recent.rowCount) return
    const token = randomBytes(32).toString('base64url')
    await query('DELETE FROM password_resets WHERE user_id = $1', [user.id]) // older links stop working
    await query(
      `INSERT INTO password_resets (user_id, token_hash, expires_at)
       VALUES ($1, $2, NOW() + make_interval(mins => $3))`,
      [user.id, sha256(token), RESET_MINUTES]
    )
    await emailResetLink(user, token, req)
  } catch (err) {
    if (res.headersSent) console.error('forgot-password:', err.message)
    else next(err)
  }
})

router.post('/reset-password', resetLimiter, async (req, res, next) => {
  try {
    const token = String(req.body?.token ?? '')
    const password = String(req.body?.password ?? '')
    const invalid = () =>
      res.status(400).json({ error: 'This reset link is invalid or has expired. Ask for a new one.' })
    if (!/^[\w-]{43}$/.test(token)) return invalid()

    const { rows } = await query(
      'SELECT user_id FROM password_resets WHERE token_hash = $1 AND used_at IS NULL AND expires_at > NOW()',
      [sha256(token)]
    )
    if (!rows[0]) {
      securityLog('password_reset_invalid', req)
      return invalid()
    }

    const problem = await newPasswordProblem(password, req)
    if (problem) return res.status(400).json({ error: 'Validation failed', fields: { password: problem } })

    // Use the link up; only one request can win this.
    const won = await query(
      'UPDATE password_resets SET used_at = NOW() WHERE token_hash = $1 AND used_at IS NULL RETURNING user_id',
      [sha256(token)]
    )
    if (!won.rowCount) return invalid()
    const userId = won.rows[0].user_id

    await query('UPDATE users SET password_hash = $2 WHERE id = $1', [userId, await bcrypt.hash(password, SALT_ROUNDS)])
    await query('DELETE FROM password_resets WHERE user_id = $1 AND used_at IS NULL', [userId])
    await endAllSessions(userId) // anyone signed in with the old password is signed out
    securityLog('password_reset_done', req)
    res.json({ message: 'Your password has been changed. Sign in with the new one.' })
  } catch (err) {
    next(err)
  }
})

export default router
