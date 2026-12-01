// Security regression checks for the fixes in docs/THREAT_MODEL.md (SEC-001 to SEC-009).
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
const jwt = serverRequire('jsonwebtoken')
const bcrypt = serverRequire('bcrypt')
const startedAt = new Date()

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
  // reuse grace shortened from 30 s to 1 s so the reuse check doesn't wait long
  env: { ...process.env, PORT: String(PORT), RATE_LIMIT_LOCALHOST: '1', REFRESH_REUSE_GRACE_SECONDS: '1' },
})
server.stdout.on('data', (d) => logs.push(String(d)))
server.stderr.on('data', (d) => logs.push(String(d)))

// a second instance in "production proxy" mode (PROXY_SECRET set) for the SEC-006 proxy checks
const PROXY_PORT = 5004
const PROXY_SECRET = 'test-secret-' + tag
const proxyLogs = []
const proxied = spawn(process.execPath, ['--env-file=.env', 'index.js'], {
  cwd: SERVER,
  // stored-events flood guard set very low on this instance so the cap can be tested
  env: { ...process.env, PORT: String(PROXY_PORT), PROXY_SECRET, SECURITY_EVENTS_PER_MINUTE: '5' },
})
proxied.stdout.on('data', (d) => proxyLogs.push(String(d)))
proxied.stderr.on('data', (d) => proxyLogs.push(String(d)))

