import { createHash } from 'node:crypto'
import { securityLog } from './security.js'

export const MIN_PASSWORD = 10 // was 8 before SEC-007; older accounts keep their passwords
export const MAX_PASSWORD = 72 // bcrypt ignores bytes past 72
export const SALT_ROUNDS = 12

// Checks a password against Have I Been Pwned's list of passwords seen in data
// breaches (SEC-007). Uses the "k-anonymity" range API: only the first 5
// characters of the password's SHA-1 hash leave the server, never the password
// and never the full hash. HIBP answers with every hash that starts with those
// 5 characters, and the match is done here.
//
// Returns the number of breaches the password appeared in (0 = not found), or
// null if HIBP couldn't be reached. Callers let the password through on null so
// an HIBP outage doesn't block anyone (the length rule still applies).
export async function breachCount(password) {
  const sha1 = createHash('sha1').update(password).digest('hex').toUpperCase()
  const prefix = sha1.slice(0, 5)
  const suffix = sha1.slice(5)
  try {
    const res = await fetch(`https://api.pwnedpasswords.com/range/${prefix}`, {
      // Padding adds fake entries so the response size doesn't hint at the result.
      headers: { 'Add-Padding': 'true', 'User-Agent': 'cinilist-api' },
      signal: AbortSignal.timeout(3000),
    })
    if (!res.ok) return null
    for (const line of (await res.text()).split('\n')) {
      const [hashSuffix, count] = line.trim().split(':')
      if (hashSuffix === suffix) return Number(count) || 0
    }
    return 0
  } catch {
    return null
  }
}

export const lengthProblem = (password) =>
  password.length < MIN_PASSWORD || Buffer.byteLength(password) > MAX_PASSWORD
    ? `Password must be ${MIN_PASSWORD}–${MAX_PASSWORD} characters`
    : null

// The rules every new password must pass (sign-up, reset, change).
// Returns an error message, or null if the password is fine.
export async function newPasswordProblem(password, req) {
  const tooShort = lengthProblem(password)
  if (tooShort) return tooShort
  const breaches = await breachCount(password)
  if (breaches === null) securityLog('breach_check_unavailable', req)
  if (breaches > 0) return 'This password has appeared in a data breach. Choose a different one.'
  return null
}
