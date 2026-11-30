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

async function request(path, { method = 'GET', body, signal } = {}) {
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

export async function api(path, options = {}) {
  try {
    return await request(path, options)
  } catch (err) {
    // Access token expired (they last 15 minutes): renew it once and retry.
    if (err.status !== 401 || !accessToken || path.startsWith('/auth/')) throw err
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
