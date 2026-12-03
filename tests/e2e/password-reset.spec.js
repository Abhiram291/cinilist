import { test, expect } from '@playwright/test'
import { API, createUser, resetLinkFor, freshPassword } from './helpers.js'

// Forgot password → email → link → new password → sign in with it.

test('forgot password: reset by email link, then sign in with the new password', async ({ page, request }) => {
  const account = await createUser(request)
  const started = Date.now()

  await page.goto('/')
  await page.getByRole('button', { name: 'Forgot password?' }).click()
  await page.getByLabel('Email').fill(account.user.email)
  await page.getByRole('button', { name: /Send reset link/ }).click()
  await expect(page.getByText(/If an account uses that email/i)).toBeVisible()

  const link = await resetLinkFor(account.user.email, { after: started })
  await page.goto(link)
  // The token is removed from the address bar once read.
  await expect(page).toHaveURL(/\/reset-password$/)

  const next = freshPassword()
  await page.getByLabel('New password', { exact: true }).fill(next)
  await page.getByLabel('Confirm new password').fill(next)
  await page.getByRole('button', { name: 'Set new password' }).click()
  await expect(page.getByRole('status')).toContainText(/password has been changed/i)

  // Same link a second time (fresh page load, as from the email): refused (single use).
  await page.goto('about:blank')
  await page.goto(link)
  await page.getByLabel('New password', { exact: true }).fill(freshPassword())
  await page.getByLabel('Confirm new password').fill('x')
  await page.getByRole('button', { name: 'Set new password' }).click()
  await expect(page.getByText('Passwords do not match')).toBeVisible()
  const again = freshPassword()
  await page.getByLabel('New password', { exact: true }).fill(again)
  await page.getByLabel('Confirm new password').fill(again)
  await page.getByRole('button', { name: 'Set new password' }).click()
  await expect(page.getByRole('alert')).toContainText(/invalid or has expired/i)

  // Old password no longer works; the new one does.
  expect((await request.post(`${API}/auth/login`, { data: { email: account.user.email, password: account.user.password } })).status()).toBe(401)
  await page.goto('/')
  await page.getByLabel('Email').fill(account.user.email)
  await page.getByLabel('Password', { exact: true }).fill(next)
  await page.getByRole('button', { name: /Sign In →/ }).click()
  await expect(page).toHaveURL(/\/home$/)
})

test('reset page without a token explains what to do', async ({ page }) => {
  await page.goto('/reset-password')
  await expect(page.getByRole('alert')).toContainText('needs the link from your email')
})
