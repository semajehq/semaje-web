import { NavLink } from 'react-router-dom'
import { Activity, Database, HardDrive, KeyRound, Route, Users } from 'lucide-react'

// One list of Settings sections, shown on every Settings page so people can move between
// sections directly instead of going back to the workspace page first.
export const SETTINGS_SECTIONS = [
  { to: '/settings/platform', label: 'Workspace', icon: Users },
  { to: '/settings/models', label: 'Speech models', icon: HardDrive },
  { to: '/settings/intelligence', label: 'Local AI', icon: Database },
  { to: '/settings/api-keys', label: 'API keys', icon: KeyRound },
  { to: '/settings/integrations', label: 'Integrations', icon: Route },
  { to: '/settings/observability', label: 'Activity and logs', icon: Activity },
]

export default function SettingsNav() {
  return (
    <nav className="settings-links settings-sections" aria-label="Settings sections">
      {SETTINGS_SECTIONS.map(({ to, label, icon: Icon }) => (
        <NavLink key={to} to={to} className={({ isActive }) => (isActive ? 'is-current' : undefined)}>
          <Icon size={15} aria-hidden="true" /><span>{label}</span>
        </NavLink>
      ))}
    </nav>
  )
}

export function SettingsLayout({ children }) {
  return (
    <div className="settings-layout">
      <div className="settings-layout-nav"><SettingsNav /></div>
      {children}
    </div>
  )
}
