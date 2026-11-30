import { useAuth } from '../context/AuthContext'

// Shown while the free-plan API wakes up (it sleeps after 15 quiet minutes).
export default function ServerWaking() {
  const { waking } = useAuth()
  if (!waking) return null
  return (
    <div className="server-waking" role="status">
      <span className="server-waking__dot" aria-hidden="true" />
      Waking up the server… This can take up to a minute after a quiet spell.
    </div>
  )
}
