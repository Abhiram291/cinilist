// Security regression checks for the fixes in docs/THREAT_MODEL.md (SEC-001 to SEC-005, SEC-007 to SEC-009).
//
// Starts its own copy of the API on port 5003 with the per-IP rate limits
// switched ON for localhost (RATE_LIMIT_LOCALHOST=1), runs the checks, deletes
// the users it created, and stops the server. Uses the local database from
// server/.env. Never run this against the live site.
//
//   node tests/security/security-checks.mjs
import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const SERVER = path.join(ROOT, 'server')
const PORT = 5003
const API = `http://localhost:${PORT}/api`
const tag = Date.now().toString(36)

let passed = 0
let failed = 0
function check(name, ok, detail = '') {
  if (ok) passed++
  else failed++
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`)
}

// local database + JWT secret from server/.env (for setup that can't go through the API)
const env = Object.fromEntries(
  readFileSync(path.join(SERVER, '.env'), 'utf8')
    .split('\n')
    .filter((l) => /^[A-Z_]+=/.test(l))
    .map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)])
)
const serverRequire = createRequire(path.join(SERVER, 'package.json'))
const pg = serverRequire('pg')

const post = (p, body, headers = {}) =>
  fetch(API + p, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
  })

// ── start a private API instance ──
const logs = []
const server = spawn(process.execPath, ['--env-file=.env', 'index.js'], {
  cwd: SERVER,
  env: { ...process.env, PORT: String(PORT), RATE_LIMIT_LOCALHOST: '1' },
})
server.stdout.on('data', (d) => logs.push(String(d)))
server.stderr.on('data', (d) => logs.push(String(d)))

async function waitForServer() {
  for (let i = 0; i < 50; i++) {
    try {
      if ((await fetch(`${API}/health`)).ok) return
    } catch {}
    await new Promise((r) => setTimeout(r, 200))
  }
  throw new Error('API did not start on port ' + PORT)
}

const user = { username: `sec_${tag}`, email: `sec_${tag}@example.com`, password: 'Cl-test-7Hq2-wZp9' }

try {
  await waitForServer()

  // SEC-003: security headers, no fingerprint
  const h = (await fetch(`${API}/health`)).headers
  check('Headers: no X-Powered-By', !h.has('x-powered-by'))
  check('Headers: X-Content-Type-Options nosniff', h.get('x-content-type-options') === 'nosniff')
  check('Headers: X-Frame-Options set', Boolean(h.get('x-frame-options')))
  check('Headers: Content-Security-Policy set', Boolean(h.get('content-security-policy')))
  check('Headers: CORS still allows the website', (await fetch(`${API}/health`, { headers: { Origin: 'http://localhost:5173' } })).headers.get('access-control-allow-origin') === 'http://localhost:5173')

  // register attempt 1 (counts towards the register limit)
  check('Register works', (await post('/auth/register', user)).status === 201)

  // SEC-001: duplicate email doesn't say the email is registered (attempt 2)
  const dup = await post('/auth/register', { ...user, username: `sec2_${tag}` })
  const dupBody = await dup.json()
  check('Duplicate email → 409', dup.status === 409)
  check('Duplicate email message is generic', !/email is already taken/i.test(dupBody.error) && !dupBody.fields?.email, dupBody.error)

  // SEC-001: login timing is the same for real and unknown emails
  const time = async (email) => {
    const t0 = performance.now()
    await post('/auth/login', { email, password: 'wrong-password' })
    return performance.now() - t0
  }
  let known = 0
  let unknown = 0
  for (let i = 0; i < 5; i++) {
    known += await time(user.email)
    unknown += await time(`nobody_${tag}_${i}@example.com`)
  }
  const ratio = unknown / known
  check('Login timing: unknown email ≈ real email', ratio > 0.6 && ratio < 1.6, `avg ${Math.round(known / 5)} ms vs ${Math.round(unknown / 5)} ms`)

  // SEC-007: password rules (register attempts 3 and 4)
  const short = await post('/auth/register', { username: `sec3_${tag}`, email: `sec3_${tag}@example.com`, password: 'abcdefgh9' })
  check('Password: 9 characters → 400', short.status === 400 && /10–72/.test((await short.json()).fields?.password))
  const pwned = await post('/auth/register', { username: `sec4_${tag}`, email: `sec4_${tag}@example.com`, password: 'password123' })
  check('Password: breached "password123" → 400', pwned.status === 400 && /data breach/.test((await pwned.json()).fields?.password))

  // SEC-002: register limit — 10 attempts per IP per hour; attempts 5–10 are invalid (no users created)
  const codes = []
  for (let i = 5; i <= 11; i++) codes.push((await post('/auth/register', { username: 'x' })).status)
  check('Register limit: attempts 5–10 allowed', codes.slice(0, 6).every((c) => c === 400), codes.join(' '))
  check('Register limit: 11th attempt → 429', codes[6] === 429)

  // sign in for the movie checks below
  const c = await (await post('/auth/login', { email: user.email, password: user.password })).json()
  const auth = { Authorization: `Bearer ${c.token}` }

  // SEC-009: title/poster/year come from TMDB, not from the request
  const fake = await post('/movies', { tmdbId: 438631, title: 'Hacked title', posterPath: '/evil.jpg', releaseYear: 1900 }, auth)
  const fakeMovie = (await fake.json()).movie
  check('Add: stored title comes from TMDB', fake.status === 201 && fakeMovie?.title === 'Dune' && fakeMovie?.releaseYear === '2021', `${fake.status} ${fakeMovie?.title} ${fakeMovie?.releaseYear}`)
  check('Add: poster comes from TMDB', fakeMovie?.posterPath !== '/evil.jpg' && /^\/\w+\.jpg$/.test(fakeMovie?.posterPath ?? ''))
  const noSuch = await post('/movies', { tmdbId: 999999999 }, auth)
  check('Add: unknown TMDB id → 400', noSuch.status === 400)

  // SEC-008: per-user movie cap (fill the library straight in the database)
  const db = new pg.Client({ connectionString: env.DATABASE_URL })
  await db.connect()
  await db.query(
    `INSERT INTO user_movies (user_id, tmdb_id, title, status)
     SELECT $1, 1000000 + g, 'filler ' || g, 'planning' FROM generate_series(1, 4999) g`,
    [c.user.id]
  )
  await db.end()
  const full = await post('/movies', { tmdbId: 27205 }, auth)
  const fullBody = await full.json()
  check('Cap: 5,001st movie → 403', full.status === 403 && /library is full/.test(fullBody.error), fullBody.error)

  // SEC-002: TMDB limit — 100 per IP per minute (unauthenticated calls: no TMDB quota used)
  const tmdb = []
  for (let i = 0; i < 101; i++) tmdb.push((await fetch(`${API}/tmdb/movie/1`)).status)
  check('TMDB limit: first 100 not limited', tmdb.slice(0, 100).every((c) => c === 401))
  check('TMDB limit: 101st → 429', tmdb[100] === 429)

  // SEC-005: forged token is logged
  await fetch(`${API}/movies`, { headers: { Authorization: 'Bearer not.a.token' } })

  // SEC-005: security log lines
  await new Promise((r) => setTimeout(r, 200))
  const out = logs.join('')
  const lines = out.split('\n').filter((l) => l.startsWith('[security] '))
  const events = new Set(lines.map((l) => JSON.parse(l.slice(11)).event))
  for (const e of ['login_failed', 'register_email_taken', 'rate_limited', 'token_invalid']) {
    check(`Log: "${e}" event recorded`, events.has(e))
  }
  check('Log: emails are masked', !out.includes(user.email) && out.includes('se***@example.com'))
  check('Log: no passwords in logs', !out.includes('wrong-password') && !out.includes(user.password))
} catch (err) {
  failed++
  console.log('FAIL  ' + err.message)
} finally {
  server.kill()
  // clean up the users this script created
  try {
    const db = new pg.Client({ connectionString: env.DATABASE_URL })
    await db.connect()
    await db.query("DELETE FROM users WHERE username LIKE 'sec\\_%'")
    await db.end()
  } catch (err) {
    console.log('(cleanup skipped: ' + err.message + ')')
  }
  console.log(`\n${passed}/${passed + failed} passed`)
  process.exitCode = failed ? 1 : 0
}
