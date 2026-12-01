import { rateLimit, ipKeyGenerator } from 'express-rate-limit'
import { query } from '../db/index.js'

// ── Security logging ──────────────────────────────────────────────
// One JSON line per security event, prefixed "[security]" so it's easy to
// search for in Render → Logs. Never log passwords, tokens or full emails.

// "abhi@example.com" → "ab***@example.com"
export function maskEmail(email) {
  const value = String(email ?? '').trim().toLowerCase()
  const at = value.lastIndexOf('@')
  if (at < 1) return value ? '***' : undefined
  return `${value.slice(0, Math.min(2, at))}***${value.slice(at)}`
}

export function securityLog(event, req, details = {}) {
  const entry = {
    time: new Date().toISOString(),
    event,
    ip: req.ip,
    method: req.method,
    path: req.originalUrl.split('?')[0],
    ...details,
  }
  console.warn(`[security] ${JSON.stringify(entry)}`)
  storeEvent(entry)
}

// ── Stored events (for the admin page) ───────────────────────────
// Each event is also saved to the security_events table, so the admin page
// can filter them (Render's own logs are short-lived). Saving never blocks
// or breaks the request that caused it.
// Flood guard: at most STORE_PER_MINUTE events are saved per minute, so an
// attack (thousands of 429s) can't fill the free 1 GB database. The rest are
// counted and reported in one "events_dropped" line.
// Retention: events older than 30 days are deleted, at most once an hour.
const STORE_PER_MINUTE = Number(process.env.SECURITY_EVENTS_PER_MINUTE ?? 300)
let windowStart = 0
let storedInWindow = 0
let dropped = 0
let lastCleanup = 0

function storeEvent({ time, event, ip, method, path, ...details }) {
  const now = Date.now()
  if (now - windowStart >= 60_000) {
    if (dropped) console.warn(`[security] ${JSON.stringify({ time, event: 'events_dropped', count: dropped })}`)
    windowStart = now
    storedInWindow = 0
    dropped = 0
  }
  if (storedInWindow >= STORE_PER_MINUTE) {
    dropped++
    return
  }
  storedInWindow++

  query(
    'INSERT INTO security_events (event, ip, method, path, details) VALUES ($1, $2, $3, $4, $5)',
    [event.slice(0, 40), String(ip ?? '').slice(0, 64), String(method ?? '').slice(0, 10), String(path ?? '').slice(0, 200), details]
  ).catch(() => {})

  if (now - lastCleanup > 60 * 60 * 1000) {
    lastCleanup = now
    query("DELETE FROM security_events WHERE created_at < NOW() - INTERVAL '30 days'").catch(() => {})
  }
}

// ── Rate limiting ────────────────────────────────────────────────
const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1'])

// The local test suites create dozens of users from this machine, so the
// per-IP limits below skip localhost unless RATE_LIMIT_LOCALHOST=1 is set
// (tests/security/rate-limits.mjs sets it to test the limits themselves).
// On Render every request comes from a real visitor IP, so nothing is skipped.
const skipLocalhost = (req) => !process.env.RATE_LIMIT_LOCALHOST && LOOPBACK.has(req.ip)

// Builds a per-IP limiter that logs and answers 429 with a JSON error.
export function ipLimiter({ name, windowMs, limit, message, skipLocal = true }) {
  return rateLimit({
    windowMs,
    limit,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    keyGenerator: (req) => ipKeyGenerator(req.ip),
    skip: skipLocal ? skipLocalhost : undefined,
    handler: (req, res) => {
      securityLog('rate_limited', req, { limiter: name })
      res.status(429).json({ error: message })
    },
  })
}

// Cookie-based endpoints (refresh, logout) also require this header. A plain
// form or link on another site can't add it, which is a second CSRF guard on
// top of the SameSite=Strict cookie.
export function requireAppHeader(req, res, next) {
  if (req.get('X-Requested-With') !== 'cinilist') {
    securityLog('csrf_header_missing', req)
    return res.status(403).json({ error: 'Missing X-Requested-With header' })
  }
  next()
}
