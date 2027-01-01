import PluginSlot from './plugins/PluginSlot.jsx'
import { Suspense, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { useFocusTrap } from './hooks/useFocusTrap.js'
import { HashRouter, Routes, Route, Navigate, Outlet, NavLink, useLocation } from 'react-router'
import { Archive, Dumbbell, FlaskConical, FolderOpen, Images, Menu, Settings, X } from 'lucide-react'
import { JobsProvider } from './context/JobsContext'
import { ToastProvider, useToast } from './components/common/Toast'
import { CapabilitiesProvider, useCapabilities } from './context/CapabilitiesContext'
import { postJson, setToastRef } from './api/fetchClient'
import { waitForRelaunchedServer } from './utils/serverRestart'
import ErrorBoundary from './components/common/ErrorBoundary'
import { WhatsNewButton, WhatsNewModal } from './components/common/WhatsNew'
import ActivityPanel from './components/common/ActivityPanel'
import ConnectionBanner from './components/common/ConnectionBanner'
import SetupHealthNotice from './components/setup/SetupHealthNotice'
import SetupJourneyNotice from './components/setup/SetupJourneyNotice'
import ComfyRecoveryBanner from './components/common/ComfyRecoveryBanner'
import GenerationQueueDock from './components/common/GenerationQueueDock'
import { profiles, subscribeProfiles, profileKey } from './api/profiles.js'
import InstanceProfile, { ProfileStatus } from './components/common/InstanceProfile'
import ProfileDialog from './components/common/ProfileDialog'
import { lazyPage } from './utils/lazyPage'

// Each page is its own chunk, fetched on first navigation — the entry bundle
// stops carrying all eighteen routes to paint one. `lazyPage` also owns the
// stale-chunk reload after an Update & restart (see utils/lazyPage.js).
const DatasetPage = lazyPage(() => import('./pages/DatasetPage'))
const BankPage = lazyPage(() => import('./pages/BankPage'))
const StudioPage = lazyPage(() => import('./pages/StudioPage'))
const SettingsPage = lazyPage(() => import('./pages/SettingsPage'))
const SetupPage = lazyPage(() => import('./pages/SetupPage'))
const GuidePage = lazyPage(() => import('./pages/GuidePage'))
const CloudRunsPage = lazyPage(() => import('./pages/CloudRunsPage'))
const FaceSwapPage = lazyPage(() => import('./pages/FaceSwapPage'))
const GalleryPage = lazyPage(() => import('./pages/GalleryPage'))
import { usePeerActivity } from './hooks/usePeerActivity'
import { useGlobalActivity } from './hooks/useGlobalActivity'
import { activityHeadline } from './utils/activityLog'
import { isPeerWorking, peerChipLabel, peerChipTitle, peerTabTitle } from './utils/peerActivity'
const PluginsPage = lazyPage(() => import('./pages/PluginsPage'))
const PluginSettingsPage = lazyPage(() => import('./pages/PluginSettingsPage'))
import { navItems as pluginNavItems, routes as pluginRoutes } from './plugins/registry'
import { lazyRoute } from './plugins/lazyRoute'
import UnavailablePluginPage from './pages/UnavailablePluginPage.jsx'

// A page a plugin contributes: `page` is its `() => import(...)`, wrapped in
// the same lazyPage as the core's routes so it gets the stale-chunk reload —
// through a cache keyed by the route, NOT a useMemo: a render that suspends
// never commits, so a memo made in it is remade on the retry, with a fresh
// import each time, and the page spins forever (plugins/lazyRoute.js).
function PluginRoute({ routeKey, page }) {
  const Page = lazyRoute(routeKey, page)
  return <Page />
}
import { HelpModeProvider, useHelpMode, TipHost } from './help/HelpMode'
import HeaderMenu from './components/common/HeaderMenu'
import { useMediaQuery } from './hooks/useMediaQuery'
import { useTrainingActivity } from './hooks/useTrainingActivity'
import { activityLabel } from './utils/trainingActivity'

// px-2 up to `lg`: the desktop bar starts at `md` (768 px) and now carries five
// workspaces (Datasets · Bank · Runs · Canvas · Test Studio) plus the utility
// icons. At the old px-3 that row overflowed the viewport at exactly 768 and
// clipped the What's-new button off the right edge. Nothing is hidden — the
// items simply breathe less until there is room for it.
const NAV_ITEM_BASE =
  'flex min-h-10 items-center px-2 lg:min-h-0 lg:px-3 py-1.5 rounded-md text-left text-sm font-medium whitespace-nowrap no-underline transition-colors'
// The phone panel's buttons (Profiles, Restart Studio) read like its links:
// same muted colour and hover, not the browser's brighter button default.
const NAV_BUTTON = `${NAV_ITEM_BASE} text-content-muted hover:text-content hover:bg-surface-raised`
const navItemClass = ({ isActive }) =>
  `${NAV_ITEM_BASE} ${
    isActive ? 'bg-surface-raised text-content' : 'text-content-muted hover:text-content hover:bg-surface-raised'
  }`

// Full-width variant for links that live inside a HeaderMenu dropdown.
const MENU_ITEM_BASE =
  'block w-full text-left px-3 py-1.5 rounded-md text-sm font-medium no-underline transition-colors'
const menuItemClass = ({ isActive }) =>
  `${MENU_ITEM_BASE} ${
    isActive ? 'bg-surface-raised text-content' : 'text-content-muted hover:text-content hover:bg-surface-raised'
  }`

/** 📋 opens the activity panel; its badge shows work across all pages.
 *  NavBar shares one snapshot between the desktop and mobile buttons. */
function ActivityButton({ snapshot }) {
  const [open, setOpen] = useState(false)
  const headline = activityHeadline(snapshot)
  const count = (snapshot?.running?.length || 0) + (snapshot?.bank_queue?.items?.length || 0)
  const tone = { ok: 'bg-emerald-400 text-black', warn: 'bg-amber-300 text-black', error: 'bg-rose-400 text-black' }
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}
        title={headline.text}
        aria-label={`Activity: ${headline.text}`}
        className="relative rounded-md p-2 text-content-muted hover:text-content hover:bg-surface-raised">
        <span aria-hidden className="block text-xl leading-none">📋</span>
        {count > 0 && (
          <span aria-hidden className={`absolute -right-1 -top-1 min-w-4 rounded-full px-1 text-2xs font-bold leading-4 ${tone[headline.tone]}`}>
            {count}
          </span>
        )}
      </button>
      {open && <ActivityPanel onClose={() => setOpen(false)} />}
    </>
  )
}

