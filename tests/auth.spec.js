import { test, expect } from '@playwright/test'

const API = 'http://localhost:5001/api'
const PASSWORD = 'Cl-test-7Hq2-wZp9'

// Unique user per test so runs never collide with each other or old data.
function newUser() {
  const id = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
  return { username: `pw_${id}`, email: `pw_${id}@example.com`, password: PASSWORD }
}

async function createUserViaApi(request, user) {
  const res = await request.post(`${API}/auth/register`, { data: user })
  expect(res.status()).toBe(201)
}

async function fillRegister(page, { username, email, password }, confirm = password) {
  await page.getByRole('tab', { name: 'Register' }).click()
  await page.getByLabel('Username').fill(username)
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password', { exact: true }).fill(password)
  await page.getByLabel('Confirm Password').fill(confirm)
  await page.getByRole('button', { name: /Create Account/ }).click()
}

async function fillSignIn(page, email, password) {
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password', { exact: true }).fill(password)
  await page.getByRole('button', { name: /Sign In →/ }).click()
}

test.beforeEach(async ({ page }) => {
  await page.goto('/')
})

test.describe('Register', () => {
  test('new user can register and lands on home', async ({ page }) => {
    const user = newUser()
    await fillRegister(page, user)

    await expect(page).toHaveURL(/\/home$/)
    await expect(page.getByTestId('current-username')).toHaveText(user.username)
  })

  test('mismatched passwords are caught before hitting the API', async ({ page }) => {
    let apiCalled = false
    page.on('request', (r) => { if (r.url().includes('/auth/register')) apiCalled = true })

    await fillRegister(page, newUser(), 'different123')

    await expect(page.getByText('Passwords do not match')).toBeVisible()
    await expect(page).toHaveURL(/\/$/)
    expect(apiCalled).toBe(false)
  })

  test('invalid fields show inline errors', async ({ page }) => {
    await fillRegister(page, { username: 'a', email: 'not-an-email', password: 'short' })

    await expect(page.getByText(/Username must be 3–30 characters/)).toBeVisible()
    await expect(page.getByText('Enter a valid email address')).toBeVisible()
    await expect(page.getByText('Password must be 10–72 characters')).toBeVisible()
  })

  test('duplicate email is rejected without revealing the email is registered', async ({ page, request }) => {
    const existing = newUser()
    await createUserViaApi(request, existing)

    await fillRegister(page, { ...newUser(), email: existing.email })

    const alert = page.getByRole('alert')
    await expect(alert).toContainText('If you already have an account, sign in instead')
    await expect(alert).not.toContainText('email is already taken')
    await expect(page).toHaveURL(/\/$/)
  })

  test('duplicate username is rejected', async ({ page, request }) => {
    const existing = newUser()
    await createUserViaApi(request, existing)

    await fillRegister(page, { ...newUser(), username: existing.username })

    await expect(page.getByRole('alert')).toHaveText('That username is already taken')
  })

  test('duplicate username in different case is rejected', async ({ page, request }) => {
    const existing = newUser()
    await createUserViaApi(request, existing)

    // "pw_abc" exists, so "PW_ABC" must be refused too.
    await fillRegister(page, { ...newUser(), username: existing.username.toUpperCase() })

    await expect(page.getByRole('alert')).toHaveText('That username is already taken')
    await expect(page).toHaveURL(/\/$/)
  })
})

test.describe('Sign in', () => {
  test('existing user can sign in (email is case-insensitive)', async ({ page, request }) => {
    const user = newUser()
    await createUserViaApi(request, user)

    await fillSignIn(page, user.email.toUpperCase(), user.password)

    await expect(page).toHaveURL(/\/home$/)
    await expect(page.getByTestId('current-username')).toHaveText(user.username)
  })

  test('wrong password shows a generic error', async ({ page, request }) => {
    const user = newUser()
    await createUserViaApi(request, user)

    await fillSignIn(page, user.email, 'wrongpassword')

    await expect(page.getByRole('alert')).toHaveText('Invalid email or password')
    await expect(page).toHaveURL(/\/$/)
  })

  test('unknown email shows the same generic error', async ({ page }) => {
    await fillSignIn(page, newUser().email, PASSWORD)
    await expect(page.getByRole('alert')).toHaveText('Invalid email or password')
  })
})

test.describe('Password rules', () => {
  test('a 9-character password is refused before hitting the API', async ({ page }) => {
    const user = { ...newUser(), password: 'abcdefgh9' }
    await fillRegister(page, user)
    await expect(page.getByText('Password must be 10–72 characters')).toBeVisible()
    await expect(page).toHaveURL(/\/$/)
  })

  test('a password from a known data breach is refused by the server', async ({ page }) => {
    // "password123" is long enough for the form, but it's in the HIBP breach list.
    await fillRegister(page, { ...newUser(), password: 'password123' })
    await expect(page.getByText('This password has appeared in a data breach')).toBeVisible({ timeout: 10_000 })
    await expect(page).toHaveURL(/\/$/)
  })
})

test.describe('Session', () => {
  test('session survives a page reload', async ({ page }) => {
    const user = newUser()
    await fillRegister(page, user)
    await expect(page).toHaveURL(/\/home$/)

    await page.reload()

    await expect(page.getByTestId('current-username')).toHaveText(user.username)
  })

  test('logout clears the session and protects /home', async ({ page }) => {
    await fillRegister(page, newUser())
    await expect(page).toHaveURL(/\/home$/)

    await page.getByRole('button', { name: 'Log out' }).click()
    await expect(page).toHaveURL(/\/$/)
    expect(await page.evaluate(() => localStorage.getItem('cinilist_token'))).toBeNull()

    await page.goto('/home')
    await expect(page).toHaveURL(/\/$/)
  })

  test('/home redirects to landing when not signed in', async ({ page }) => {
    await page.goto('/home')
    await expect(page).toHaveURL(/\/$/)
    await expect(page.getByRole('heading', { name: 'Welcome back.' })).toBeVisible()
  })

  test('a tampered token is rejected and cleared', async ({ page }) => {
    await page.evaluate(() => localStorage.setItem('cinilist_token', 'not.a.real-token'))
    await page.goto('/home')

    await expect(page).toHaveURL(/\/$/)
    expect(await page.evaluate(() => localStorage.getItem('cinilist_token'))).toBeNull()
  })
})

test.describe('Brute-force protection', () => {
  test('after 10 wrong passwords, sign-in is blocked even with the right one', async ({ page, request }) => {
    const user = newUser()
    await createUserViaApi(request, user)

    for (let i = 0; i < 10; i++) {
      const res = await request.post(`${API}/auth/login`, {
        data: { email: user.email, password: 'wrong-password' },
      })
      expect(res.status()).toBe(401)
    }

    await fillSignIn(page, user.email, user.password)
    await expect(page.getByRole('alert')).toContainText('Too many failed sign-in attempts')
    await expect(page).toHaveURL(/\/$/)
  })
})
