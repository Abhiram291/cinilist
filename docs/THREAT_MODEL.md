# Cinilist — Threat Model

**Version:** 1.8 · **Date:** 3 Dec 2026 · **Covers:** the live app at https://cinilist.vercel.app (PRD v1.8) plus the v1.9 sign-in posters built and tested locally

| Version | Change |
|---|---|
| 1.0 | First model: 30+ threats, 4 confirmed by local testing |
| 1.1 | Fixes SEC-001 to SEC-005 applied and verified; 2FA on GitHub and Vercel; Dependabot and secret scanning on. Statuses below updated |
| 1.2 | SEC-007 to SEC-009: password rules (S2), movie cap (D3), titles from TMDB (T4). S4 (real logout) to be redone as access + refresh tokens; I4 (DB role) deferred |
| 1.3 | SEC-006: access + refresh tokens, `/api` proxied through Vercel with a secret header. S4 and A4 updated |
| 1.4 | Brought up to date with the code: entry points (§5) now list the refresh/logout endpoints and the current password and movie rules; E4 (CSRF) describes the refresh cookie and its guards |
| 1.5 | **Admin page** added: new entry point `/api/admin/*`, new threats E5–E6, I9, D6 |
| 1.6 | **Forgot password, My account, Stats, Where to watch** (PRD v1.7): new entry points `/api/auth/forgot-password`, `/api/auth/reset-password`, `/api/account/*`, `/api/movies/stats`; new third party **Brevo** (sends the emails). New threats S6–S7, I10–I12, D7. Checks added to `tests/security/security-checks.mjs` (SEC-010, SEC-011) |
| 1.7 | **Installable app (PRD v1.8)**: new entry points `/manifest.webmanifest` and the service worker `/sw.js`. New threats T7 (a bad service worker) and I13 (private data left on the device). No new third party, no new server code |
| 1.8 | **Sign-in posters (PRD v1.9)**: new unauthenticated entry point `GET /api/public/posters` (random films from TMDB). New threat D8 (using it to burn the TMDB quota or wake the server). No member data involved. Checks added to `tests/security/security-checks.mjs` |
**Method:** data-flow diagram + STRIDE, with each threat rated by likelihood × impact. Several threats were **confirmed by testing the local API** (marked ✔ *confirmed*); nothing was attacked on the live site.

**How to use this document:** it answers *"what could go wrong, and how bad would it be?"* The **Open risks** list (§7) is the work queue, and the **Test plan** (§8) is what to try next. Findings that turn out real get a `SEC-` entry in `BUG_LOG.md`.

---

## 1. Scope

**In scope:** the React website, the Express API, the PostgreSQL database, the TMDB proxy, and the hosting accounts that control them (GitHub, Vercel, Render, Neon).

**Out of scope:** TMDB's own security, the hosts' infrastructure, users' own devices and browsers, and physical security of the developer's Mac (assumed trusted, see §9).

---

## 2. System and data flow

```
                         TRUST BOUNDARY: the internet
 ┌──────────────┐  HTTPS   ┌───────────────────┐  HTTPS + JWT  ┌──────────────────────┐
 │ User's       │ ───────► │ Website (Vercel)  │               │ API (Render, Express) │
 │ browser      │ ◄─────── │ static React app  │               │ cinilist-api          │
 │              │                                              │                      │
 │ memory: 15m  │ ─── /api/... ──► Vercel adds secret ────────►│ requireAuth (JWT)    │
 │ HttpOnly     │ ◄──────────────────────── JSON ───────────── │ rate limit (login)   │
 └──────────────┘                                              └───┬──────────┬───────┘
                                                                   │ TLS      │ HTTPS + API key
                                                                   ▼          ▼
                                                    ┌──────────────────┐  ┌──────────┐
                                                    │ Neon PostgreSQL  │  │ TMDB API │
                                                    │ users,           │  │ (3rd     │
                                                    │ user_movies      │  │  party)  │
                                                    └──────────────────┘  └──────────┘

 Control plane (who can change any of the above):
   GitHub repo (public) ──push──► Vercel + Render auto-deploy
   Dashboards: Vercel · Render (env vars: DATABASE_URL, JWT_SECRET, TMDB_API_KEY) · Neon
```

