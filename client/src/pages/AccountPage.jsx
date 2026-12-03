import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { api } from '../api'
import { useAuth } from '../context/AuthContext'
import PageShell from '../components/PageShell'

const joined = (iso) =>
  iso ? new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }) : '—'

function PasswordInput({ id, label, value, onChange, error, autoComplete }) {
  return (
    <div className="form__field">
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        type="password"
        autoComplete={autoComplete}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-invalid={error ? 'true' : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
      />
      {error && <span id={`${id}-error`} className="form__error">{error}</span>}
    </div>
  )
}

function ChangePassword() {
  const { changePassword } = useAuth()
  const [form, setForm] = useState({ current: '', next: '', confirm: '' })
  const [errors, setErrors] = useState({})
  const [message, setMessage] = useState(null)
  const [saving, setSaving] = useState(false)
  const set = (k) => (v) => setForm((f) => ({ ...f, [k]: v }))

  const submit = async (e) => {
    e.preventDefault()
    setMessage(null)
    const errs = {}
    if (!form.current) errs.current = 'Enter your current password'
    if (form.next.length < 10 || form.next.length > 72) errs.next = 'Password must be 10–72 characters'
    if (form.confirm !== form.next) errs.confirm = 'Passwords do not match'
    setErrors(errs)
    if (Object.keys(errs).length) return
    setSaving(true)
    try {
      await changePassword(form.current, form.next)
      setForm({ current: '', next: '', confirm: '' })
      setMessage({ ok: true, text: 'Password changed. Every other device has been signed out.' })
    } catch (err) {
      const f = err.fields ?? {}
      setErrors({ current: f.currentPassword, next: f.newPassword })
      if (!f.currentPassword && !f.newPassword) setMessage({ ok: false, text: err.message })
    } finally {
      setSaving(false)
    }
  }

  return (
    <section className="card" aria-labelledby="pw-title">
      <h2 id="pw-title" className="card__title">Change password</h2>
      <p className="card__text">
        10–72 characters; passwords found in data breaches are refused. Other devices will be signed out.
      </p>
      <form className="form" onSubmit={submit} noValidate>
        {message && (
          <p className={`note ${message.ok ? 'note--ok' : 'note--bad'}`} role={message.ok ? 'status' : 'alert'}>
            {message.text}
          </p>
        )}
        <PasswordInput id="pw-current" label="Current password" value={form.current} onChange={set('current')} error={errors.current} autoComplete="current-password" />
        <PasswordInput id="pw-new" label="New password" value={form.next} onChange={set('next')} error={errors.next} autoComplete="new-password" />
        <PasswordInput id="pw-confirm" label="Confirm new password" value={form.confirm} onChange={set('confirm')} error={errors.confirm} autoComplete="new-password" />
        <div className="form__actions">
          <button type="submit" className="btn btn--primary" disabled={saving}>
            {saving ? 'Saving…' : 'Change password'}
          </button>
        </div>
      </form>
    </section>
  )
}

function SignOutEverywhere() {
  const { logoutEverywhere } = useAuth()
  const navigate = useNavigate()
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const go = async () => {
    setBusy(true)
    setError('')
    try {
      await logoutEverywhere()
      navigate('/', { replace: true })
    } catch (err) {
      setError(err.message)
      setBusy(false)
    }
  }

  return (
    <section className="card" aria-labelledby="out-title">
      <h2 id="out-title" className="card__title">Sign out everywhere</h2>
      <p className="card__text">
        Signs you out on every phone, tablet and computer, including this one. Useful if you signed in on a device
        you no longer use, or think someone else has access.
      </p>
      {error && <p className="note note--bad" role="alert">{error}</p>}
      {!confirming ? (
        <button type="button" className="btn" onClick={() => setConfirming(true)}>
          Sign out everywhere
        </button>
      ) : (
        <div className="confirm">
          <p>Sign out on every device, including this one?</p>
          <div className="form__actions">
            <button type="button" className="btn btn--primary" onClick={go} disabled={busy}>
              {busy ? 'Signing out…' : 'Yes, sign out everywhere'}
            </button>
            <button type="button" className="btn" onClick={() => setConfirming(false)} disabled={busy}>
              Cancel
            </button>
          </div>
        </div>
      )}
    </section>
  )
}

function DownloadData({ username }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const download = async () => {
    setBusy(true)
    setError('')
    try {
      const data = await api('/account/export')
      const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }))
      const a = document.createElement('a')
      a.href = url
      a.download = `cinilist-${username}.json`
      document.body.append(a)
      a.click()
      a.remove()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="card" aria-labelledby="data-title">
      <h2 id="data-title" className="card__title">Download my data</h2>
      <p className="card__text">
        A JSON file with your account details and every movie in your library: status, rating, review and dates.
        Your password is never included.
      </p>
      {error && <p className="note note--bad" role="alert">{error}</p>}
      <button type="button" className="btn" onClick={download} disabled={busy}>
        {busy ? 'Preparing…' : 'Download my data'}
      </button>
    </section>
  )
}

function DeleteAccount({ isAdmin }) {
  const { deleteAccount } = useAuth()
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const go = async (e) => {
    e.preventDefault()
    if (!password) return setError('Enter your password')
    setBusy(true)
    setError('')
    try {
      await deleteAccount(password)
      navigate('/', { replace: true })
    } catch (err) {
      setError(err.fields?.currentPassword || err.message)
      setBusy(false)
    }
  }

  return (
    <section className="card card--danger" aria-labelledby="del-title">
      <h2 id="del-title" className="card__title">Delete my account</h2>
      <p className="card__text">
        Permanently deletes your account and your whole library, ratings and reviews included. This can’t be undone,
        so download your data first if you want a copy.
        {isAdmin && ' This is the admin account: deleting it removes your admin access too.'}
      </p>
      {!open ? (
        <button type="button" className="btn btn--danger" onClick={() => setOpen(true)}>
          Delete my account…
        </button>
      ) : (
        <form className="confirm" onSubmit={go} noValidate>
          <p>To confirm, enter your password. Your account and library will be deleted straight away.</p>
          <PasswordInput id="del-password" label="Password" value={password} onChange={setPassword} error={error} autoComplete="current-password" />
          <div className="form__actions">
            <button type="submit" className="btn btn--danger-solid" disabled={busy}>
              {busy ? 'Deleting…' : 'Delete my account forever'}
            </button>
            <button type="button" className="btn" onClick={() => { setOpen(false); setPassword(''); setError('') }} disabled={busy}>
              Cancel
            </button>
          </div>
        </form>
      )}
    </section>
  )
}

export default function AccountPage() {
  const { user } = useAuth()
  return (
    <PageShell title="My account">
      <section className="card" aria-labelledby="profile-title">
        <h2 id="profile-title" className="card__title">Your details</h2>
        <dl className="facts">
          <dt>Username</dt>
          <dd>{user.username}</dd>
          <dt>Email</dt>
          <dd>{user.email}</dd>
          <dt>Member since</dt>
          <dd>{joined(user.createdAt)}</dd>
        </dl>
      </section>
      <ChangePassword />
      <SignOutEverywhere />
      <DownloadData username={user.username} />
      <DeleteAccount isAdmin={user.isAdmin} />
    </PageShell>
  )
}
