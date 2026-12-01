import { Navigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'

// Only shows the admin page to admins; everyone else goes to /home (or / if
// signed out). This only hides the page: the server checks users.is_admin on
// every /api/admin request.
export default function AdminRoute({ children }) {
  const { user, loading } = useAuth()
  if (loading) return null
  if (!user) return <Navigate to="/" replace />
  if (!user.isAdmin) return <Navigate to="/home" replace />
  return children
}
