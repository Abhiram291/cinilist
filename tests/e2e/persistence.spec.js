import { test, expect } from '@playwright/test'
import { createUser, openHomeAs, addMovieViaApi, getLibrary, card, DUNE } from './helpers.js'

// PRD §7.2 #4: update rating and review → reload the browser → reopen the
// modal → the exact rating, status and review text came back from PostgreSQL.

// Multi-line text with quotes, symbols and HTML-ish characters, to make sure
// nothing gets trimmed, escaped or mangled on the way to the DB and back.
const REVIEW = 'Great pacing.\nSecond line — “quotes”, emoji 🎬 & <b>not bold</b>'

const openDune = async (page, rowId) => {
  await card(page, rowId, DUNE.title).getByRole('button', { name: `Open ${DUNE.title}`, exact: true }).click()
  const modal = page.getByRole('dialog', { name: DUNE.title })
  await expect(modal).toBeVisible()
  return modal
}

test('rating, status and review survive a page reload', async ({ page, request }) => {
  const account = await createUser(request)
  await addMovieViaApi(request, account.token, { ...DUNE, status: 'planning' })
  await openHomeAs(page, account)

  let modal = await openDune(page, 'my-list')
  await modal.getByRole('radio', { name: 'Completed' }).click()
  await modal.getByRole('radio', { name: '8', exact: true }).click()
  await modal.getByLabel('Review & notes').fill(REVIEW)
  await modal.getByRole('button', { name: 'Save changes' }).click()
  await expect(modal).toBeHidden()

  await page.reload()

  modal = await openDune(page, 'recently-watched')
  await expect(modal.getByRole('radio', { name: 'Completed' })).toHaveAttribute('aria-checked', 'true')
  await expect(modal.getByRole('radio', { name: '8', exact: true })).toHaveAttribute('aria-checked', 'true')
  await expect(modal.getByLabel('Review & notes')).toHaveValue(REVIEW)
  await expect(modal.getByText(`${REVIEW.length} / 2000`)).toBeVisible()

  // Straight from the API too, so we know it's the DB and not browser state.
  const dune = (await getLibrary(request, account.token)).find((m) => m.tmdbId === DUNE.tmdbId)
  expect(dune).toMatchObject({ status: 'completed', rating: 8, review: REVIEW })
})

test('clearing the rating and review also persists', async ({ page, request }) => {
  const account = await createUser(request)
  await addMovieViaApi(request, account.token, { ...DUNE, status: 'completed', rating: 6, review: 'Too long' })
  await openHomeAs(page, account)

  let modal = await openDune(page, 'recently-watched')
  await modal.getByRole('button', { name: 'Clear' }).click()
  await modal.getByLabel('Review & notes').fill('')
  await modal.getByRole('button', { name: 'Save changes' }).click()
  await expect(modal).toBeHidden()
  await expect(card(page, 'recently-watched', DUNE.title)).not.toContainText('/10')

  await page.reload()

  modal = await openDune(page, 'recently-watched')
  for (const n of ['1', '6', '10']) {
    await expect(modal.getByRole('radio', { name: n, exact: true })).toHaveAttribute('aria-checked', 'false')
  }
  await expect(modal.getByLabel('Review & notes')).toHaveValue('')

  const dune = (await getLibrary(request, account.token)).find((m) => m.tmdbId === DUNE.tmdbId)
  expect(dune).toMatchObject({ rating: null, review: null })
})
