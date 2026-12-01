# Cinilist

Personal movie tracker: React + Vite client, Express + PostgreSQL API, TMDB for movie data. Tested with Playwright, Postman and a security-checks script.

**Live:** https://cinilist.vercel.app (website on Vercel → API on Render → Postgres on Neon)

| Folder    | What                                   | URL                        |
|-----------|----------------------------------------|----------------------------|
| `client/` | React + Vite                           | http://localhost:5173      |
| `server/` | Express API                            | http://localhost:5001/api  |
| `tests/`  | Playwright specs, Postman collection, security checks | —           |
| `docs/`   | PRD, bug log, threat model             | —                          |

> The API runs on **5001**, not 5000: macOS AirPlay Receiver already listens on 5000.

The website always calls the API at `/api` on its own address. Locally, Vite passes `/api` on to `localhost:5001`; in production, Vercel passes it on to Render and adds a secret header (see `client/vercel.json`).

## First-time setup

```bash
# PostgreSQL 17 (Homebrew, runs as a background service)
brew install postgresql@17
brew services start postgresql@17
echo 'export PATH="/opt/homebrew/opt/postgresql@17/bin:$PATH"' >> ~/.zshrc   # puts psql on PATH

createdb cinilist
cd server && cp .env.example .env    # then set JWT_SECRET and TMDB_API_KEY
npm install && npm run db:init

cd ../client && npm install          # no .env needed
cd ../tests && npm install && npx playwright install chromium
```

## Running

```bash
cd server && npm run dev     # API with auto-restart on file changes
cd client && npm run dev     # React app
cd tests && npm test         # Playwright (starts both servers if they aren't running)
```

Other test commands: `npm run test:headed` (watch the browser), `npm run test:ui` (Playwright UI mode), `npm run report` (last HTML report).
Security checks (local only): `node tests/security/security-checks.mjs`.

## API

All bodies and responses are JSON with camelCase fields. "Access token" means the header `Authorization: Bearer <token>`.

| Method | Path | Needs | Body | Success |
|--------|------|-------|------|---------|
| GET    | `/api/health` | — | — | 200 `{ status, db }` (503 if the DB is down) |
| POST   | `/api/auth/register` | — | `{ username, email, password }` | 201 `{ token, user }` + refresh cookie |
| POST   | `/api/auth/login` | — | `{ email, password }` | 200 `{ token, user }` + refresh cookie |
| GET    | `/api/auth/me` | access token | — | 200 `{ user }` |
| POST   | `/api/auth/refresh` | refresh cookie + `X-Requested-With: cinilist` | — | 200 `{ token, user }` + new refresh cookie |
| POST   | `/api/auth/logout` | refresh cookie + `X-Requested-With: cinilist` | — | 204 |
| POST   | `/api/auth/logout-all` | access token + `X-Requested-With: cinilist` | — | 204 |
| GET    | `/api/tmdb/search?q=&page=` | access token | — | 200 `{ results, page, totalPages }` |
| GET    | `/api/tmdb/movie/:tmdbId` | access token | — | 200 `{ movie }` |
| GET    | `/api/movies[?status=]` | access token | — | 200 `{ movies }` |
| POST   | `/api/movies` | access token | `{ tmdbId, status?, rating?, review? }` | 201 `{ movie }` |
| PATCH  | `/api/movies/:id` | access token | `{ status?, rating?, review? }` | 200 `{ movie }` |
| DELETE | `/api/movies/:id` | access token | — | 204 |

Rules:
- Username 3–30 characters `[a-zA-Z0-9_]`, unique regardless of case. Email is trimmed and lowercased.
- Password 10–72 characters and not in the Have I Been Pwned breach list; bcrypt-hashed (cost 12).
- Access token: JWT, 15 minutes, kept in the page's memory only. Refresh token: 30 days, HttpOnly + SameSite=Strict cookie on `/api/auth`, stored hashed and rotated on every use.
- Status is `planning`, `watching`, `completed` or `dropped`; rating is a whole number 1–10 or `null`; review is up to 2,000 characters.
- Title, poster and year come from TMDB, not from the request. A user can have up to 5,000 movies.
- Another user's movie answers 404. Rate limits: 10 wrong passwords per email + IP per 15 minutes; 10 sign-ups per IP per hour; 100 TMDB calls per IP per minute.

Full details: `docs/PRD.md` (requirements), `docs/BUG_LOG.md` (bugs and security findings), `docs/THREAT_MODEL.md` (threats and open risks).

Peek at the data: `psql cinilist -c "select username, email, created_at from users;"`
