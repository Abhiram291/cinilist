import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../api'
import { useAuth } from '../context/AuthContext'
import './AdminPage.css'

const TABS = [
  { id: 'overview', label: 'Overview' },
  { id: 'users', label: 'Users' },
  { id: 'security', label: 'Security' },
  { id: 'health', label: 'Health' },
]

// ── formatting ──
const num = (n) => Number(n ?? 0).toLocaleString('en')
const mb = (bytes) => `${(bytes / 1024 / 1024).toFixed(1)} MB`
const dateTime = (iso) =>
  iso ? new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—'
function ago(iso) {
  if (!iso) return 'never'
  const s = Math.max(0, (Date.now() - new Date(iso)) / 1000)
  if (s < 60) return 'just now'
  if (s < 3600) return `${Math.floor(s / 60)} min ago`
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`
  return `${Math.floor(s / 86400)} d ago`
}
function duration(sec) {
  const h = Math.floor(sec / 3600)
  const m = Math.floor((sec % 3600) / 60)
  return h ? `${h} h ${m} min` : `${m} min`
}

// Loads one admin endpoint; reload() fetches again.
function useAdmin(path) {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const reload = useCallback(() => {
    setLoading(true)
    setError('')
    return api(path)
      .then(setData)
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false))
  }, [path])
  useEffect(() => {
    reload()
  }, [reload])
  return { data, error, loading, reload }
}

function Status({ error, loading, data }) {
  if (error) return <p className="admin__error" role="alert">{error}</p>
  if (loading && !data) return <p className="admin__muted">Loading…</p>
  return null
}

function Stat({ label, value, sub }) {
  return (
    <div className="admin-stat">
      <span className="admin-stat__label">{label}</span>
      <span className="admin-stat__value">{value}</span>
      {sub && <span className="admin-stat__sub">{sub}</span>}
    </div>
  )
}

// ── Overview ──
function Overview() {
  const { data, error, loading } = useAdmin('/admin/overview')
  return (
    <section aria-label="Overview">
      <Status {...{ data, error, loading }} />
      {data && (
        <>
          <div className="admin-stats">
            <Stat label="Users" value={num(data.users.total)} sub={`+${num(data.users.last7)} this week · +${num(data.users.last30)} in 30 days`} />
            <Stat label="Movies saved" value={num(data.movies.total)} sub={`+${num(data.movies.last7)} this week`} />
            <Stat label="Signed-in devices" value={num(data.activeSignIns.devices)} sub={`${num(data.activeSignIns.users)} users`} />
            <Stat label="Database" value={mb(data.database.bytes)} sub={`${data.database.percent}% of the free 1 GB`} />
          </div>
          <div className="admin-meter" aria-label={`Database ${data.database.percent}% full`}>
            <span style={{ width: `${Math.min(100, data.database.percent)}%` }} />
          </div>

          <div className="admin-grid">
            <div className="admin-card">
              <h3>Movies by status</h3>
              <ul className="admin-list">
                {Object.entries(data.movies.byStatus).map(([status, n]) => (
                  <li key={status}>
                    <span className={`admin-pill admin-pill--${status}`}>{status}</span>
                    <strong>{num(n)}</strong>
                  </li>
                ))}
              </ul>
            </div>
            <div className="admin-card">
              <h3>Most added</h3>
              {data.topMovies.length ? (
                <ol className="admin-list admin-list--numbered">
                  {data.topMovies.map((m) => (
                    <li key={m.tmdbId}>
                      <span>{m.title}</span>
                      <strong>{m.count}</strong>
                    </li>
                  ))}
                </ol>
              ) : (
                <p className="admin__muted">No movies yet.</p>
              )}
            </div>
          </div>
        </>
      )}
    </section>
  )
}

// ── Users ──
function Users() {
  const [q, setQ] = useState('')
  const [search, setSearch] = useState('')
  const { data, error, loading, reload } = useAdmin(`/admin/users?q=${encodeURIComponent(search)}`)
  const [confirm, setConfirm] = useState(null) // { user, action }
  const [result, setResult] = useState(null) // { kind, user, password? }
  const [busy, setBusy] = useState(false)
  const [actionError, setActionError] = useState('')

  useEffect(() => {
    const t = setTimeout(() => setSearch(q.trim()), 300)
    return () => clearTimeout(t)
  }, [q])

  const run = async () => {
    const { user, action } = confirm
    setBusy(true)
    setActionError('')
    try {
      const data = await api(`/admin/users/${user.id}/${action}`, { method: 'POST' })
      setResult({ kind: action, user, password: data?.password })
      setConfirm(null)
      reload()
    } catch (err) {
      setActionError(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <section aria-label="Users">
      <div className="admin-toolbar">
        <input
          type="search"
          className="admin-input"
          placeholder="Search username or email"
          aria-label="Search users"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        {data && <span className="admin__muted">{data.users.length} shown</span>}
      </div>

      {result && (
        <div className="admin-notice" role="status">
          {result.kind === 'temp-password' ? (
            <>
              <p>
                Temporary password for <strong>{result.user.username}</strong>. It's shown <strong>only now</strong>: send it to
                them privately. They've been signed out everywhere.
              </p>
              <div className="admin-secret">
                <code data-testid="temp-password">{result.password}</code>
                <button type="button" className="admin-btn" onClick={() => navigator.clipboard?.writeText(result.password)}>
                  Copy
                </button>
              </div>
            </>
          ) : (
            <p>
              <strong>{result.user.username}</strong> has been signed out on every device.
            </p>
          )}
          <button type="button" className="admin-btn admin-btn--quiet" onClick={() => setResult(null)}>
            Dismiss
          </button>
        </div>
      )}

      <Status {...{ data, error, loading }} />
      {data && (
        <div className="admin-table-wrap">
          <table className="admin-table">
            <thead>
              <tr>
                <th>User</th>
                <th>Joined</th>
                <th>Movies</th>
                <th>Last active</th>
                <th>Devices</th>
                <th><span className="visually-hidden">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {data.users.map((u) => (
                <tr key={u.id} data-testid="admin-user-row">
                  <td data-label="User">
                    <span className="admin-user">
                      {u.username}
                      {u.isAdmin && <span className="admin-badge">admin</span>}
                    </span>
                    <span className="admin__muted admin-email">{u.email}</span>
                  </td>
                  <td data-label="Joined">{dateTime(u.createdAt)}</td>
                  <td data-label="Movies">{num(u.movies)}</td>
                  <td data-label="Last active" title={dateTime(u.lastActive)}>{ago(u.lastActive)}</td>
                  <td data-label="Devices">{u.devices}</td>
                  <td className="admin-actions">
                    <button type="button" className="admin-btn" onClick={() => setConfirm({ user: u, action: 'sign-out' })}>
                      Sign out everywhere
                    </button>
                    <button type="button" className="admin-btn" onClick={() => setConfirm({ user: u, action: 'temp-password' })}>
                      Temporary password
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!data.users.length && <p className="admin__muted">No users match.</p>}
        </div>
      )}

      {confirm && (
        <div className="admin-dialog-backdrop">
          <div className="admin-dialog" role="dialog" aria-modal="true" aria-labelledby="admin-confirm-title">
            <h3 id="admin-confirm-title">
              {confirm.action === 'sign-out' ? 'Sign out everywhere?' : 'Set a temporary password?'}
            </h3>
            <p>
              {confirm.action === 'sign-out' ? (
                <>
                  <strong>{confirm.user.username}</strong> will be signed out on every device and has to sign in again.
                </>
              ) : (
                <>
                  <strong>{confirm.user.username}</strong>'s password will be replaced with a random one, and they'll be signed
                  out everywhere. Their old password stops working.
                </>
              )}
            </p>
            {actionError && <p className="admin__error" role="alert">{actionError}</p>}
            <div className="admin-dialog__buttons">
              <button type="button" className="admin-btn admin-btn--quiet" onClick={() => setConfirm(null)} disabled={busy}>
                Cancel
              </button>
              <button type="button" className="admin-btn admin-btn--primary" onClick={run} disabled={busy}>
                {busy ? 'Working…' : confirm.action === 'sign-out' ? 'Yes, sign out' : 'Yes, set password'}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  )
}

// ── Security events ──
const EVENT_TONE = {
  login_failed: 'warn',
  register_email_taken: 'info',
  rate_limited: 'warn',
  token_invalid: 'warn',
  token_expired: 'info',
  refresh_token_reuse: 'bad',
  csrf_header_missing: 'bad',
  proxy_secret_invalid: 'bad',
  admin_denied: 'bad',
  admin_action: 'info',
  server_error: 'bad',
  breach_check_unavailable: 'info',
}

function Security() {
  const [event, setEvent] = useState('')
  const [ip, setIp] = useState('')
  const [since, setSince] = useState('7d')
  const path = `/admin/events?since=${since}&event=${encodeURIComponent(event)}&ip=${encodeURIComponent(ip)}`
  const { data, error, loading, reload } = useAdmin(path)

  return (
    <section aria-label="Security events">
      {data?.counts?.length > 0 && (
        <div className="admin-chips" aria-label="Events in the last 7 days">
          {data.counts.map((c) => (
            <button
              type="button"
              key={c.event}
              className={`admin-chip admin-chip--${EVENT_TONE[c.event] ?? 'info'} ${event === c.event ? 'admin-chip--active' : ''}`}
              onClick={() => setEvent(event === c.event ? '' : c.event)}
              aria-pressed={event === c.event}
            >
              {c.event} <strong>{c.last24h}</strong>
              <span className="admin__muted"> / {c.last7d}</span>
            </button>
          ))}
        </div>
      )}

      <div className="admin-toolbar">
        <select className="admin-input" aria-label="Time range" value={since} onChange={(e) => setSince(e.target.value)}>
          <option value="1h">Last hour</option>
          <option value="24h">Last 24 hours</option>
          <option value="7d">Last 7 days</option>
          <option value="30d">Last 30 days</option>
        </select>
        <input
          className="admin-input"
          aria-label="Filter by IP"
          placeholder="Filter by IP"
          value={ip}
          onChange={(e) => setIp(e.target.value.trim())}
        />
        {event && (
          <button type="button" className="admin-btn admin-btn--quiet" onClick={() => setEvent('')}>
            Clear “{event}”
          </button>
        )}
        <button type="button" className="admin-btn" onClick={reload}>
          Refresh
        </button>
      </div>
      <p className="admin__muted admin__hint">Chips show the last 24 hours / 7 days; tap one to filter. Events are kept for 30 days.</p>

      <Status {...{ data, error, loading }} />
      {data && (
        <ul className="admin-events">
          {data.events.map((e) => (
            <li key={e.id} className={`admin-event admin-event--${EVENT_TONE[e.event] ?? 'info'}`} data-testid="admin-event">
              <span className="admin-event__time">{dateTime(e.time)}</span>
              <span className="admin-event__name">{e.event}</span>
              <button type="button" className="admin-event__ip" onClick={() => setIp(e.ip)} title="Show only this IP">
                {e.ip || '—'}
              </button>
              <span className="admin-event__path">
                {e.method} {e.path}
              </span>
              {e.details && Object.keys(e.details).length > 0 && (
                <span className="admin-event__details">
                  {Object.entries(e.details)
                    .map(([k, v]) => `${k}: ${typeof v === 'object' ? JSON.stringify(v) : v}`)
                    .join(' · ')}
                </span>
              )}
            </li>
          ))}
          {!data.events.length && <li className="admin__muted">No events in this range.</li>}
        </ul>
      )}
    </section>
  )
}

// ── Health ──
function Health() {
  const { data, error, loading, reload } = useAdmin('/admin/health')
  const row = (name, ok, detail) => (
    <li className="admin-health">
      <span className={`admin-dot ${ok ? 'admin-dot--ok' : 'admin-dot--bad'}`} aria-hidden="true" />
      <span className="admin-health__name">{name}</span>
      <span className="admin-health__state">{ok ? 'OK' : 'Problem'}</span>
      <span className="admin__muted">{detail}</span>
    </li>
  )
  return (
    <section aria-label="System health">
      <div className="admin-toolbar">
        <button type="button" className="admin-btn" onClick={reload} disabled={loading}>
          {loading ? 'Checking…' : 'Check again'}
        </button>
      </div>
      <Status {...{ data, error, loading }} />
      {data && (
        <ul className="admin-card admin-list">
          {row('API', data.api.ok, `up ${duration(data.api.uptimeSeconds)} · version ${data.api.version} · Node ${data.api.node}`)}
          {row('Database', data.database.ok, `${data.database.ms} ms round trip`)}
          {row('TMDB', data.tmdb.ok, data.tmdb.ok ? `${data.tmdb.ms} ms` : data.tmdb.error)}
        </ul>
      )}
      <p className="admin__muted admin__hint">
        The API sleeps after 15 quiet minutes on Render's free plan, so a low uptime is normal.
      </p>
    </section>
  )
}

export default function AdminPage() {
  const { user } = useAuth()
  const [tab, setTab] = useState('overview')

  return (
    <div className="admin">
      <header className="admin__top">
        <span className="admin__brand">
          <span aria-hidden="true">◆</span> CINILIST <span className="admin__tag">ADMIN</span>
        </span>
        <div className="admin__user">
          <span>{user.username}</span>
          <Link to="/home" className="admin-btn">← Back to my movies</Link>
        </div>
      </header>

      <nav className="admin-tabs" role="tablist" aria-label="Admin sections">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            className={`admin-tab ${tab === t.id ? 'admin-tab--active' : ''}`}
            onClick={() => setTab(t.id)}
          >
            {t.label}
          </button>
        ))}
      </nav>

      <main className="admin__body">
        {tab === 'overview' && <Overview />}
        {tab === 'users' && <Users />}
        {tab === 'security' && <Security />}
        {tab === 'health' && <Health />}
      </main>
    </div>
  )
}
