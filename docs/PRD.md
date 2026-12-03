# Product Requirements Document (PRD): Cinilist

**Version:** 1.9 (built and tested locally; v1.8 is live at https://cinilist.vercel.app)
**Project Type:** Full-Stack Learning & QA Portfolio Application (Synfolix Apprenticeship)
**Tech Stack:** React (Vite), Node.js (Express), PostgreSQL (`pg`), TMDB API
**Testing Stack:** Postman (API testing) & Playwright (end-to-end UI testing)

---

## Revision history

| Version | Change |
|---|---|
| 1.0 | Original MVP specification. |
| 1.1 | Updated to match the built application. Every change is listed below. |
| 1.2 | Launch readiness (27 Nov 2026): sign-in rate limit, TMDB attribution, phone and touch-screen layouts. Listed under *Changes in v1.2*. |
| 1.3 | Security hardening (30 Nov 2026) from the threat model (`docs/THREAT_MODEL.md`). Listed under *Changes in v1.3*. |
| 1.4 | Security hardening part 2 (30 Nov 2026): stronger passwords, per-user movie cap, titles from TMDB (SEC-007 to SEC-009). Rows 28–30. |
| 1.5 | Access + refresh tokens and the `/api` proxy through Vercel (SEC-006). Rows 31–35. |
| 1.6 | **Admin page** (`/admin`, admin only): overview, users, security events, health; two safe user actions. Rows 36–39, §6.4. |
| 1.7 | **Forgot password, My account, Stats, Where to watch + More like this, library search and sort** (3 Dec 2026). Rows 40–46, §6.5. |
| 1.8 | **Installable app (PWA)** with a "Get the Cinilist app" link (3 Dec 2026). Rows 47–49. |
| 1.9 | **Sign-in page:** poster cards show random films from TMDB and change every 6 seconds; "Forgot password?" moved under Register (3 Dec 2026). Rows 50–52. |

### Changes from v1.0

| # | Section | v1.0 said | v1.1 (as built) | Why |
|---|---|---|---|---|
| 1 | 3.1 Register | Username 3–20 alphanumeric characters | Username **3–30** characters: letters, numbers and underscores | Matches the `VARCHAR(30)` column; underscores are common in usernames |
| 2 | 3.1 Session | Signed JWT *or* HTTP-only cookie | Signed JWT (7-day expiry) stored in `localStorage` and sent as `Authorization: Bearer` | Chosen option of the two allowed |
| 3 | 2.3 / 3.3 Search | Separate `/search` page (`SearchPage.jsx`) | **Search panel that opens below the navbar on `/home`** (`SearchPanel.jsx`); no `/search` route | Product owner's design decision (search stays on the dashboard) |
| 4 | 2.3 Navbar | Links "My List / Recently Watched / Search"; logo and username + Logout inside the nav row | Pill links **"My List / Watched / Search"** plus a separate amber **Search** button; logo, username and Logout in a **top bar above** the navbar | Shorter labels fit the pill design; keeps the pill uncluttered |
| 5 | 2.3 Navbar | Dark translucent container (`rgba(0,0,0,0.25)`, `#677585` border); active link amber *or* cream | **Plum** container with a 35%-opacity slate border and drop shadow; active link uses the **cream** (`#DDD3CA`) fill | Plum stands out against the darker page base; cream was one of the two allowed options |
| 6 | 2.1 Palette | CSS variables `--bg-primary`, `--accent-primary`, `--text-primary`, `--text-secondary`, `--border-muted` | Same colours named `--clr-plum`, `--clr-amber`, `--clr-cream`, `--clr-steel`, `--clr-slate`, plus `--clr-bg` (`#231820`, page background) and `--clr-error` (`#E8968C`) | Naming only; a darker page base improves contrast with plum cards |
| 7 | 4 / 6 / 7 Port | API on `http://localhost:5000` | API on **`http://localhost:5001`** | macOS AirPlay Receiver occupies port 5000 (see BUG-005) |
| 8 | 4 Folder structure | `client/src/services/api.js`, `server/src/…`, `pages/SearchPage.*`, all specs in `tests/e2e/` | `client/src/api.js`, `server/…` (no `src/`), `components/SearchPanel.*`, `tests/auth.spec.js` + `tests/e2e/*`, `tests/postman/*` | Reflects the actual layout |
| 9 | 5 Schema | Index `idx_user_movies_completed_at` on `(user_id, completed_at DESC)` | Not created. One index: `user_movies_user_status_idx` on `(user_id, status)` | Each user's library is small; the status index already narrows every dashboard query to one user |
| 10 | 6 API | Field names in snake_case (`tmdb_id`, `poster_path`, `release_year`) | **camelCase** in all requests and responses (`tmdbId`, `posterPath`, `releaseYear`, `completedAt`…); the database keeps snake_case | JavaScript/JSON convention |
| 11 | 6.1 `/me` | Returns `{ id, username, email }` | Returns `{ user: { id, username, email, createdAt } }` | Same shape as `register` / `login` |
| 12 | 6.2 Details | Returns `{ tmdb_id, title, overview, … }` | Returns `{ movie: { tmdbId, title, tagline, overview, releaseDate, releaseYear, runtime, genres, posterPath, backdropPath, voteAverage } }` | Consistent wrapper and casing |
| 13 | 6.3 Ownership | PATCH/DELETE on another user's movie → `403 Not owner` | Returns **`404 Not found`** (also for malformed ids) | Doesn't reveal that another user's movie exists. PRD §7.1 already accepts 403 *or* 404 |
| 14 | 6.2 Errors | `502` on TMDB upstream error | `502 Could not reach TMDB` only after **5 automatic retries**; the modal offers **Try again** | Network was resetting TMDB connections (see BUG-001) |
| 15 | 7 Testing | Postman *or* Bruno | **Postman** collection + environment in `tests/postman/`; also runs with Newman | Tool chosen |
| 16 | 3.1 / 5 Usernames | Usernames unique (exact match only) | Usernames unique **regardless of case**: "Bob" blocks "bob". Enforced by the unique index `users_username_lower_idx` on `LOWER(username)`; the original casing is still stored and shown | Prevents look-alike names and impersonation (see BUG-008) |

### Changes in v1.2

| # | Section | v1.1 said | v1.2 (as built) | Why |
|---|---|---|---|---|
| 17 | 3.1 / 6.1 Sign in | No limit on failed sign-ins | After **10 wrong passwords** for the same email + IP within **15 minutes**, `POST /api/auth/login` returns **`429`** "Too many failed sign-in attempts. Try again in 15 minutes." Only wrong passwords count | Stops password guessing before the site is shared (see BUG-009) |
| 18 | 3.1 / 3.2 Attribution | Not mentioned | A TMDB credit ("This product uses the TMDB API but is not endorsed or certified by TMDB", linking to themoviedb.org) under the sign-in card and at the bottom of Home (`TmdbCredit.jsx`) | Required by TMDB's API terms of use |
| 19 | 2.4 Responsive layout | Desktop layout only | Layout rules for phones and touch screens (new §2.4) | The site is shared with friends who use phones and iPads (see BUG-010, BUG-011, BUG-013) |
| 20 | 3.2 Quick action | **✓ Mark watched** on My List cards | Shown on **hover** only, so **not available on touch screens**; there, status is changed in the movie modal | The always-visible bar covered posters on touch screens (see BUG-012) |

### Changes in v1.3

| # | Section | v1.2 said | v1.3 (as built) | Why |
|---|---|---|---|---|
| 21 | 3.1 / 6.1 Register | Duplicate email → `409 "That email is already taken"` with `fields.email` | Duplicate email → `409` with a neutral message (*"Couldn't create an account with these details. If you already have an account, sign in instead."*), no `fields.email`. Duplicate **username** unchanged | Don't reveal who has an account (SEC-001) |
| 22 | 6.1 Login | Unknown email answered instantly | Unknown emails are checked against a dummy bcrypt hash, so all failed logins take the same time | Timing leaked which emails are registered (SEC-001) |
| 23 | 6.1 / 6.2 Rate limits | Login only | Also `register`: 10 attempts per IP per hour; `/api/tmdb/*`: 100 requests per IP per minute → `429` | Spam sign-ups, CPU and TMDB quota abuse (SEC-002) |
| 24 | 4 Security headers | Not specified | API: `helmet`. Website (`vercel.json`): Content-Security-Policy, `X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy`, `Permissions-Policy` | Browser-side protection against XSS and clickjacking (SEC-003) |
| 25 | 4 Dependencies | `react-router-dom` 6 | `react-router-dom` **7.18.7** | v6 has 2 known moderate advisories with no v6 fix (SEC-004) |
| 26 | 7 Logging | Not specified | `[security]` JSON log lines for failed logins, rate limits, bad tokens and server errors; emails masked, no passwords or tokens | Detect attacks (SEC-005) |
| 28 | 3.1 Register | Password 8–72 characters | Password **10–72** characters and **not in the Have I Been Pwned breach list** (checked with the k-anonymity API: only 5 characters of the SHA-1 hash leave the server). Existing accounts keep their passwords | Weak and leaked passwords (SEC-007) |
| 29 | 6.2 Movies | No limit | At most **5,000 movies per user** → `403` "Your library is full…" | One account could fill the free 1 GB database (SEC-008) |
| 30 | 6.2 Movies | `title`, `posterPath`, `releaseYear` taken from the request | The server looks up `tmdbId` on TMDB and stores TMDB's title, poster and year; those fields in the request are ignored. Unknown id → `400` | Any text could be saved as a title (SEC-009) |
| 31 | 3.1 Session | One 7-day JWT in `localStorage`; logout only forgets it | **Access token** (JWT, 15 min, `typ: access`) kept **in memory**; **refresh token** (random, 30 days) in an **HttpOnly, SameSite=Strict cookie** on `/api/auth`, stored as a SHA-256 hash and **rotated** on every use. Reusing an old refresh token revokes that sign-in. Logout revokes it on the server | Stolen tokens: short-lived access token, unreadable refresh token, real logout (SEC-006) |
| 32 | 4 Architecture | Website calls `https://cinilist-api.onrender.com/api` directly | Website calls **`/api` on its own address**; Vercel passes it to Render and adds a secret header (`x-origin-secret`). With `PROXY_SECRET` set, the API refuses requests without it and takes the visitor IP from `X-Forwarded-For`. Locally Vite does the same | Safari blocks cookies between two sites; stops anyone skipping Vercel to fake their IP (SEC-006) |
| 33 | 6.1 Auth API | — | `POST /api/auth/refresh`, `POST /api/auth/logout`, `POST /api/auth/logout-all`; cookie endpoints need `X-Requested-With: cinilist` (CSRF) | SEC-006 |
| 34 | 5 Schema | — | `refresh_tokens` table (`user_id`, `family_id`, `token_hash`, `expires_at`, `used_at`, `revoked_at`) | SEC-006 |
| 35 | 2 / 4 Cold start | — | On 502/503/504 the website wakes the API (direct request to Render's `/api/health`), retries for up to 90 s and shows **"Waking up the server…"** | Through the proxy a sleeping Render answers 502 instead of waiting (BUG-014) |
| 36 | 3.3 Admin | — | **Admin page at `/admin`** for accounts with `users.is_admin = true` (set by hand in the database; impossible through the site). Tabs: **Overview** (users, sign-ups, movies by status, most added, signed-in devices, DB size vs 1 GB), **Users** (search; joined, movies, last active, devices; no passwords or reviews), **Security** (stored events, filters), **Health** (API, DB, TMDB). An **Admin** link appears in the home header for admins only | Site owner needs to see usage and security at a glance |
| 37 | 3.3 Admin actions | — | **Sign out everywhere** and **Temporary password** (random 12-character password shown once; user signed out everywhere). Both confirm first and are logged as `admin_action`. No deleting users | Help a locked-out friend without editing Neon by hand |
| 38 | 4 / 7 Security events | Console only | Every `[security]` event is also saved in `security_events` for **30 days**; at most 300 saved per minute (flood guard) | Render's logs are short-lived; the admin page needs to filter them |
| 39 | 6.4 Admin API | — | `/api/admin/*` answers **404** to anyone who isn't an admin (as if it didn't exist; logged `admin_denied`), `401` only for an expired token; 120 requests per IP per minute | Don't advertise the admin area; still let the admin's page renew its token |
| 40 | 3.1 / 6.1 Forgot password | — | **"Forgot password?"** on the sign-in form → `POST /api/auth/forgot-password { email }` always answers the same `200` message (no hint whether the email has an account). If it does, an email with a link `/reset-password#token=…` is sent (Brevo; locally written to `server/.dev-mail/outbox.jsonl`). The token is 32 random bytes, stored only as a SHA-256 hash, works **once** for **30 minutes**; at most one email per account per minute; 10 requests per IP per hour. `POST /api/auth/reset-password { token, password }` applies the usual password rules and **signs out every device** | Users locked out had to ask the admin for a temporary password |
| 41 | 3.5 My account | — | **`/account`** (link in the home header): your details; **Change password** (current + new; other devices signed out); **Sign out everywhere**; **Download my data** (JSON: account + library, never the password); **Delete my account** (needs the password; deletes the library too). 5 wrong passwords per account per 15 min → `429` | Self-service instead of asking the admin; users own their data |
| 42 | 3.6 Stats | — | **`/stats`**: movies watched (all time / this year), hours watched, average rating, library size; watched per month (last 12), favourite genres, library by status, ratings spread. Runtime and genres are saved with each movie; older rows are filled in from TMDB a few at a time | Shows users their own viewing habits |
| 43 | 3.4 Movie modal | Details only | Adds **Where to watch** (stream / rent / buy logos for the visitor's country, default India; link to TMDB's page; "Streaming data by JustWatch" credit) and **More like this** (up to 12 TMDB recommendations; clicking one opens it) | Answers "where can I watch it?" and helps find the next movie |
| 44 | 3.2 Home | — | **Search your movies** box (title contains, any case) and **Sort** (default, recently added, highest rated, title A–Z, release year) apply to every row; "N of M match" and a "Clear search" button | Big libraries were hard to scan |
| 45 | 5 Schema | — | `password_resets` table (`user_id`, `token_hash`, `expires_at`, `used_at`); `user_movies.runtime_minutes` and `user_movies.genres` | Rows 40 and 42 |
| 46 | 6.3 Movies | — | Adding a movie with an access token whose account was deleted answers `401 "User no longer exists"` instead of `500` | Found while testing account deletion |
| 47 | 2 / 4 Installable app | — | The site is an installable web app (PWA): `manifest.webmanifest` (name, icons 192/512 + maskable, `start_url /home`, `display: standalone`, colour `#231820`), Apple touch icon and meta tags. Once installed it opens full screen from the Home Screen / app list, with its own icon. Free: no app store | Users asked for "an app"; app stores cost $25 (Google, once) or $99/year (Apple) |
| 48 | 2.3 Sign-in + Home | — | **"Get the Cinilist app"** link under the sign-in form and at the bottom of `/home`. Chrome/Edge/Android: opens the browser's own install dialog. iPhone/iPad: Apple doesn't let websites trigger *Add to Home Screen*, so it opens a 3-step guide (Share → Add to Home Screen → Add). Hidden when already installed or when the browser can't install | One tap where the browser allows it, clear steps where it doesn't |
| 49 | 4 Service worker | — | `/sw.js` (production builds only) caches **only** `/offline.html` and shows it when a page can't load without a connection. It never caches `/api` responses or library data | Installed apps need an offline screen; private data must not be stored on the device |
| 50 | 6 Public API | — | **`GET /api/public/posters`** (no sign-in): 15 random films from **TMDB**, mixed from this week's trending, a random page of popular (1–10) and a random page of top-rated (1–20); each film once, no adult titles. Only `title`, `year`, up to 2 `genres` and `posterPath` (must look like a TMDB path). Nothing from Cinilist's database. One pick kept 10 minutes (≈ 4 TMDB calls per 10 min at most); 30 requests per IP per minute | Real, changing posters on the sign-in page instead of three fixed mock cards |
| 51 | 2.1 Sign-in page | — | Poster stack shows 3 cards and moves one film along every **6 s**, with a fade. Built-in cards (15 films) show first and stay if the API is asleep or TMDB doesn't answer; TMDB films (shuffled, real posters, images loaded first) swap in when they arrive, retried up to 3 times 20 s apart. Pauses on hover and while the tab is hidden; still with *reduce motion*. Wide screens only (hidden on phones). The call never shows "Waking up the server" | Livelier sign-in page without making it wait for the server |
| 52 | 2.1 Sign-in page | — | **"Forgot password?"** moved from the Password label row to under *"Don't have an account? Register"*; Sign In tab only | Easier to find, and no link wedged between the two fields |

---

## 1. Product Overview & Goals

### 1.1 Vision
**Cinilist** is a personal movie-tracking web application built strictly for feature films. Users can search for movies via The Movie Database (TMDB) API, organize them into personal watch statuses, log ratings (`1–10`), and write personal reviews or notes — all persisted per user account in PostgreSQL.

### 1.2 Learning & Engineering Objectives
- **Full-Stack Execution:** Build an end-to-end vertical architecture connecting a React frontend, a Node.js/Express REST API, an external third-party API (TMDB), and a relational PostgreSQL database.
- **QA & Test Engineering:** Design and execute thorough API tests (Postman) and automated browser end-to-end tests (Playwright) covering happy paths, boundary values, authentication security, and error handling.

### 1.3 Scope & Guardrails
- **In Scope (v1):**
  - User registration and login stored securely in PostgreSQL.
  - Movie-only search powered by TMDB (`/search/movie` & `/movie/{id}`).
  - Four movie tracking statuses: `Planning`, `Watching`, `Completed`, and `Dropped`.
  - Stacked row layout on Home featuring **Recently Watched** (`Completed` movies) and **My List** (`Planning` movies), plus filter access for `Watching` and `Dropped`.
  - Movie rating (`1–10` integer) and free-text personal review/note.
- **Out of Scope (v1):**
  - TV series, anime, seasons, or episode counters.
  - Favorites system, social feeds, public user profiles, or calendar/today widgets.
  - OAuth / third-party social login (Google/GitHub).

---

## 2. Design System & Visual Guidelines

### 2.1 Color Palette (`client/src/styles/globals.css`)

| Role | Color Name | Hex | CSS Variable | Usage |
|---|---|---|---|---|
| Page Base | Deep Night | `#231820` | `--clr-bg` | Page background |
| Background / Dark Base | Deep Plum | `#3D2B36` | `--clr-plum` | Card containers, surfaces, modal backdrops |
| Accent / Highlight | Sandy Amber | `#DFA86A` | `--clr-amber` | Primary CTAs, the Search button, rating badges, focus rings, inline form errors |
| Text / Light Surface | Warm Cream | `#DDD3CA` | `--clr-cream` | Primary headings, movie titles, body text, active nav pill |
| Secondary UI | Steel Blue-Gray | `#A8BCCA` | `--clr-steel` | Subtitles, release years, secondary buttons, metadata |
| Muted / Borders | Slate Gray | `#677585` | `--clr-slate` | Card borders, input outlines, inactive nav items, dividers |
| Error | Soft Coral | `#E8968C` | `--clr-error` | Error banners and failure messages |

### 2.2 Typography (`client/index.html`)
- **Display & Section Headings:** `Bebas Neue` (uppercase brand wordmark `CINILIST`, hero headlines, and row headers like `RECENTLY WATCHED` and `MY LIST`).
- **Body, Forms & UI Controls:** `Inter` (movie descriptions, reviews, navigation pills, and form inputs).

### 2.3 Navigation (`Navbar.jsx` + top bar in `HomePage.jsx`)
- **Top bar:** Brand wordmark `◆ CINILIST` in `Bebas Neue` on the left; logged-in **username** and **Logout** on the right.
- **Pill navbar (below the top bar):** Plum (`#3D2B36`) pill container with a soft slate border (`#677585` at 35% opacity) and a drop shadow, holding:
  - **My List** — scrolls to the `Planning` row (shows a count hint, e.g. "3 movies to watch").
  - **Watched** — scrolls to the `Completed` row.
  - **Search** — opens the search panel.
  - An amber **Search** button on the right that also opens the search panel.
- **Active link:** cream (`#DDD3CA`) pill fill with dark text.

### 2.4 Responsive Layout (phones & touch screens)
- **Under 900 px** (landing page): one column. Brand, headline and subtitle on top, the sign-in card below; the film strip, poster stack and value pillars are hidden.
- **Under 560 px** (home, search, modal):
  - Top bar stays on one line; long usernames are truncated with "…".
  - Row titles 26 px; search posters 60 px; the search status dropdown is a fixed 36 px ▾ so **+ Add to My List** stays on one line.
  - Modal: smaller backdrop and padding.
- **Text fields are 16 px on phones**, so iOS Safari doesn't zoom in when one is tapped.
- **Touch screens** (`@media (hover: none)`): hover-only controls (the **✓ Mark watched** quick action) are hidden.
- Desktop (≥ 900 px) is unchanged.

---

## 3. User Flows & Functional Requirements

### 3.1 Landing & Authentication (`/`)
- **Landing Page (`LandingPage.jsx`):**
  - Displays the Cinilist value proposition with a tabbed **Sign In** / **Register** card.
  - **Register Form:** Requires `username` (**3–30 characters: letters, numbers, underscores**; unique **regardless of case**, so "Bob" and "bob" can't both exist), `email` (valid format, unique, stored lowercase), `password` (10–72 characters, and not a password known from data breaches), and **Confirm Password** (must match).
  - **Sign In Form:** Accepts `email` (case-insensitive) and `password`.
  - **Validation & Feedback:** Clear inline errors in `#DFA86A` for invalid fields, duplicate accounts, or wrong credentials, without page reloads. Wrong password and unknown email show the **same** generic message.
  - **Brute-force protection:** after 10 wrong passwords for one email from one IP within 15 minutes, sign-in is refused with *"Too many failed sign-in attempts. Try again in 15 minutes."* until the window passes.
  - **TMDB credit** below the card (see §3.2).
  - **Session Handling:** On successful sign-in/register, the backend returns a 15-minute access token (kept in memory, never in `localStorage`) and sets a 30-day HttpOnly refresh cookie, then the client redirects to `/home`. On page load the client exchanges the cookie for a new access token, and does so again whenever a request gets `401`. **Log out** revokes the refresh token on the server. Authenticated users visiting `/` are redirected to `/home`; signed-out users visiting `/home` are redirected to `/`. An invalid or expired token is cleared.

### 3.2 Home Dashboard (`/home`)
Cinilist stacks lists vertically in full-width horizontal rows:
1. **Row 1 — Recently Watched (`status = 'completed'`):**
   - Header: `RECENTLY WATCHED` + total count badge + `SEE ALL` / `SHOW LESS` toggle (expands the row into a grid).
   - Cards ordered by most recently marked `Completed` (`completed_at DESC`).
   - Each card displays: TMDB Poster (`2:3`), Movie Title, Release Year, and User Rating badge (e.g. `8/10` in `#DFA86A`) if rated.
   - Empty State: *"No completed movies yet — search a movie to log your first watch."* with a **Search movies** button.
2. **Row 2 — My List (`status = 'planning'`):**
   - Header: `MY LIST` + subtitle *"Movies planned to watch"* + `SEE ALL` / `SHOW LESS`.
   - Cards ordered by most recently added (`created_at DESC`).
   - Quick action: **✓ Mark watched** on hover (moves the card into *Recently Watched* instantly; **desktop only**, hidden on touch screens), or click/tap the card to open the **Movie Details Modal**.
   - Empty State: *"Nothing planned yet — search a movie and add it to your list."*
3. **Row 3 — Watching & Dropped:**
   - Compact filter pills (`Watching`, `Dropped`, each with a count) below *My List*.
4. **Footer:** TMDB credit, *"Movie data and images from TMDB. This product uses the TMDB API but is not endorsed or certified by TMDB."*

### 3.3 Movie Search Panel (on `/home`)
- **Opening:** The **Search** pill or the amber **Search** button opens a search bar **directly below the navbar**. **Close** or `Esc` closes it.
- **Search Input:** Debounced (`300ms`) search bar querying `/api/tmdb/search?q=<query>` (which proxies TMDB's `/search/movie` so the TMDB API key stays on the server). Queries are limited to 100 characters; a newer query cancels the previous request.
- **Movie-Only Enforcement:** Only TMDB movie endpoints are used; adult content and items missing a title or release date are filtered out.
- **Search Result Cards:**
  - TMDB Poster ("No poster" placeholder if `posterPath` is null), Title, Release Year, overview snippet, and TMDB average score (★).
  - **Add / Status Selector:**
    - Not in the user's library: **"+ Add to My List"** (adds as `Planning`) plus a dropdown to add as `Planning`, `Watching`, `Completed`, or `Dropped`.
    - Already in the library: a status pill (`In My List`, `Watching`, `Completed`, `Dropped`) that opens the edit modal.
  - No matches: *"No movies found for '…'."*

### 3.4 Movie Detail & Review Modal
Clicking any movie card or search result opens a modal where the user can:
- View full movie metadata (Backdrop, Poster, Title, Tagline, Release Date, Runtime, Genres, Overview). If TMDB details fail to load, the search overview stays visible with a **Try again** link.
- **Change Status:** Switch between `Planning`, `Watching`, `Completed`, and `Dropped`.
  - *Business Rule:* Setting status to `Completed` stamps `completed_at = NOW()` so it appears at the front of **Recently Watched**. Moving a movie out of `Completed` clears `completed_at`.
- **Set Rating:** Select an integer from **1 to 10**, or **Clear** it (`null`).
- **Write / Edit Review & Note:** Multi-line text area (up to 2,000 characters, with a live counter), saved to PostgreSQL. An empty review is saved as `null`.
- **Save:** Sends only the fields that changed. For a movie not yet in the library, the button reads **Add to library**.
- **Remove from Library:** Deletes the entry after an inline confirmation (**Yes, remove** / **Keep**).
- `Esc` or clicking outside closes the modal; the page behind does not scroll.

---

## 4. System Architecture & Folder Structure

```
cinilist/
├── client/                        # React + Vite frontend (http://localhost:5173)
│   ├── index.html                 # Google Fonts (Bebas Neue + Inter)
│   ├── vite.config.js             # Passes /api to the local API
│   ├── vercel.json                # Production: /api → Render (+ secret header), security headers, SPA fallback
│   ├── package.json
│   ├── .env                       # nothing needed: /api is passed to localhost:5001 by vite.config.js
│   └── src/
│       ├── main.jsx
│       ├── App.jsx                # Routes: "/", "/home" (+ ProtectedRoute), "/admin" (+ AdminRoute); others → "/"
│       ├── api.js                 # fetch wrapper: access token in memory, silent refresh, wake-up retry, ApiError
│       ├── context/
│       │   └── AuthContext.jsx    # Session state & auth helpers
│       ├── lib/
│       │   └── movies.js          # Poster URLs, statuses, sort helpers
│       ├── components/
│       │   ├── ProtectedRoute.jsx
│       │   ├── AdminRoute.jsx     # /admin only for isAdmin (server enforces it too)
│       │   ├── Navbar.jsx/.css    # Pill navigation (My List, Watched, Search)
│       │   ├── SearchPanel.jsx/.css # Debounced TMDB search below the navbar
│       │   ├── MovieRow.jsx/.css  # Horizontal row + SEE ALL + empty states
│       │   ├── MovieCard.jsx      # 2:3 poster card + rating badge + Mark watched
│       │   ├── TmdbCredit.jsx     # TMDB attribution line (landing + home)
│       │   ├── ServerWaking.jsx   # "Waking up the server…" notice (BUG-014)
│       │   ├── PageShell.jsx      # Header + title for the smaller pages
│       │   └── MovieModal.jsx/.css # Status, rating, review, where to watch, more like this
│       ├── styles/
│       │   └── globals.css        # Palette variables & base typography
│       └── pages/
│           ├── LandingPage.jsx/.css # Sign in, register, forgot password
│           ├── HomePage.jsx/.css  # Rows + library search and sort
│           ├── ResetPasswordPage.jsx # /reset-password (link from the email)
│           ├── AccountPage.jsx    # /account: change password, sign out everywhere, download, delete
│           ├── StatsPage.jsx/.css # /stats
│           ├── Page.css           # Shared look for account, stats, reset
│           └── AdminPage.jsx/.css # Overview, Users, Security, Health tabs
├── server/                        # Node.js + Express backend (http://localhost:5001)
│   ├── package.json               # dev, start, db:init
│   ├── .env                       # PORT, DATABASE_URL, JWT_SECRET, CLIENT_ORIGIN,
│   │                              # PROXY_SECRET (production), TMDB_API_KEY (git-ignored)
│   ├── index.js                   # Express app: helmet, proxy gate, CORS, JSON, routes, error handler
│   ├── db/
│   │   ├── index.js               # PostgreSQL connection pool (pg)
│   │   └── schema.sql             # DDL tables & constraints (safe to re-run)
│   ├── lib/
│   │   ├── sessions.js            # Access + refresh tokens: issue, rotate, revoke
│   │   ├── proxy.js               # Requires Vercel's secret header when PROXY_SECRET is set
│   │   ├── security.js            # [security] log lines (+ saved to security_events), rate limiters, CSRF header check
│   │   ├── passwords.js           # Password rules + Have I Been Pwned breach check
│   │   ├── mail.js                # Emails: Brevo in production, a local outbox file in development
│   │   └── tmdb.js                # Shared TMDB client (with retries)
│   ├── middleware/
│   │   ├── auth.js                # Access-token verification
│   │   └── admin.js               # requireAdmin: is_admin from the DB, 404 for everyone else
│   └── routes/
│       ├── auth.js                # Register, login, /me, refresh, logout, logout-all, forgot/reset password
│       ├── tmdb.js                # TMDB proxy (search + details, where to watch, similar)
│       ├── movies.js              # CRUD for user movie entries + /stats
│       ├── account.js             # Export, change password, delete account
│       └── admin.js               # Admin API: overview, users, events, health, 2 actions
├── tests/                         # Automated QA suite
│   ├── playwright.config.js       # Starts API + client if not running
│   ├── auth.spec.js
│   ├── e2e/
│   │   ├── helpers.js
│   │   ├── search-and-list.spec.js
│   │   ├── review-and-status.spec.js
│   │   ├── persistence.spec.js
│   │   ├── admin.spec.js
│   │   ├── password-reset.spec.js
│   │   ├── account.spec.js
│   │   ├── stats.spec.js
│   │   ├── library-tools.spec.js
│   │   └── movie-extras.spec.js
│   ├── security/
│   │   └── security-checks.mjs    # 111 security regression checks (local only)
│   └── postman/
│       ├── Cinilist.postman_collection.json
│       └── Cinilist-local.postman_environment.json
└── docs/
    ├── PRD.md
    ├── BUG_LOG.md
    └── THREAT_MODEL.md
```

**Server environment variables:** `PORT` (5001), `DATABASE_URL`, `JWT_SECRET`, `CLIENT_ORIGIN` (allowed CORS origin, local only), `PROXY_SECRET` (production: same value as `ORIGIN_SECRET` in Vercel), `TMDB_API_KEY` (v3 API key or v4 read access token).

---

## 5. Database Schema (PostgreSQL)

```sql
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 1. Users Table
CREATE TABLE IF NOT EXISTS users (
    id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    username      VARCHAR(30)  NOT NULL UNIQUE,
    email         VARCHAR(255) NOT NULL UNIQUE,
    password_hash TEXT         NOT NULL,
    created_at    TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

-- Usernames are unique regardless of case: "Bob" and "bob" can't both exist.
CREATE UNIQUE INDEX IF NOT EXISTS users_username_lower_idx ON users (LOWER(username));

-- 2. User Movies Table (Strictly Movies)
CREATE TABLE IF NOT EXISTS user_movies (
    id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id      UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    tmdb_id      INTEGER NOT NULL,
    title        VARCHAR(255) NOT NULL,
    poster_path  TEXT,
    release_year VARCHAR(4),
    status       VARCHAR(20) NOT NULL CHECK (status IN ('planning', 'watching', 'completed', 'dropped')),
    rating       SMALLINT CHECK (rating IS NULL OR (rating >= 1 AND rating <= 10)),
    review       TEXT,
    completed_at TIMESTAMPTZ,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (user_id, tmdb_id)
);

-- Index for dashboard queries
CREATE INDEX IF NOT EXISTS user_movies_user_status_idx ON user_movies (user_id, status);
```

Added in v1.7 (see `server/db/schema.sql` for the full file): `user_movies.runtime_minutes SMALLINT` and `user_movies.genres TEXT[]` (for Stats; `NULL` = not fetched yet), and the `password_resets` table (`user_id` → `users` with `ON DELETE CASCADE`, `token_hash CHAR(64) UNIQUE`, `expires_at`, `created_at`, `used_at`).

Passwords are hashed with **bcrypt (cost 12)** before storage. Review length (2,000 characters) is enforced by the API.

### Key Database Constraints to Verify in QA
- `UNIQUE (user_id, tmdb_id)`: Prevents the same user from adding duplicate rows of the same movie, while allowing two different users to track the same movie independently.
- `CHECK (status IN (...))`: Rejects invalid status strings at the database layer.
- `CHECK (rating >= 1 AND rating <= 10)`: Rejects `0`, `11`, or negative ratings even if the API is bypassed.
- `ON DELETE CASCADE`: Deleting a user deletes their movies.
- `UNIQUE INDEX ON LOWER(username)`: Rejects "bob" when "Bob" already exists (returns `409`).

---

## 6. REST API Specification

Base URL: `http://localhost:5001/api`. All `/api/movies/*` and `/api/tmdb/*` routes require `Authorization: Bearer <token>`. All request and response bodies use **camelCase**. Errors are JSON: `{ "error": "message" }`, plus `fields: { field: "message" }` for validation errors.

### 6.0 Health

| Method | Endpoint | Success Response | Error Codes |
|---|---|---|---|
| `GET` | `/api/health` | `200 OK { status: "ok", db: "ok" }` | `503 { status: "degraded", db: "unreachable" }` |

### 6.1 Authentication Endpoints

| Method | Endpoint | Body / Params | Success Response | Error Codes |
|---|---|---|---|---|
| `POST` | `/api/auth/register` | `{ username, email, password }` | `201 Created { token, user }` + refresh cookie | `400` Validation error, `409` Duplicate username (named) or email (neutral message), `429` More than 10 attempts per IP per hour |
| `POST` | `/api/auth/login` | `{ email, password }` | `200 OK { token, user }` + refresh cookie | `400` Missing fields, `401` Invalid credentials, `429` Too many failed sign-in attempts (10 per email + IP per 15 min) |
| `GET` | `/api/auth/me` | Header: `Bearer <token>` | `200 OK { user }` | `401` Missing/expired/invalid token |
| `POST` | `/api/auth/refresh` | Refresh cookie + `X-Requested-With: cinilist` | `200 OK { token, user }` + new cookie | `401` No/expired/revoked cookie (`retry: true` if another tab refreshed a moment ago), `403` Missing header |
| `POST` | `/api/auth/logout` | Refresh cookie + `X-Requested-With: cinilist` | `204` (cookie cleared, refresh token revoked) | `403` Missing header |
| `POST` | `/api/auth/logout-all` | `Bearer <token>` + `X-Requested-With: cinilist` | `204` (every device signed out) | `401`, `403` |
| `POST` | `/api/auth/forgot-password` | `{ email }` | `200 { message }`, the same for every email | `400` Invalid email, `429` More than 10 per IP per hour |
| `POST` | `/api/auth/reset-password` | `{ token, password }` | `200 { message }` (every device signed out) | `400` Invalid/used/expired link or password rule (`fields.password`), `429` More than 20 per IP per 15 min |

`user` = `{ id, username, email, createdAt }`. The password hash is never returned.

### 6.2 TMDB Proxy Endpoints (Server-Side)

| Method | Endpoint | Query / Params | Success Response | Error Codes |
|---|---|---|---|---|
| `GET` | `/api/tmdb/search` | `?q=inception&page=1` | `200 OK { results: [{ tmdbId, title, releaseYear, posterPath, overview, voteAverage }], page, totalPages }` (movies only) | `400` Empty or too-long query, `401`, `502` TMDB unreachable after 5 retries |
| `GET` | `/api/tmdb/movie/:tmdbId` | Path param `tmdbId`, optional `?region=IN` (2 letters, default `IN`) | `200 OK { movie: { tmdbId, title, tagline, overview, releaseDate, releaseYear, runtime, genres, posterPath, backdropPath, voteAverage }, watch: { region, link, stream, rent, buy }, similar: [{ tmdbId, title, releaseYear, posterPath }] }` (`stream`/`rent`/`buy` = `[{ name, logoPath }]`, `similar` ≤ 12) | `400` Invalid id or region, `401`, `404` Movie not found, `502` |

### 6.3 User Movie Library Endpoints

| Method | Endpoint | Body / Params | Success Response | Error Codes |
|---|---|---|---|---|
| `GET` | `/api/movies` | Optional `?status=completed` | `200 OK { movies: [...] }` | `400` Invalid status, `401` |
| `POST` | `/api/movies` | `{ tmdbId, status?, rating?, review? }` (status defaults to `planning`; title, poster and year are fetched from TMDB) | `201 Created { movie }` | `400` Invalid fields or unknown TMDB id, `401`, `403` Library full (5,000), `409` Movie already in user's list |
| `PATCH` | `/api/movies/:id` | `{ status?, rating?, review? }` | `200 OK { movie }` | `400` Validation error, `401`, `404` Not found **or not owned by this user** |
| `DELETE` | `/api/movies/:id` | Path param `id` (UUID) | `204 No Content` | `401`, `404` Not found **or not owned by this user** |
| `GET` | `/api/movies/stats` | — | `200 OK { total, byStatus, completed: { count, thisYear, hours }, ratings: { rated, average, counts[10] }, perMonth[12], topGenres[≤8], stillLoading }` (own movies only) | `401` |

`movie` = `{ id, tmdbId, title, posterPath, releaseYear, status, rating, review, completedAt, createdAt, updatedAt }`.

### 6.4 Admin Endpoints (admin only)

All need `Authorization: Bearer <token>` of an account with `is_admin = true`. Anyone else gets `404` (same as an unknown route).

| Method | Endpoint | Body / Params | Success Response |
|---|---|---|---|
| `GET` | `/api/admin/overview` | — | `200 { users, movies: { total, last7, byStatus }, topMovies, activeSignIns, database: { bytes, limitBytes, percent } }` |
| `GET` | `/api/admin/users` | `?q=` (username or email, max 200 rows) | `200 { users: [{ id, username, email, createdAt, isAdmin, movies, lastActive, devices }] }` |
| `GET` | `/api/admin/events` | `?since=1h|24h|7d|30d&event=&ip=` (max 200 rows) | `200 { events: [{ id, time, event, ip, method, path, details }], counts }` |
| `GET` | `/api/admin/health` | — | `200 { api, database, tmdb }` |
| `POST` | `/api/admin/users/:id/sign-out` | `X-Requested-With: cinilist` | `204` (all the user's refresh tokens revoked) |
| `POST` | `/api/admin/users/:id/temp-password` | `X-Requested-With: cinilist` | `200 { password }` (shown once; user signed out everywhere) |

`user` objects from `/api/auth/*` now include `isAdmin`.

### 6.5 My Account Endpoints

All need `Authorization: Bearer <token>`. A wrong password is `400` with `fields.currentPassword` (not `401`, so the website doesn't sign you out); 5 wrong ones per account per 15 min → `429`.

| Method | Endpoint | Body / Params | Success Response | Error Codes |
|---|---|---|---|---|
| `GET` | `/api/account/export` | — | `200 { exportedAt, account, movies }` as a file (`Content-Disposition: attachment`). No password hash | `401` |
| `POST` | `/api/account/password` | `{ currentPassword, newPassword }` + `X-Requested-With: cinilist` | `200 { token }`: other devices signed out, this one gets a new sign-in | `400` (`currentPassword` / `newPassword`), `401`, `403`, `429` |
| `DELETE` | `/api/account` | `{ password }` + `X-Requested-With: cinilist` | `204`: account, library, sign-ins and reset links deleted; cookie cleared | `400`, `401`, `403`, `429` |

Other: unknown `/api/*` routes return `404` JSON; malformed JSON bodies return `400`.

---

## 7. QA & Testing Strategy (Synfolix Apprenticeship Plan)

### 7.1 API Testing (Postman) — `tests/postman/`
A collection (`Cinilist API`, 70 requests, 126 assertions) with an environment (`Cinilist – local`: `base_url = http://localhost:5001/api`, `auth_token`, `auth_token_b`, `movie_id`, optional `tmdb_api_key`). Run the whole collection in order; each run creates fresh users. It validates:
1. **Auth Flow:** Register → Login → capture `token`; password hash never returned. Verify hashing in PostgreSQL manually: `SELECT password_hash FROM users` (values start with `$2b$12$`).
2. **Auth Negative Cases:** Duplicate email/username (`409`), invalid email / short password / short username (`400`), wrong password and unknown email (`401`, same message), `/me` without or with a garbage token (`401`).
3. **TMDB Search:** `/api/tmdb/search?q=Interstellar` → only movies (no `media_type: "tv"`), every result has core metadata, and the TMDB API key never appears in response headers or body. Empty query (`400`), special characters, no token (`401`), details found/not found.
4. **CRUD & Constraints:**
   - `POST /api/movies` with `status: "planning"` → `201 Created`.
   - Duplicate `POST` with the same `tmdbId` for the same user → `409 Conflict`.
   - `rating: 11`, `0`, `-1`, `7.5` or `status: "favorite"` → `400 Bad Request`.
   - Review of 2,001 characters → `400`; exactly 2,000 → `200`.
   - `PATCH` with `status: "completed", rating: 9, review: "Great pacing"` → `200 OK` and `completedAt` is populated; leaving `completed` clears it.
   - **Cross-User Isolation:** User B cannot see, `PATCH` or `DELETE` User A's movie (`404`); User B can add the same movie independently.

Run in the Postman app (**Run collection**) or from a terminal:
`npx newman run Cinilist.postman_collection.json -e Cinilist-local.postman_environment.json`

### 7.2 End-to-End Browser Testing (Playwright) — `tests/`
1. **`auth.spec.js`** (19 tests): register → lands on `/home` → reload keeps the session → Logout → `/`; inline validation; duplicate email/username, including a username that differs only in case; generic login errors; protected `/home`; tampered token is rejected; after 10 wrong passwords even the right one is refused (`429`); 9-character and breached passwords refused; the refresh cookie is HttpOnly and no token is in `localStorage`; logout revokes the refresh token on the server; an expired access token is renewed silently; a forged refresh cookie is rejected.
2. **`e2e/search-and-list.spec.js`:** Search in the pill navbar → type "Dune" → **"+ Add to My List"** → result shows **In My List** → **My List** → the Dune card is in the My List row (and stored as `planning`). Also: add via the status dropdown; no-results message.
3. **`e2e/review-and-status.spec.js`:** Open Dune from **My List** → status **Completed**, rating **9**, review → save → Dune leaves My List and appears **first** in **Recently Watched** with a `9/10` badge. Also: **✓ Mark watched**; Remove with **Keep** / **Yes, remove**.
4. **`e2e/admin.spec.js`** (4 tests): a normal user has no Admin link, `/admin` sends them home and the API answers 404; the admin sees all four tabs and finds a user; **Sign out everywhere** logs the other user's browser out; a **temporary password** replaces the old one.
5. **`e2e/install-app.spec.js`** (7 tests, v1.8): iPhone and iPad user agents see the link and the right 3-step guide (Esc and "Got it" close it); hidden when opened from the Home Screen; hidden on a desktop browser that hasn't offered an install; a simulated Chrome install offer shows the link and opens the dialog; on the **built site** (`vite preview`, port 4173) the manifest and icons load, Chrome's own installability check (`Page.getInstallabilityErrors`) reports nothing, only `/offline.html` is cached, and going offline shows the offline screen.
6. **`e2e/landing.spec.js`** (6 tests, v1.9): `GET /api/public/posters` answers without sign-in with 15 TMDB films, each once, and only title/year/genres/posterPath; the cards show films the API sends, with their TMDB posters; fewer than 3 films keeps the built-in cards; the stack moves every 6 s and pauses under the mouse (fake clock); stays still with *reduce motion*; "Forgot password?" sits under Register.
7. **v1.7 specs** (11 tests): `password-reset.spec.js` (forgot → link from the local outbox → new password → sign in; the link works once), `account.spec.js` (change password, sign out everywhere across two browsers, download my data, delete account), `stats.spec.js`, `library-tools.spec.js` (search and every sort), `movie-extras.spec.js` (where to watch, opening a similar movie).
8. **`e2e/persistence.spec.js`:** Update status, rating and a multi-line review with special characters → reload → reopen the modal → the exact values come back from PostgreSQL. Also: clearing rating and review persists as `null`.

Run with `cd tests && npx playwright test` (starts the API, the dev client and the built client on 4173 if needed).

### 7.3 Security regression checks — `tests/security/`
`node tests/security/security-checks.mjs` starts its own API on port 5003 with the rate limits switched on for localhost and runs 115 checks: security headers, generic duplicate-email message, equal login timing, register and TMDB rate limits, password rules, access/refresh tokens (cookie flags, rotation, reuse, logout, CSRF header), the production proxy secret, titles from TMDB, the 5,000-movie cap, the public posters address (open, only film fields, 429 after 30 a minute, closed without the proxy secret), the admin API (hidden from non-admins, no password hashes, actions work and are logged, flood guard on stored events), forgot/reset password (same answer for every email, one email a minute, hashed single-use 30-minute links, sessions ended, rate limit), my account (current password needed, 403 without the header, 429 after 5 wrong, export has no hash or other users' data, delete cascades and kills the old token), and the `[security]` log lines (including that reset links are never logged) (masked emails, no passwords). It deletes its own users. Local only; never against the live site. Threats and open risks are tracked in `docs/THREAT_MODEL.md`.

All Playwright tests run in desktop Chromium. Phone and touch layouts (§2.4) are checked by hand: Chrome device emulation (375 × 812), then a real phone on the same Wi-Fi as the dev machine before pushing.

---

## 8. Build & Test Milestones

| # | Milestone | Status |
|---|---|---|
| 1 | **Database & Auth Backend:** `users` table, `/api/auth/register`, `/login`, `/me`, `LandingPage.jsx` connected; verified with Postman + `auth.spec.js`. | ✅ Done |
| 2 | **TMDB Search Integration:** `/api/tmdb/search` and `/movie/:tmdbId` proxy; search panel with the pill navbar; edge cases (empty search, special characters). | ✅ Done |
| 3 | **Movie Library CRUD & Stacked Home Rows:** `user_movies` table, `/api/movies` endpoints, `HomePage.jsx` with **Recently Watched**, **My List** and Watching/Dropped filters. | ✅ Done |
| 4 | **Ratings, Reviews & Full E2E Suite:** `MovieModal.jsx` (status transitions, `1–10` ratings, reviews); full Postman collection (49/49, 87/87) and Playwright suite (21/21, now 22/22); bugs logged with reproduction steps and root causes in `docs/BUG_LOG.md`. | ✅ Done |
| 5 | **Launch & Sharing:** deployed (Neon + Render + Vercel); sign-in rate limit; TMDB attribution; phone and touch-screen layouts; secrets rotated after exposure. Live at https://cinilist.vercel.app. | ✅ Done (27 Nov 2026) |
| 6 | **Security hardening:** threat model (STRIDE), 2FA on accounts, Dependabot and secret scanning, SEC-001 to SEC-005 fixed (enumeration, rate limits, security headers, dependency update, security logging) with 19 regression checks. | ✅ Done (30 Nov 2026) |
