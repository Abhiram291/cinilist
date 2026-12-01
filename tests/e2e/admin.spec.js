import { test, expect } from '@playwright/test'
import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { API, createUser, openHomeAs } from './helpers.js'

// Admin page (/admin). Admins are made straight in the local database, the
// same way the real admin is made in Neon (there's no way to do it through the site).
const SERVER = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../server')
const pg = createRequire(path.join(SERVER, 'package.json'))('pg')
const DATABASE_URL = readFileSync(path.join(SERVER, '.env'), 'utf8').match(/^DATABASE_URL=(.*)$/m)[1]

async function makeAdmin(email) {
  const db = new pg.Client({ connectionString: DATABASE_URL })
  await db.connect()
  await db.query('UPDATE users SET is_admin = true WHERE email = $1', [email])
  await db.end()
}

test('a normal user has no Admin link and /admin sends them home', async ({ page, request }) => {
  const account = await createUser(request)
  await openHomeAs(page, account)
  await expect(page.getByRole('link', { name: 'Admin' })).toHaveCount(0)

  await page.goto('/admin')
  await expect(page).toHaveURL(/\/home$/)

  const res = await request.get(`${API}/admin/overview`, { headers: { Authorization: `Bearer ${account.token}` } })
  expect(res.status()).toBe(404)
})

test('the admin sees all four sections and can find a user', async ({ page, request }) => {
  const admin = await createUser(request)
  const other = await createUser(request)
  await makeAdmin(admin.user.email)
  await openHomeAs(page, admin)

  await page.getByRole('link', { name: 'Admin' }).click()
  await expect(page).toHaveURL(/\/admin$/)
  await expect(page.getByText('Movies saved')).toBeVisible()
  await expect(page.getByText(/of the free 1 GB/)).toBeVisible()

  await page.getByRole('tab', { name: 'Users' }).click()
  await page.getByRole('searchbox', { name: 'Search users' }).fill(other.user.username)
  const rows = page.getByTestId('admin-user-row')
  await expect(rows).toHaveCount(1)
  await expect(rows.first()).toContainText(other.user.email)

  await page.getByRole('tab', { name: 'Security' }).click()
  await expect(page.getByTestId('admin-event').first()).toBeVisible()

  await page.getByRole('tab', { name: 'Health' }).click()
  await expect(page.getByText('Database')).toBeVisible()
  await expect(page.getByText('TMDB')).toBeVisible({ timeout: 15_000 })
})

test('"Sign out everywhere" really signs the user out', async ({ page, request, browser }) => {
  const admin = await createUser(request)
  const other = await createUser(request)
  await makeAdmin(admin.user.email)

  // the other user is signed in in their own browser
  const theirContext = await browser.newContext()
  const theirPage = await theirContext.newPage()
  await openHomeAs(theirPage, other)

  await openHomeAs(page, admin)
  await page.goto('/admin')
  await page.getByRole('tab', { name: 'Users' }).click()
  await page.getByRole('searchbox', { name: 'Search users' }).fill(other.user.username)
  await expect(page.getByTestId('admin-user-row')).toHaveCount(1)
  await page.getByRole('button', { name: 'Sign out everywhere' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Yes, sign out' }).click()
  await expect(page.getByRole('status')).toContainText('signed out on every device')

  // their next page load can't renew the session
  await theirPage.reload()
  await expect(theirPage).toHaveURL(/\/$/)
  await theirContext.close()
})

test('a temporary password replaces the old one', async ({ page, request }) => {
  const admin = await createUser(request)
  const other = await createUser(request)
  await makeAdmin(admin.user.email)
  await openHomeAs(page, admin)
  await page.goto('/admin')
  await page.getByRole('tab', { name: 'Users' }).click()
  await page.getByRole('searchbox', { name: 'Search users' }).fill(other.user.username)
  await expect(page.getByTestId('admin-user-row')).toHaveCount(1)
  await page.getByRole('button', { name: 'Temporary password' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Yes, set password' }).click()
  const temp = (await page.getByTestId('temp-password').textContent()).trim()

  const old = await request.post(`${API}/auth/login`, { data: { email: other.user.email, password: other.user.password } })
  expect(old.status()).toBe(401)
  const fresh = await request.post(`${API}/auth/login`, { data: { email: other.user.email, password: temp } })
  expect(fresh.status()).toBe(200)
})