/** Header toggle for Help mode. When on, every instrumented heading/action
 * shows a "?" badge that jumps to the matching spot in the guide. aria-pressed
 * spells the state out; the indigo ring makes "on" visually unmistakable. */
function HelpModeToggle({ onToggle }) {
  const { enabled, toggle } = useHelpMode()
  return (
    <button type="button" onClick={() => { toggle(); onToggle?.() }}
      aria-pressed={enabled}
      title={enabled
        ? 'Hide guide links'
        : 'Show guide links'}
      className={`${NAV_ITEM_BASE} inline-flex items-center gap-1.5 leading-none ${enabled
        ? 'bg-indigo-500/20 text-indigo-200 ring-1 ring-inset ring-indigo-400/50'
        : 'text-content-muted hover:text-content hover:bg-surface-raised'}`}>
      <span aria-hidden className="inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-full border border-current text-2xs font-bold leading-none">?</span>
      <span>Help Mode</span>
    </button>
  )
}

/* 🖥 The peer's "I am working for a Primary" chip.
   Renders nothing on a standalone/Primary install and nothing on an idle peer:
   a header lit whenever the app COULD work would be lit permanently, which is
   the same as off.

   PRESENTATIONAL on purpose — it is mounted TWICE (the desktop nav and the
   mobile cluster are both always in the DOM, one merely hidden by CSS), so it
   must not own the poller or the document title: two of either would mean two
   requests per period and two effects overwriting each other's saved "original"
   title. NavBar makes the single hook call and passes the state down. */
function PeerWorkingChip({ activity }) {
  const working = isPeerWorking(activity)
  const label = peerChipLabel(activity)
  const title = peerChipTitle(activity)
  if (!working) return null
  return (
    <span role="status" title={title} aria-label={title}
      className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-emerald-400/40 bg-emerald-400/10 px-2 py-0.5 text-2xs font-medium text-emerald-200">
      <span aria-hidden className="inline-flex h-2 w-2 rounded-full bg-emerald-400" />
      <span aria-hidden>🖥</span>
      <span className="hidden sm:inline">{label}</span>
    </span>
  )
}

