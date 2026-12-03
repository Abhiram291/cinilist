import { createContext, useContext, useEffect, useState } from 'react'
import { api, refreshSession, setAccessToken, setOnSessionEnded, setOnWaking } from '../api'

const AuthContext = createContext(null)

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null)
  // true while we check for an existing session (refresh cookie) on first load
  const [loading, setLoading] = useState(true)
  // true while the free-plan API is waking up from sleep
  const [waking, setWaking] = useState(false)

  useEffect(() => {
    // Session can't be renewed any more → back to the sign-in page.
    setOnSessionEnded(() => setUser(null))
    setOnWaking(setWaking)

    // Tokens used to be kept in localStorage (before SEC-006); remove any leftover.
    try {
      localStorage.removeItem('cinilist_token')
    } catch {}

    // Restore the session from the refresh cookie, if there is one.
    refreshSession()
      .then(({ user }) => setUser(user))
      .catch(() => {}) // no session: stay signed out
      .finally(() => setLoading(false))
  }, [])

  const handleAuth = ({ token, user }) => {
    setAccessToken(token)
    setUser(user)
    return user
  }

  const login = (email, password) =>
    api('/auth/login', { method: 'POST', body: { email, password } }).then(handleAuth)

  const register = (username, email, password) =>
    api('/auth/register', { method: 'POST', body: { username, email, password } }).then(handleAuth)

  // Revokes this device's refresh token on the server, then forgets the access
  // token here. Signs out locally even if the call fails.
  const logout = async () => {
    try {
      await api('/auth/logout', { method: 'POST' })
    } catch {}
    setAccessToken(null)
    setUser(null)
  }

  // Forget the session on this device only (after the server already ended it).
  const signOutHere = () => {
    setAccessToken(null)
    setUser(null)
  }

  // My account page. Changing the password signs every other device out; this
  // one gets a fresh sign-in from the server.
  const changePassword = async (currentPassword, newPassword) => {
    const { token } = await api('/account/password', { method: 'POST', body: { currentPassword, newPassword } })
    setAccessToken(token)
  }

  const logoutEverywhere = async () => {
    await api('/auth/logout-all', { method: 'POST' })
    signOutHere()
  }

  const deleteAccount = async (password) => {
    await api('/account', { method: 'DELETE', body: { password } })
    signOutHere()
  }

  return (
    <AuthContext.Provider
      value={{ user, loading, waking, login, register, logout, changePassword, logoutEverywhere, deleteAccount }}
    >
      {children}
    </AuthContext.Provider>
  )
}

export const useAuth = () => useContext(AuthContext)
