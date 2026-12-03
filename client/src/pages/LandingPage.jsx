import { useEffect, useState } from 'react'
import { Navigate, useNavigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { api } from '../api'
import TmdbCredit from '../components/TmdbCredit'
import InstallApp from '../components/InstallApp'
import { posterUrl } from '../lib/movies'
import './LandingPage.css'

/* ── Poster cards on the sign-in page ──
   Random films from TMDB (GET /api/public/posters), with their real posters.
   These built-in cards show first, and stay if the server is asleep or TMDB
   doesn't answer. Three cards show
   at a time; every POSTER_INTERVAL the stack moves one film along. */
const POSTERS = [
  { title: 'OPPENHEIMER', year: '2023', genre: 'Drama · History', bg: 'linear-gradient(160deg, #2E1E2A 0%, #4A2838 100%)' },
  { title: 'DUNE: PART TWO', year: '2024', genre: 'Sci-Fi · Epic', bg: 'linear-gradient(160deg, #1A2535 0%, #2E3F52 100%)' },
  { title: 'POOR THINGS', year: '2023', genre: 'Fantasy · Dark Comedy', bg: 'linear-gradient(160deg, #2D2518 0%, #463A28 100%)' },
  { title: 'PARASITE', year: '2019', genre: 'Thriller · Drama', bg: 'linear-gradient(160deg, #1C2420 0%, #2F3D33 100%)' },
  { title: 'INTERSTELLAR', year: '2014', genre: 'Sci-Fi · Drama', bg: 'linear-gradient(160deg, #141C2A 0%, #26344A 100%)' },
  { title: 'SPIRITED AWAY', year: '2001', genre: 'Animation · Fantasy', bg: 'linear-gradient(160deg, #2A1E30 0%, #3F2C4A 100%)' },
  { title: 'THE DARK KNIGHT', year: '2008', genre: 'Action · Crime', bg: 'linear-gradient(160deg, #181A20 0%, #2B2F3A 100%)' },
  { title: 'EVERYTHING EVERYWHERE ALL AT ONCE', year: '2022', genre: 'Sci-Fi · Comedy', bg: 'linear-gradient(160deg, #2E2016 0%, #4A3420 100%)' },
  { title: 'PAST LIVES', year: '2023', genre: 'Romance · Drama', bg: 'linear-gradient(160deg, #1E2530 0%, #34404E 100%)' },
  { title: 'MAD MAX: FURY ROAD', year: '2015', genre: 'Action · Adventure', bg: 'linear-gradient(160deg, #33200F 0%, #52331A 100%)' },
  { title: 'LA LA LAND', year: '2016', genre: 'Musical · Romance', bg: 'linear-gradient(160deg, #221A35 0%, #362A52 100%)' },
  { title: 'WHIPLASH', year: '2014', genre: 'Drama · Music', bg: 'linear-gradient(160deg, #2C1A14 0%, #45291F 100%)' },
  { title: 'SPIDER-VERSE', year: '2018', genre: 'Animation · Action', bg: 'linear-gradient(160deg, #2E1622 0%, #4A2236 100%)' },
  { title: 'THE GODFATHER', year: '1972', genre: 'Crime · Drama', bg: 'linear-gradient(160deg, #1F1A16 0%, #352C24 100%)' },
  { title: 'KILLERS OF THE FLOWER MOON', year: '2023', genre: 'Crime · Western', bg: 'linear-gradient(160deg, #2B1C17 0%, #463026 100%)' },
]

// 6 seconds: long enough to read all three cards, short enough to notice the change.
const POSTER_INTERVAL = 6000

// Fisher–Yates shuffle, so every visitor gets a different order.
function shuffle(list) {
  const a = [...list]
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}

/* Asks the API for random films. Plain fetch, not api(): this call must never
   show "Waking up the server". If the server is asleep (Render's free plan),
   try again a few times while it wakes; until then the built-in cards stay. */
function useLibraryPosters() {
  const [films, setFilms] = useState(null)
  useEffect(() => {
    let stopped = false
    let timer
    const load = async (triesLeft) => {
      try {
        const res = await fetch('/api/public/posters')
        if (!res.ok) throw new Error(String(res.status))
        const { films: list = [] } = await res.json()
        if (stopped || list.length < 3) return
        const cards = shuffle(list).map((f) => ({
          title: f.title.toUpperCase(),
          year: f.year,
          genre: f.genres.join(' · '),
          image: posterUrl(f.posterPath, 'w342'),
          bg: `url("${posterUrl(f.posterPath, 'w342')}") center / cover, linear-gradient(160deg, #2E1E2A 0%, #4A2838 100%)`,
        }))
        // Download the images first, so cards never appear blank.
        await Promise.all(cards.slice(0, 3).map((c) => new Promise((done) => {
          const img = new Image()
          img.onload = img.onerror = done
          img.src = c.image
        })))
        cards.slice(3).forEach((c) => { new Image().src = c.image })
        if (!stopped) setFilms(cards)
      } catch {
        if (!stopped && triesLeft > 0) timer = setTimeout(() => load(triesLeft - 1), 20_000)
      }
    }
    load(3)
    return () => { stopped = true; clearTimeout(timer) }
  }, [])
  return films
}

/* Moves the stack along every POSTER_INTERVAL. Pauses while the tab is hidden
   or the pointer is over the cards; stays still if the visitor asked their
   system to reduce motion. */
function usePosterRotation(list) {
  const [start, setStart] = useState(0)
  const [paused, setPaused] = useState(false)
  useEffect(() => setStart(0), [list])
  useEffect(() => {
    if (paused || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return
    const id = setInterval(() => {
      if (!document.hidden) setStart((n) => (n + 1) % list.length)
    }, POSTER_INTERVAL)
    return () => clearInterval(id)
  }, [paused, list])
  const shown = [0, 1, 2].map((i) => list[(start + i) % list.length])
  return { shown, pause: () => setPaused(true), resume: () => setPaused(false) }
}

/* Client-side checks mirror the server rules so users get instant feedback.
   The server still validates everything — never trust the client. */
function validate(tab, form) {
  const errors = {}
  if (tab === 'register') {
    if (!/^[a-zA-Z0-9_]{3,30}$/.test(form.username.trim())) {
      errors.username = 'Username must be 3–30 characters: letters, numbers, underscores'
    }
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) {
    errors.email = 'Enter a valid email address'
  }
  if (tab === 'register') {
    if (form.password.length < 10 || form.password.length > 72) {
      errors.password = 'Password must be 10–72 characters'
    }
    if (form.confirmPassword !== form.password) {
      errors.confirmPassword = 'Passwords do not match'
    }
  } else if (tab === 'signin' && !form.password) {
    errors.password = 'Enter your password'
  }
  return errors
}

export default function LandingPage() {
  const { user, login, register, waking } = useAuth()
  const navigate = useNavigate()

  const [activeTab, setActiveTab] = useState('signin')
  const [form, setForm] = useState({
    username: '',
    email: '',
    password: '',
    confirmPassword: '',
  })
  const [fieldErrors, setFieldErrors] = useState({})
  const [formError, setFormError] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [forgotSent, setForgotSent] = useState('') // confirmation after "Send reset link"
  const posters = usePosterRotation(useLibraryPosters() ?? POSTERS)

  // Already signed in (e.g. saved token) → skip the landing page.
  if (user) return <Navigate to="/home" replace />

  const switchTab = (tab) => {
    setActiveTab(tab)
    setFieldErrors({})
    setFormError('')
    setForgotSent('')
  }

  const handleChange = (e) => {
    const { name, value } = e.target
    setForm((prev) => ({ ...prev, [name]: value }))
    if (fieldErrors[name]) setFieldErrors((prev) => ({ ...prev, [name]: undefined }))
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    setFormError('')

    const errors = validate(activeTab, form)
    setFieldErrors(errors)
    if (Object.keys(errors).length) return

    setSubmitting(true)
    try {
      if (activeTab === 'forgot') {
        const { message } = await api('/auth/forgot-password', { method: 'POST', body: { email: form.email.trim() } })
        setForgotSent(message)
        setSubmitting(false)
        return
      }
      if (activeTab === 'signin') {
        await login(form.email.trim(), form.password)
      } else {
        await register(form.username.trim(), form.email.trim(), form.password)
      }
      navigate('/home', { replace: true })
    } catch (err) {
      setFieldErrors(err.fields || {})
      setFormError(err.message)
      setSubmitting(false)
    }
  }

  // Error state + accessible link from each input to its error message.
  const fieldProps = (name) => ({
    'aria-invalid': fieldErrors[name] ? 'true' : undefined,
    'aria-describedby': fieldErrors[name] ? `${name}-error` : undefined,
  })
  const fieldError = (name) =>
    fieldErrors[name] ? (
      <span id={`${name}-error`} className="field__error">
        {fieldErrors[name]}
      </span>
    ) : null

  return (
    <div className="landing">

      {/* ── Vertical film strip ── */}
      <div className="filmstrip" aria-hidden="true">
        {Array.from({ length: 14 }).map((_, i) => (
          <div key={i} className="filmstrip__hole" />
        ))}
      </div>

      {/* ═══════════════════════════════════
          LEFT — Branding panel
      ═══════════════════════════════════ */}
      <div className="landing__left">

        {/* Ambient glow blobs */}
        <div className="glow glow--amber" aria-hidden="true" />
        <div className="glow glow--steel"  aria-hidden="true" />

        <div className="landing__content">

          {/* Logo */}
          <div className="brand">
            <span className="brand__icon" aria-hidden="true">◆</span>
            <span className="brand__name">CINILIST</span>
          </div>

          {/* Headline */}
          <h1 className="landing__headline">
            Your movies.<br />
            <span className="landing__headline--accent">Your story.</span>
          </h1>
          <p className="landing__sub">
            Track every film you've watched, build your watchlist,{' '}<br />
            and own your taste in cinema.
          </p>

          {/* Stacked poster cards */}
          <div
            className="poster-stack"
            aria-hidden="true"
            data-testid="poster-stack"
            onMouseEnter={posters.pause}
            onMouseLeave={posters.resume}
          >
            {posters.shown.map((p, i) => (
              <div
                key={`${i}-${p.title}`}
                className={`poster poster--${i}`}
                style={{ '--poster-bg': p.bg }}
              >
                <div className="poster__shine" />
                <div className="poster__content">
                  <span className="poster__genre">{p.genre}</span>
                  <span className="poster__title">{p.title}</span>
                  <span className="poster__year">{p.year}</span>
                </div>
              </div>
            ))}
          </div>

          {/* Three-word value props */}
          <div className="pillars">
            <div className="pillar">
              <span className="pillar__word">Track</span>
              <span className="pillar__desc">What you watch</span>
            </div>
            <div className="pillar__sep" />
            <div className="pillar">
              <span className="pillar__word">Rate</span>
              <span className="pillar__desc">Every film</span>
            </div>
            <div className="pillar__sep" />
            <div className="pillar">
              <span className="pillar__word">Discover</span>
              <span className="pillar__desc">What's next</span>
            </div>
          </div>

        </div>
      </div>

      {/* ═══════════════════════════════════
          RIGHT — Auth panel
      ═══════════════════════════════════ */}
      <div className="landing__right">
        <div className="auth-card">

          <div className="auth-card__header">
            <h2 className="auth-card__title">
              {activeTab === 'signin' ? 'Welcome back.' : activeTab === 'forgot' ? 'Forgot your password?' : 'Start tracking.'}
            </h2>
            <p className="auth-card__hint">
              {activeTab === 'signin'
                ? 'Sign in to your Cinilist account'
                : activeTab === 'forgot'
                  ? 'Enter your account’s email and we’ll send you a link to choose a new password.'
                  : 'Create your free Cinilist account'}
            </p>
          </div>

          {/* Tab switcher */}
          {activeTab !== 'forgot' && (
          <div className="auth-tabs" role="tablist">
            <button
              role="tab"
              aria-selected={activeTab === 'signin'}
              className={`auth-tab ${activeTab === 'signin' ? 'auth-tab--active' : ''}`}
              onClick={() => switchTab('signin')}
            >
              Sign In
            </button>
            <button
              role="tab"
              aria-selected={activeTab === 'register'}
              className={`auth-tab ${activeTab === 'register' ? 'auth-tab--active' : ''}`}
              onClick={() => switchTab('register')}
            >
              Register
            </button>
          </div>
          )}

          {/* Form */}
          <form className="auth-form" onSubmit={handleSubmit} noValidate>

            {formError && (
              <div className="auth-alert" role="alert">
                {formError}
              </div>
            )}

            {forgotSent && (
              <div className="auth-success" role="status">
                {forgotSent} Check your spam folder too.
              </div>
            )}

            {activeTab === 'register' && (
              <div className="field">
                <label htmlFor="username">Username</label>
                <input
                  id="username"
                  type="text"
                  name="username"
                  {...fieldProps('username')}
                  placeholder="cinephile42"
                  value={form.username}
                  onChange={handleChange}
                  autoComplete="username"
                  required
                />
                {fieldError('username')}
              </div>
            )}

            <div className="field">
              <label htmlFor="email">Email</label>
              <input
                id="email"
                type="email"
                name="email"
                {...fieldProps('email')}
                placeholder="you@example.com"
                value={form.email}
                onChange={handleChange}
                autoComplete="email"
                required
              />
              {fieldError('email')}
            </div>

            {activeTab !== 'forgot' && (
            <div className="field">
              <label htmlFor="password">Password</label>
              <input
                id="password"
                type="password"
                name="password"
                {...fieldProps('password')}
                placeholder="••••••••"
                value={form.password}
                onChange={handleChange}
                autoComplete={activeTab === 'signin' ? 'current-password' : 'new-password'}
                required
              />
              {fieldError('password')}
            </div>
            )}

            {activeTab === 'register' && (
              <div className="field">
                <label htmlFor="confirmPassword">Confirm Password</label>
                <input
                  id="confirmPassword"
                  type="password"
                  name="confirmPassword"
                  {...fieldProps('confirmPassword')}
                  placeholder="••••••••"
                  value={form.confirmPassword}
                  onChange={handleChange}
                  autoComplete="new-password"
                  required
                />
                {fieldError('confirmPassword')}
              </div>
            )}

            <button type="submit" className="auth-submit" disabled={submitting}>
              {submitting
                ? waking ? 'Waking up the server…' : 'Please wait…'
                : activeTab === 'signin' ? 'Sign In →' : activeTab === 'forgot' ? 'Send reset link →' : 'Create Account →'}
            </button>

          </form>

          {/* Switch CTA */}
          {activeTab === 'forgot' ? (
            <p className="auth-switch">
              Remembered it?{' '}
              <button type="button" className="auth-switch__btn" onClick={() => switchTab('signin')}>
                Back to sign in
              </button>
            </p>
          ) : (
          <p className="auth-switch">
            {activeTab === 'signin'
              ? "Don't have an account? "
              : 'Already have an account? '}
            <button
              type="button"
              className="auth-switch__btn"
              onClick={() => switchTab(activeTab === 'signin' ? 'register' : 'signin')}
            >
              {activeTab === 'signin' ? 'Register' : 'Sign In'}
            </button>
          </p>
          )}

          {activeTab === 'signin' && (
            <p className="auth-switch auth-switch--forgot">
              <button type="button" className="auth-switch__btn" onClick={() => switchTab('forgot')}>
                Forgot password?
              </button>
            </p>
          )}

          <div className="auth-install">
            <InstallApp />
          </div>

          <TmdbCredit />

        </div>
      </div>

    </div>
  )
}
