import { Component, useContext, useEffect } from 'react'
import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom'
import { AppContext, AppProvider } from './context/AppContext'
import Header from './components/Header'
import Footer from './components/Footer'
import { ServerNotice } from './components/ui/States'
import LoginPage from './components/auth/LoginPage'
import SsoCallbackPage from './components/auth/SsoCallbackPage'
import InviteAcceptPage from './components/auth/InviteAcceptPage'
import LibraryPage from './components/library/LibraryPage'
import TranscriptDetailPage from './components/library/TranscriptDetailPage'
import SharePage from './components/library/SharePage'
import ApiKeysPage from './components/settings/ApiKeysPage'
import PlatformSettingsPage from './components/settings/PlatformSettingsPage'
import ModelManagerPage from './components/settings/ModelManagerPage'
import IntelligenceSettingsPage from './components/settings/IntelligenceSettingsPage'
import IntegrationsPage from './components/settings/IntegrationsPage'
import ObservabilityPage from './components/settings/ObservabilityPage'
import { SettingsLayout } from './components/settings/SettingsNav'
import MeetingsPage from './components/meetings/MeetingsPage'
import OnboardingPage from './components/onboarding/OnboardingPage'
import TranscribeScreen from './components/capture/TranscribeScreen'

/** A bug in one screen shows a message and a way out instead of a blank page. */
class ScreenBoundary extends Component {
  constructor(props) { super(props); this.state = { error: null } }
  static getDerivedStateFromError(error) { return { error } }
  componentDidCatch(error, info) { console.error('[semaje-web] screen crashed', error, info?.componentStack) }
  componentDidUpdate(prev) { if (prev.resetKey !== this.props.resetKey && this.state.error) this.setState({ error: null }) }
  render() {
    if (!this.state.error) return this.props.children
    return (
      <main className="page">
        <div className="state-card tone-error" role="alert">
          <div className="state-copy">
            <strong>This screen hit a problem</strong>
            <p>Something in the app went wrong while showing this page. Reloading usually fixes it; if it keeps happening, the browser console has the details.</p>
          </div>
          <button type="button" className="quiet-button" onClick={() => window.location.reload()}>Reload</button>
        </div>
      </main>
    )
  }
}

function RequireAuth({ children }) {
  const { user, authReady, authRequired } = useContext(AppContext)
  const location = useLocation()
  if (!authReady) return null
  if (authRequired && !user) return <Navigate to="/login" state={{ from: location }} replace />
  return children
}

// Onboarding is optional: the first visit goes straight to Transcribe.
function RequireOnboarding({ children }) { return children }

function Shell({ children }) {
  const { pathname } = useLocation()
  useEffect(() => { window.scrollTo(0, 0) }, [pathname])
  return (
    <div className="app-shell">
      <a href="#main" className="skip-link">Skip to content</a>
      <Header />
      <div id="main" className="app-main" tabIndex={-1}>
        <ServerNotice />
        <ScreenBoundary resetKey={pathname}>{children}</ScreenBoundary>
      </div>
      <Footer />
    </div>
  )
}

export default function App() {
  return (
    <AppProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/login" element={<Shell><LoginPage /></Shell>} />
          <Route path="/login/callback" element={<Shell><SsoCallbackPage /></Shell>} />
          <Route path="/join" element={<Shell><InviteAcceptPage /></Shell>} />
          <Route path="/onboarding" element={<Shell><RequireAuth><OnboardingPage /></RequireAuth></Shell>} />
          <Route path="/share/:token" element={<Shell><SharePage /></Shell>} />
          <Route path="/" element={<Shell><RequireAuth><RequireOnboarding><TranscribeScreen /></RequireOnboarding></RequireAuth></Shell>} />
          <Route path="/meetings" element={<Shell><RequireAuth><RequireOnboarding><MeetingsPage /></RequireOnboarding></RequireAuth></Shell>} />
          <Route path="/library" element={<Shell><RequireAuth><RequireOnboarding><LibraryPage /></RequireOnboarding></RequireAuth></Shell>} />
          <Route path="/t/:id" element={<Shell><RequireAuth><RequireOnboarding><TranscriptDetailPage /></RequireOnboarding></RequireAuth></Shell>} />
          <Route path="/settings/api-keys" element={<Shell><RequireAuth><RequireOnboarding><SettingsLayout><ApiKeysPage /></SettingsLayout></RequireOnboarding></RequireAuth></Shell>} />
          <Route path="/settings/platform" element={<Shell><RequireAuth><RequireOnboarding><SettingsLayout><PlatformSettingsPage /></SettingsLayout></RequireOnboarding></RequireAuth></Shell>} />
          <Route path="/settings/models" element={<Shell><RequireAuth><RequireOnboarding><SettingsLayout><ModelManagerPage /></SettingsLayout></RequireOnboarding></RequireAuth></Shell>} />
          <Route path="/settings/intelligence" element={<Shell><RequireAuth><RequireOnboarding><SettingsLayout><IntelligenceSettingsPage /></SettingsLayout></RequireOnboarding></RequireAuth></Shell>} />
          <Route path="/settings/integrations" element={<Shell><RequireAuth><RequireOnboarding><SettingsLayout><IntegrationsPage /></SettingsLayout></RequireOnboarding></RequireAuth></Shell>} />
          <Route path="/settings/observability" element={<Shell><RequireAuth><RequireOnboarding><SettingsLayout><ObservabilityPage /></SettingsLayout></RequireOnboarding></RequireAuth></Shell>} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </AppProvider>
  )
}
