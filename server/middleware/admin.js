import jwt from 'jsonwebtoken'
import { query } from '../db/index.js'
import { securityLog } from '../lib/security.js'

const notFound = (req, res) =>
  res.status(404).json({ error: `No route for ${req.method} ${req.originalUrl}` })

// Guards /api/admin/*. To anyone who isn't the admin it answers exactly like
// an unknown route (404), so the admin area doesn't admit it exists:
// - no token, a forged token, or a non-admin account → 404 (logged as admin_denied)
// - an *expired* access token → 401, so the admin's own page renews it as usual
//   (an expired token has a valid signature, so only real users can cause this)
// is_admin is read from the database on every request; the token and the
// browser are never trusted for it.
export async function requireAdmin(req, res, next) {
  const [scheme, token] = String(req.headers.authorization ?? '').split(' ')
  let userId = null
  if (scheme === 'Bearer' && token) {
    try {
      const payload = jwt.verify(token, process.env.JWT_SECRET, { algorithms: ['HS256'] })
      if (payload.typ === 'access') userId = payload.sub
    } catch (err) {
      if (err.name === 'TokenExpiredError') {
        return res.status(401).json({ error: 'Invalid or expired token' })
      }
    }
  }

  try {
    const { rows } = userId ? await query('SELECT is_admin FROM users WHERE id = $1', [userId]) : { rows: [] }
    if (!rows[0]?.is_admin) {
      securityLog('admin_denied', req, userId ? { reason: 'not an admin' } : { reason: 'no valid token' })
      return notFound(req, res)
    }
    req.userId = userId
    next()
  } catch (err) {
    next(err)
  }
}
