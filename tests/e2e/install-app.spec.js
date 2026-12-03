import { test, expect, devices } from '@playwright/test'

// "Get the Cinilist app" (installable web app, v1.8).
// The service worker is only registered in production builds, so the checks
// that need it run against the built site (`vite preview` on 4173, started by
// playwright.config.js). The rest run on the normal dev server.
const BUILT = 'http://localhost:4173'

const IPHONE = devices['iPhone 15']

test.describe('on an iPhone', () => {
  // Chromium pretending to be Safari on iPhone: the app decides from the user agent.
  test.use({ userAgent: IPHONE.userAgent, viewport: IPHONE.viewport, isMobile: true, hasTouch: true })

  test('sign-in page shows the link and it opens the 3-step Home Screen guide', async ({ page }) => {
    await page.goto('/')
    const link = page.getByTestId('install-app')
    await expect(link).toHaveText('Get the Cinilist app')
    await link.click()

    const guide = page.getByRole('dialog', { name: 'Add Cinilist to your Home Screen' })
    await expect(guide).toBeVisible()
    await expect(guide.getByRole('listitem')).toHaveCount(3)
    await expect(guide).toContainText('Safari’s toolbar') // iPhone wording, not the iPad one
    await expect(guide).toContainText('Add to Home Screen')
    await expect(guide.getByRole('button', { name: 'Got it' })).toBeFocused()

    await page.keyboard.press('Escape')
    await expect(guide).toBeHidden()

    await link.click()
    await guide.getByRole('button', { name: 'Got it' }).click()
    await expect(guide).toBeHidden()
  })

  test('installed app: nothing sits under the status bar (clock, battery)', async ({ page }) => {
    // Pretend the screen has an iPhone notch: 59px at the top.
    const cdp = await page.context().newCDPSession(page)
    await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 59, bottom: 34 } })
    await page.goto('/')
    const heroTop = await page.getByRole('heading', { level: 1 }).evaluate((el) => el.getBoundingClientRect().top)
    expect(heroTop).toBeGreaterThanOrEqual(59)
    // The solid strip behind the status bar matches the page colour.
    const band = await page.evaluate(() => {
      const s = getComputedStyle(document.body, '::before')
      return { height: s.height, position: s.position, bg: s.backgroundColor }
    })
    expect(band).toEqual({ height: '59px', position: 'fixed', bg: 'rgb(35, 24, 32)' })
  })

  test('the link is hidden when already opened from the Home Screen', async ({ page }) => {
    await page.addInitScript(() => Object.defineProperty(navigator, 'standalone', { get: () => true }))
    await page.goto('/')
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    await expect(page.getByTestId('install-app')).toHaveCount(0)
  })
})

test.describe('on an iPad', () => {
  const IPAD = devices['iPad Pro 11']
  test.use({ userAgent: IPAD.userAgent, viewport: IPAD.viewport, isMobile: true, hasTouch: true })

  test('the guide points to the Share button at the top', async ({ page }) => {
    await page.goto('/')
    await page.getByTestId('install-app').click()
    await expect(page.getByRole('dialog')).toContainText('at the top of Safari')
  })
})

test('desktop browser that has not offered an install shows no link', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await expect(page.getByTestId('install-app')).toHaveCount(0)
})

test('Chrome/Android: the link appears when the browser offers an install and opens its dialog', async ({ page }) => {
  await page.goto('/')
  // Simulate Chrome's own event; the app keeps it and replays it on click.
  await page.evaluate(() => {
    const e = new Event('beforeinstallprompt', { cancelable: true })
    e.prompt = () => { window.__prompted = true; return Promise.resolve() }
    e.userChoice = Promise.resolve({ outcome: 'accepted' })
    window.dispatchEvent(e)
  })
  await page.getByTestId('install-app').click()
  await expect.poll(() => page.evaluate(() => window.__prompted)).toBe(true)

  await page.evaluate(() => window.dispatchEvent(new Event('appinstalled')))
  await expect(page.getByTestId('install-app')).toHaveCount(0)
})

test.describe('built site', () => {
  test('manifest is valid and Chrome finds nothing stopping an install', async ({ page, request }) => {
    const res = await request.get(`${BUILT}/manifest.webmanifest`)
    expect(res.status()).toBe(200)
    const m = await res.json()
    expect(m).toMatchObject({ name: 'Cinilist', start_url: '/home', display: 'standalone' })
    for (const icon of m.icons) {
      const r = await request.get(`${BUILT}${icon.src}`)
      expect(r.status(), icon.src).toBe(200)
      expect(r.headers()['content-type']).toBe('image/png')
    }

    await page.goto(BUILT)
    await page.evaluate(() => navigator.serviceWorker.ready)
    const cdp = await page.context().newCDPSession(page)
    const { installabilityErrors } = await cdp.send('Page.getInstallabilityErrors')
    expect(installabilityErrors).toEqual([])
  })

  test('offline: pages show the offline screen, API calls are never cached', async ({ page, context }) => {
    await page.goto(BUILT)
    await page.evaluate(() => navigator.serviceWorker.ready)
    await page.reload() // the worker now controls the page

    const cached = await page.evaluate(async () => {
      const keys = []
      for (const name of await caches.keys()) {
        for (const req of await (await caches.open(name)).keys()) keys.push(new URL(req.url).pathname)
      }
      return keys
    })
    expect(cached).toEqual(['/offline.html'])

    await context.setOffline(true)
    await page.goto(`${BUILT}/home`).catch(() => {})
    await expect(page.getByRole('heading', { name: "You're offline" })).toBeVisible()
    await context.setOffline(false)
    await page.getByRole('button', { name: 'Try again' }).click()
    await expect(page.getByRole('heading', { name: "You're offline" })).toBeHidden()
  })
})
