import { createHash } from 'node:crypto'

// Checks a password against Have I Been Pwned's list of passwords seen in data
// breaches (SEC-007). Uses the "k-anonymity" range API: only the first 5
// characters of the password's SHA-1 hash leave the server, never the password
// and never the full hash. HIBP answers with every hash that starts with those
// 5 characters, and the match is done here.
//
// Returns the number of breaches the password appeared in (0 = not found), or
// null if HIBP couldn't be reached. Callers let the sign-up through on null so
// an HIBP outage doesn't block new accounts (the length rule still applies).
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
