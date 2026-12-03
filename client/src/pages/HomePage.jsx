import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { api } from '../api'
import { newestFirst } from '../lib/movies'
import Navbar from '../components/Navbar'
import SearchPanel from '../components/SearchPanel'
import MovieRow, { CardStrip, EmptyState } from '../components/MovieRow'
import MovieModal from '../components/MovieModal'
import TmdbCredit from '../components/TmdbCredit'
import InstallApp from '../components/InstallApp'
import './HomePage.css'

const SORTS = [
  { value: 'default', label: 'Default order' },
  { value: 'added', label: 'Recently added' },
  { value: 'rating', label: 'Highest rated' },
  { value: 'title', label: 'Title A–Z' },
  { value: 'year', label: 'Release year (newest)' },
]

const byTitle = (a, b) => a.title.localeCompare(b.title, 'en', { sensitivity: 'base' })
// Unrated / unknown values go last; ties fall back to title so the order is stable.
const SORTERS = {
  added: newestFirst('createdAt'),
  rating: (a, b) => (b.rating ?? -1) - (a.rating ?? -1) || byTitle(a, b),
  title: byTitle,
  year: (a, b) => (b.releaseYear ?? -1) - (a.releaseYear ?? -1) || byTitle(a, b),
}

const EXTRA_FILTERS = [
  { value: 'watching', label: 'Watching' },
  { value: 'dropped', label: 'Dropped' },
]

