import { expect } from '@playwright/test'

export const API = 'http://localhost:5001/api'

// Dune (2021) — the movie the PRD's E2E journeys use.
export const DUNE = { tmdbId: 438631, title: 'Dune', releaseYear: '2021' }

// Unique user per test so runs never collide with each other or old data.
export function newUser() {
  const id = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
  return { username: `pw_${id}`, email: `pw_${id}@example.com`, password: 'Cl-test-7Hq2-wZp9' }
}

/** Registers a fresh user via the API and returns { user, token }. */
export async function createUser(request) {
  const user = newUser()
  const res = await request.post(`${API}/auth/register`, { data: user })
  expect(res.status()).toBe(201)
  const { token } = await res.json()
  return { user, token }
}

/**
 * Signs the browser in the way the app does: logging in through the browser
 * context stores the HttpOnly refresh cookie, and on load the app swaps it for
 * an access token. Then opens /home.
 */
export async function openHomeAs(page, { user }) {
  const res = await page.request.post(`${API}/auth/login`, { data: { email: user.email, password: user.password } })
  expect(res.status()).toBe(200)
  await page.goto('/home')
  await expect(page.getByTestId('current-username')).toHaveText(user.username)
}

/** Adds a movie straight through the API (test setup, not the behaviour under test). */
export async function addMovieViaApi(request, token, movie) {
  const res = await request.post(`${API}/movies`, {
    headers: { Authorization: `Bearer ${token}` },
    data: movie,
  })
  expect(res.status()).toBe(201)
  return (await res.json()).movie
}

/** Reads the user's library straight from the API, i.e. what PostgreSQL holds. */
export async function getLibrary(request, token) {
  const res = await request.get(`${API}/movies`, {
    headers: { Authorization: `Bearer ${token}` },
  })
  expect(res.status()).toBe(200)
  return (await res.json()).movies
}

export const row = (page, id) => page.locator(`#${id}`)
export const card = (page, rowId, title) =>
  row(page, rowId).getByTestId('movie-card').filter({ has: page.getByRole('button', { name: `Open ${title}`, exact: true }) })
