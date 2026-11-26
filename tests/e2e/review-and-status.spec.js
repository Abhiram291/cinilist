import { test, expect } from '@playwright/test'
import { createUser, openHomeAs, addMovieViaApi, getLibrary, card, row, DUNE } from './helpers.js'

// PRD §7.2 #3: open Dune from My List → status Completed, rating 9, review
// → save → Dune leaves My List and is FIRST in Recently Watched with a 9/10 badge.

test('completing Dune with a rating and review moves it to the front of Recently Watched', async ({ page, request }) => {
  const account = await createUser(request)

  // Setup: one movie already watched earlier, and Dune planned.
  await addMovieViaApi(request, account.token, { tmdbId: 27205, title: 'Inception', releaseYear: '2010', status: 'completed', rating: 8 })
  await addMovieViaApi(request, account.token, { ...DUNE, status: 'planning' })

  await openHomeAs(page, account)
  await expect(card(page, 'my-list', DUNE.title)).toBeVisible()
  await expect(row(page, 'recently-watched').getByTestId('movie-card')).toHaveCount(1)

  // Open Dune from My List and edit it in the modal.
  await card(page, 'my-list', DUNE.title).getByRole('button', { name: `Open ${DUNE.title}`, exact: true }).click()
  const modal = page.getByRole('dialog', { name: DUNE.title })
  await expect(modal).toBeVisible()

  await modal.getByRole('radio', { name: 'Completed' }).click()
  await modal.getByRole('radio', { name: '9', exact: true }).click()
  await modal.getByLabel('Review & notes').fill('Great pacing')
  await modal.getByRole('button', { name: 'Save changes' }).click()
  await expect(modal).toBeHidden()

  // Dune left My List…
  await expect(card(page, 'my-list', DUNE.title)).toHaveCount(0)

  // …and is the FIRST card in Recently Watched, with the 9/10 badge.
  const watched = row(page, 'recently-watched').getByTestId('movie-card')
  await expect(watched).toHaveCount(2)
  await expect(watched.first().getByRole('button', { name: `Open ${DUNE.title}`, exact: true })).toBeVisible()
  await expect(watched.first()).toContainText('9/10')
  await expect(row(page, 'recently-watched').locator('.mrow__count')).toHaveText('2')

  // Backend agrees, and completed_at was stamped.
  const dune = (await getLibrary(request, account.token)).find((m) => m.tmdbId === DUNE.tmdbId)
  expect(dune).toMatchObject({ status: 'completed', rating: 9, review: 'Great pacing' })
  expect(dune.completedAt).toBeTruthy()
})

test('"Mark watched" quick action moves a card from My List to Recently Watched', async ({ page, request }) => {
  const account = await createUser(request)
  await addMovieViaApi(request, account.token, { ...DUNE, status: 'planning' })
  await openHomeAs(page, account)

  await card(page, 'my-list', DUNE.title).getByRole('button', { name: `Mark ${DUNE.title} as completed` }).click()

  await expect(card(page, 'recently-watched', DUNE.title)).toBeVisible()
  await expect(card(page, 'my-list', DUNE.title)).toHaveCount(0)
})

test('removing a movie asks for confirmation, and Keep cancels', async ({ page, request }) => {
  const account = await createUser(request)
  await addMovieViaApi(request, account.token, { ...DUNE, status: 'planning' })
  await openHomeAs(page, account)

  await card(page, 'my-list', DUNE.title).getByRole('button', { name: `Open ${DUNE.title}`, exact: true }).click()
  const modal = page.getByRole('dialog', { name: DUNE.title })

  // First attempt: back out.
  await modal.getByRole('button', { name: 'Remove from library' }).click()
  await expect(modal.getByText(/This can’t be undone/)).toBeVisible()
  await modal.getByRole('button', { name: 'Keep' }).click()
  await expect(modal.getByRole('button', { name: 'Remove from library' })).toBeVisible()

  // Second attempt: confirm.
  await modal.getByRole('button', { name: 'Remove from library' }).click()
  await modal.getByRole('button', { name: 'Yes, remove' }).click()
  await expect(modal).toBeHidden()
  await expect(card(page, 'my-list', DUNE.title)).toHaveCount(0)
  expect(await getLibrary(request, account.token)).toHaveLength(0)
})
