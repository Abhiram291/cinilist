import { createHash, randomBytes, randomUUID } from 'node:crypto'
import jwt from 'jsonwebtoken'
import { query } from '../db/index.js'
import { securityLog } from './security.js'

// ── Access + refresh tokens (SEC-006) ─────────────────────────────
// Access token: a JWT that lasts 15 minutes. The website keeps it in memory
//   only (never localStorage) and sends it as "Authorization: Bearer …".
// Refresh token: 32 random bytes in an HttpOnly cookie that JavaScript can't
//   read, valid 30 days. It's only sent to /api/auth/* and is used to get a new
//   access token. Only its SHA-256 hash is stored, so a database leak doesn't
//   leak usable tokens.
// Rotation: every refresh replaces the refresh token with a new one in the
//   same "family" (one family = one sign-in on one device). If an already-used
//   token comes back later, someone has a copy, so the whole family is revoked.

export const ACCESS_TTL = '15m'
const REFRESH_DAYS = 30
export const REFRESH_COOKIE = 'cinilist_refresh'
const COOKIE_PATH = '/api/auth'

// Two tabs can refresh at the same moment with the same cookie. The second one
// is not an attack: within this many seconds of a rotation it just gets a
// "retry" answer (by then the browser holds the new cookie).
const graceSeconds = () => Number(process.env.REFRESH_REUSE_GRACE_SECONDS ?? 30)

const sha256 = (value) => createHash('sha256').update(value).digest('hex')

export function signAccessToken(userId) {
  return jwt.sign({ sub: userId, typ: 'access' }, process.env.JWT_SECRET, {
    algorithm: 'HS256',
    expiresIn: ACCESS_TTL,
  })
}

function setRefreshCookie(req, res, token) {
  res.cookie(REFRESH_COOKIE, token, {
    httpOnly: true, // not readable by JavaScript, so an injected script can't steal it
    secure: req.secure, // HTTPS only in production (Render reports https)
    sameSite: 'strict', // never sent by requests from other sites (CSRF)
    path: COOKIE_PATH, // only sent to the auth endpoints, not every API call
    maxAge: REFRESH_DAYS * 24 * 60 * 60 * 1000,
  })
}

export function clearRefreshCookie(req, res) {
  res.clearCookie(REFRESH_COOKIE, { httpOnly: true, secure: req.secure, sameSite: 'strict', path: COOKIE_PATH })
}

export function readRefreshCookie(req) {
  for (const part of String(req.headers.cookie ?? '').split(';')) {
    const eq = part.indexOf('=')
    if (eq > 0 && part.slice(0, eq).trim() === REFRESH_COOKIE) return part.slice(eq + 1).trim()
  }
  return null
}

// Starts (or continues) a sign-in: stores a new refresh token, sets the cookie,
// and returns a new access token.
export async function issueSession(req, res, userId, familyId = randomUUID()) {
  const token = randomBytes(32).toString('base64url')
  await query(
    `INSERT INTO refresh_tokens (user_id, family_id, token_hash, expires_at)
     VALUES ($1, $2, $3, NOW() + make_interval(days => $4))`,
    [userId, familyId, sha256(token), REFRESH_DAYS]
  )
  // Housekeeping: forget this user's tokens that expired more than a day ago.
  await query(
    "DELETE FROM refresh_tokens WHERE user_id = $1 AND expires_at < NOW() - INTERVAL '1 day'",
    [userId]
  )
  setRefreshCookie(req, res, token)
  return signAccessToken(userId)
}

// Uses the refresh cookie. Returns { userId, accessToken } on success, or
// { status, error, retry? } on failure.
export async function rotateSession(req, res) {
  const token = readRefreshCookie(req)
  if (!token) return { status: 401, error: 'Not signed in' }

  const { rows } = await query(
    `SELECT id, user_id, family_id, expires_at, used_at, revoked_at,
            used_at > NOW() - make_interval(secs => $2) AS used_recently
       FROM refresh_tokens WHERE token_hash = $1`,
    [sha256(token), graceSeconds()]
  )
  const row = rows[0]
  if (!row || row.revoked_at || row.expires_at < new Date()) {
    clearRefreshCookie(req, res)
    return { status: 401, error: 'Session expired. Please sign in again.' }
  }

  // Mark it used; only one request can win this.
  const won = await query(
    'UPDATE refresh_tokens SET used_at = NOW() WHERE id = $1 AND used_at IS NULL RETURNING id',
    [row.id]
  )
  if (!won.rowCount) {
    if (row.used_recently !== false) {
      // Lost a race with another tab (or this one) moments ago: not an attack.
      return { status: 401, error: 'Session refreshed elsewhere, retry', retry: true }
    }
    // An old, already-used token came back: someone has a copy. Revoke the family.
    await query('UPDATE refresh_tokens SET revoked_at = NOW() WHERE family_id = $1 AND revoked_at IS NULL', [
      row.family_id,
    ])
    securityLog('refresh_token_reuse', req, { family: row.family_id.slice(0, 8) })
    clearRefreshCookie(req, res)
    return { status: 401, error: 'Session expired. Please sign in again.' }
  }

  const accessToken = await issueSession(req, res, row.user_id, row.family_id)
  return { userId: row.user_id, accessToken }
}

// Logout: revokes this device's whole token family and clears the cookie.
export async function endSession(req, res) {
  const token = readRefreshCookie(req)
  if (token) {
    await query(
      `UPDATE refresh_tokens SET revoked_at = NOW()
        WHERE family_id = (SELECT family_id FROM refresh_tokens WHERE token_hash = $1)
          AND revoked_at IS NULL`,
      [sha256(token)]
    )
  }
  clearRefreshCookie(req, res)
}

// "Sign out everywhere": revokes every refresh token the user has.
export async function endAllSessions(userId) {
  await query('UPDATE refresh_tokens SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL', [userId])
}
