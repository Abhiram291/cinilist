import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { installMode, promptInstall, subscribe } from '../lib/install'
import './InstallApp.css'

// "Install the app" link. Android/desktop Chrome: opens the browser's own
// install dialog. iPhone/iPad: Apple doesn't let websites do that, so it opens a
// short guide to Share → "Add to Home Screen". Hidden when there's nothing to
// offer (already installed, or a browser that can't install).
export default function InstallApp({ className = '' }) {
  const mode = useSyncExternalStore(subscribe, installMode, () => null)
  const [guide, setGuide] = useState(false)

  if (!mode) return null

  const onClick = () => (mode === 'prompt' ? promptInstall() : setGuide(true))

  return (
    <>
      <button type="button" className={`install-link ${className}`} onClick={onClick} data-testid="install-app">
        <span className="install-link__icon" aria-hidden="true">
          <PhoneIcon />
        </span>
        Get the Cinilist app
      </button>
      {guide && <IosGuide onClose={() => setGuide(false)} />}
    </>
  )
}

function IosGuide({ onClose }) {
  const closeRef = useRef(null)
  // iPads since iPadOS 13 say "Macintosh"; only a touch screen gives them away.
  const iPad = /iPad/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1)

  useEffect(() => {
    closeRef.current?.focus()
    const onKey = (e) => e.key === 'Escape' && onClose()
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])

  return (
    <div className="install-guide" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="install-guide__sheet" role="dialog" aria-modal="true" aria-labelledby="install-title">
        <img className="install-guide__icon" src="/icons/apple-touch-icon.png" alt="" width="56" height="56" />
        <h2 id="install-title" className="install-guide__title">Add Cinilist to your Home Screen</h2>
        <p className="install-guide__lead">Apple only allows this from the Share menu. Three taps:</p>
        <ol className="install-guide__steps">
          <li>
            <span className="install-guide__num">1</span>
            <span>
              Tap the <b>Share</b> button <ShareIcon /> {iPad ? 'at the top of Safari' : 'in Safari’s toolbar (at the bottom, or top on some iPhones)'}.
            </span>
          </li>
          <li>
            <span className="install-guide__num">2</span>
            <span>
              Scroll down and tap <b>Add to Home Screen</b> <AddIcon />.
            </span>
          </li>
          <li>
            <span className="install-guide__num">3</span>
            <span>
              Tap <b>Add</b>. Cinilist appears on your Home Screen like any other app.
            </span>
          </li>
        </ol>
        <p className="install-guide__note">
          Opening it the first time, sign in once more: the app keeps its own sign-in, separate from Safari.
        </p>
        <button ref={closeRef} type="button" className="install-guide__close" onClick={onClose}>
          Got it
        </button>
      </div>
    </div>
  )
}

const PhoneIcon = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
    <rect x="6" y="2" width="12" height="20" rx="2.5" />
    <path d="M11 18h2" />
  </svg>
)

// Apple's Share symbol: a box with an arrow pointing up.
const ShareIcon = () => (
  <svg className="install-guide__glyph" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-label="Share icon" role="img">
    <path d="M12 3v12M8 7l4-4 4 4" />
    <path d="M7 10H6a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-7a2 2 0 0 0-2-2h-1" />
  </svg>
)

const AddIcon = () => (
  <svg className="install-guide__glyph" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-label="Add icon" role="img">
    <rect x="4" y="4" width="16" height="16" rx="3" />
    <path d="M12 8v8M8 12h8" />
  </svg>
)
