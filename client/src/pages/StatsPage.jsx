import { useEffect, useState } from 'react'
import { api } from '../api'
import PageShell from '../components/PageShell'
import './StatsPage.css'

const MONTH = new Intl.DateTimeFormat('en-GB', { month: 'short', timeZone: 'UTC' })
const monthLabel = (ym) => MONTH.format(new Date(`${ym}-01T00:00:00Z`))
const STATUS_LABELS = { completed: 'Completed', watching: 'Watching', planning: 'Planning', dropped: 'Dropped' }

function Tile({ label, value, sub }) {
  return (
    <div className="stats-tile">
      <span className="stats-tile__label">{label}</span>
      <span className="stats-tile__value">{value}</span>
      {sub && <span className="stats-tile__sub">{sub}</span>}
    </div>
  )
}

// Vertical bars (months, ratings). Each bar's height is its share of the tallest.
function Columns({ items, label }) {
  const max = Math.max(1, ...items.map((i) => i.count))
  return (
    <ol className="stats-cols" aria-label={label}>
      {items.map((i) => (
        <li key={i.key} className="stats-cols__item" title={`${i.name}: ${i.count}`}>
          <span className="stats-cols__count">{i.count || ''}</span>
          <span className="stats-cols__bar" style={{ height: `${(i.count / max) * 100}%` }} />
          <span className="stats-cols__name">{i.short}</span>
          <span className="visually-hidden">{`${i.name}: ${i.count}`}</span>
        </li>
      ))}
    </ol>
  )
}

// Horizontal bars (genres, statuses).
function Bars({ items, label }) {
  const max = Math.max(1, ...items.map((i) => i.count))
  return (
    <ul className="stats-bars" aria-label={label}>
      {items.map((i) => (
        <li key={i.name} className="stats-bars__item">
          <span className="stats-bars__name">{i.name}</span>
          <span className="stats-bars__track">
            <span className="stats-bars__bar" style={{ width: `${(i.count / max) * 100}%` }} />
          </span>
          <span className="stats-bars__count">{i.count}</span>
        </li>
      ))}
    </ul>
  )
}

export default function StatsPage() {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')

  useEffect(() => {
    api('/movies/stats')
      .then(setData)
      .catch((err) => setError(err.message))
  }, [])

  return (
    <PageShell title="My stats" intro="Your library in numbers. Hours and genres count the movies you’ve completed.">
      {error && <p className="note note--bad stats-gap" role="alert">{error}</p>}
      {!data && !error && <p className="stats-muted stats-gap">Crunching your numbers…</p>}

      {data && data.total === 0 && (
        <div className="card">
          <p className="card__text">No movies yet. Add some from the search on your dashboard and come back.</p>
        </div>
      )}

      {data && data.total > 0 && (
        <>
          <div className="stats-tiles" data-testid="stats-tiles">
            <Tile label="Movies watched" value={data.completed.count} sub={`${data.completed.thisYear} this year`} />
            <Tile label="Hours watched" value={data.completed.hours.toLocaleString('en')} sub={data.completed.hours >= 24 ? `about ${Math.round(data.completed.hours / 24)} days` : 'less than a day'} />
            <Tile
              label="Average rating"
              value={data.ratings.average === null ? '—' : `${data.ratings.average}/10`}
              sub={`${data.ratings.rated} rated`}
            />
            <Tile label="In your library" value={data.total} sub={`${data.byStatus.planning} planned`} />
          </div>

          {data.stillLoading > 0 && (
            <p className="stats-muted stats-gap">
              Still fetching runtimes and genres for {data.stillLoading} older movie{data.stillLoading === 1 ? '' : 's'}.
              Reload in a moment for the full numbers.
            </p>
          )}

          <section className="card" aria-labelledby="months-title">
            <h2 id="months-title" className="card__title">Watched per month</h2>
            <p className="card__text">Movies marked Completed in each of the last 12 months.</p>
            <Columns
              label="Movies completed per month"
              items={data.perMonth.map((m) => ({ key: m.month, short: monthLabel(m.month), name: m.month, count: m.count }))}
            />
          </section>

          <div className="stats-grid">
            <section className="card" aria-labelledby="genres-title">
              <h2 id="genres-title" className="card__title">Favourite genres</h2>
              {data.topGenres.length ? (
                <Bars label="Completed movies by genre" items={data.topGenres.map((g) => ({ name: g.genre, count: g.count }))} />
              ) : (
                <p className="card__text">Complete a few movies to see your genres.</p>
              )}
            </section>

            <section className="card" aria-labelledby="status-title">
              <h2 id="status-title" className="card__title">Library by status</h2>
              <Bars
                label="Movies by status"
                items={Object.keys(STATUS_LABELS).map((s) => ({ name: STATUS_LABELS[s], count: data.byStatus[s] }))}
              />
            </section>
          </div>

          <section className="card" aria-labelledby="ratings-title">
            <h2 id="ratings-title" className="card__title">How you rate</h2>
            {data.ratings.rated ? (
              <Columns
                label="Movies per rating"
                items={data.ratings.counts.map((r) => ({ key: r.rating, short: String(r.rating), name: `Rated ${r.rating}`, count: r.count }))}
              />
            ) : (
              <p className="card__text">You haven’t rated anything yet.</p>
            )}
          </section>
        </>
      )}
    </PageShell>
  )
}
