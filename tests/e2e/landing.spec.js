import { test, expect } from '@playwright/test'
import { API } from './helpers'

// Sign-in page: the poster cards and where "Forgot password?" sits.
const titles = (page) => page.getByTestId('poster-stack').locator('.poster__title').allTextContents()

// Films as GET /api/public/posters sends them.
const film = (title, n) => ({ title, year: '2020', genres: ['Drama'], posterPath: `/poster${n}.jpg` })
const answerPosters = (page, films) =>
  page.route('**/api/public/posters', (route) => route.fulfill({ json: { films } }))
const serverAsleep = (page) => page.route('**/api/public/posters', (route) => route.fulfill({ status: 503, json: {} }))
// Posters from image.tmdb.org: answer with a 1x1 image so tests don't download real ones.
const PIXEL = Buffer.from('R0lGODlhAQABAAAAACw=', 'base64')
test.beforeEach(async ({ page }) => {
  await page.route('https://image.tmdb.org/**', (route) => route.fulfill({ contentType: 'image/gif', body: PIXEL }))
})

test('the API sends 15 random films from TMDB, without sign-in', async ({ request }) => {
  const res = await request.get(`${API}/public/posters`) // no sign-in
  expect(res.status()).toBe(200)
  const { films } = await res.json()
  expect(films).toHaveLength(15)
  for (const f of films) {
    expect(Object.keys(f).sort()).toEqual(['genres', 'posterPath', 'title', 'year'])
    expect(f.posterPath).toMatch(/^\/[A-Za-z0-9_-]+\.(jpg|jpeg|png|webp)$/)
  }
  expect(new Set(films.map((f) => f.posterPath)).size).toBe(films.length) // each film once
})

test('the cards show the films the API sends, with their posters', async ({ page }) => {
  await answerPosters(page, [film('Arrival', 1), film('Heat', 2), film('Up', 3), film('Alien', 4)])
  await page.goto('/')
  await expect.poll(async () => (await titles(page)).sort()).not.toContain('OPPENHEIMER')
  const shown = await titles(page)
  expect(shown).toHaveLength(3)
  for (const t of shown) expect(['ARRIVAL', 'HEAT', 'UP', 'ALIEN']).toContain(t)
  const bg = await page.locator('.poster--1').evaluate((el) => getComputedStyle(el).backgroundImage)
  expect(bg).toContain('image.tmdb.org/t/p/w342/poster')
})

test('fewer than 3 films (or no answer): the built-in cards stay', async ({ page }) => {
  await answerPosters(page, [film('Arrival', 1), film('Heat', 2)])
  const answered = page.waitForResponse('**/api/public/posters')
  await page.goto('/')
  await answered
  await page.waitForTimeout(300) // give the page a moment to (not) swap the cards
  expect(await titles(page)).toEqual(['OPPENHEIMER', 'DUNE: PART TWO', 'POOR THINGS'])
})

test('poster cards move to new films every 6 seconds, and pause under the mouse', async ({ page }) => {
  await serverAsleep(page) // built-in cards, so the order is known
  await page.clock.install()
  await page.goto('/')
  const first = await titles(page)
  expect(first).toEqual(['OPPENHEIMER', 'DUNE: PART TWO', 'POOR THINGS'])

  await page.clock.runFor(6000)
  await expect.poll(() => titles(page)).toEqual(['DUNE: PART TWO', 'POOR THINGS', 'PARASITE'])

  // Hovering the cards holds them still.
  await page.getByTestId('poster-stack').hover()
  await page.clock.runFor(12000)
  expect(await titles(page)).toEqual(['DUNE: PART TWO', 'POOR THINGS', 'PARASITE'])

  await page.mouse.move(0, 0)
  await page.clock.runFor(6000)
  await expect.poll(() => titles(page)).toEqual(['POOR THINGS', 'PARASITE', 'INTERSTELLAR'])
})

test('reduced motion: the poster cards stay still', async ({ page }) => {
  await serverAsleep(page)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.clock.install()
  await page.goto('/')
  await page.clock.runFor(30000)
  expect(await titles(page)).toEqual(['OPPENHEIMER', 'DUNE: PART TWO', 'POOR THINGS'])
})

test('"Forgot password?" sits under Register, not between email and password', async ({ page }) => {
  await page.goto('/')
  const forgot = page.getByRole('button', { name: 'Forgot password?' })
  const register = page.locator('.auth-switch').getByRole('button', { name: 'Register' })
  const password = page.getByLabel('Password')

  const [f, r, p] = await Promise.all([forgot.boundingBox(), register.boundingBox(), password.boundingBox()])
  expect(f.y).toBeGreaterThan(r.y + r.height - 1)
  expect(f.y).toBeGreaterThan(p.y + p.height)

  // Only on the Sign In tab.
  await register.click()
  await expect(forgot).toHaveCount(0)
})