**Trust boundaries** (where data crosses from less-trusted to more-trusted):
1. **Browser → API:** everything in a request (body, query, headers, token) is attacker-controlled.
2. **API → database:** the API holds full database credentials.
3. **API → TMDB:** TMDB responses are third-party data.
4. **Developer → hosting accounts:** whoever controls these accounts controls the app.

---

## 3. Assets (what's worth protecting)

| # | Asset | Where it lives | Why it matters |
|---|---|---|---|
| A1 | **Users' passwords** | Only as bcrypt hashes (`users.password_hash`) | People reuse passwords on other sites |
| A2 | **Users' emails** | `users.email` | Personal data; enables phishing and spam |
| A3 | **Users' lists, ratings and reviews** | `user_movies` | Private by design; reviews may be personal |
| A4 | **Login tokens** | Access JWT in page memory (15 min); refresh token in an HttpOnly cookie (30 days, rotated, hashed in the DB) | A stolen access token = up to 15 minutes; the refresh token can't be read by scripts |
| A5 | **`JWT_SECRET`** | Render env var | Lets anyone forge a token for **any** user |
| A6 | **`DATABASE_URL`** (Neon owner password) | Render env var; Neon dashboard | Full read/write/delete of all data |
| A7 | **`TMDB_API_KEY`** | Render env var | Abuse could get the key banned, breaking search |
| A8 | **Hosting and code accounts** | GitHub, Vercel, Render, Neon (Render and Neon sign in with GitHub) | Control of deploys, secrets and data |
| A9 | **Availability** | Free tiers on all three hosts | Small quotas are easy to exhaust |

---

## 4. Who might attack (threat actors)

| Actor | Motivation | Capability |
|---|---|---|
| **Automated bots** | Credential stuffing, spam sign-ups, scanning for known holes | High volume, low skill; hits every public site |
| **Curious user / friend** | "Can I see someone else's list?" | Uses the site and browser DevTools; may try Postman |
| **Opportunistic attacker** | Steal emails/password hashes, deface, mine the TMDB key | Reads the public GitHub repo, tries the OWASP Top 10 |
| **Insider mistakes** (us) | None. Accidents: leaked secrets, bad deploys, deleted data | Full access; this already happened once (secrets shown in chat) |

---

## 5. Entry points (attack surface)

| Entry point | Auth | Input the attacker controls | Existing protections |
|---|---|---|---|
| `POST /api/auth/register` | none | username, email, password | Validation (formats; password 10–72 and not in the HIBP breach list), neutral 409 for a taken email, case-insensitive username index, **10 sign-ups per IP per hour**, JSON body ≤ 100 kB |
| `POST /api/auth/login` | none | email, password | bcrypt (cost 12), one generic error message, **rate limit 10 wrong per email+IP per 15 min** |
| `GET /api/auth/me` | JWT | token | `jwt.verify` with the server secret (HS256); only 15-minute access tokens (`typ: access`) accepted |
| `POST /api/auth/refresh` | refresh cookie | cookie, headers | `X-Requested-With: cinilist` required; cookie HttpOnly, SameSite=Strict, path `/api/auth`; stored as a SHA-256 hash; rotated on every use, reuse revokes the sign-in |
| `POST /api/auth/logout`, `/logout-all` | refresh cookie / JWT | cookie, token, headers | `X-Requested-With: cinilist` required; revokes refresh tokens on the server |
| `POST /api/auth/forgot-password` | none | email | Same answer for every email; email sent after the answer; 1 email per account per minute; **10 per IP per hour** |
| `POST /api/auth/reset-password` | none | token, password | Token must be 43 base64url characters; looked up by SHA-256 hash; 30 min, single use (claimed atomically); password rules as register; **20 per IP per 15 min**; signs out every device |
| `GET /api/account/export`, `POST /api/account/password`, `DELETE /api/account` | JWT | current password, new password | Current password required; **5 wrong per account per 15 min**; POST/DELETE need `X-Requested-With`; export never selects the hash |
| `GET /api/movies/stats` | JWT | — | Always `WHERE user_id = <token's user>` |
| `GET /api/tmdb/search?q=` | JWT | q (≤ 100 chars), page (1–500) | Auth required, server-side key, adult filter, **100 calls per IP per minute** |
| `GET /api/tmdb/movie/:id` | JWT | id, region | id must be 1–10 digits (blocks path tricks / SSRF); region must be 2 letters; provider logo and poster paths checked before they're returned |
| `GET /api/movies` | JWT | status filter | Whitelisted statuses; always `WHERE user_id = <token's user>` |
| `POST /api/movies` | JWT | tmdbId, status, rating, review | Type/format checks; title, poster and year fetched from TMDB (any sent in the body are ignored); parameterised SQL; unique per user+movie; 5,000 movies per user |
| `PATCH/DELETE /api/movies/:id` | JWT | id, status, rating, review | UUID check; `WHERE id = $1 AND user_id = $2` → 404 for others' movies |
| `GET /api/public/posters` | none | — | Takes no input; calls fixed TMDB lists server-side (key never sent to the browser); returns only title, year, ≤2 genres and a TMDB-shaped poster path; no adult titles; one pick cached 10 min (so at most ~4 TMDB calls per 10 min, whatever the traffic); **30 req/IP/min**; behind the proxy secret like every other path |
| `GET /api/health` | none | — | Returns only `ok/degraded`; the one path Render answers without the proxy secret |
| `/api/admin/*` (overview, users, events, health, sign-out, temp-password) | JWT + `is_admin` | user id, search text, event filters | `is_admin` read from the DB on every request; 404 for non-admins (logged `admin_denied`); 120 req/IP/min; POSTs need `X-Requested-With`; parameterised SQL; no password hashes or reviews returned |
| Render directly (`cinilist-api.onrender.com`) | none | any request | 403 unless Vercel's `x-origin-secret` header matches `PROXY_SECRET` |
| The website (Vercel) | none | URL | React escapes all text; no `dangerouslySetInnerHTML` |
| Service worker `/sw.js` + `/manifest.webmanifest` | none | — | Same-origin files only (CSP `default-src 'self'`); the worker answers only page navigations, and only when the network fails |
| GitHub repo (public) | read: anyone | — | Secrets git-ignored; first commit scanned clean |
| Hosting dashboards | account login | — | Depends on account security (2FA) |
| Brevo (email sending) | API key | — | Key only in Render's environment; sender address verified in Brevo |

