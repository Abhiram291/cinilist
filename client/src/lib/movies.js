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
