# Cinilist

Personal movie tracker: React + Vite client, Express + PostgreSQL API, Playwright E2E tests.

| Folder    | What                     | URL                        |
|-----------|--------------------------|----------------------------|
| `client/` | React + Vite             | http://localhost:5173      |
| `server/` | Express API              | http://localhost:5001/api  |
| `tests/`  | Playwright E2E specs     | —                          |

> The API runs on **5001**, not 5000: macOS AirPlay Receiver already listens on 5000.

## First-time setup

```bash
# PostgreSQL 17 (Homebrew, runs as a background service)
brew install postgresql@17
brew services start postgresql@17
echo 'export PATH="/opt/homebrew/opt/postgresql@17/bin:$PATH"' >> ~/.zshrc   # puts psql on PATH

createdb cinilist
cd server && cp .env.example .env    # then set JWT_SECRET
npm install && npm run db:init

cd ../client && cp .env.example .env && npm install
cd ../tests && npm install && npx playwright install chromium
```

## Running

```bash
cd server && npm run dev     # API with auto-restart on file changes
cd client && npm run dev     # React app
cd tests && npm test         # Playwright (starts both servers if they aren't running)
```

Other test commands: `npm run test:headed` (watch the browser), `npm run test:ui` (Playwright UI mode), `npm run report` (last HTML report).

## API (Milestone 1)

| Method | Path                  | Body                              | Success | Errors |
|--------|-----------------------|-----------------------------------|---------|--------|
| GET    | `/api/health`         | —                                 | 200     | 503 if DB is down |
| POST   | `/api/auth/register`  | `{ username, email, password }`   | 201 `{ token, user }` | 400 validation (`fields`), 409 duplicate |
| POST   | `/api/auth/login`     | `{ email, password }`             | 200 `{ token, user }` | 400 missing fields, 401 bad credentials |
| GET    | `/api/auth/me`        | header `Authorization: Bearer <token>` | 200 `{ user }` | 401 |

Rules: username 3–30 chars `[a-zA-Z0-9_]`; email is trimmed and lowercased; password 8–72 chars, bcrypt-hashed (cost 12). JWT expires in 7 days.

Peek at the data: `psql cinilist -c "select username, email, created_at from users;"`
