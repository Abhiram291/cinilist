import { appendFile, mkdir } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

// Sends the app's emails (today only "reset your password").
//
// Three modes, picked from the environment:
// - BREVO_API_KEY set → send through Brevo's HTTP API (production). The sender
//   is MAIL_FROM, an address verified in Brevo; MAIL_FROM_NAME is optional.
// - On Render without a key → nothing is sent, and a warning is logged. The
//   reset link itself is never written to the logs.
// - Locally → nothing is sent; the email is appended to
//   server/.dev-mail/outbox.jsonl (git-ignored) and its link printed in the API
//   terminal, so forgot-password can be tested without an email account. The
//   test suites read that file.
const SERVER_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
export const OUTBOX = process.env.MAIL_OUTBOX || path.join(SERVER_DIR, '.dev-mail', 'outbox.jsonl')
const BREVO_URL = process.env.BREVO_API_URL || 'https://api.brevo.com/v3/smtp/email'

export function mailMode() {
  if (process.env.BREVO_API_KEY) return 'brevo'
  if (process.env.RENDER) return 'off'
  return 'outbox'
}

// Returns true if the email was handed over (to Brevo or the local outbox).
export async function sendMail({ to, subject, text, html }) {
  const mode = mailMode()

  if (mode === 'brevo') {
    const res = await fetch(BREVO_URL, {
      method: 'POST',
      headers: {
        'api-key': process.env.BREVO_API_KEY,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        sender: { email: process.env.MAIL_FROM, name: process.env.MAIL_FROM_NAME || 'Cinilist' },
        to: [{ email: to }],
        subject,
        textContent: text,
        htmlContent: html,
      }),
      signal: AbortSignal.timeout(10_000),
    })
    if (!res.ok) throw new Error(`Brevo answered ${res.status}`)
    return true
  }

  if (mode === 'off') {
    console.warn('[mail] not sent: BREVO_API_KEY is not set on this server')
    return false
  }

  await mkdir(path.dirname(OUTBOX), { recursive: true })
  await appendFile(OUTBOX, JSON.stringify({ time: new Date().toISOString(), to, subject, text }) + '\n')
  console.log(`[mail] (local, not sent) to ${to}: ${subject}\n${text}\n`)
  return true
}

// Minimal escaping for values placed in an email's HTML.
export const escapeHtml = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