function NavBar() {
  const [profilesOpen, setProfilesOpen] = useState(false)
  const { caps } = useCapabilities()
  // ONE poller for the peer flag, shared by both chip mount points below.
  const peerActivity = usePeerActivity()
  const globalActivity = useGlobalActivity()
  const peerWorking = isPeerWorking(peerActivity)
  // Nothing else manages document.title (it is static in index.html), so this
  // owns it: capture the original ONCE and always put it back, including on
  // unmount — a tab left claiming "Working" is worse than no indicator, because
  // it is a false claim rather than a gap.
  // Depends on the FLAG only, never on the activity object: that arrives new
  // from every poll, and re-running this per poll would restore-then-reapply the
  // title on a 15 s heartbeat for no gain. The synthetic argument says exactly
  // that — only "is it working" reaches the title.
  useEffect(() => {
    const original = document.title
    document.title = peerWorking
      ? peerTabTitle({ role: 'peer', busy: true }, original)
      : original
    return () => { document.title = original }
  }, [peerWorking])
  // 🏋️ Live indicator on Runs: a training can hold the GPU for hours (local) or
  // bill by the minute (cloud), and from any other page nothing said so.
  const activity = useTrainingActivity()
  const activityTitle = activityLabel(activity)
  // Below `md` the horizontal link row has nowhere to go (it used to just wrap
  // mid-word, brand included) -- collapse it into a hamburger-triggered panel
  // instead. navLinks is shared markup: `hidden md:flex` on desktop, only
  // mounted (not just hidden) inside the mobile panel so a closed menu costs
  // nothing extra in the DOM.
  const [open, setOpen] = useState(false)
  const goHome = () => {
    // Home = the datasets LIST: clear the persisted open dataset and tell
    // the mounted page (same-route clicks don't remount) to close it.
    try { localStorage.removeItem(profileKey('datasetCurrentId')); } catch { /* ignore */ }
    window.dispatchEvent(new CustomEvent('lds:home'))
    setOpen(false)
  }
  // Which grouped menu owns the current route — so the ? / ⚙ triggers can
  // reflect the active-nav style when you're on one of their screens.
  const path = useLocation().pathname
  const helpMenuActive = path === '/guide' || path === '/help'
  const settingsMenuActive = path === '/setup' || path.startsWith('/settings') || path.startsWith('/plugins')
  // 📊 The machine-load readout is mounted ONCE and PLACED (useMediaQuery, the
  // board's own rule): in the desktop bar's utility cluster, or in the mobile
  // panel. Tailwind's `hidden` cannot serve here — a CSS-hidden mount still
  // POLLS, and this is the only thing in the header that would.
  const desktopNav = useMediaQuery('(min-width: 768px)')
  const headerRef = useRef(null)
  const toast = useToast()
  const [restarting, setRestarting] = useState(false)
  // ↻ Restart Studio — the same /api/settings/restart as Settings › Server,
  // then reload once the NEW process answers.
  const restartStudio = async () => {
    if (restarting || !window.confirm('Restart Studio? Anything running now is stopped.')) return
    setRestarting(true)
    try {
      await postJson('/api/settings/restart', {})
      toast.info('Restarting Studio')
      if (await waitForRelaunchedServer({ timeoutMs: 2 * 60 * 1000 })) { window.location.reload(); return }
      toast.error('Studio did not come back within 2 minutes. Check the launcher window.')
    } catch (e) {
      toast.error(e.message || 'Restart failed')
    }
    setRestarting(false)
  }
  // Where the phone panel starts, in px: the header's measured bottom. The
  // panel is position:fixed from there to the bottom of the screen, so its
  // height never depends on innerHeight or 100dvh — both of which left the
  // iOS home-screen app with a half-height panel that hid Settings, Profiles…
  const [navTop, setNavTop] = useState(null)
  useFocusTrap(headerRef, open && !desktopNav)
  useEffect(() => { setOpen(false) }, [path, desktopNav])
  useEffect(() => {
    if (!open || desktopNav) return undefined
    const measure = () => {
      const bottom = headerRef.current?.getBoundingClientRect().bottom
      if (bottom != null) setNavTop(Math.max(0, bottom))
    }
    measure()
    window.addEventListener('resize', measure)
    return () => window.removeEventListener('resize', measure)
  }, [open, desktopNav])
  useEffect(() => {
    if (!open || desktopNav) return undefined
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    headerRef.current?.querySelector('#mobile-navigation a')?.focus()
    const close = (event) => {
      if (event.key === 'Escape') { event.preventDefault(); setOpen(false) }
    }
    const outside = (event) => {
      if (!headerRef.current?.contains(event.target)) setOpen(false)
    }
    document.addEventListener('keydown', close)
    document.addEventListener('pointerdown', outside)
    return () => {
      document.body.style.overflow = overflow
      document.removeEventListener('keydown', close)
      document.removeEventListener('pointerdown', outside)
    }
  }, [open, desktopNav])
  const machineLoad = (
    <PluginSlot slot="resource_monitor.readout" surface="header" />
  )

  // The four workspaces, left-aligned on desktop AND reused (flat) in the
  // mobile panel. Same caps gates in both places.
  const workspaceLinks = (
    <>
      <NavLink to="/datasets" className={navItemClass} onClick={() => setOpen(false)}>
        <span className="inline-flex items-center gap-1"><FolderOpen aria-hidden="true" className="h-3.5 w-3.5" /> Datasets</span>
      </NavLink>
      {/* Bank sits right after Datasets: it FEEDS them (triage a big unsorted
          folder, then promote the keepers into a dataset). */}
      <NavLink to="/bank" className={navItemClass} onClick={() => setOpen(false)}>
        {/* The Beta chip moved from here to the LoRA Canvas: the Bank has been
            in daily use for weeks, the canvas is the newest surface. */}
        <span className="inline-flex items-center gap-1"><Archive aria-hidden="true" className="h-3.5 w-3.5" /> Bank</span>
      </NavLink>
      {caps.training_visible && (
        <NavLink to="/cloud" className={navItemClass} onClick={() => setOpen(false)}>
          <span className="inline-flex items-center gap-1"><Dumbbell aria-hidden="true" className="h-3.5 w-3.5" /> Runs
            {activity.running && (
              /* Presence IS the message, so it must not be colour-only: the
                 label is read out and shown on hover/long-press. */
              <span title={activityTitle} aria-label={activityTitle} role="status"
                className="inline-flex h-2 w-2 shrink-0 rounded-full bg-emerald-400" />
            )}
          </span>
        </NavLink>
      )}
      <NavLink to="/face-swap" className={navItemClass} onClick={() => setOpen(false)}>
        <span className="inline-flex items-center gap-1 whitespace-nowrap"><Images aria-hidden="true" className="h-3.5 w-3.5" /> Face Swap</span>
      </NavLink>
      <NavLink to="/studio" className={navItemClass} onClick={() => setOpen(false)}>
        <span className="inline-flex items-center gap-1"><FlaskConical aria-hidden="true" className="h-3.5 w-3.5" /> Test Studio</span>
      </NavLink>
      {/* 🖼 Gallery — every generated image, one feed. Last: it is where the
          OUTPUT of the other workspaces accumulates, so it reads as the shelf
          at the end of the row. Visible whenever any surface that generates
          is: renders can outlive a broken ComfyUI, so the training gates keep
          it reachable even while the studio gate is down. */}
      {(caps.studio_visible || caps.cloud_training || caps.training_visible) && (
        <NavLink to="/gallery" className={navItemClass} onClick={() => setOpen(false)}>
          <span className="inline-flex items-center gap-1"><Images aria-hidden="true" className="h-3.5 w-3.5" /> Gallery
          </span>
        </NavLink>
      )}
    </>
  )

  // Mobile keeps every destination reachable as a flat stack — no nested
  // dropdowns on touch. Order mirrors the old top bar.
  const mobileLinks = (
    <>
      {workspaceLinks}
      {/* Nav entries an enabled plugin contributes ({ to, label, when(caps) }). */}
      {pluginNavItems(caps).map((item) => (
        <NavLink key={`${item.plugin}:${item.to}`} to={item.to} className={navItemClass} onClick={() => setOpen(false)}>
          {item.label}
        </NavLink>
      ))}
      <NavLink to="/guide" className={navItemClass} onClick={() => setOpen(false)}>Guide</NavLink>
      <NavLink to="/setup" className={navItemClass} onClick={() => setOpen(false)}>
        <span className="inline-flex items-center gap-1">
          Setup
        </span>
      </NavLink>
      <NavLink to="/settings" className={navItemClass} onClick={() => setOpen(false)}>Settings</NavLink>
      <button type="button" className={NAV_BUTTON} onClick={() => { setOpen(false); setProfilesOpen(true) }}>Profiles</button>
      <button type="button" className={NAV_BUTTON} disabled={restarting}
        onClick={() => { setOpen(false); restartStudio() }}>{restarting ? 'Restarting' : 'Restart Studio'}</button>
      <NavLink to="/plugins" className={navItemClass} onClick={() => setOpen(false)}>Plugins</NavLink>
      <NavLink to="/help" className={navItemClass} onClick={() => setOpen(false)}>Help</NavLink>
      <HelpModeToggle onToggle={() => setOpen(false)} />
    </>
  )
  return (
    <header ref={headerRef} className="app-header border-b border-border bg-surface-overlay sticky top-0 z-40">
      <div className="app-header-shell mx-auto flex max-w-5xl items-center gap-3 px-4 py-3 sm:gap-6">
        <NavLink to="/datasets" title="Back to Datasets" onClick={goHome}
          className="flex min-w-0 max-w-48 flex-col items-start gap-0.5 whitespace-nowrap text-base font-bold text-primary no-underline">
          <span className="max-w-full truncate">LoRA Dataset Studio</span>
          <InstanceProfile />
        </NavLink>
        {/* Desktop: workspaces on the left, utilities grouped into icon menus
            on the right (Guide/Help under ?, Setup/Settings under ⚙). */}
        {/* Desktop CSS places workspaces beside the brand, with machine load
            and utility menus on a separate full-width row. Links and readings
            can wrap at narrow widths without clipping the menu popovers. */}
        <nav className="hidden md:flex flex-1 min-w-0 flex-wrap items-center gap-x-1 gap-y-1.5" aria-label="Main navigation">
          <div className="app-header-workspaces flex min-w-0 shrink grow basis-auto flex-wrap items-center gap-1">
            {workspaceLinks}
            {/* Nav entries an enabled plugin contributes — on the desktop bar as
                on the phone panel below (measured missing here, 2026-09-04: a
                plugin's page was reachable from a phone and from nowhere on a
                desktop). */}
            {pluginNavItems(caps).map((item) => (
              <NavLink key={`${item.plugin}:${item.to}`} to={item.to} className={navItemClass}>
                {item.label}
              </NavLink>
            ))}
          </div>
          {/* The machine-load readout is a plugin's; its two buttons (toggle,
              free memory) carry a data-testid, the Help badge beside them does
              not. On a desktop they stand at the 32 px of the icon buttons. */}
          <div className="app-header-tools ml-auto flex shrink-0 items-center gap-1 lg:[&_[data-testid=header-system-stats]>button[data-testid]]:h-8 lg:[&_[data-testid=header-system-stats]>button[data-testid]]:min-w-8">
            {desktopNav && machineLoad}
            <HeaderMenu triggerLabel={<span aria-hidden>?</span>}
              triggerTitle="Help & guide" active={helpMenuActive}>
              {(close) => (
                <>
                  <NavLink to="/guide" role="menuitem" className={menuItemClass} onClick={close}>Guide</NavLink>
                  <NavLink to="/help" role="menuitem" className={menuItemClass} onClick={close}>Help</NavLink>
                  <HelpModeToggle onToggle={close} />
                </>
              )}
            </HeaderMenu>
            <HeaderMenu triggerLabel={<Settings aria-hidden="true" className="h-4 w-4" />}
              triggerTitle="Setup & settings" active={settingsMenuActive}>
              {(close) => (
                <>
                  <NavLink to="/setup" role="menuitem" className={menuItemClass} onClick={close}>
                    <span className="inline-flex items-center gap-1">
                      Setup
                    </span>
                  </NavLink>
                  <NavLink to="/settings" role="menuitem" className={menuItemClass} onClick={close}>Settings</NavLink>
                  <button type="button" role="menuitem" className={MENU_ITEM_BASE}
                    onClick={() => { close(); setProfilesOpen(true) }}>Profiles</button>
                  <button type="button" role="menuitem" className={MENU_ITEM_BASE} disabled={restarting}
                    onClick={() => { close(); restartStudio() }}>{restarting ? 'Restarting' : 'Restart Studio'}</button>
                  <NavLink to="/plugins" role="menuitem" className={menuItemClass} onClick={close}>Plugins</NavLink>
                </>
              )}
            </HeaderMenu>
            <PeerWorkingChip activity={peerActivity} />
            <ActivityButton snapshot={globalActivity} />
            <WhatsNewButton />
          </div>
        </nav>
        <div className="ml-auto flex shrink-0 items-center gap-1 md:hidden">
          {/* Same chip; its label collapses to the dot + 🖥 below sm. */}
          <PeerWorkingChip activity={peerActivity} />
          <ActivityButton snapshot={globalActivity} />
          <WhatsNewButton />
          <button type="button" onClick={() => setOpen((v) => !v)}
            aria-expanded={open} aria-label={open ? 'Close navigation menu' : 'Open navigation menu'}
            aria-controls="mobile-navigation"
            className="rounded-md p-2 text-content-muted hover:text-content hover:bg-surface-raised">
            {open
            ? <X aria-hidden="true" className="h-5 w-5" />
            : <Menu aria-hidden="true" className="h-5 w-5" />}
          </button>
        </div>
      </div>
      {open && (
        <nav id="mobile-navigation" aria-label="Main navigation (mobile)"
          style={{ top: navTop != null ? `${navTop}px` : 'var(--app-header-h)' }}
          className="app-mobile-nav fixed inset-x-0 bottom-0 flex flex-col gap-1 overflow-y-auto overscroll-contain border-t border-border bg-surface-overlay px-4 py-2 shadow-lg md:hidden">
          {mobileLinks}
          {/* Mounted only while the panel is open, so a phone pays for the
              poll exactly while someone is looking at the answer. */}
          {!desktopNav && <div className="px-2 py-1.5">{machineLoad}</div>}
        </nav>
      )}
      {profilesOpen && <ProfileDialog onClose={() => setProfilesOpen(false)} />}
    </header>
  )
}

