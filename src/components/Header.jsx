import { useContext } from 'react'
import { NavLink, useLocation } from 'react-router-dom'
import { AppContext } from '../context/AppContext'
import { Sun, Moon, LogOut } from 'lucide-react'

const NAV = [
  { to: '/', label: 'Transcribe', end: true },
  { to: '/library', label: 'Library' },
  { to: '/meetings', label: 'Meetings' },
  { to: '/settings/platform', label: 'Settings', match: '/settings' },
]

/** Small, honest server indicator. Its text is the status; colour only reinforces it. */
export function StatusPill({ server }) {
  return (
    <div className="status-pill" data-state={server.state} role="status" aria-live="polite" title={server.detail || server.label}>
      <span className="status-dot" aria-hidden="true" />
      <span>{server.label}</span>
    </div>
  )
}

export default function Header() {
  const { theme, toggleTheme, user, authRequired, signOut, server } = useContext(AppContext)
  const { pathname } = useLocation()

  return (
    <header className="site-header">
      <div className="site-header-inner">
        <NavLink to="/" className="brand" aria-label="Semaje home">
          <span className="brand-mark" aria-hidden="true">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M5 15c2.8-6 6-9 9.5-9C17.2 6 19 7.7 19 10c0 2.6-2.3 4-5.3 3.4" />
              <path d="M4 18c3.7-2 7.1-2.8 10.3-2.3 2.2.3 4 1.2 5.5 2.8" />
            </svg>
          </span>
          <span className="brand-name">Semaje</span>
        </NavLink>
        <nav className="site-nav" aria-label="Main">
          {NAV.map(item => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={({ isActive }) => `site-nav-link ${isActive || (item.match && pathname.startsWith(item.match)) ? 'is-active' : ''}`}
            >
              {item.label}
            </NavLink>
          ))}
        </nav>
        <div className="site-header-tools">
          <StatusPill server={server} />
          <button type="button" onClick={toggleTheme} className="icon-button" aria-label={theme === 'dark' ? 'Use light theme' : 'Use dark theme'} title={theme === 'dark' ? 'Light theme' : 'Dark theme'}>
            {theme === 'dark' ? <Sun size={16} aria-hidden="true" /> : <Moon size={16} aria-hidden="true" />}
          </button>
          {authRequired && user && (
            <button type="button" onClick={signOut} className="icon-button" aria-label="Sign out" title="Sign out">
              <LogOut size={16} aria-hidden="true" />
            </button>
          )}
        </div>
      </div>
    </header>
  )
}
