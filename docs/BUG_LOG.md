# Cinilist — Bug Log

Bugs found while building and testing Cinilist v1.0 (PRD Milestone 4), and while preparing the live site for other users (BUG-009 onwards).
Each entry has reproduction steps, the root cause, the fix, and how the fix was verified.

**Environment (all bugs unless noted):** macOS, Node 25, PostgreSQL 17 (Homebrew), Chrome, API on `localhost:5001`, client on `localhost:5173`.

## Summary

| ID | Title | Severity | Area | Status |
|---|---|---|---|---|
| [BUG-001](#bug-001) | Movie modal shows "Could not reach TMDB" at random | High | Backend / network | Fixed |
| [BUG-002](#bug-002) | API crashes on start-up when there is no `.env` file | High (blocks deploy) | Backend / config | Fixed |
| [BUG-003](#bug-003) | `npm run db:init` can only set up the local database | High (blocks deploy) | Database / tooling | Fixed |
| [BUG-004](#bug-004) | Postman runner runs "Health check" last, so the suite's setup never happens first | Medium | Test suite | Fixed |
| [BUG-005](#bug-005) | API can't use port 5000 on macOS | Medium | Environment / config | Fixed |
| [BUG-006](#bug-006) | Client won't start: `Cannot find module …/node_modules/dist/node/cli.js` | Medium | Build environment | Fixed |
| [BUG-007](#bug-007) | `npm run dev` from the project root fails with ENOENT | Low | Developer experience | Documented (by design) |
| [BUG-008](#bug-008) | Usernames that differ only in case ("Bob" / "bob") can both register | Low | Database / auth | Fixed |
| [BUG-009](#bug-009) | Unlimited wrong-password attempts on sign-in (password guessing possible) | Medium (security) | Backend / auth | Fixed |
| [BUG-010](#bug-010) | Sign-in page is cut off and unusable on phones | High (phones) | Frontend / layout | Fixed |
| [BUG-011](#bug-011) | "+ Add to My List" is squashed in search results on phones | Medium | Frontend / layout | Fixed |
| [BUG-012](#bug-012) | "Mark watched" bar permanently covers posters on touch screens | Low | Frontend / touch | Fixed |
| [BUG-013](#bug-013) | iPhone Safari zooms in when a text field is tapped | Low | Frontend / iOS | Fixed |
| [BUG-014](#bug-014) | Sign-in fails with "Request failed (502)" after the site has been idle | High | Hosting / proxy | Fixed |
| [BUG-015](#bug-015) | Adding a movie right after deleting your account answers 500 | Low | Backend / API | Fixed (before release) |
| [BUG-016](#bug-016) | Reset and change-password forms hide the server's error message | Medium | Frontend / forms | Fixed (before release) |

Severity guide: **High** = a core feature fails or the app can't be deployed; **Medium** = blocks development or testing but users are unaffected; **Low** = confusing but has an easy workaround.

---

<a id="bug-001"></a>
## BUG-001 — Movie modal shows "Could not reach TMDB" at random

| | |
|---|---|
| **Severity** | High |
| **Area** | Backend (`server/routes/tmdb.js`), Movie modal |
| **Found by** | Manual testing (opening the Clayface modal) |
| **Frequency** | Intermittent — about 40% of direct requests to TMDB on the affected network |

**Steps to reproduce**
1. Sign in and open Search.
2. Search for any movie (e.g. "Clayface") and click the result to open the modal.
3. Repeat with several movies.

**Expected:** The modal shows the full details (overview, runtime, release date).

**Actual:** Sometimes the modal shows **"Could not reach TMDB"** in place of the overview. Searching sometimes works and sometimes fails the same way. Re-trying the same movie often works.

**Investigation**
- The TMDB API key was valid: some requests to the same endpoint returned 200.
- Calling `api.themoviedb.org` directly with `curl` 15 times each over IPv4 and IPv6 showed about 40% failing with `Recv failure: Connection reset by peer` (status `000`), on both IPv4 and IPv6.
- So the failure happens **between the Mac and TMDB**, not in Cinilist's code. Something on the network path (ISP, router or firewall) was resetting connections. Some ISPs are known to interfere with TMDB's API.

**Root cause**
1. The server made exactly **one** attempt to reach TMDB, so a single dropped connection became a 502 error for the user.
2. The modal **replaced** the overview text with the error, even though the search result had already given us an overview to show.

**Fix**
- `server/routes/tmdb.js`: added `fetchWithRetry` — up to **5 attempts**, a 5-second timeout per attempt, and a short increasing wait between attempts. Only network failures are retried; real TMDB answers (wrong key, 404) are returned straight away. After 5 failures the API returns `502 Could not reach TMDB` and logs a warning.
- `client/src/components/MovieModal.jsx`: if details fail, the modal keeps the overview from the search result and shows a small error line with a **Try again** link.

**Verification**
- 25 of 25 details requests and 3 of 3 searches through the API returned 200 after the fix.
- Postman: "Search Interstellar" and "Movie details – Interstellar" pass in every run.
- Not verified: the "Try again" link on screen, because a failure couldn't be forced on demand.

**Note:** Hosted servers are on a different network, so this is expected to happen far less in production. The retry stays in as a safety net.

---

<a id="bug-002"></a>
## BUG-002 — API crashes on start-up when there is no `.env` file

| | |
|---|---|
| **Severity** | High — blocks deployment |
| **Area** | `server/package.json` (`start` script) |
| **Found by** | Pre-deployment review |

**Steps to reproduce**
1. In `server/`, temporarily rename `.env` to something else (this is what a hosting platform looks like: no `.env` file, variables set in its dashboard).
2. Run `npm start`.

**Expected:** The server starts and reads its settings from environment variables.

**Actual:** Node exits immediately with an error that `.env` was not found. The API never starts.

**Root cause:** The start script was `node --env-file=.env index.js`. `--env-file` treats a missing file as a fatal error. `.env` is (correctly) git-ignored, so it never exists on a hosting platform.

**Fix:** Changed the script to `node --env-file-if-exists=.env index.js`, which loads `.env` when present and skips it otherwise. (Needs Node 22.9 or newer.)

**Verification**
- With no `.env`: Node prints `.env not found. Continuing without it.` and keeps running.
- With `.env`: settings still load (PORT 5001, TMDB key present). Playwright's web server, which uses `npm start`, still works — 20 of 20 tests passed at the time.

---

<a id="bug-003"></a>
## BUG-003 — `npm run db:init` can only set up the local database

| | |
|---|---|
| **Severity** | High — blocks deployment |
| **Area** | `server/package.json` (`db:init` script) |
| **Found by** | Pre-deployment review |

**Steps to reproduce**
1. Create a hosted PostgreSQL database and copy its connection URL.
2. Run `DATABASE_URL="<hosted url>" npm run db:init`.

**Expected:** The `users` and `user_movies` tables are created in the hosted database.

**Actual:** The schema is applied to the **local** database again. The hosted database stays empty, so every API call there would fail with `relation "users" does not exist`.

**Root cause:** The script read the connection from a hard-coded `config.db` value in `package.json` (`postgresql://localhost:5432/cinilist`) and ignored `DATABASE_URL`.

**Fix:** The script now uses `DATABASE_URL`, falling back to the local database when it isn't set:
`psql "${DATABASE_URL:-postgresql://localhost:5432/cinilist}" -f db/schema.sql`. The unused `config` block was removed.

**Verification:** With no `DATABASE_URL` it still targets the local database (the schema is safe to re-run). With `DATABASE_URL` set, `psql` receives that URL.

---

<a id="bug-004"></a>
## BUG-004 — Postman runner runs "Health check" last, so the suite's setup never happens first

| | |
|---|---|
| **Severity** | Medium (test suite bug, not an app bug) |
| **Area** | `tests/postman/Cinilist.postman_collection.json` |
| **Found by** | Reviewing the Postman Collection Runner's order before the first run |

**Steps to reproduce**
1. Import the collection (first version) into the Postman desktop app.
2. Open **Run collection** and look at the order.

**Expected:** "Health check" is #1. Its pre-request script creates this run's usernames, emails and password, which every later request needs.

**Actual:** "Health check" is **#49 of 49**. "Register User A" runs first with undefined variables, so it and everything that depends on it would fail.

**Root cause:** "Health check" was a loose request at the top level, with everything else in folders. Postman's runner lists folders before loose requests. Newman (the command-line runner) keeps file order, which is why this didn't show up when the suite was first checked with Newman.

**Fix:** Moved "Health check" into a folder called **"0. Setup"**, so it is always first.

**Verification:** Newman: 49 requests, 87 of 87 checks passed. Postman app: the runner shows Health check first, and the full run passed 49 of 49 requests and 87 of 87 tests.

**Lesson:** A suite that passes in one runner can still fail in another. Check the run order in the tool the team will actually use.

---

<a id="bug-005"></a>
## BUG-005 — API can't use port 5000 on macOS

| | |
|---|---|
| **Severity** | Medium |
| **Area** | Environment / configuration |
| **Found by** | Starting the API for Milestone 1 |

**Steps to reproduce**
1. On macOS 12 or newer with AirPlay Receiver turned on (the default), set `PORT=5000`.
2. Start the API and send a request to `http://localhost:5000/api/health`.

**Expected:** The Cinilist API answers.

**Actual:** Port 5000 is already taken by a macOS system service, so the request does not reach the Cinilist API.

**Root cause:** macOS's **AirPlay Receiver** (part of Control Center) listens on port 5000. The PRD's default port clashes with it.

**Fix:** The API runs on **5001**. `PORT=5001` is set in `server/.env` and `.env.example` (with a comment explaining why). The client (`VITE_API_URL`), Playwright config and Postman environment all point to 5001.

**Verification:** `GET http://localhost:5001/api/health` returns `{"status":"ok","db":"ok"}`. All Playwright and Postman suites run against 5001.

**Alternative:** Turn off AirPlay Receiver in System Settings → General → AirDrop & Handoff. We didn't, because asking every developer to change a system setting is worse than changing a port.

---

<a id="bug-006"></a>
## BUG-006 — Client won't start: `Cannot find module …/node_modules/dist/node/cli.js`

| | |
|---|---|
| **Severity** | Medium (blocks all front-end work) |
| **Area** | `client/node_modules` |
| **Found by** | Starting the client with `npm run dev` |

**Steps to reproduce**
1. Use the `client/node_modules` folder as it came with the project hand-off.
2. In `client/`, run `npm run dev`.

**Expected:** Vite starts on `http://localhost:5173`.

**Actual:**
```
Error [ERR_MODULE_NOT_FOUND]: Cannot find module
'.../client/node_modules/dist/node/cli.js' imported from .../client/node_modules/.bin/vite
```

**Root cause:** `node_modules/.bin/vite` should be a **symlink** pointing to `../vite/bin/vite.js`. In this folder it was a plain **copy** of the file, probably because `node_modules` was copied or zipped rather than installed. The copy resolves its relative imports from `.bin/`, so it looks for `node_modules/dist/node/cli.js`, which doesn't exist.

**Fix:** Deleted `client/node_modules` and reinstalled from the lockfile with `npm ci`.

**Verification:** `npm run dev` starts Vite and `npm run build` succeeds.

**Prevention:** `node_modules/` is in `.gitignore`. Always install with `npm ci` (or `npm install`) rather than copying `node_modules` between machines.

---

<a id="bug-007"></a>
## BUG-007 — `npm run dev` from the project root fails with ENOENT

| | |
|---|---|
| **Severity** | Low |
| **Area** | Developer experience / project layout |
| **Status** | Documented, not changed (by design) |

**Steps to reproduce**
1. `cd ~/Documents/cinilist`
2. `npm run dev`

**Expected (by the person running it):** The app starts.

**Actual:**
```
npm error code ENOENT
npm error path /Users/abhiramayla/Documents/cinilist/package.json
npm error enoent Could not read package.json
```

**Root cause:** The project root has no `package.json`. The client and server are separate npm projects in `client/` and `server/`, each with its own `dev` script.

**Resolution:** Run each one from its own folder: `cd server && npm run dev` and `cd client && npm run dev`. The README's run commands show this.

**Possible improvement:** Add a root `package.json` whose `dev` script starts both apps (for example with `concurrently`).

---

<a id="bug-008"></a>
## BUG-008 — Usernames that differ only in case ("Bob" / "bob") can both register

| | |
|---|---|
| **Severity** | Low — no public profiles in v1, but look-alike names could confuse users or be used to impersonate someone |
| **Area** | Database (`server/db/schema.sql`), registration |
| **Found by** | Review during Milestone 1 (25 Nov 2026); fixed 26 Nov 2026 |

**Steps to reproduce**
1. Register a user with the username `Bob`.
2. Register a second user (different email) with the username `bob`.

**Expected:** The second registration is refused with `409 That username is already taken`, as most sites (GitHub, Instagram) do.

**Actual:** Both accounts are created. Emails didn't have this problem because they're stored in lowercase.

**Root cause:** The `username` column's `UNIQUE` constraint compares exact text, so `Bob` and `bob` count as different values.

**Fix:** Added a case-insensitive unique index:
```sql
CREATE UNIQUE INDEX IF NOT EXISTS users_username_lower_idx ON users (LOWER(username));
```
The original casing is still stored and shown. No server change was needed: the register route already turns any username uniqueness error into `409 That username is already taken`. Before adding the index, existing data was checked for case clashes (none).

**Verification:**
- New Playwright test *"duplicate username in different case is rejected"* in `tests/auth.spec.js` (creates `pw_abc`, then tries to register `PW_ABC`).
- Full suite: 21/21 passed.
- `\d users` shows `users_username_lower_idx UNIQUE … (lower(username))`.

**Note for deployment:** `npm run db:init` creates this index on the hosted database too.

---

<a id="bug-009"></a>
## BUG-009 — Unlimited wrong-password attempts on sign-in (password guessing possible)

| | |
|---|---|
| **Severity** | Medium (security) — no data is exposed by itself, but a weak password could be guessed by trying many in a row |
| **Area** | Backend (`server/routes/auth.js`, `server/index.js`) |
| **Found by** | Pre-launch review before sharing the live site with other people (27 Nov 2026) |
| **Environment** | Live API on Render, and locally |

**Steps to reproduce**
1. Register a user.
2. Send `POST /api/auth/login` with that email and a wrong password 20 times in a row.

**Expected:** After a handful of failures the API stops accepting attempts for a while (`429 Too Many Requests`).

**Actual:** Every attempt is answered with `401`, with no limit.

**Root cause:** No rate limiting on the login route.

**Fix**
- Added `express-rate-limit` to `POST /api/auth/login`: after **10 wrong passwords** for the same **email + IP** within **15 minutes**, the API answers `429 Too many failed sign-in attempts. Try again in 15 minutes.`
- Only wrong-password (`401`) answers count, so successful sign-ins are never limited, and other accounts are unaffected.
- `app.set('trust proxy', 1)` so the real visitor IP is used behind Render's proxy.
- The limiter keeps its counts in memory, so they reset when the server restarts (acceptable at this size).

**Verification**
- New Playwright test *"after 10 wrong passwords, sign-in is blocked even with the right one"* in `tests/auth.spec.js`. Full suite: 22/22.
- Live API after deploy: attempts 1–10 → `401`, 11th → `429`, using a made-up email.
- API script 55/55 still passing (its negative login tests use unique emails).

---

<a id="bug-010"></a>
## BUG-010 — Sign-in page is cut off and unusable on phones

| | |
|---|---|
| **Severity** | High on phones — the first screen a new user sees; the form is cut off |
| **Area** | Frontend (`client/src/pages/LandingPage.css`, `LandingPage.jsx`) |
| **Found by** | Phone-size audit in Chrome's device emulation, 375 × 812 (27 Nov 2026) |

**Steps to reproduce**
1. Open `https://cinilist.vercel.app` on a phone (or a 375 px-wide window).

**Expected:** The sign-in form fits the screen.

**Actual:** The branding panel and the sign-in card sit side by side (70% / 30%), so both are cut off: the headline is clipped and the form fields are only partly visible.

**Root cause:** The landing page had a fixed two-column flex layout and no responsive (`@media`) rules.

**Fix:** Under **900 px** the page becomes one column: brand, headline and subtitle on top, sign-in card below. The film strip, poster stack and the Track/Rate/Discover pillars are hidden on narrow screens. A `{' '}` was added before the subtitle's `<br />`, because hiding the line break had joined "watchlist,and".

**Verification**
- 375 px emulation: one column, no horizontal scroll, card full width.
- 1440 px: layout identical to before.
- Real phone over Wi-Fi before pushing (`afd8ad8`).

---

<a id="bug-011"></a>
## BUG-011 — "+ Add to My List" is squashed in search results on phones

| | |
|---|---|
| **Severity** | Medium — the action still works but looks broken and is hard to read |
| **Area** | Frontend (`client/src/components/SearchPanel.css`) |
| **Found by** | Phone-size audit (27 Nov 2026) |

**Steps to reproduce**
1. On a phone, open Search and search for "batman".

**Expected:** Each result shows a one-line **+ Add to My List** pill with a small ▾ status dropdown.

**Actual:** The button text wraps over four lines and the pill becomes a large blob.

**Root cause:** A `<select>` is as wide as its **longest option** ("Add as Completed", 133 px), even though it only displays "▾". On a ~190 px-wide result that left 53 px for the button.

**Fix:** On screens under 560 px the dropdown is fixed at 36 px and the button text doesn't wrap. Result posters are slightly smaller.

**Verification:** 375 px emulation: button 130 × 29 px on one line, dropdown 36 px; tapping **+ Add to My List** saved the movie as `planning` (checked in the database).

---

<a id="bug-012"></a>
## BUG-012 — "Mark watched" bar permanently covers posters on touch screens

| | |
|---|---|
| **Severity** | Low — cosmetic, but it hides most of every My List poster |
| **Area** | Frontend (`client/src/components/MovieRow.css`, `MovieCard.jsx`) |
| **Found by** | Product owner, on a real iPad (27 Nov 2026) |

**Steps to reproduce**
1. On an iPad or phone, sign in and look at the **My List** row.

**Expected:** Clean posters, as on desktop.

**Actual:** A wide **✓ Mark watched** bar sits across the bottom of every poster.

**Root cause:** On desktop the button appears only on **hover**. Touch screens can't hover, so a `@media (hover: none)` rule showed it permanently.

**Fix**
- First attempt (`ccfaaba`): a small round ✓ in the corner on touch screens. Rejected by the product owner as still cluttered.
- Final (`da01f80`): the quick button is **hidden on touch screens**. Touch users change status in the movie window (tap the poster). Desktop hover behaviour is unchanged.

**Verification:** Touch emulation: the button's `display` is `none`; desktop: it still appears on hover; Playwright's *"Mark watched" quick action* test (desktop Chromium) still passes.

---

<a id="bug-013"></a>
## BUG-013 — iPhone Safari zooms in when a text field is tapped

| | |
|---|---|
| **Severity** | Low — the user has to pinch back out after typing |
| **Area** | Frontend (`LandingPage.css`, `MovieModal.css`, `SearchPanel.css`) |
| **Found by** | Phone-size audit (27 Nov 2026) |

**Steps to reproduce**
1. On an iPhone, tap the Email field on the sign-in page, or the review box in the movie window.

**Expected:** The keyboard opens and the page stays the same size.

**Actual:** Safari zooms the page in.

**Root cause:** iOS Safari automatically zooms into form fields whose font size is under **16 px**. The sign-in fields were 15 px, the review box 14 px and the status dropdown 13 px.

**Fix:** These fields use 16 px on screens under 560 px (900 px for the sign-in page). Desktop sizes are unchanged.

**Verification:** Computed font sizes in 375 px emulation are 16 px; checked on a real phone before pushing.

---

<a id="bug-014"></a>
## BUG-014 — Sign-in fails with "Request failed (502)" after the site has been idle

| | |
|---|---|
| **Severity** | High — the first visitor after a quiet spell couldn't sign in |
| **Area** | Hosting (Render free plan + Vercel `/api` proxy), `client/src/api.js` |
| **Found by** | Me, on the live site, the day SEC-006 went live |
| **Environment** | Live site, https://cinilist.vercel.app |

**Steps to reproduce:**
1. Leave the site unused for 15+ minutes (Render's free plan puts the API to sleep).
2. Open the site and sign in.

**Expected:** a slow first sign-in while the API wakes up, then success. **Actual:** *"Request failed (502)"* straight away.

**Root cause:** before SEC-006 the browser called Render directly, and Render **holds** a request to a sleeping service open until it has woken up. Since SEC-006 requests arrive through Vercel's proxy, and a sleeping Render answers those immediately with **502** (`x-render-routing: no-deploy`) instead of waiting. Calling Render directly woke it, and the proxy worked again.

**Fix (`client/src/api.js`):**
- On 502/503/504 (or no answer), the website **knocks** on `https://cinilist-api.onrender.com/api/health` directly (the one path open without the proxy secret), which wakes the API.
- It then **retries** the request every 2–5 s for up to 90 s.
- A **"Waking up the server…"** notice appears at the bottom of the page, and the sign-in button says the same. It disappears when the API answers.
- CSP `connect-src` allows `https://cinilist-api.onrender.com` for that knock.

**Verification:** production-like copy (built site + proxy) with the local API stopped, sign-in started, API restarted 8 s later: notice shown, button says waking, Render knocked, signed in once the API woke, notice gone. Chromium and WebKit (iPhone 15): **11/11**. Playwright 27/27.

**Lesson:** a proxy changes more than addresses: it changed how the sleeping host behaves. Test after a long idle, not only when everything is warm.

---

<a id="bug-015"></a>
## BUG-015 — Adding a movie right after deleting your account answers 500

| | |
|---|---|
| **Severity** | Low — nobody's data is exposed; the error is just the wrong kind |
| **Area** | `server/routes/movies.js` (`POST /api/movies`) |
| **Found by** | Playwright, while writing the "delete my account" test (3 Dec 2026, v1.7 work, local only) |

**Steps to reproduce:** register, keep the access token, delete the account (`DELETE /api/account`), then `POST /api/movies` with the old token.

**Expected:** `401` (the account is gone). **Actual:** `500 "Something went wrong"`.

**Root cause:** access tokens are checked by signature only, so one stays valid for up to 15 minutes after its account is deleted. Reading movies just returns an empty list, but inserting one breaks the `user_movies.user_id → users.id` foreign key, and that database error fell through to the generic 500 handler. The same happened for accounts the admin page could remove.

**Fix:** a foreign-key error on that constraint now answers `401 "User no longer exists"`, the same message `/api/auth/me` gives.

**Verification:** Playwright `account.spec.js` (delete test) and security check *"Delete: old access token can no longer add movies (401)"*.

---

<a id="bug-016"></a>
## BUG-016 — Reset and change-password forms hide the server's error message

| | |
|---|---|
| **Severity** | Medium — a used or expired reset link looked like nothing happened |
| **Area** | `client/src/pages/ResetPasswordPage.jsx`, `client/src/pages/AccountPage.jsx` |
| **Found by** | Playwright `password-reset.spec.js` (3 Dec 2026, v1.7 work, local only) |

**Steps to reproduce:** use a reset link once, open it again and submit a new password.

**Expected:** *"This reset link is invalid or has expired…"* with a link to ask for a new one. **Actual:** the button stops spinning and nothing is shown.

**Root cause:** the forms showed the general message only when the error had **no** `fields`. But `ApiError` in `client/src/api.js` always sets `fields` (an empty `{}` when the server sent none), and an empty object still counts as "has fields".

**Fix:** check whether `fields` actually contains anything (`Object.keys(fields).length`, or the specific field names) before choosing between a field error and the general message.

**Verification:** `password-reset.spec.js` passes (single-use link shows the message).

**Lesson:** `{}` is truthy in JavaScript. When a value has a default, test what's inside it, not whether it exists.

---

## Security findings (SEC)

Found through the threat model (`docs/THREAT_MODEL.md`, 30 Nov 2026) and confirmed by testing the **local** API. Fixed and verified on 30 Nov 2026. Regression checks: `node tests/security/security-checks.mjs` (19 checks at first, 52 since SEC-006).

| ID | Title | Severity | Threats | Status |
|---|---|---|---|---|
| [SEC-001](#sec-001) | Anyone can check whether an email has an account (register message + login timing) | Medium | I1, I2 | Fixed (residual risk noted) |
| [SEC-002](#sec-002) | No rate limit on sign-up or on the TMDB proxy | Medium | D1, D2, D4 | Fixed |
| [SEC-003](#sec-003) | Missing security headers: server fingerprint, no CSP, no anti-framing | Medium | E1, E2, I6 | Fixed |
| [SEC-004](#sec-004) | Website depends on a `react-router` version with 2 known moderate vulnerabilities | Low | T6 | Fixed |
| [SEC-005](#sec-005) | No security logging, so attacks would go unnoticed | Medium | R1 | Fixed |
| [SEC-006](#sec-006) | Stolen login token kept working for 7 days, even after logout | Medium | S4 | Fixed |
| [SEC-007](#sec-007) | Weak and breached passwords accepted | Medium | S2 | Fixed (new sign-ups) |
| [SEC-008](#sec-008) | No limit on movies per user (database can be filled) | Low | D3 | Fixed |
| [SEC-009](#sec-009) | Movie titles taken from the browser, not TMDB | Low | T4 | Fixed |

---

<a id="sec-001"></a>
## SEC-001 — Anyone can check whether an email has an account

| | |
|---|---|
| **Severity** | Medium — reveals who uses Cinilist; helps targeted phishing and password guessing |
| **Area** | `server/routes/auth.js` (register, login) |
| **Found by** | Threat model (I1, I2), confirmed by test |

**Steps to reproduce**
1. `POST /api/auth/register` with an email that already has an account (any new username).
2. `POST /api/auth/login` five times with a real email + wrong password, then five times with an unknown email; time each request.

**Expected:** Neither the message nor the timing tells you whether the email is registered.

**Actual**
1. Register answered **"That email is already taken"** with `fields.email`.
2. Login took **~271 ms** for a real email and **~1 ms** for an unknown one. The error message was identical, but bcrypt only ran when the user existed.

**Root cause:** A specific duplicate-email message; and `user && bcrypt.compare(...)` skipped the slow hash check for unknown emails.

**Fix**
- Register: a duplicate email now returns `409` with a neutral message, *"Couldn't create an account with these details. If you already have an account, sign in instead."*, and no `fields.email`. (A taken **username** is still named; usernames aren't secret.)
- Login: unknown emails are compared against a dummy bcrypt hash made at start-up, so both paths take the same time.

**Residual risk (accepted):** a *successful* sign-up still shows the email was free. Fully hiding this needs email verification ("check your inbox" for every sign-up). SEC-002 limits these attempts to 10 per IP per hour.

**Verification**
- Security checks: duplicate-email message is generic; login timing **279 ms vs 286 ms** (ratio within 0.6–1.6).
- Playwright *"duplicate email is rejected without revealing the email is registered"*; Postman *"Generic message: does not say the email is registered"*.

---

<a id="sec-002"></a>
## SEC-002 — No rate limit on sign-up or on the TMDB proxy

| | |
|---|---|
| **Severity** | Medium — spam accounts, CPU exhaustion (each sign-up runs bcrypt on a small free instance), and one client can use up the shared TMDB quota |
| **Area** | `server/routes/auth.js`, `server/routes/tmdb.js`, `server/lib/security.js` |
| **Found by** | Threat model (D1, D2, D4), confirmed by test |

**Steps to reproduce:** send 12 `POST /api/auth/register` requests in a row from one IP (or 100+ `GET /api/tmdb/...` requests).

**Expected:** after a sensible number, `429 Too Many Requests`.

**Actual:** all 12 sign-ups returned `201`; TMDB calls were unlimited.

**Fix:** per-IP limits with `express-rate-limit`:
- `POST /api/auth/register`: **10 attempts per IP per hour** → *"Too many sign-up attempts from this network. Try again in an hour."*
- `/api/tmdb/*`: **100 requests per IP per minute** (checked before authentication) → *"Too many searches. Wait a minute and try again."*
- Localhost is exempt so the test suites (which create many users) keep working; `RATE_LIMIT_LOCALHOST=1` turns the limits on locally for testing. On Render every request has a real client IP.
- The login limit (BUG-009) is unchanged.

**Verification:** security checks: register attempts 1–10 allowed, 11th → `429`; TMDB calls 1–100 allowed, 101st → `429`.

---

<a id="sec-003"></a>
## SEC-003 — Missing security headers

| | |
|---|---|
| **Severity** | Medium — not a hole by itself, but removes the browser's safety nets: an XSS bug could read the login token from `localStorage`, and the site could be framed for clickjacking |
| **Area** | `server/index.js` (API), `client/vercel.json` (website) |
| **Found by** | Baseline check + threat model (E1, E2, I6) |

**Actual (before):** the API sent `X-Powered-By: Express` and no protective headers; the website had HSTS but no `Content-Security-Policy`, `X-Frame-Options`, `X-Content-Type-Options` or `Referrer-Policy`.

**Fix**
- API: `helmet()` — removes `X-Powered-By`, adds `X-Content-Type-Options: nosniff`, `X-Frame-Options`, a strict CSP for JSON responses, HSTS and related headers.
- Website (`vercel.json`): a **Content-Security-Policy** allowing scripts only from the site itself, styles from the site and Google Fonts, fonts from Google Fonts, images from the site and `image.tmdb.org`, and network calls only to the site and `cinilist-api.onrender.com`; no plugins, no framing (`frame-ancestors 'none'`), `upgrade-insecure-requests`. Plus `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin` and a `Permissions-Policy` that turns off camera, microphone, location and payments.

**Verification**
- Security checks: no `X-Powered-By`; `nosniff`, `X-Frame-Options` and CSP present; CORS still allows the website.
- The production build was served locally **with the exact `vercel.json` headers**: sign-up, fonts, search (18/18 posters), add, movie window and backdrop all worked with **no CSP violations**, and an injected test `<script>` was **blocked**.

---

<a id="sec-004"></a>
## SEC-004 — `react-router` version with known vulnerabilities

| | |
|---|---|
| **Severity** | Low — the two advisories (open redirect via backslash in `<Link>`/`useNavigate`; constructor injection in SSR hydration) don't match how Cinilist uses the router (fixed navigation paths, no server rendering), but they were publicly known |
| **Area** | `client/package.json` |
| **Found by** | `npm audit` (2 moderate), threat model T6 |

**Fix:** upgraded `react-router-dom` **6.30.6 → 7.18.7**. No patched v6 exists. Cinilist only uses `BrowserRouter`, `Routes`, `Route`, `Navigate` and `useNavigate`, which work the same in v7.

**Verification:** `npm audit` → 0 vulnerabilities; production build OK; Playwright 22/22.

---

<a id="sec-005"></a>
## SEC-005 — No security logging

| | |
|---|---|
| **Severity** | Medium — password guessing, spam sign-ups or forged tokens would leave no trace |
| **Area** | `server/lib/security.js`, `server/routes/auth.js`, `server/middleware/auth.js`, `server/index.js` |
| **Found by** | Threat model (R1) |

**Fix:** one JSON line per security event, prefixed `[security]` (search for it in Render → Logs):

| Event | When |
|---|---|
| `login_failed` | Wrong email or password |
| `register_email_taken` | Sign-up with an email that already has an account |
| `rate_limited` | Any limiter blocks a request (`limiter`: login / register / tmdb) |
| `token_invalid` / `token_expired` | A request with a bad, forged or expired token |
| `server_error` | Any 500 |

Each line has the time, IP, method and path. Emails are **masked** (`ab***@example.com`); passwords and tokens are **never** logged.

**Verification:** security checks confirm all four main events are logged, emails are masked, and no password appears in the logs.

**Limitation:** Render's free plan keeps logs only for a short time and there are no alerts; checking is manual.

---

<a id="sec-006"></a>
## SEC-006 — Stolen login token kept working for 7 days, even after logout

| | |
|---|---|
| **Severity** | Medium — the token sat in `localStorage` (any script on the page could read it) and logout only deleted the browser's copy |
| **Area** | `server/lib/sessions.js`, `server/lib/proxy.js`, `server/routes/auth.js`, `server/middleware/auth.js`, `server/db/schema.sql`, `client/src/api.js`, `client/src/context/AuthContext.jsx`, `client/vite.config.js`, `client/vercel.json` |
| **Found by** | Threat model (S4), confirmed locally |

**Steps to reproduce (before):** sign in → copy `cinilist_token` from `localStorage` → Log out → `GET /api/movies` with the copied token → **200**.

**Fix: access + refresh tokens**
- **Access token:** JWT, **15 minutes**, `typ: "access"`, kept only in the page's memory. Old tokens without `typ` are rejected.
- **Refresh token:** 32 random bytes in a cookie that is **HttpOnly** (scripts can't read it), **SameSite=Strict** (not sent from other sites), **Secure** in production, path `/api/auth`, **30 days**. Stored in `refresh_tokens` as a **SHA-256 hash** only.
- **Rotation:** every `POST /api/auth/refresh` replaces the cookie. If an already-used refresh token comes back more than 30 s later, someone has a copy: the whole sign-in ("family") is revoked and `refresh_token_reuse` is logged. Within 30 s it's treated as two tabs racing (`retry: true`).
- **Logout** revokes the device's refresh tokens on the server. **Logout-all** signs out every device.
- Cookie endpoints also require `X-Requested-With: cinilist` (CSRF guard, logged as `csrf_header_missing`).
- **Same site:** Safari blocks cookies between `vercel.app` and `onrender.com`, so the website now calls `/api` on its own address and Vercel passes it to Render, adding `x-origin-secret`. With `PROXY_SECRET` set, Render refuses requests without it (`proxy_secret_invalid`) and takes the visitor IP from `X-Forwarded-For`, which Vercel overwrites, so rate limits still see real IPs.
- API responses send `Cache-Control: no-store`.

**Verification:** security checks (52): cookie flags, 15-minute access token, hash-only storage, missing header → 403, rotation, two-tab race, reuse revokes the chain, logout and logout-all, old tokens rejected, proxy secret required, visitor IP from `X-Forwarded-For`. Playwright: no token readable by page scripts, logout revokes the cookie on the server, expired access token renewed silently, forged cookie rejected. Postman: refresh with the login cookie, refresh after logout → 401. Production-like local setup (built site + proxy with secret) tested in Chromium, and in WebKit (Safari's engine) emulating an iPhone 15: register, add a movie, new tab still signed in, logout, copied cookie rejected, no CSP errors (9/9).

**Residual risk:** a stolen access token works until it expires (≤ 15 minutes); malware on the device itself can still use the cookie.

---

<a id="sec-007"></a>
## SEC-007 — Weak and breached passwords accepted

| | |
|---|---|
| **Severity** | Medium — `password123` (11 characters) was accepted; it appears in millions of breaches and is among the first an attacker tries |
| **Area** | `server/lib/passwords.js`, `server/routes/auth.js`, `client/src/pages/LandingPage.jsx` |
| **Found by** | Threat model (S2) |

**Fix:**
- Minimum length **10** (was 8), on the server and in the form.
- New passwords are checked against **Have I Been Pwned** using its k-anonymity API: only the first 5 characters of the password's SHA-1 hash are sent, never the password. If it's in the list → `400` *"This password has appeared in a data breach. Choose a different one."*
- If HIBP can't be reached, the sign-up goes ahead (logged as `breach_check_unavailable`) so an outage doesn't block new users.
- Existing accounts keep their passwords.

**Verification:** security checks, API script, Postman and Playwright: 9-character → 400; `password123` → 400 with the breach message. All test suites now use a non-breached test password.

---

<a id="sec-008"></a>
## SEC-008 — No limit on movies per user

| | |
|---|---|
| **Severity** | Low — a script could add rows until Neon's free 1 GB is full, which stops writes for everyone |
| **Area** | `server/routes/movies.js` |
| **Found by** | Threat model (D3) |

**Fix:** adding a movie when the user already has **5,000** → `403` *"Your library is full (5,000 movies). Remove some to add more."*

**Verification:** security checks fill a test library to 5,000 directly in the database; the next add → 403.

---

<a id="sec-009"></a>
## SEC-009 — Movie titles taken from the browser, not TMDB

| | |
|---|---|
| **Severity** | Low today (only the owner sees their list); would become stored XSS / defacement if lists are ever shared |
| **Area** | `server/routes/movies.js`, `server/lib/tmdb.js` (shared TMDB client moved out of `routes/tmdb.js`) |
| **Found by** | Threat model (T4), confirmed locally (`<img onerror=…>` saved as a title) |

**Steps to reproduce (before):** `POST /api/movies {"tmdbId": 438631, "title": "Hacked title"}` → saved as "Hacked title".

**Fix:** the server looks up the `tmdbId` on TMDB and stores TMDB's title, poster and year; those fields in the request are ignored. Unknown id → `400`.

**Verification:** security checks: the request above saves **"Dune" (2021)** with TMDB's poster; id 999999999 → 400. Postman: adding Interstellar as "Not Interstellar" (1900) saves "Interstellar" (2014).

**Trade-off:** one extra TMDB call per add (about 0.2–1 s).

---

## Investigated — not bugs

| Report | Finding |
|---|---|
| Visiting `http://localhost:5001/` shows **"Cannot GET /"** | Expected. The API only serves routes under `/api/...`; the website is on port 5173. |
| Postman run failed with **"Request could not be sent"** and URL `http://{{base_url}}/health` | Test setup, not an app bug. The run had **Environment: none**, so `{{base_url}}` was never filled in. Selecting "Cinilist – local" fixed it. |
| DBCode (VS Code extension) spun forever when connecting to Postgres | Third-party tool problem. Postgres was confirmed reachable on `localhost` and `127.0.0.1` port 5432 (`pg_isready`, `psql`). TablePlus and `psql` connected fine. |
| API "stopped working" partway through a session | The dev server had been stopped from outside (the app restarted only the client). Restarting the API fixed it; no code fault. |
| Movies appear in a **random order** when viewing the database | Expected. Ids are random UUIDs and SQL tables have no built-in order; the app sorts with `ORDER BY`. Sort by `created_at` to see them in the order they were added. |
| Neon's **Connect** dialog still showed the old password after a reset | Cached dialog in Neon's dashboard. Reloading the page showed the new one. |
