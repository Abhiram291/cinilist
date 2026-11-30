import jwt from 'jsonwebtoken'
import { securityLog } from '../lib/security.js'

// Reads "Authorization: Bearer <token>", verifies it, and sets req.userId.
// Only 15-minute access tokens (typ: "access") are accepted; tokens from before
// SEC-006 have no typ and are rejected.
export function requireAuth(req, res, next) {
  const header = req.headers.authorization || ''
  const [scheme, token] = header.split(' ')

  if (scheme !== 'Bearer' || !token) {
    return res.status(401).json({ error: 'Missing or malformed Authorization header' })
  }

  try {
    const payload = jwt.verify(token, process.env.JWT_SECRET, { algorithms: ['HS256'] })
    if (payload.typ !== 'access') throw new jwt.JsonWebTokenError('not an access token')
    req.userId = payload.sub
    next()
  } catch (err) {
    // Expired tokens are normal (old sessions); anything else is a bad or forged token.
    securityLog(err.name === 'TokenExpiredError' ? 'token_expired' : 'token_invalid', req, {
      reason: err.message,
    })
    return res.status(401).json({ error: 'Invalid or expired token' })
  }
}
