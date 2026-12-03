const TMDB_IMG = 'https://image.tmdb.org/t/p'

export const posterUrl = (path, size = 'w342') => (path ? `${TMDB_IMG}/${size}${path}` : null)
export const backdropUrl = (path, size = 'w1280') => (path ? `${TMDB_IMG}/${size}${path}` : null)

export const STATUSES = [
  { value: 'planning', label: 'Planning' },
  { value: 'watching', label: 'Watching' },
  { value: 'completed', label: 'Completed' },
  { value: 'dropped', label: 'Dropped' },
]

// Short label shown on a search result that's already in the library.
export const STATUS_PILL = {
  planning: 'In My List',
  watching: 'Watching',
  completed: 'Completed',
  dropped: 'Dropped',
}

export const newestFirst = (key) => (a, b) => new Date(b[key]) - new Date(a[key])

// Country for "Where to watch". India's time zone → IN; otherwise the region
// in the browser language (en-GB → GB); otherwise IN, the app's home market.
export function watchRegion() {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone
    if (tz === 'Asia/Kolkata' || tz === 'Asia/Calcutta') return 'IN'
    for (const lang of navigator.languages ?? [navigator.language]) {
      const region = new Intl.Locale(lang).maximize().region
      if (/^[A-Z]{2}$/.test(region ?? '')) return region
    }
  } catch {
    /* fall through */
  }
  return 'IN'
}

export const regionName = (code) => {
  try {
    return new Intl.DisplayNames(['en'], { type: 'region' }).of(code) ?? code
  } catch {
    return code
  }
}