---

## 6. Threats (STRIDE)

**Rating:** Likelihood (L/M/H) × Impact (L/M/H) → **Risk**. **Status:** ✅ mitigated · ⚠️ partly mitigated · ❌ open · 🔍 to verify.

### S — Spoofing (pretending to be someone else)

| ID | Threat | Controls today | L | I | Risk | Status |
|---|---|---|---|---|---|---|
| S1 | **Password guessing** against one account | Login rate limit (10 / 15 min per email+IP) | M | H | **Medium** | ⚠️ Limit is per IP: a botnet with many IPs is not slowed; counts reset when Render restarts |
| S2 | **Credential stuffing** (passwords leaked from other sites) | Rate limit per email; bcrypt | M | H | **Medium** | ✅ **SEC-007:** minimum 10 characters; breached passwords refused (HIBP) |
| S3 | **Forged JWT** (e.g. `alg: none`, guessed secret) | HS256 with a 64-char random secret; `alg: none` rejected ✔ *confirmed* | L | H | Low | ✅ |
| S4 | **Stolen JWT** reused (via XSS, shared computer, malware) | 15-min access token in memory; HttpOnly, SameSite=Strict refresh cookie; rotation with reuse detection; server-side logout | L | M | Low | ✅ **SEC-006.** Residual: a stolen access token works until it expires (≤ 15 min); malware on the device can still use the cookie |
| S6 | **Reset link stolen or guessed** → set a new password, take over the account | Token = 32 random bytes; only its SHA-256 hash stored; **30 minutes**, **single use**; sits in the link's `#fragment` so it isn't sent to servers or written to logs; reset signs out every device; 20 tries per IP per 15 min | L | H | Low | ✅ Tested locally (SEC-010): reuse, expiry, unknown and malformed tokens → 400; old sessions dead. Residual: whoever controls the mailbox controls the account (normal for email reset) |
| S7 | **Stolen access token used to lock the owner out** (change password, delete account) | Both need the **current password**; 5 wrong per account per 15 min → 429; `X-Requested-With` header required; token lasts ≤ 15 min | L | H | Low | ✅ Tested locally (SEC-011) |
| S5 | **Hosting account takeover** (GitHub/Vercel/Render/Neon) | Unknown | L | H | Low | ✅ **2FA on GitHub and Vercel** (30 Nov); Render and Neon sign in through GitHub |

### T — Tampering (changing data you shouldn't)

