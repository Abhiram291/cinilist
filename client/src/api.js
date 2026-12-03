// Thin fetch wrapper for the Cinilist API.
//
// The API is always called on the same site as the page ("/api"): in
// production Vercel passes /api/* on to Render, and in development Vite does
// the same (vite.config.js). Same site = the refresh cookie works everywhere,
// including Safari.
//
// Tokens (SEC-006):
// - the 15-minute access token lives only in this module's memory, never in
//   localStorage, so it's gone when the tab closes and harder for a script to find;
// - the 30-day refresh token is an HttpOnly cookie the browser sends to
//   /api/auth/* by itself. JavaScript never sees it.
const API_URL = '/api'

// Render's free plan puts the API to sleep after 15 minutes without visitors.
// While it sleeps, requests through Vercel get 502/503/504 straight away
// instead of waiting. So on those answers: knock on Render directly (its
// health check is the one path open without the proxy secret, and knocking
// wakes it), then retry for up to 90 seconds while the page says it's waking.
const WAKE_URL = 'https://cinilist-api.onrender.com/api/health'
const WAKE_STATUSES = new Set([502, 503, 504])
const WAKE_TIMEOUT_MS = 90_000

let onWaking = () => {}
export const setOnWaking = (fn) => {
  onWaking = fn
}

function knock() {
  if (!import.meta.env.PROD) return // locally there's nothing to wake
  // no-cors: we only need the request to arrive, not to read the answer
  fetch(WAKE_URL, { mode: 'no-cors', cache: 'no-store' }).catch(() => {})
}

let accessToken = null
export const setAccessToken = (t) => {
  accessToken = t
}

// Called when the session can't be renewed (signed out, expired, revoked),
// so the app can return to the sign-in page. Set by AuthContext.
let onSessionEnded = () => {}
export const setOnSessionEnded = (fn) => {
  onSessionEnded = fn
}

export class ApiError extends Error {
  constructor(message, status, fields = {}, data = {}) {
    super(message)
    this.status = status
    this.fields = fields
    this.data = data
  }
}

async function send(path, { method = 'GET', body, signal } = {}) {
  // X-Requested-With: the API requires it on cookie endpoints (CSRF guard).
  const headers = { 'X-Requested-With': 'cinilist' }
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  if (accessToken) headers.Authorization = `Bearer ${accessToken}`

  let res
  try {
    res = await fetch(`${API_URL}${path}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal,
      credentials: 'same-origin',
    })
  } catch (err) {
    if (err.name === 'AbortError') throw err // caller cancelled; not a network failure
    throw new ApiError('Can’t reach the server. Is the API running?', 0)
  }

  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    throw new ApiError(data.error || `Request failed (${res.status})`, res.status, data.fields, data)
  }
  return data
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms))

// send(), retried while the API is waking up (see WAKE_URL above).
async function request(path, options = {}) {
  const deadline = Date.now() + WAKE_TIMEOUT_MS
  let attempt = 0
  try {
    for (;;) {
      try {
        return await send(path, options)
      } catch (err) {
        const asleep = WAKE_STATUSES.has(err.status) || err.status === 0
        if (!asleep || Date.now() > deadline || options.signal?.aborted) {
          if (asleep) throw new ApiError('The server is taking too long to wake up. Please try again in a minute.', err.status)
          throw err
        }
        if (attempt === 0) {
          onWaking(true)
          knock()
        }
        attempt++
        await wait(Math.min(1000 * (attempt + 1), 5000))
      }
    }
  } finally {
    if (attempt > 0) onWaking(false)
  }
}

// Swaps the refresh cookie for a new access token. Only one refresh runs at a
// time; parallel callers share it. If another tab refreshed a moment earlier
// the API answers "retry" (the browser now has the newer cookie), so try once more.
let refreshing = null
export function refreshSession() {
  refreshing ??= (async () => {
    try {
      let data
      try {
        data = await request('/auth/refresh', { method: 'POST' })
      } catch (err) {
        if (!err.data?.retry) throw err
        await wait(300)
        data = await request('/auth/refresh', { method: 'POST' })
      }
      accessToken = data.token
      return data
    } finally {
      refreshing = null
    }
  })()
  return refreshing
}

// Sign-in endpoints answer 401 for a wrong password or a dead session: never
// try to renew the session for those.
const NO_RENEW = new Set(['/auth/login', '/auth/register', '/auth/refresh', '/auth/logout', '/auth/forgot-password', '/auth/reset-password'])

export async function api(path, options = {}) {
  try {
    return await request(path, options)
  } catch (err) {
    // Access token expired (they last 15 minutes): renew it once and retry.
    if (err.status !== 401 || !accessToken || NO_RENEW.has(path)) throw err
    try {
      await refreshSession()
    } catch {
      accessToken = null
      onSessionEnded()
      throw err
    }
    return request(path, options)
  }
}