export default function HomePage() {
  const { user, logout } = useAuth()
  const navigate = useNavigate()

  const [movies, setMovies] = useState([])
  const [loading, setLoading] = useState(true)
  const [notice, setNotice] = useState('')
  const [activeNav, setActiveNav] = useState(null)
  const [searchOpen, setSearchOpen] = useState(false)
  const [expanded, setExpanded] = useState({ watched: false, list: false, extra: false })
  const [extraFilter, setExtraFilter] = useState('watching')
  const [modalMovie, setModalMovie] = useState(null)
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState('default')

  const watchedRef = useRef(null)
  const listRef = useRef(null)

  useEffect(() => {
    api('/movies')
      .then((d) => setMovies(d.movies))
      .catch((err) => setNotice(err.message))
      .finally(() => setLoading(false))
  }, [])

  // ── Derived lists ──
  // The search box and sort apply to every row below. Counts stay the full totals.
  const library = useMemo(() => new Map(movies.map((m) => [m.tmdbId, m])), [movies])
  const needle = query.trim().toLocaleLowerCase()
  const filtering = needle !== ''
  const shown = useMemo(
    () => (needle ? movies.filter((m) => m.title.toLocaleLowerCase().includes(needle)) : movies),
    [movies, needle]
  )
  const arrange = (status, defaultKey) =>
    shown.filter((m) => m.status === status).sort(SORTERS[sort] ?? newestFirst(defaultKey))
  const completed = arrange('completed', 'completedAt')
  const planning = arrange('planning', 'createdAt')
  const extra = arrange(extraFilter, 'updatedAt')
  const countOf = (status) => movies.filter((m) => m.status === status).length
  const noMatch = (where) => (
    <EmptyState text={`No movies in ${where} match “${query.trim()}”.`} actionLabel="Clear search" onAction={() => setQuery('')} />
  )

  // ── Library mutations (server is the source of truth; state mirrors its response) ──
  const upsert = (movie) => setMovies((prev) => [movie, ...prev.filter((m) => m.id !== movie.id)])

  const addMovie = async (movie, fields) => {
    const { movie: saved } = await api('/movies', {
      method: 'POST',
      body: {
        tmdbId: movie.tmdbId,
        title: movie.title,
        posterPath: movie.posterPath ?? null,
        releaseYear: movie.releaseYear ?? null,
        ...fields,
      },
    })
    upsert(saved)
    return saved
  }

  const updateMovie = async (id, changes) => {
    const { movie } = await api(`/movies/${id}`, { method: 'PATCH', body: changes })
    upsert(movie)
    return movie
  }

  const deleteMovie = async (id) => {
    await api(`/movies/${id}`, { method: 'DELETE' })
    setMovies((prev) => prev.filter((m) => m.id !== id))
  }

  const markWatched = async (movie) => {
    try {
      setNotice('')
      await updateMovie(movie.id, { status: 'completed' })
    } catch (err) {
      setNotice(err.message)
    }
  }

  // ── Navigation ──
  const openSearch = () => {
    setSearchOpen(true)
    setActiveNav('search')
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const closeSearch = () => {
    setSearchOpen(false)
    setActiveNav(null)
  }

  const handleNav = (id) => {
    if (id === 'search') return openSearch()
    setActiveNav(id)
    const ref = id === 'watched' ? watchedRef : listRef
    ref.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  const toggle = (key) => setExpanded((prev) => ({ ...prev, [key]: !prev[key] }))

  const handleLogout = async () => {
    await logout()
    navigate('/', { replace: true })
  }

  return (
    <div className="home">
      <header className="home__top">
        <span className="home__brand">
          <span aria-hidden="true">◆</span> CINILIST
        </span>
        <div className="home__user">
          <span data-testid="current-username">{user.username}</span>
          <Link to="/stats" className="home__logout">
            Stats
          </Link>
          <Link to="/account" className="home__logout">
            Account
          </Link>
          {user.isAdmin && (
            <Link to="/admin" className="home__logout">
              Admin
            </Link>
          )}
          <button type="button" className="home__logout" onClick={handleLogout}>
            Log out
          </button>
        </div>
      </header>

      <Navbar
        active={activeNav}
        counts={{ planning: countOf('planning'), completed: countOf('completed') }}
        onSelect={handleNav}
      />

      {searchOpen && (
        <SearchPanel
          library={library}
          onAdd={addMovie}
          onOpen={setModalMovie}
          onClose={closeSearch}
        />
      )}

      <main className="home__rows">
        {notice && (
          <div className="home__notice" role="alert">
            {notice}
            <button type="button" onClick={() => setNotice('')} aria-label="Dismiss">×</button>
          </div>
        )}

        {loading ? (
          <p className="home__loading">Loading your library…</p>
        ) : (
          <>
            {movies.length > 0 && (
              <div className="home__toolbar" role="search" aria-label="Your library">
                <label className="home__tool home__tool--search">
                  <span className="visually-hidden">Search your movies</span>
                  <input
                    type="search"
                    placeholder="Search your movies…"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    maxLength={100}
                    data-testid="library-search"
                  />
                </label>
                <label className="home__tool">
                  <span className="home__tool-label">Sort</span>
                  <select value={sort} onChange={(e) => setSort(e.target.value)} data-testid="library-sort">
                    {SORTS.map((o) => (
                      <option key={o.value} value={o.value}>{o.label}</option>
                    ))}
                  </select>
                </label>
                {filtering && (
                  <span className="home__tool-result" role="status">
                    {shown.length} of {movies.length} match
                  </span>
                )}
              </div>
            )}

            <MovieRow
              id="recently-watched"
              sectionRef={watchedRef}
              title="RECENTLY WATCHED"
              count={completed.length}
              movies={completed}
              expanded={expanded.watched}
              onToggleExpand={() => toggle('watched')}
              onOpen={setModalMovie}
              empty={filtering ? noMatch('Recently watched') : (
                <EmptyState
                  text="No completed movies yet — search a movie to log your first watch."
                  actionLabel="Search movies"
                  onAction={openSearch}
                />
              )}
            />

            <MovieRow
              id="my-list"
              sectionRef={listRef}
              title="MY LIST"
              subtitle="Movies planned to watch"
              movies={planning}
              expanded={expanded.list}
              onToggleExpand={() => toggle('list')}
              onOpen={setModalMovie}
              onMarkWatched={markWatched}
              empty={filtering ? noMatch('My list') : (
                <EmptyState
                  text="Nothing planned yet — search a movie and add it to your list."
                  actionLabel="Search movies"
                  onAction={openSearch}
                />
              )}
            />

            <section className="home__extra" aria-label="Other statuses">
              <div className="home__filters" role="tablist">
                {EXTRA_FILTERS.map((f) => (
                  <button
                    key={f.value}
                    type="button"
                    role="tab"
                    aria-selected={extraFilter === f.value}
                    className={`home__filter ${extraFilter === f.value ? 'home__filter--active' : ''}`}
                    onClick={() => setExtraFilter(f.value)}
                  >
                    {f.label}
                    <span className="home__filter-count">{countOf(f.value)}</span>
                  </button>
                ))}
                {extra.length > 0 && (
                  <button type="button" className="mrow__seeall home__extra-seeall" onClick={() => toggle('extra')}>
                    {expanded.extra ? 'SHOW LESS' : 'SEE ALL'}
                  </button>
                )}
              </div>

              {extra.length === 0 ? (
                <p className="home__extra-empty">
                  {filtering ? 'No ' : 'No movies marked '}
                  {extraFilter === 'watching' ? 'Watching' : 'Dropped'}
                  {filtering ? ` movies match “${query.trim()}”.` : '.'}
                </p>
              ) : (
                <CardStrip movies={extra} expanded={expanded.extra} onOpen={setModalMovie} />
              )}
            </section>
          </>
        )}
        <div className="home__install">
          <InstallApp />
        </div>
        <TmdbCredit />
      </main>

      {modalMovie && (
        <MovieModal
          key={modalMovie.tmdbId}
          movie={modalMovie}
          entry={library.get(modalMovie.tmdbId)}
          onAdd={addMovie}
          onUpdate={updateMovie}
          onDelete={deleteMovie}
          onClose={() => setModalMovie(null)}
          onOpenMovie={setModalMovie}
        />
      )}
    </div>
  )
}
