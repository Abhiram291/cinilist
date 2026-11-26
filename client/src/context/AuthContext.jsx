import { createContext, useContext, useEffect, useState } from 'react'
import { api, getToken, setToken, clearToken } from '../api'

const AuthContext = createContext(null)

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null)
  // true while we check a saved token on first load
  const [loading, setLoading] = useState(() => Boolean(getToken()))

  useEffect(() => {
    if (!getToken()) return
    api('/auth/me')
      .then(({ user }) => setUser(user))
      .catch(() => clearToken()) // expired or invalid token
      .finally(() => setLoading(false))
  }, [])

  const handleAuth = ({ token, user }) => {
    setToken(token)
    setUser(user)
    return user
  }

  const login = (email, password) =>
    api('/auth/login', { method: 'POST', body: { email, password } }).then(handleAuth)

  const register = (username, email, password) =>
    api('/auth/register', { method: 'POST', body: { username, email, password } }).then(handleAuth)

  const logout = () => {
    clearToken()
    setUser(null)
  }

  return (
    <AuthContext.Provider value={{ user, loading, login, register, logout }}>
      {children}
    </AuthContext.Provider>
  )
}

export const useAuth = () => useContext(AuthContext)