| ID | Threat | Controls today | L | I | Risk | Status |
|---|---|---|---|---|---|---|
| T1 | **SQL injection** in any field | All queries parameterised (`$1, $2…`); dynamic SQL only joins fixed column names | L | H | Low | ✅ (to confirm with payload tests, §8) |
| T2 | **Edit/delete another user's movie (IDOR)** | `AND user_id = $2` on every update/delete; 404 if not yours | L | H | Low | ✅ Covered by Postman "Cross-user isolation" |
| T3 | **Mass assignment**: sending `user_id`, `completed_at`, `id` in the body | Only whitelisted fields are read | L | M | Low | ✅ (to confirm, §8) |
| T4 | **Fake movie data**: any `title` text is accepted, not checked against TMDB | Length ≤ 255; React shows it as plain text | M | L | Low | ⚠️ ✔ *confirmed* (`<img onerror=…>` stored as a title). Only the user's own list shows it, so today it's **self-XSS at worst**; becomes **stored XSS** the day lists are shared. ✅ **SEC-009:** title, poster and year now come from TMDB |
| T5 | **Malicious code pushed to GitHub** → auto-deployed | Only the owner can push; GitHub 2FA; secret scanning + push protection | L | H | Low | ⚠️ Branch protection off (single developer) |
| T6 | **Compromised npm package** (supply chain) | `npm ci` with lockfiles; **Dependabot alerts** on | L | H | Low | ✅ `react-router` upgraded to v7 (SEC-004); `npm audit` 0 / 0 |
| T7 | **A bad or stuck service worker** keeps serving old or altered pages to installed apps | Worker is a 20-line file in the repo, served from our own origin (browsers refuse workers from other sites); it never caches app pages or code, only `/offline.html`, so every online visit loads the current site; a changed `sw.js` replaces the old one on the next visit | L | M | Low | ✅ Tested locally (`install-app.spec.js`: only `/offline.html` in the cache) |

### R — Repudiation (no record of who did what)

| ID | Threat | Controls today | L | I | Risk | Status |
|---|---|---|---|---|---|---|
| R1 | Attacks happen and **nobody notices** (no log of failed logins, 429s, 5xx) | `[security]` log lines for failed logins, rate limits, bad tokens, 500s (SEC-005) | M | M | Low | ⚠️ Logged, but kept briefly on Render's free plan and no alerts |

### I — Information disclosure (seeing what you shouldn't)

