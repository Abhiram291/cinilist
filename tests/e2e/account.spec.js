import { test, expect } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { API, DUNE, createUser, openHomeAs, addMovieViaApi, freshPassword } from './helpers.js'

const login = (request, email, password) => request.post(`${API}/auth/login`, { data: { email, password } })

test('account page shows your details and is reached from the header', async ({ page, request }) => {
  const account = await createUser(request)
  await openHomeAs(page, account)
  await page.getByRole('link', { name: 'Account' }).click()
  await expect(page).toHaveURL(/\/account$/)
  await expect(page.getByRole('heading', { name: 'My account', exact: true })).toBeVisible()
  await expect(page.getByText(account.user.email)).toBeVisible()
})

test('change password: wrong current password is refused, right one works', async ({ page, request }) => {
  const account = await createUser(request)
  await openHomeAs(page, account)
  await page.goto('/account')

  const next = freshPassword()
  await page.getByLabel('Current password').fill('not-my-password-123')
  await page.getByLabel('New password', { exact: true }).fill(next)
  await page.getByLabel('Confirm new password').fill(next)
  await page.getByRole('button', { name: 'Change password' }).click()
  await expect(page.getByText('That’s not your current password')).toBeVisible()
  // Still signed in: a wrong password must not log you out.
  await expect(page).toHaveURL(/\/account$/)

  await page.getByLabel('Current password').fill(account.user.password)
  await page.getByRole('button', { name: 'Change password' }).click()
  await expect(page.getByRole('status')).toContainText('Password changed')

  expect((await login(request, account.user.email, account.user.password)).status()).toBe(401)
  expect((await login(request, account.user.email, next)).status()).toBe(200)

  // This device keeps working after the change.
  await page.goto('/home')
  await expect(page.getByTestId('current-username')).toHaveText(account.user.username)
})

test('sign out everywhere ends sessions on other devices too', async ({ browser, request }) => {
  const account = await createUser(request)
  const phone = await browser.newContext()
  const laptop = await browser.newContext()
  const p1 = await phone.newPage()
  const p2 = await laptop.newPage()
  await openHomeAs(p1, account)
  await openHomeAs(p2, account)

  await p1.goto('/account')
  await p1.getByRole('button', { name: 'Sign out everywhere' }).click()
  await p1.getByRole('button', { name: 'Yes, sign out everywhere' }).click()
  await expect(p1).toHaveURL(/\/$/)

  // The other device's saved session no longer works.
  await p2.reload()
  await expect(p2).toHaveURL(/\/$/)
  await phone.close()
  await laptop.close()
})

test('download my data gives a JSON file with the library and no password', async ({ page, request }) => {
  const account = await createUser(request)
  await addMovieViaApi(request, account.token, { ...DUNE, status: 'completed', rating: 9, review: 'Big sand.' })
  await openHomeAs(page, account)
  await page.goto('/account')

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Download my data' }).click(),
  ])
  expect(download.suggestedFilename()).toBe(`cinilist-${account.user.username}.json`)
  const text = await readFile(await download.path(), 'utf8')
  const data = JSON.parse(text)
  expect(data.account).toMatchObject({ username: account.user.username, email: account.user.email })
  expect(data.movies).toHaveLength(1)
  expect(data.movies[0]).toMatchObject({ tmdbId: DUNE.tmdbId, rating: 9, review: 'Big sand.' })
  expect(text).not.toMatch(/password|\$2[aby]\$/i)
})

test('delete my account needs the password, then removes everything', async ({ page, request }) => {
  const account = await createUser(request)
  await addMovieViaApi(request, account.token, { ...DUNE, status: 'planning' })
  await openHomeAs(page, account)
  await page.goto('/account')

  await page.getByRole('button', { name: 'Delete my account…' }).click()
  await page.getByLabel('Password', { exact: true }).fill('wrong-password-123')
  await page.getByRole('button', { name: 'Delete my account forever' }).click()
  await expect(page.getByText('That’s not your current password')).toBeVisible()

  await page.getByLabel('Password', { exact: true }).fill(account.user.password)
  await page.getByRole('button', { name: 'Delete my account forever' }).click()
  await expect(page).toHaveURL(/\/$/)

  expect((await login(request, account.user.email, account.user.password)).status()).toBe(401)
  // The library is gone, and the old (15-minute) access token can't add to it.
  const auth = { Authorization: `Bearer ${account.token}` }
  expect((await (await request.get(`${API}/movies`, { headers: auth })).json()).movies).toEqual([])
  const add = await request.post(`${API}/movies`, { headers: auth, data: { ...DUNE, status: 'planning' } })
  expect(add.status()).toBe(401)
})
