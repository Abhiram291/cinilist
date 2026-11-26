import { useEffect, useState } from 'react'
import { api } from '../api'
import { backdropUrl, posterUrl, STATUSES } from '../lib/movies'
import './MovieModal.css'

const MAX_REVIEW = 2000
const RATINGS = Array.from({ length: 10 }, (_, i) => i + 1)

/* Detail + review modal. `movie` is whatever card was clicked (library entry or
   search result); `entry` is the user's library row for it, if any. */
export default function MovieModal({ movie, entry, onAdd, onUpdate, onDelete, onClose }) {
  const [details, setDetails] = useState(null)
  const [detailsError, setDetailsError] = useState('')
  const [detailsAttempt, setDetailsAttempt] = useState(0) // bump to refetch

  const [status, setStatus] = useState(entry?.status ?? 'planning')
  const [rating, setRating] = useState(entry?.rating ?? null)
  const [review, setReview] = useState(entry?.review ?? '')

  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [confirmingRemove, setConfirmingRemove] = useState(false)

  // Full TMDB metadata (runtime, backdrop, overview…).
  useEffect(() => {
    const controller = new AbortController()
    setDetailsError('')
    api(`/tmdb/movie/${movie.tmdbId}`, { signal: controller.signal })
      .then((d) => setDetails(d.movie))
      .catch((err) => err.name !== 'AbortError' && setDetailsError(err.message))
    return () => controller.abort()
  }, [movie.tmdbId, detailsAttempt])

  // Esc closes; lock page scroll while open.
  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose()
    document.addEventListener('keydown', onKey)
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = prevOverflow
    }
  }, [onClose])

  const info = { ...movie, ...details }
  const poster = posterUrl(info.posterPath)
  const backdrop = backdropUrl(info.backdropPath)

  const changes = {}
  if (entry) {
    if (status !== entry.status) changes.status = status
    if (rating !== entry.rating) changes.rating = rating
    if ((review || null) !== (entry.review || null)) changes.review = review || null
  }
  const dirty = !entry || Object.keys(changes).length > 0

  const save = async () => {
    setSaving(true)
    setError('')
    try {
      if (entry) await onUpdate(entry.id, changes)
      else await onAdd(info, { status, rating, review: review || null })
      onClose()
    } catch (err) {
      setError(err.message)
      setSaving(false)
    }
  }

  const remove = async () => {
    setSaving(true)
    setError('')
    try {
      await onDelete(entry.id)
      onClose()
    } catch (err) {
      setError(err.message)
      setSaving(false)
    }
  }

  return (
    <div className="modal" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal__dialog" role="dialog" aria-modal="true" aria-labelledby="modal-title">
        <div
          className="modal__hero"
          style={backdrop ? { backgroundImage: `url(${backdrop})` } : undefined}
        >
          <button type="button" className="modal__close" onClick={onClose} aria-label="Close" autoFocus>
            ×
          </button>
        </div>

        <div className="modal__body">
          <div className="modal__intro">
            <div className="modal__poster">
              {poster ? <img src={poster} alt="" /> : <span>{info.title}</span>}
            </div>
            <div className="modal__meta">
              <h2 id="modal-title" className="modal__title">{info.title}</h2>
              <p className="modal__facts">
                {[formatDate(info.releaseDate) || info.releaseYear, formatRuntime(info.runtime), info.genres?.join(', ')]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
              {info.voteAverage > 0 && (
                <p className="modal__score">★ {info.voteAverage.toFixed(1)} <span>TMDB</span></p>
              )}
            </div>
          </div>

          {info.tagline && <p className="modal__tagline">“{info.tagline}”</p>}
          <p className="modal__overview">
            {info.overview || (details ? 'No overview available.' : detailsError ? '' : 'Loading details…')}
          </p>
          {detailsError && !details && (
            <p className="modal__details-error" role="status">
              Couldn’t load full details ({detailsError}).{' '}
              <button type="button" onClick={() => setDetailsAttempt((n) => n + 1)}>
                Try again
              </button>
            </p>
          )}

          <div className="modal__section">
            <h3 className="modal__label">Status</h3>
            <div className="modal__statuses" role="radiogroup" aria-label="Status">
              {STATUSES.map((s) => (
                <button
                  key={s.value}
                  type="button"
                  role="radio"
                  aria-checked={status === s.value}
                  className={`modal__status ${status === s.value ? 'modal__status--active' : ''}`}
                  onClick={() => setStatus(s.value)}
                >
                  {s.label}
                </button>
              ))}
            </div>
          </div>

          <div className="modal__section">
            <h3 className="modal__label">
              Your rating {rating !== null && <span className="modal__rating-value">{rating}/10</span>}
            </h3>
            <div className="modal__ratings" role="radiogroup" aria-label="Rating">
              {RATINGS.map((n) => (
                <button
                  key={n}
                  type="button"
                  role="radio"
                  aria-checked={rating === n}
                  className={`modal__rating ${rating !== null && n <= rating ? 'modal__rating--on' : ''}`}
                  onClick={() => setRating(n)}
                >
                  {n}
                </button>
              ))}
              <button
                type="button"
                className="modal__rating-clear"
                onClick={() => setRating(null)}
                disabled={rating === null}
              >
                Clear
              </button>
            </div>
          </div>

          <div className="modal__section">
            <label htmlFor="modal-review" className="modal__label">
              Review &amp; notes
            </label>
            <textarea
              id="modal-review"
              className="modal__review"
              rows={5}
              maxLength={MAX_REVIEW}
              placeholder="What did you think?"
              value={review}
              onChange={(e) => setReview(e.target.value)}
            />
            <span className="modal__counter">{review.length} / {MAX_REVIEW}</span>
          </div>

          {error && <p className="modal__error" role="alert">{error}</p>}

          <footer className="modal__footer">
            {entry && !confirmingRemove && (
              <button
                type="button"
                className="modal__remove"
                onClick={() => setConfirmingRemove(true)}
                disabled={saving}
              >
                Remove from library
              </button>
            )}
            {entry && confirmingRemove && (
              <div className="modal__confirm">
                <span>Remove “{info.title}”? This can’t be undone.</span>
                <button type="button" className="modal__remove modal__remove--confirm" onClick={remove} disabled={saving}>
                  Yes, remove
                </button>
                <button type="button" className="modal__cancel" onClick={() => setConfirmingRemove(false)} disabled={saving}>
                  Keep
                </button>
              </div>
            )}

            {!confirmingRemove && (
              <div className="modal__actions">
                <button type="button" className="modal__cancel" onClick={onClose} disabled={saving}>
                  Cancel
                </button>
                <button type="button" className="modal__save" onClick={save} disabled={saving || !dirty}>
                  {saving ? 'Saving…' : entry ? 'Save changes' : 'Add to library'}
                </button>
              </div>
            )}
          </footer>
        </div>
      </div>
    </div>
  )
}

function formatRuntime(min) {
  if (!min) return null
  const h = Math.floor(min / 60)
  const m = min % 60
  return h ? `${h}h ${m}m` : `${m}m`
}

function formatDate(date) {
  if (!date) return null
  return new Date(date).toLocaleDateString(undefined, {
    year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC',
  })
}
