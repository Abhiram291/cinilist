import { test, expect } from '@playwright/test'
import { DUNE, createUser, openHomeAs, addMovieViaApi } from './helpers.js'

test('stats page counts completed movies, hours and average rating', async ({ page, request }) => {
  const account = await createUser(request)
  // Dune (155 min) and Oppenheimer (180 min) completed; Inception planned.
  await addMovieViaApi(request, account.token, { ...DUNE, status: 'completed', rating: 8 })
  await addMovieViaApi(request, account.token, { tmdbId: 872585, title: 'Oppenheimer', status: 'completed', rating: 6 })
  await addMovieViaApi(request, account.token, { tmdbId: 27205, title: 'Inception', status: 'planning' })
  await openHomeAs(page, account)

  await page.getByRole('link', { name: 'Stats' }).click()
  await expect(page).toHaveURL(/\/stats$/)
  const tiles = page.getByTestId('stats-tiles')
  await expect(tiles).toContainText('Movies watched2')
  await expect(tiles).toContainText('Hours watched5.6')
  await expect(tiles).toContainText('Average rating7/10')
  await expect(tiles).toContainText('In your library3')
  await expect(page.getByRole('list', { name: 'Completed movies by genre' })).toContainText('Science Fiction')
})

test('stats page with an empty library says so', async ({ page, request }) => {
  const account = await createUser(request)
  await openHomeAs(page, account)
  await page.goto('/stats')
  await expect(page.getByText('No movies yet')).toBeVisible()
})