/* Onboarding + the background setup re-check both live in SetupHealthNotice:
 * they are the same decision seen from two sides ("has this install ever been
 * seen working?"), and splitting them meant asking the server twice and letting
 * the two answers disagree. A never-verified backend still gets the classic
 * once-per-session redirect to the wizard; a verified one is never interrupted
 * again and re-verifies quietly in the background. */

/* What the content area shows for the instant a page's chunk is in flight —
   first navigation to a route, or the one reload after an update. Quiet on
   purpose: the shell around it is already painted, so a big spinner would
   shout about a wait that is usually under a second. */
function PageLoading() {
  return (
    <div className="flex items-center justify-center py-24" role="status" aria-label="Loading this page">
      <span className="inline-block h-5 w-5 animate-spin rounded-full border-2 border-border border-t-content-muted" aria-hidden />
    </div>
  )
}

function Shell() {
  const { pathname } = useLocation();
  const wideWorkspaceRoute = pathname === '/canvas' || pathname === '/bank'
    || pathname === '/datasets' || pathname === '/gallery' || pathname === '/plugins'
    || pathname === '/settings' || pathname.startsWith('/settings/')
    || (pathname.startsWith('/plugins/') && pathname.endsWith('/settings'));
  /* 🖼 THE BOARD IS THE WHOLE SCREEN. The canvas is not a document with a
     picture in it — it is a surface you pan and zoom, and every pixel the page
     keeps for itself is a pixel of board you have to pan to reach. So `/canvas`
     alone (the Bank is a scrolling GRID and needs its reading measure) drops
     the 1800-px measure and the generous gutters for a near edge-to-edge 8/12-px
     one, and turns the shell into a column exactly one viewport tall so the
     frame inside it can claim everything left under the header.

     `h-svh`, not `h-screen`: on a phone `100vh` is the LARGEST viewport, the one
     you only get once the URL bar has scrolled away — so `h-screen` here would
     put the bottom of the board under the browser chrome on every load, which
     is the exact fold bug the frame's old `vh` heights were fighting.

     …and below `sm` the gutter goes to ZERO. 8 px a side reads as a considered
     margin on a desktop; on a 360-px phone it is 16 px of the 328 the toolbar
     has to fit in, and it was the difference between that toolbar being one row
     and being two. The frame keeps its own border, so the board still ends
     somewhere visible — it just ends at the edge of the screen, which is where
     a surface you pan and zoom should end. */
  const boardRoute = pathname === '/canvas';
  return (
    <div className={boardRoute ? 'flex h-svh flex-col' : undefined}>
      <NavBar />
      <WhatsNewModal />
      {/* Above the update banner: "can I reach the server at all" outranks
          "there is a newer version". Same ladder for the setup notice: a part of
          the install that stopped working matters more than a new version being
          out, and less than not reaching the server at all. */}
      <ConnectionBanner />
      {/* Below the setup notice, above the update banner: a paused ComfyUI job
          blocks work right now, which outranks "a newer version exists" and is
          outranked by a broken install. */}
      <SetupHealthNotice />
      <ComfyRecoveryBanner />
      <main id="main-content" tabIndex={-1}
        className={boardRoute
          ? 'flex min-h-0 w-full flex-1 flex-col p-0 sm:px-3 sm:py-3'
          : wideWorkspaceRoute
            ? 'mx-auto w-full max-w-[1800px] px-3 py-4 sm:px-4 sm:py-6'
            : 'mx-auto max-w-5xl px-4 py-6'}>
        {/* The Suspense sits INSIDE the shell on purpose: a page chunk loading
            on first navigation swaps only the content area, while the nav, the
            banners and the queue dock stay put — wrapping <Routes> instead
            made the whole chrome blink away on every first visit. */}
        <Suspense fallback={<PageLoading />}>
          <SetupJourneyNotice />
          <Outlet key={String(profiles().all)} />
        </Suspense>
      </main>
      <TipHost />
      {/* One ComfyUI, one queue, fed by every surface — so the dock that shows
          it is mounted once here rather than on the screen that happens to have
          queued the work. Silent while the queue is empty (GitHub #44). */}
      <GenerationQueueDock />
    </div>
  )
}

