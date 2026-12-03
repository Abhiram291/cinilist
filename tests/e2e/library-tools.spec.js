import { test, expect } from '@playwright/test'
import { DUNE, createUser, openHomeAs, addMovieViaApi, row } from './helpers.js'

const titles = (page, rowId) => row(page, rowId).locator('.mcard__title').allTextContents()

test('search and sort inside your own library', async ({ page, request }) => {
  const account = await createUser(request)
  await addMovieViaApi(request, account.token, { ...DUNE, status: 'completed', rating: 7 })
  await addMovieViaApi(request, account.token, { tmdbId: 693134, title: 'Dune: Part Two', releaseYear: 2024, status: 'completed', rating: 10 })
  await addMovieViaApi(request, account.token, { tmdbId: 872585, title: 'Oppenheimer', releaseYear: 2023, status: 'completed', rating: 8 })
  await addMovieViaApi(request, account.token, { tmdbId: 27205, title: 'Inception', releaseYear: 2010, status: 'planning' })
  await openHomeAs(page, account)

  const sort = page.getByTestId('library-sort')
  await sort.selectOption('rating')
  expect(await titles(page, 'recently-watched')).toEqual(['Dune: Part Two', 'Oppenheimer', 'Dune'])
  await sort.selectOption('title')
  expect(await titles(page, 'recently-watched')).toEqual(['Dune', 'Dune: Part Two', 'Oppenheimer'])
  await sort.selectOption('year')
  expect(await titles(page, 'recently-watched')).toEqual(['Dune: Part Two', 'Oppenheimer', 'Dune'])

  const search = page.getByTestId('library-search')
  await search.fill('DUNE')
  expect(await titles(page, 'recently-watched')).toEqual(['Dune: Part Two', 'Dune'])
  await expect(page.getByText('2 of 4 match')).toBeVisible()
  await expect(row(page, 'my-list')).toContainText('No movies in My list match “DUNE”.')

  await row(page, 'my-list').getByRole('button', { name: 'Clear search' }).click()
  await expect(search).toHaveValue('')
  expect(await titles(page, 'my-list')).toEqual(['Inception'])
})
