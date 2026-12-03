import { Link } from 'react-router-dom'
import '../pages/Page.css'

/* Frame for the smaller pages (account, stats, reset password): brand,
   a way back to the dashboard, and a page title. */
export default function PageShell({ title, intro, back = true, children }) {
  return (
    <div className="page">
      <header className="page__top">
        <Link to={back ? '/home' : '/'} className="page__brand">
          <span aria-hidden="true">◆</span> CINILIST
        </Link>
        {back && (
          <Link to="/home" className="page__back">
            ← My movies
          </Link>
        )}
      </header>
      <main className="page__body">
        <h1 className="page__title">{title}</h1>
        {intro && <p className="page__intro">{intro}</p>}
        {children}
      </main>
    </div>
  )
}
