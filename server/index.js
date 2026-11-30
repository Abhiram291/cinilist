import express from 'express'
import cors from 'cors'
import helmet from 'helmet'
import authRoutes from './routes/auth.js'
import movieRoutes from './routes/movies.js'
import tmdbRoutes from './routes/tmdb.js'
import { pool } from './db/index.js'
import { securityLog } from './lib/security.js'

if (!process.env.JWT_SECRET) {
  console.error('JWT_SECRET is not set. Copy .env.example to .env and fill it in.')
  process.exit(1)
}

const app = express()

// Render sits one proxy in front of the API, so read the visitor's real IP
// from X-Forwarded-For (used by the login rate limiter).
app.set('trust proxy', 1)

// Security headers on every response (nosniff, no framing, strict CSP for the
// JSON API, HSTS…) and no "X-Powered-By: Express" fingerprint.
app.use(helmet())

app.use(cors({ origin: process.env.CLIENT_ORIGIN || 'http://localhost:5173' }))
app.use(express.json({ limit: '100kb' }))

app.get('/api/health', async (req, res) => {
  try {
    await pool.query('SELECT 1')
    res.json({ status: 'ok', db: 'ok' })
  } catch {
    res.status(503).json({ status: 'degraded', db: 'unreachable' })
  }
})

app.use('/api/auth', authRoutes)
app.use('/api/movies', movieRoutes)
app.use('/api/tmdb', tmdbRoutes)

app.use('/api', (req, res) => {
  res.status(404).json({ error: `No route for ${req.method} ${req.originalUrl}` })
})

// Malformed JSON bodies → 400; anything else → 500 without leaking internals.
app.use((err, req, res, next) => {
  if (err.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Request body is not valid JSON' })
  }
  if (err.expose && err.status) {
    return res.status(err.status).json({ error: err.message })
  }
  console.error(err)
  securityLog('server_error', req, { error: err.message })
  res.status(500).json({ error: 'Something went wrong' })
})

const port = Number(process.env.PORT) || 5001
app.listen(port, () => console.log(`Cinilist API listening on http://localhost:${port}`))
