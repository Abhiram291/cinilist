import { test, expect } from '@playwright/test'
import { DUNE, createUser, openHomeAs, addMovieViaApi, card } from './helpers.js'

test('movie window shows where to watch and opens a similar movie', async ({ page, request }) => {
  const account = await createUser(request)
  await addMovieViaApi(request, account.token, { ...DUNE, status: 'completed' })
  await openHomeAs(page, account)

  await card(page, 'recently-watched', DUNE.title).getByRole('button', { name: `Open ${DUNE.title}`, exact: true }).click()
  const modal = page.getByRole('dialog', { name: DUNE.title })
  const watch = modal.getByTestId('where-to-watch')
  await expect(watch.getByRole('heading', { name: /Where to watch in / })).toBeVisible()
  await expect(watch).toContainText('Streaming data by JustWatch')

  const similar = modal.getByTestId('similar-movies').getByRole('button')
  await expect(similar.first()).toBeVisible()
  const next = (await similar.first().locator('.similar__title').textContent()).trim()
  await similar.first().click()
  await expect(page.getByRole('dialog', { name: next })).toBeVisible()
  await expect(page.getByRole('button', { name: /Add to library|Save changes/ })).toBeVisible()
})
