# Cinilist — Bug Log

Bugs found while building and testing Cinilist v1.0 (PRD Milestone 4).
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

## Investigated — not bugs

| Report | Finding |
|---|---|
| Visiting `http://localhost:5001/` shows **"Cannot GET /"** | Expected. The API only serves routes under `/api/...`; the website is on port 5173. |
| Postman run failed with **"Request could not be sent"** and URL `http://{{base_url}}/health` | Test setup, not an app bug. The run had **Environment: none**, so `{{base_url}}` was never filled in. Selecting "Cinilist – local" fixed it. |
| DBCode (VS Code extension) spun forever when connecting to Postgres | Third-party tool problem. Postgres was confirmed reachable on `localhost` and `127.0.0.1` port 5432 (`pg_isready`, `psql`). TablePlus and `psql` connected fine. |
| API "stopped working" partway through a session | The dev server had been stopped from outside (the app restarted only the client). Restarting the API fixed it; no code fault. |
