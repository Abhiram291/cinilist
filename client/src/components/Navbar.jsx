import './Navbar.css'

/* Segmented pill navbar: three sections + a Search button.
   The active section lifts out of the bar as a light pill. */
export default function Navbar({ active, counts, onSelect }) {
  const segments = [
    { id: 'list', label: 'My List', hint: plural(counts.planning, 'movie', 'to watch') },
    { id: 'watched', label: 'Watched', hint: plural(counts.completed, 'movie', 'watched') },
    { id: 'search', label: 'Search', hint: 'Find any movie' },
  ]

  return (
    <nav className="pillnav" aria-label="Main">
      {segments.map((s, i) => (
        <div key={s.id} className="pillnav__slot">
          {i > 0 && (
            <span
              className={`pillnav__divider ${
                active === s.id || active === segments[i - 1].id ? 'pillnav__divider--hidden' : ''
              }`}
              aria-hidden="true"
            />
          )}
          <button
            type="button"
            className={`pillnav__segment ${active === s.id ? 'pillnav__segment--active' : ''}`}
            aria-current={active === s.id ? 'true' : undefined}
            onClick={() => onSelect(s.id)}
          >
            <span className="pillnav__label">{s.label}</span>
            <span className="pillnav__hint">{s.hint}</span>
          </button>
        </div>
      ))}

      <button type="button" className="pillnav__search" onClick={() => onSelect('search')}>
        <SearchIcon />
        <span>Search</span>
      </button>
    </nav>
  )
}

function plural(n, word, suffix) {
  if (!n) return `No movies ${suffix === 'to watch' ? 'planned' : 'yet'}`
  return `${n} ${word}${n === 1 ? '' : 's'} ${suffix}`
}

export function SearchIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="11" cy="11" r="7" stroke="currentColor" strokeWidth="2.6" />
      <path d="M20 20l-4-4" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" />
    </svg>
  )
}
