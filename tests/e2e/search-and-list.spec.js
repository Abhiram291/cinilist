import { test, expect } from '@playwright/test'
import { createUser, openHomeAs, getLibrary, card, row, DUNE } from './helpers.js'

// PRD §7.2 #2: Search in the pill navbar → type "Dune" → "+ Add to My List"
// → go to My List → the Dune card is in the My List row.

// Real TMDB calls go through our API, so give searches a little extra time.
test.setTimeout(45_000)

const searchInput = (page) => page.getByRole('searchbox', { name: 'Search movies' })
const duneResult = (page) =>
  page
    .locator('li.result')
    .filter({ has: page.getByRole('heading', { name: DUNE.title, exact: true }) })
    .filter({ hasText: DUNE.releaseYear })

test('user searches for Dune, adds it, and sees it in My List', async ({ page, request }) => {
  const account = await createUser(request)
  await openHomeAs(page, account)

  // My List starts empty for a brand-new user.
  await expect(row(page, 'my-list').getByTestId('movie-card')).toHaveCount(0)

  // Open search from the pill navbar and look for Dune.
  await page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: /^Search/ }).first().click()
  await searchInput(page).fill('Dune')

  const result = duneResult(page)
  await expect(result).toBeVisible({ timeout: 20_000 })
  await result.getByRole('button', { name: '+ Add to My List' }).click()

  // The result now shows it's in the library instead of the Add button.
  await expect(result.getByRole('button', { name: 'In My List' })).toBeVisible()
  await expect(result.getByRole('button', { name: '+ Add to My List' })).toHaveCount(0)

  // Go to My List via the navbar and find the Dune card there.
  await page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: /^My List/ }).click()
  await expect(card(page, 'my-list', DUNE.title)).toBeVisible()
  await expect(card(page, 'my-list', DUNE.title)).toContainText(DUNE.releaseYear)
  await expect(card(page, 'recently-watched', DUNE.title)).toHaveCount(0)

  // And the backend stored it as "planning".
  const library = await getLibrary(request, account.token)
  expect(library).toHaveLength(1)
  expect(library[0]).toMatchObject({ tmdbId: DUNE.tmdbId, title: DUNE.title, status: 'planning' })
})

test('adding with a different status from the dropdown skips My List', async ({ page, request }) => {
  const account = await createUser(request)
  await openHomeAs(page, account)

  await page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: /^Search/ }).first().click()
  await searchInput(page).fill('Dune')

  const result = duneResult(page)
  await expect(result).toBeVisible({ timeout: 20_000 })
  await result.getByRole('combobox', { name: `Add ${DUNE.title} with a different status` }).selectOption('completed')

  await expect(result.getByRole('button', { name: 'Completed' })).toBeVisible()
  await page.getByRole('button', { name: 'Close', exact: true }).click()

  await expect(card(page, 'recently-watched', DUNE.title)).toBeVisible()
  await expect(card(page, 'my-list', DUNE.title)).toHaveCount(0)
})

test('a search with no matches shows a friendly message', async ({ page, request }) => {
  const account = await createUser(request)
  await openHomeAs(page, account)

  await page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: /^Search/ }).first().click()
  await searchInput(page).fill('zzqxqzzqxq nonexistent film')

  await expect(page.getByText(/No movies found for/)).toBeVisible({ timeout: 20_000 })
})
