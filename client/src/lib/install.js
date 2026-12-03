// "Install the app" support (the site is a PWA: manifest + service worker).
//
// - Chrome, Edge, Samsung Internet (Android and desktop) fire `beforeinstallprompt`;
//   we keep that event and replay it when the user taps our button, which opens
//   the browser's real install dialog.
// - iPhone/iPad Safari has no such event: Apple only offers Share → "Add to Home
//   Screen", so there we show a short guide instead.
// - Already running as an installed app → nothing to offer.

let deferred = null
let installedNow = false
const listeners = new Set()
const notify = () => listeners.forEach((fn) => fn())

export function listenForInstall() {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault() // keep it for our button instead of the browser's mini bar
    deferred = e
    notify()
  })
  window.addEventListener('appinstalled', () => {
    deferred = null
    installedNow = true
    notify()
  })
  // The service worker only exists in the built site (not during `npm run dev`).
  if (import.meta.env.PROD && 'serviceWorker' in navigator) {
    window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}))
  }
}


export const isStandalone = () =>
  installedNow ||
  window.matchMedia?.('(display-mode: standalone)').matches ||
  window.navigator.standalone === true

// iPadOS presents itself as a Mac, so also check for a touch screen.
export const isIOS = () =>
  /iPad|iPhone|iPod/.test(navigator.userAgent) ||
  (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)

/** 'prompt' | 'ios' | null — what the install button should do here. */
export function installMode() {
  if (isStandalone()) return null
  if (deferred) return 'prompt'
  if (isIOS()) return 'ios'
  return null
}

export function subscribe(fn) {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

/** Opens the browser's install dialog. Resolves to 'accepted' or 'dismissed'. */
export async function promptInstall() {
  if (!deferred) return 'unavailable'
  const e = deferred
  deferred = null // each event can be used once
  e.prompt()
  const { outcome } = await e.userChoice
  notify()
  return outcome
}
