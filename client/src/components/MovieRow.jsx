import MovieCard from './MovieCard'
import './MovieRow.css'

/* One full-width row. Collapsed = single horizontal strip; SEE ALL = wrapped grid. */
export default function MovieRow({
  id, sectionRef, title, subtitle, count, movies, expanded, onToggleExpand,
  empty, onOpen, onMarkWatched,
}) {
  return (
    <section id={id} ref={sectionRef} className="mrow" aria-labelledby={`${id}-title`}>
      <header className="mrow__header">
        <div className="mrow__heading">
          <h2 id={`${id}-title`} className="mrow__title">{title}</h2>
          {count !== undefined && <span className="mrow__count">{count}</span>}
          {subtitle && <span className="mrow__subtitle">{subtitle}</span>}
        </div>
        {movies.length > 0 && (
          <button type="button" className="mrow__seeall" onClick={onToggleExpand}>
            {expanded ? 'SHOW LESS' : 'SEE ALL'}
          </button>
        )}
      </header>

      {movies.length === 0 ? (
        empty
      ) : (
        <CardStrip movies={movies} expanded={expanded} onOpen={onOpen} onMarkWatched={onMarkWatched} />
      )}
    </section>
  )
}

export function CardStrip({ movies, expanded, onOpen, onMarkWatched }) {
  return (
    <div className={expanded ? 'mrow__grid' : 'mrow__strip'}>
      {movies.map((m) => (
        <MovieCard key={m.id} movie={m} onOpen={onOpen} onMarkWatched={onMarkWatched} />
      ))}
    </div>
  )
}

export function EmptyState({ text, actionLabel, onAction }) {
  return (
    <div className="mrow__empty">
      <p>{text}</p>
      {onAction && (
        <button type="button" className="mrow__empty-btn" onClick={onAction}>
          {actionLabel}
        </button>
      )}
    </div>
  )
}