async function waitForServer(api = API) {
  for (let i = 0; i < 50; i++) {
    try {
      if ((await fetch(`${api}/health`)).ok) return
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

  // SEC-006: access + refresh tokens
  const APP = { 'X-Requested-With': 'cinilist' }
  const cookieOf = (res) => (res.headers.getSetCookie().find((c) => c.startsWith('cinilist_refresh=')) ?? '')
  const valueOf = (setCookie) => setCookie.split(';')[0].slice('cinilist_refresh='.length)
  const refresh = (value, headers = APP) => post('/auth/refresh', {}, { ...headers, Cookie: `cinilist_refresh=${value}` })
  const get = (p, token) => fetch(API + p, { headers: { Authorization: `Bearer ${token}` } })

  const loginRes = await post('/auth/login', { email: user.email, password: user.password })
  const c = await loginRes.json()
  const setCookie = cookieOf(loginRes)
  check('Refresh cookie: HttpOnly, SameSite=Strict, Path=/api/auth', /HttpOnly/.test(setCookie) && /SameSite=Strict/.test(setCookie) && /Path=\/api\/auth/.test(setCookie), setCookie.replace(/=[\w-]{20,}/, '=…'))
  check('Refresh cookie: lasts 30 days', /Max-Age=2592000/.test(setCookie))
  const decoded = jwt.decode(c.token)
  check('Access token: lasts 15 minutes', decoded.exp - decoded.iat === 900 && decoded.typ === 'access')
  const rt1 = valueOf(setCookie)
  const stored = await (async () => {
    const db = new pg.Client({ connectionString: env.DATABASE_URL }); await db.connect()
    const { rows } = await db.query('SELECT token_hash FROM refresh_tokens WHERE user_id = $1', [c.user.id]); await db.end()
    return rows.map((r) => r.token_hash.trim())
  })()
  check('Refresh token stored only as a hash', stored.length > 0 && !stored.includes(rt1))

  check('Refresh without X-Requested-With → 403', (await refresh(rt1, {})).status === 403)
  check('Refresh without cookie → 401', (await post('/auth/refresh', {}, APP)).status === 401)
  check('Refresh with a forged cookie → 401', (await refresh('forged-value')).status === 401)

  const r1 = await refresh(rt1)
  const r1body = await r1.json()
  const rt2 = valueOf(cookieOf(r1))
  check('Refresh → new access token + new refresh cookie', r1.status === 200 && Boolean(r1body.token) && rt2 && rt2 !== rt1)
  check('New access token works', (await get('/movies', r1body.token)).status === 200)

  const race = await refresh(rt1)
  check('Old cookie within 1 s (two tabs racing) → 401 "retry", not an attack', race.status === 401 && (await race.json()).retry === true)
  check('…and the session survives (newer cookie still works)', (await refresh(rt2)).status === 200)

  // Reuse after the grace period: someone has a copy → whole family revoked
  const famA = await post('/auth/login', { email: user.email, password: user.password })
  const a1 = valueOf(cookieOf(famA))
  const a2res = await refresh(a1)
  const a2 = valueOf(cookieOf(a2res))
  await new Promise((r) => setTimeout(r, 1500))
  check('Reused old refresh token → 401', (await refresh(a1)).status === 401)
  check('…and the stolen chain is revoked (newest token dead too)', (await refresh(a2)).status === 401)

  // Logout revokes this device's chain only
  const devB = valueOf(cookieOf(await post('/auth/login', { email: user.email, password: user.password })))
  const devC = valueOf(cookieOf(await post('/auth/login', { email: user.email, password: user.password })))
  const loggedOut = await post('/auth/logout', {}, { ...APP, Cookie: `cinilist_refresh=${devB}` })
  check('Logout → 204 and clears the cookie', loggedOut.status === 204 && /cinilist_refresh=;/.test(cookieOf(loggedOut)))
  check('Logout: that refresh token is dead', (await refresh(devB)).status === 401)
  const devCres = await refresh(devC)
  check('Logout: other devices stay signed in', devCres.status === 200)

  // Sign out everywhere
  const devD = valueOf(cookieOf(devCres))
  const access = (await (await post('/auth/login', { email: user.email, password: user.password })).json()).token
  check('Logout-all → 204', (await post('/auth/logout-all', {}, { ...APP, Authorization: `Bearer ${access}` })).status === 204)
  check('Logout-all: every refresh token is dead', (await refresh(devD)).status === 401)

  const oldStyle = jwt.sign({ sub: c.user.id }, env.JWT_SECRET, { expiresIn: '7d' })
  check('Old 7-day tokens (no typ) rejected', (await get('/movies', oldStyle)).status === 401)
  check('API responses: Cache-Control no-store', (await fetch(`${API}/health`)).headers.get('cache-control') === 'no-store')

  // SEC-006: production proxy mode (PROXY_SECRET set)
  const PAPI = `http://localhost:${PROXY_PORT}/api`
  await waitForServer(PAPI)
  check('Proxy mode: request without the secret → 403', (await fetch(`${PAPI}/tmdb/search?q=x`)).status === 403)
  check('Proxy mode: wrong secret → 403', (await fetch(`${PAPI}/tmdb/search?q=x`, { headers: { 'x-origin-secret': 'nope' } })).status === 403)
  check('Proxy mode: health still open', (await fetch(`${PAPI}/health`)).status === 200)
  const viaProxy = await fetch(`${PAPI}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-origin-secret': PROXY_SECRET, 'X-Forwarded-For': '203.0.113.7' },
    body: JSON.stringify({ email: `nobody_${tag}@example.com`, password: 'wrong-password' }),
  })
  await new Promise((r) => setTimeout(r, 200))
  check('Proxy mode: with the secret → answered normally', viaProxy.status === 401)
  check('Proxy mode: visitor IP taken from X-Forwarded-For', proxyLogs.join('').includes('"ip":"203.0.113.7"'))

  // Admin page: stored events flood guard (proxy instance allows 5 stored events a minute)
  for (let i = 0; i < 20; i++) await fetch(`${PAPI}/tmdb/search?q=x`)
  await new Promise((r) => setTimeout(r, 300))
  {
    const db = new pg.Client({ connectionString: env.DATABASE_URL }); await db.connect()
    const { rows } = await db.query("SELECT COUNT(*)::int AS n FROM security_events WHERE event = 'proxy_secret_invalid' AND created_at >= $1", [startedAt])
    await db.end()
    check('Events: flood guard caps what is stored (22 blocked calls → ≤ 5 rows)', rows[0].n >= 2 && rows[0].n <= 5, `${rows[0].n} stored`)
  }

  // Admin API (/api/admin/*)
  const ADMIN_PATHS = ['/admin/overview', '/admin/users', '/admin/events', '/admin/health']
  const asUser = (await (await post('/auth/login', { email: user.email, password: user.password })).json()).token
  check('Admin: no token → 404 on every admin route', (await Promise.all(ADMIN_PATHS.map((p) => fetch(API + p)))).every((r) => r.status === 404))
  check('Admin: forged token → 404', (await fetch(`${API}/admin/overview`, { headers: { Authorization: 'Bearer forged.token.here' } })).status === 404)
  check('Admin: normal user → 404 on every admin route', (await Promise.all(ADMIN_PATHS.map((p) => get(p, asUser)))).every((r) => r.status === 404))
  check('Admin: user responses say isAdmin false', (await (await get('/auth/me', asUser)).json()).user.isAdmin === false)
  const expired = jwt.sign({ sub: c.user.id, typ: 'access', iat: Math.floor(Date.now() / 1000) - 3600, exp: Math.floor(Date.now() / 1000) - 60 }, env.JWT_SECRET)
  check('Admin: expired token → 401 (so the page can renew it)', (await get('/admin/overview', expired)).status === 401)

  // make the test user an admin, and a separate target user, straight in the database
  const target = { username: `sec_t_${tag}`, email: `sec_t_${tag}@example.com`, password: 'Cl-target-8Kp3-mZq7' }
  {
    const db = new pg.Client({ connectionString: env.DATABASE_URL }); await db.connect()
    await db.query('UPDATE users SET is_admin = true WHERE email = $1', [user.email])
    await db.query('INSERT INTO users (username, email, password_hash) VALUES ($1, $2, $3)', [target.username, target.email, await bcrypt.hash(target.password, 4)])
    await db.end()
  }
  const asAdmin = (await (await post('/auth/login', { email: user.email, password: user.password })).json()).token
  check('Admin: old token still works after promotion (is_admin read from the DB each time)', (await get('/admin/overview', asUser)).status === 200)

  const ov = await (await get('/admin/overview', asAdmin)).json()
  check('Admin overview: counts + DB size', ov.users?.total >= 2 && typeof ov.database?.bytes === 'number' && ov.movies?.byStatus?.planning >= 0)
  const usersRes = await get(`/admin/users?q=${encodeURIComponent(target.username)}`, asAdmin)
  const usersText = await usersRes.text()
  const targetRow = JSON.parse(usersText).users?.[0]
  check('Admin users: search finds the user', usersRes.status === 200 && targetRow?.username === target.username)
  check('Admin users: no password hashes or reviews', !/password|\$2b\$|review/i.test(usersText))
  check('Admin users: "%" in search is literal, not a wildcard', (await (await get('/admin/users?q=%25', asAdmin)).json()).users.length === 0)
  const health = await (await get('/admin/health', asAdmin)).json()
  check('Admin health: API, database, TMDB', health.api?.ok && health.database?.ok && typeof health.tmdb?.ok === 'boolean')

  // actions
  const targetLogin = await post('/auth/login', { email: target.email, password: target.password })
  const targetCookie = valueOf(cookieOf(targetLogin))
  const postAs = (p, token, headers = APP) => post(p, {}, { ...headers, Authorization: `Bearer ${token}` })
  check('Admin action without X-Requested-With → 403', (await postAs(`/admin/users/${targetRow.id}/sign-out`, asAdmin, {})).status === 403)
  check('Admin action by a normal user → 404', (await postAs(`/admin/users/${targetRow.id}/sign-out`, (await (await post('/auth/login', { email: target.email, password: target.password })).json()).token)).status === 404)
  check('Admin action on an unknown id → 404', (await postAs('/admin/users/00000000-0000-4000-8000-000000000000/sign-out', asAdmin)).status === 404)
  check('Admin sign-out everywhere → 204', (await postAs(`/admin/users/${targetRow.id}/sign-out`, asAdmin)).status === 204)
  check('…the user\'s refresh token is dead', (await refresh(targetCookie)).status === 401)

  const keep = valueOf(cookieOf(await post('/auth/login', { email: target.email, password: target.password })))
  const tp = await postAs(`/admin/users/${targetRow.id}/temp-password`, asAdmin)
  const { password: temp } = await tp.json()
  check('Admin temp password → 12+ characters, returned once', tp.status === 200 && typeof temp === 'string' && temp.length >= 12)
  check('…old password no longer works', (await post('/auth/login', { email: target.email, password: target.password })).status === 401)
  check('…temporary password works', (await post('/auth/login', { email: target.email, password: temp })).status === 200)
  check('…existing sessions were ended', (await refresh(keep)).status === 401)

  // stored events
  await new Promise((r) => setTimeout(r, 300))
  {
    const db = new pg.Client({ connectionString: env.DATABASE_URL }); await db.connect()
    const { rows } = await db.query('SELECT event, details::text AS d FROM security_events WHERE created_at >= $1', [startedAt])
    await db.end()
    const all = rows.map((r) => r.d).join(' ')
    check('Events stored: admin_denied and admin_action present', rows.some((r) => r.event === 'admin_denied') && rows.some((r) => r.event === 'admin_action'))
    check('Events stored: no passwords (incl. the temp one) or full emails', !all.includes(temp) && !all.includes(target.password) && !all.includes(user.email))
    const ev = await (await get('/admin/events?since=1h&event=admin_action', asAdmin)).json()
    check('Admin events API: filter by type', ev.events.length > 0 && ev.events.every((e) => e.event === 'admin_action') && Array.isArray(ev.counts))
  }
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
  for (const e of ['login_failed', 'register_email_taken', 'rate_limited', 'token_invalid', 'refresh_token_reuse', 'csrf_header_missing']) {
    check(`Log: "${e}" event recorded`, events.has(e))
  }
  check('Log: emails are masked', !out.includes(user.email) && out.includes('se***@example.com'))
  check('Log: no passwords in logs', !out.includes('wrong-password') && !out.includes(user.password))
} catch (err) {
  failed++
  console.log('FAIL  ' + err.message)
} finally {
  server.kill()
  proxied.kill()
  // clean up the users this script created
  try {
    const db = new pg.Client({ connectionString: env.DATABASE_URL })
    await db.connect()
    await db.query("DELETE FROM users WHERE username LIKE 'sec\\_%'")
    await db.query('DELETE FROM security_events WHERE created_at >= $1', [startedAt])
    await db.end()
  } catch (err) {
    console.log('(cleanup skipped: ' + err.message + ')')
  }
  console.log(`\n${passed}/${passed + failed} passed`)
  process.exitCode = failed ? 1 : 0
}