| ID | Threat | Controls today | L | I | Risk | Status |
|---|---|---|---|---|---|---|
| I1 | **Find out which emails have accounts** via Register | Neutral message; 10 sign-up attempts per IP per hour (SEC-001, SEC-002) | L | M | Low | ⚠️ Message fixed; a *successful* sign-up still shows the email was free (needs email verification to close fully) |
| I10 | **Find out which emails have accounts via "Forgot password"** | Same `200` answer for every email; the email is sent **after** the answer, so timing doesn't differ; 10 per IP per hour | L | M | Low | ✅ Tested locally (SEC-010) |
| I11 | **"Download my data" leaks too much** (password hash, other users' movies) | Export reads only the signed-in user's rows; hash never selected | L | H | Low | ✅ Tested: no hash, no other user's review |
| I12 | **Email provider (Brevo) holds users' email addresses** | Only the address, username and reset link are sent, and only when a reset is asked for; API key only in Render's settings | L | L | Low | 🔍 Check Brevo's data and retention settings once the account exists |
| I13 | **Private data left on a shared phone** by the installed app (cached library, reviews) | The worker caches nothing but `/offline.html`; API responses are never cached; signing out clears the session as on the website | L | M | Low | ✅ Tested locally (cache contents checked) |
| I2 | **Same, via login timing** | Dummy bcrypt check for unknown emails (SEC-001) | L | M | Low | ✅ Was ~0.27 s vs ~0.001 s; now **279 ms vs 286 ms** |
| I3 | Reading another user's list | Every query filtered by `user_id` | L | H | Low | ✅ |
| I4 | **Database dump** (hashes + emails) via leaked `DATABASE_URL` | Secret only in Render; rotated 27 & 30 Nov | L | H | Medium | ⚠️ App uses the Neon **owner** role (full rights); no IP allow-list (free plan) |
| I5 | Error messages leaking internals | Error handler returns "Something went wrong" for 500s | L | L | Low | ✅ |
| I6 | **Server fingerprinting** | `helmet` removes `X-Powered-By` (SEC-003) | L | L | Low | ✅ |
| I7 | **TMDB key exposed** | Key stays on the server; not in the website bundle | L | M | Low | ✅ |
| I9 | **Admin page shows personal data** (emails, IPs in events) | Only the admin; IPs kept 30 days; emails in events masked; no reviews or hashes | L | M | Low | ✅ |
| I8 | **Secrets in the public repo / git history** | `.gitignore`; scanned at first commit; GitHub **secret scanning + push protection** on | L | H | Low | 🔍 Re-scan full history (gitleaks) |

### D — Denial of service (making it unusable)

| ID | Threat | Controls today | L | I | Risk | Status |
|---|---|---|---|---|---|---|
| D1 | **Mass sign-ups** (spam accounts) | 10 sign-up attempts per IP per hour (SEC-002) | L | M | Low | ✅ 11th attempt → 429 |
| D2 | **CPU exhaustion via bcrypt** (each register/login costs ~0.25 s of CPU) | Register limit per IP; login limit per email+IP | M | M | **Medium** | ⚠️ Sign-ups now capped; login across **many different emails** from one IP is still unlimited (login now always runs bcrypt, by design of SEC-001) |
| D3 | **Storage exhaustion** (Neon free 0.5 GB): unlimited movies per user × unlimited users | Review ≤ 2,000 chars; JSON ≤ 100 kB | L | M | Low–Medium | ✅ **SEC-008:** 5,000 movies per user |
| D4 | **TMDB quota abuse** through our proxy, getting the key throttled or banned | Requires an account; 100 requests per IP per minute (SEC-002) | L | M | Low | ✅ |
| D5 | **Data loss** (accidental delete, bad migration) | Neon's built-in restore window | L | H | Medium | 🔍 Check Neon's restore period; no exported backups |
| D7 | **Email bombing** (flooding someone's inbox with reset emails) or burning the free Brevo quota (300/day) | At most **1 email per account per minute**; 10 forgot requests per IP per hour | L | L | Low | ⚠️ Many IPs could still send up to 60 per hour to one address; watch `password_reset_requested` events on the admin page |
| D8 | **Hammering `/api/public/posters`** to burn the TMDB quota or keep waking the server | Answer cached 10 minutes, so repeat calls never reach TMDB; 30 per IP per minute | L | L | Low | ✅ Tested: 31st call in a minute → 429 |
| D6 | **Security events fill the database** during an attack | At most 300 stored per minute; 30-day retention | L | M | Low | ✅ Flood guard tested |

### E — Elevation of privilege (getting more power than allowed)

| ID | Threat | Controls today | L | I | Risk | Status |
|---|---|---|---|---|---|---|
| E1 | **XSS → act as the user** (call the API from the page) | React escaping; no HTML injection points; **strict CSP** (SEC-003) | L | H | Low | ✅ Injected test script blocked by the CSP |
| E2 | **Clickjacking** (site loaded invisibly in another page's frame) | `X-Frame-Options: DENY` + `frame-ancestors 'none'` (SEC-003) | L | L | Low | ✅ |
| E3 | **SSRF** via the TMDB proxy (making the server call other URLs) | Movie id must be digits; base URL is fixed | L | M | Low | ✅ |
| E5 | **Become admin** (mass assignment `isAdmin` on register, edited token, guessing the route) | `is_admin` can only be set in the database; not read from the token or the body; non-admins get 404 | L | H | Low | ✅ Tested: `isAdmin: true` on register ignored; normal user, forged and missing tokens → 404 |
| E6 | **Admin account taken over** → all users' emails, IPs, password resets | Strong password (SEC-007), login rate limit, short access tokens, every admin action logged | L | H | Medium | ⚠️ No 2FA on Cinilist itself; keep the admin password unique and use a password manager |
| E4 | **CSRF** (another site making requests as the user) | API calls use a Bearer header, which browsers don't attach automatically. The one cookie (refresh) is SameSite=Strict, limited to `/api/auth`, and its endpoints also require `X-Requested-With: cinilist`, which a plain form or link from another site can't add | L | M | Low | ✅ |

---

## 7. Open risks, prioritised

| Priority | Risk | Threats | Suggested fix |
|---|---|---|---|
| ~~1~~ | ✅ **Account security** | S5, T5 | **Done 30 Nov:** 2FA on GitHub and Vercel; Dependabot, secret scanning and push protection on |
| ~~2~~ | ✅ **Email enumeration** | I1, I2 | **Done (SEC-001).** Remaining: a successful sign-up reveals a free email → email verification (later) |
| ~~3~~ | ✅ **Sign-up abuse & TMDB abuse** | D1, D4 | **Done (SEC-002).** Remaining (D2): a per-IP cap on logins across many emails |
| ~~4~~ | ✅ **Missing security headers** | E1, E2, I6 | **Done (SEC-003)** |
| ~~5~~ | ✅ **Token theft / no real logout** | S4 | **Done (SEC-006):** 15-min access token in memory, rotating HttpOnly refresh cookie, real logout; `/api` proxied through Vercel with a secret header |
| ~~6~~ | ✅ **No security logging** | R1 | **Done (SEC-005).** Remaining: alerts / longer retention |
| ~~7~~ | ✅ **Vulnerable dependency** | T6 | **Done (SEC-004)**; Dependabot on |
| 8 | **Over-privileged DB role** | I4 | Separate Neon role for the app with only `SELECT/INSERT/UPDATE/DELETE` on the two tables. **Deferred (30 Nov)** |
| ~~9~~ | ✅ **Weak password policy** | S2 | **Done (SEC-007):** 10+ characters, breached passwords refused (new sign-ups only) |
| ~~10~~ | ✅ **Unverified movie titles** | T4 | **Done (SEC-009):** title, poster and year come from TMDB |
| 11 | **Backups & quotas** | D3, D5 | **Cap done (SEC-008):** 5,000 movies per user. Remaining: confirm Neon restore window; occasional `pg_dump` |

---

## 8. Test plan (next phase)

Test **locally first**. Against the live site, only passive checks and single requests with your own test account. No scanners or floods against Render/Vercel/Neon.

**Authentication**
- [ ] Brute force: confirm the 10/15-min limit (done) and that a different IP is *not* blocked (expected; documents S1)
- [ ] Email enumeration via register and login timing (done ✔; re-test after fixes)
- [ ] JWT: `alg: none` (done ✔), wrong signature, expired token, token for a deleted user, token after logout (done ✔), `sub` swapped to another user's id
- [ ] Password rules: 7 chars, 73 bytes, emoji, very long input

**Access control (IDOR)**
- [ ] User B's token against user A's movie id: GET (list), PATCH, DELETE → 404 (Postman covers it; repeat by hand)
- [ ] Malformed ids: not-a-UUID, SQL text, very long strings

**Injection & input**
- [ ] SQL payloads (`' OR 1=1 --`, `'; DROP TABLE users; --`) in every text field and query parameter
- [ ] XSS payloads in review and title; confirm they show as text everywhere
- [ ] Mass assignment: extra fields `user_id`, `id`, `completed_at`, `created_at` in POST/PATCH
- [ ] Type confusion: rating `"9"`, `9.5`, `[]`, `{}`; status in wrong case
- [ ] Oversized bodies (> 100 kB), deeply nested JSON, wrong `Content-Type`

**Configuration**
- [ ] Headers: securityheaders.com and Mozilla Observatory on the live site (passive, safe)
- [ ] CORS: request from a different `Origin` → no `Access-Control-Allow-Origin`
- [ ] `npm audit` (client + server); **gitleaks** over the whole git history
- [ ] **OWASP ZAP** baseline scan against `localhost` only

**Availability (local only)**
- [ ] Rapid sign-ups and logins: measure CPU and response time
- [ ] Very large libraries: insert 10,000 movies for one test user and time `GET /api/movies`

Each confirmed issue → `SEC-0xx` in `BUG_LOG.md` (steps, impact, severity, fix, re-test) and, where possible, a Postman or Playwright test so it can't come back.

---

## 9. Assumptions

- The developer's Mac and the owner's GitHub account are trusted and not compromised.
- Vercel, Render, Neon and TMDB secure their own platforms and serve HTTPS correctly.
- Users don't share devices; a shared or infected device is outside what the app can protect.
- There are **no public profiles or shared lists** in v1. If that changes, re-assess T4 and I3 first.

## 10. When to update this model

Re-run this exercise whenever any of these change: a new API route, sharing between users, a new third-party service, a change in how login works, or after any security incident. Also review it every few months.
