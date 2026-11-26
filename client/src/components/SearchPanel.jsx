import { useEffect, useRef, useState } from 'react'
import { api } from '../api'
import { posterUrl, STATUSES, STATUS_PILL } from '../lib/movies'
import { SearchIcon } from './Navbar'
import './SearchPanel.css'

const DEBOUNCE_MS = 300

export default function SearchPanel({ library, onAdd, onOpen, onClose }) {
  const [query, setQuery] = useState('')
  const [results, setResults] = useState([])
  const [state, setState] = useState('idle') // idle | loading | done | error
  const [error, setError] = useState('')
  const inputRef = useRef(null)

  useEffect(() => {
    inputRef.current?.focus()
  }, [])

  // Debounced search; aborts the previous request so stale results never win.
  useEffect(() => {
    const q = query.trim()
    if (!q) {
      setResults([])
      setState('idle')
      return
    }
    const controller = new AbortController()
    const timer = setTimeout(async () => {
      setState('loading')
      try {
        const data = await api(`/tmdb/search?q=${encodeURIComponent(q)}`, {
          signal: controller.signal,
        })
        setResults(data.results)
        setState('done')
      } catch (err) {
        if (err.name === 'AbortError') return
        setError(err.message)
        setState('error')
      }
    }, DEBOUNCE_MS)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [query])

  return (
    <section className="search" aria-label="Movie search">
      <div className="search__bar">
        <SearchIcon />
        <input
          ref={inputRef}
          type="search"
          className="search__input"
          placeholder="Search for any movie…"
          aria-label="Search movies"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => e.key === 'Escape' && onClose()}
          maxLength={100}
        />
        <button type="button" className="search__close" onClick={onClose}>
          Close
        </button>
      </div>

      {state === 'loading' && <p className="search__note">Searching…</p>}
      {state === 'error' && (
        <p className="search__note search__note--error" role="alert">{error}</p>
      )}
      {state === 'done' && results.length === 0 && (
        <p className="search__note">No movies found for “{query.trim()}”.</p>
      )}

      {results.length > 0 && state !== 'error' && (
        <ul className="search__results">
          {results.map((m) => (
            <SearchResult
              key={m.tmdbId}
              movie={m}
              entry={library.get(m.tmdbId)}
              onAdd={onAdd}
              onOpen={onOpen}
            />
          ))}
        </ul>
      )}
    </section>
  )
}

function SearchResult({ movie, entry, onAdd, onOpen }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const src = posterUrl(movie.posterPath, 'w185')

  const add = async (status) => {
    setBusy(true)
    setError('')
    try {
      await onAdd(movie, { status })
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <li className="result">
      <button
        type="button"
        className="result__poster"
        onClick={() => onOpen(movie)}
        aria-label={`Open ${movie.title}`}
      >
        {src ? <img src={src} alt="" loading="lazy" /> : <span>No poster</span>}
      </button>

      <div className="result__body">
        <div className="result__head">
          <h3 className="result__title">{movie.title}</h3>
          <span className="result__year">{movie.releaseYear}</span>
          {movie.voteAverage > 0 && (
            <span className="result__score" title="TMDB average score">
              ★ {movie.voteAverage.toFixed(1)}
            </span>
          )}
        </div>
        <p className="result__overview">{movie.overview || 'No overview available.'}</p>

        <div className="result__actions">
          {entry ? (
            <button
              type="button"
              className={`status-pill status-pill--${entry.status}`}
              onClick={() => onOpen(movie)}
            >
              {STATUS_PILL[entry.status]}
            </button>
          ) : (
            <div className="result__add">
              <button
                type="button"
                className="result__add-btn"
                disabled={busy}
                onClick={() => add('planning')}
              >
                {busy ? 'Adding…' : '+ Add to My List'}
              </button>
              <select
                className="result__add-select"
                aria-label={`Add ${movie.title} with a different status`}
                disabled={busy}
                value=""
                onChange={(e) => e.target.value && add(e.target.value)}
              >
                <option value="">▾</option>
                {STATUSES.map((s) => (
                  <option key={s.value} value={s.value}>
                    Add as {s.label}
                  </option>
                ))}
              </select>
            </div>
          )}
          {error && <span className="result__error">{error}</span>}
        </div>
      </div>
    </li>
  )
}
