import { timingSafeEqual } from 'node:crypto'
import { securityLog } from './security.js'

// In production the website (cinilist.vercel.app) passes /api/* on to this API,
// so the browser sees one site and the SameSite=Strict refresh cookie works
// (Safari blocks cookies between two different sites). Vercel adds a secret
// "x-origin-secret" header to every proxied request.
//
// When PROXY_SECRET is set:
// - requests without the right secret get 403 (nobody can skip the website and
//   call onrender.com directly, e.g. with a fake X-Forwarded-For);
// - req.ip becomes the visitor's IP. Vercel overwrites X-Forwarded-For with the
//   visitor's real IP, so the first entry is trustworthy once the secret matched.
// Without PROXY_SECRET (local development) nothing changes.
export function proxyGate(req, res, next) {
  const secret = process.env.PROXY_SECRET
  if (!secret || req.path === '/api/health') return next()

  const given = Buffer.from(String(req.get('x-origin-secret') ?? ''))
  const expected = Buffer.from(secret)
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
    securityLog('proxy_secret_invalid', req)
    return res.status(403).json({ error: 'Use the website: https://cinilist.vercel.app' })
  }

  const visitorIp = String(req.get('x-forwarded-for') ?? '').split(',')[0].trim()
  if (visitorIp) Object.defineProperty(req, 'ip', { value: visitorIp, configurable: true })
  next()
}
