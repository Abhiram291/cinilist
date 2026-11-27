import { useState } from 'react'
import { posterUrl } from '../lib/movies'

export default function MovieCard({ movie, onOpen, onMarkWatched }) {
  const [busy, setBusy] = useState(false)
  const src = posterUrl(movie.posterPath)

  const markWatched = async () => {
    setBusy(true)
    try {
      await onMarkWatched(movie)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="mcard" data-testid="movie-card">
      <button
        type="button"
        className="mcard__open"
        onClick={() => onOpen(movie)}
        aria-label={`Open ${movie.title}`}
      >
        <div className="mcard__poster">
          {src ? (
            <img src={src} alt="" loading="lazy" />
          ) : (
            <span className="mcard__placeholder">{movie.title}</span>
          )}
          {movie.rating != null && <span className="mcard__rating">{movie.rating}/10</span>}
        </div>
        <span className="mcard__title">{movie.title}</span>
        <span className="mcard__year">{movie.releaseYear || '—'}</span>
      </button>

      {onMarkWatched && (
        <button
          type="button"
          className="mcard__quick"
          onClick={markWatched}
          disabled={busy}
          aria-label={`Mark ${movie.title} as completed`}
        >
          {/* On touch screens only the icon shows (the label is hidden in CSS). */}
          {busy ? (
            <><span className="mcard__quick-label">Saving</span>…</>
          ) : (
            <>✓<span className="mcard__quick-label"> Mark watched</span></>
          )}
        </button>
      )}
    </div>
  )
}
