import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../api'
import PageShell from '../components/PageShell'

// The emailed link is /reset-password#token=… . The token is read once, then
// the #fragment is removed from the address bar so it doesn't stay in the
// history or show up in a screenshot.
const readToken = () => new URLSearchParams(window.location.hash.slice(1)).get('token') ?? ''

export default function ResetPasswordPage() {
  const [token] = useState(readToken)
  useEffect(() => {
    if (window.location.hash) window.history.replaceState(null, '', window.location.pathname)
  }, [])
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [errors, setErrors] = useState({})
  const [formError, setFormError] = useState('')
  const [done, setDone] = useState('')
  const [saving, setSaving] = useState(false)

  const submit = async (e) => {
    e.preventDefault()
    setFormError('')
    const errs = {}
    if (password.length < 10 || password.length > 72) errs.password = 'Password must be 10–72 characters'
    if (confirm !== password) errs.confirm = 'Passwords do not match'
    setErrors(errs)
    if (Object.keys(errs).length) return
    setSaving(true)
    try {
      const { message } = await api('/auth/reset-password', { method: 'POST', body: { token, password } })
      setDone(message)
    } catch (err) {
      const fields = err.fields ?? {}
      setErrors(fields)
      setFormError(Object.keys(fields).length ? '' : err.message)
    } finally {
      setSaving(false)
    }
  }

  const field = (name, label, value, set) => (
    <div className="form__field">
      <label htmlFor={`reset-${name}`}>{label}</label>
      <input
        id={`reset-${name}`}
        type="password"
        autoComplete="new-password"
        value={value}
        onChange={(e) => set(e.target.value)}
        aria-invalid={errors[name] ? 'true' : undefined}
        aria-describedby={errors[name] ? `reset-${name}-error` : undefined}
      />
      {errors[name] && <span id={`reset-${name}-error`} className="form__error">{errors[name]}</span>}
    </div>
  )

  return (
    <PageShell title="Choose a new password" back={false}>
      <div className="card">
        {!token ? (
          <p className="note note--bad" role="alert">
            This page needs the link from your email. <Link to="/" className="page__link">Ask for a new one</Link>.
          </p>
        ) : done ? (
          <div className="form">
            <p className="note note--ok" role="status">{done}</p>
            <div className="form__actions">
              <Link to="/" className="btn btn--primary">Sign in</Link>
            </div>
          </div>
        ) : (
          <form className="form" onSubmit={submit} noValidate>
            <p className="card__text">
              10–72 characters. Passwords found in data breaches are refused. You’ll be signed out on every device.
            </p>
            {formError && (
              <p className="note note--bad" role="alert">
                {formError} <Link to="/" className="page__link">Ask for a new link</Link>.
              </p>
            )}
            {field('password', 'New password', password, setPassword)}
            {field('confirm', 'Confirm new password', confirm, setConfirm)}
            <div className="form__actions">
              <button type="submit" className="btn btn--primary" disabled={saving}>
                {saving ? 'Saving…' : 'Set new password'}
              </button>
            </div>
          </form>
        )}
      </div>
    </PageShell>
  )
}
