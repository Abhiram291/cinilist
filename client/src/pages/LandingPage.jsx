import { useState } from 'react'
import { Navigate, useNavigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { api } from '../api'
import TmdbCredit from '../components/TmdbCredit'
import InstallApp from '../components/InstallApp'
import './LandingPage.css'

/* ── Mock posters — will be replaced with real TMDB data later ── */
const MOCK_POSTERS = [
  {
    title: 'OPPENHEIMER',
    year: '2023',
    genre: 'Drama · History',
    bg: 'linear-gradient(160deg, #2E1E2A 0%, #4A2838 100%)',
  },
  {
    title: 'DUNE: PART TWO',
    year: '2024',
    genre: 'Sci-Fi · Epic',
    bg: 'linear-gradient(160deg, #1A2535 0%, #2E3F52 100%)',
  },
  {
    title: 'POOR THINGS',
    year: '2023',
    genre: 'Fantasy · Dark Comedy',
    bg: 'linear-gradient(160deg, #2D2518 0%, #463A28 100%)',
  },
]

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
          <div className="poster-stack" aria-hidden="true">
            {MOCK_POSTERS.map((p, i) => (
              <div
                key={p.title}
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
              <div className="field__label-row">
                <label htmlFor="password">Password</label>
                {activeTab === 'signin' && (
                  <button type="button" className="field__link" onClick={() => switchTab('forgot')}>
                    Forgot password?
                  </button>
                )}
              </div>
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

          <div className="auth-install">
            <InstallApp />
          </div>

          <TmdbCredit />

        </div>
      </div>

    </div>
  )
}