function AppInner() {
  const toast = useToast()
  useEffect(() => { setToastRef(toast) }, [toast])
  return (
    <>
      <a
        href="#main-content"
        className="skip-link"
        onClick={(e) => {
          e.preventDefault();
          const el = document.getElementById('main-content');
          if (el) { el.focus(); el.scrollIntoView(); }
        }}
      >
        Skip to Content
      </a>
      <HashRouter>
        <HelpModeProvider>
        <Routes>
          <Route element={<Shell />}>
            <Route path="/" element={<Navigate to="/datasets" replace />} />
            <Route path="/datasets" element={<DatasetPage />} />
            <Route path="/bank" element={<BankPage />} />
            {/* /video-bank and /video-dataset/:id are the video plugin's routes
                (bundled/video/frontend/index.js) — rendered with the plugins' below. */}
            <Route path="/guide" element={<GuidePage />} />
            <Route path="/guide/getting-help" element={<Navigate to="/help" replace />} />
            <Route path="/guide/:section" element={<GuidePage />} />
            <Route path="/help" element={<GuidePage helpOnly />} />
            <Route path="/studio" element={<StudioPage />} />
            <Route path="/dataset/studio/:id" element={<StudioPage />} />
            <Route path="/cloud" element={<CloudRunsPage />} />
            <Route path="/face-swap" element={<FaceSwapPage />} />
            <Route path="/gallery" element={<GalleryPage />} />
            <Route path="/settings" element={<SettingsPage />} />
            <Route path="/settings/:section" element={<SettingsPage />} />
            <Route path="/setup" element={<SetupPage />} />
            <Route path="/plugins" element={<PluginsPage />} />
            <Route path="/plugins/:pluginId/settings" element={<PluginSettingsPage />} />
            {/* Pages an enabled plugin contributes: each one its own lazy chunk,
                registered before React mounted (plugins/loadPlugins.js). */}
            {pluginRoutes().map((r) => (
              <Route key={`${r.plugin}:${r.path}`} path={r.path} element={<PluginRoute routeKey={`${r.plugin}:${r.path}`} page={r.page} />} />
            ))}
            {['/canvas', '/video-bank', '/video-dataset/:id'].filter(path => !pluginRoutes().some(route => route.path === path)).map(path => (
              <Route key={path} path={path} element={<UnavailablePluginPage />} />
            ))}
            <Route path="*" element={<Navigate to="/datasets" replace />} />
          </Route>
        </Routes>
        </HelpModeProvider>
      </HashRouter>
    </>
  )
}

export default function App() {
  const state = useSyncExternalStore(subscribeProfiles, profiles, profiles)
  return (
    // Root error boundary — outermost so it also catches crashes thrown from
    // the providers themselves.
    <ErrorBoundary showReload>
      <ProfileStatus state={state} />
      <div inert={state.switching || undefined} className="contents">
        <JobsProvider key={state.boot}>
          <ToastProvider>
            <CapabilitiesProvider>
              <AppInner />
            </CapabilitiesProvider>
          </ToastProvider>
        </JobsProvider>
      </div>
    </ErrorBoundary>
  )
}
