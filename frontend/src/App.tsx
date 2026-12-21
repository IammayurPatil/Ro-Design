import clsx from 'clsx'
import { useEffect, useRef, useState } from 'react'
import { NavLink, Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { api } from './api/client'
import { Button, Skeleton } from './components/ui'
import { useLiveCalculation } from './hooks'
import Dashboard from './pages/Dashboard'
import DesignSystem from './pages/DesignSystem'
import Report, { downloadProject } from './pages/Report'
import { PROJECT_EXT, decodeProject } from './utils/projectFile'
import { sampleProject } from './sample/sample'
import { useTheme } from './utils/theme'
import logoUrl from './assets/logo.svg'
import Scaling from './pages/Scaling'
import WaterAnalysis from './pages/WaterAnalysis'
import { useProjectStore } from './store/projectStore'

const TABS = [
  { to: '/water', label: 'Water Analysis', sub: 'Feed water ions, pH and temperature.', icon: 'M12 3s6 6.4 6 11a6 6 0 01-12 0c0-4.6 6-11 6-11z' },
  { to: '/scaling', label: 'Scaling', sub: 'Scaling indices and warnings at the chosen recovery.', icon: 'M9 9h10v10H9zM5 15V5h10' },
  { to: '/design', label: 'Design System', sub: 'Passes, stages, elements and the system diagram.', icon: 'M4 7h10M18 7h2M4 17h4M12 17h8M16 5v4M10 15v4' },
  { to: '/dashboard', label: 'Dashboard', sub: 'Key results and warnings at a glance.', icon: 'M5 20v-7M12 20V4M19 20v-11' },
  { to: '/report', label: 'Report', sub: 'The full design report, ready to download.', icon: 'M7 3h7l5 5v13H7zM14 3v5h5M10 13h6M10 17h6' },
]

function Icon({ d, className = 'h-4 w-4' }: { d: string; className?: string }) {
  return (
    <svg aria-hidden viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d={d} />
    </svg>
  )
}

/** Cards of the first page while the constants load: the layout is there before the data. */
function PageSkeleton() {
  return (
    <div role="status" aria-busy="true" className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
      <span className="sr-only">Loading…</span>
      <div className="space-y-4">
        {[132, 168, 260].map((h, i) => <Skeleton key={i} className="w-full !rounded-[1.25rem]" style={{ height: h }} />)}
      </div>
      <Skeleton className="h-72 w-full !rounded-[1.25rem]" />
    </div>
  )
}

export default function App() {
  const constants = useProjectStore((s) => s.constants)
  const setConstants = useProjectStore((s) => s.setConstants)
  const newProject = useProjectStore((s) => s.newProject)
  const loadProject = useProjectStore((s) => s.loadProject)
  const [startupError, setStartupError] = useState<string | null>(null)
  const [notice, setNotice] = useState<{ id: number; tone: 'ok' | 'error'; text: string } | null>(null)
  const [menuOpen, setMenuOpen] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)
  const menuBtnRef = useRef<HTMLButtonElement>(null)
  const closeBtnRef = useRef<HTMLButtonElement>(null)
  const location = useLocation()
  useLiveCalculation()
  const projectName = useProjectStore((s) => s.project.project.name)
  const [theme, toggleTheme] = useTheme()
  const active = TABS.findIndex((t) => location.pathname === t.to)
  const tab = TABS[active] ?? TABS[0]

  const boot = () => {
    setStartupError(null)
    api.constants()
      .then(setConstants) // the live calculation starts as soon as the constants are in
      .catch((e: Error) => setStartupError(e.message))
  }
  useEffect(boot, []) // eslint-disable-line react-hooks/exhaustive-deps

  const flash = (tone: 'ok' | 'error', text: string) => {
    const id = Date.now()
    setNotice({ id, tone, text })
    setTimeout(() => setNotice((n) => (n?.id === id ? null : n)), 5000)
  }

  // the drawer (tablet and phone): closes on a page change and on Escape, and hands the focus back
  useEffect(() => setMenuOpen(false), [location.pathname])
  useEffect(() => {
    if (!menuOpen) return
    closeBtnRef.current?.focus()
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { setMenuOpen(false); menuBtnRef.current?.focus() }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [menuOpen])

  const onOpen = async (file: File) => {
    try {
      const data = await decodeProject(await file.arrayBuffer())
      loadProject(data) // the live calculation recalculates everything
      flash('ok', `Opened ${file.name}.`)
    } catch (e) {
      flash('error', `Could not open ${file.name}: ${(e as Error).message}`)
    }
  }

  const themeLabel = theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'

  return (
    <div className="app-shell">
      <div className={clsx('drawer-backdrop lg:hidden', menuOpen && 'is-open')} onClick={() => setMenuOpen(false)} aria-hidden />

      <aside id="app-sidebar" className={clsx('sidebar', menuOpen && 'is-open')} aria-label="Main">
        <div className="flex items-start gap-2">
          <div className="sidebar-brand min-w-0 flex-1">
            <img src={logoUrl} alt="LEXCRU Industrial" />
          </div>
          <button ref={closeBtnRef} type="button" className="icon-btn !text-white hover:!bg-white/10 lg:hidden" aria-label="Close menu" onClick={() => { setMenuOpen(false); menuBtnRef.current?.focus() }}>
            <Icon d="M6 6l12 12M18 6L6 18" className="h-5 w-5" />
          </button>
        </div>

        <div className="sidebar-product">
          <div className="text-lg font-bold tracking-wide">RO Design</div>
          <div className="text-xs text-white/60">Reverse osmosis system design</div>
        </div>

        <div className="space-y-2">
          <div className="sidebar-label">Workflow</div>
          <nav className="side-nav" aria-label="Pages" style={{ ['--i' as string]: Math.max(active, 0) }}>
            <span aria-hidden className="nav-indicator" style={{ opacity: active < 0 ? 0 : 1 }} />
            {TABS.map((t, i) => (
              <NavLink key={t.to} to={t.to} className="side-link">
                <span className="side-icon"><Icon d={t.icon} /></span>
                {t.label}
                <span aria-hidden className="side-step">{i + 1}</span>
              </NavLink>
            ))}
          </nav>
        </div>

        <div className="sidebar-foot">
          <div className="sidebar-project">
            <div className="sidebar-label !p-0">Current project</div>
            <div className="mt-1 truncate text-sm font-semibold" title={projectName || 'Untitled'}>{projectName || 'Untitled'}</div>
          </div>
          <button type="button" className="theme-switch" data-theme={theme} onClick={toggleTheme} aria-label={themeLabel} title={themeLabel}>
            <span>{theme === 'dark' ? 'Dark theme' : 'Light theme'}</span>
            <span className="theme-track" aria-hidden>
              <span className="theme-thumb">
                {theme === 'dark'
                  ? <Icon className="h-3 w-3" d="M20 14.5A8 8 0 019.5 4a8 8 0 1010.5 10.5z" />
                  : <Icon className="h-3 w-3" d="M12 3v2M12 19v2M4.2 4.2l1.4 1.4M18.4 18.4l1.4 1.4M3 12h2M19 12h2M4.2 19.8l1.4-1.4M18.4 5.6l1.4-1.4M12 8a4 4 0 100 8 4 4 0 000-8z" />}
              </span>
            </span>
          </button>
        </div>
      </aside>

      <div className="app-main">
        <header className="topbar lg:hidden">
          <button ref={menuBtnRef} type="button" className="icon-btn" aria-label="Open menu" aria-expanded={menuOpen} aria-controls="app-sidebar" onClick={() => setMenuOpen(true)}>
            <Icon d="M4 7h16M4 12h16M4 17h10" className="h-5 w-5" />
          </button>
          <img src={logoUrl} alt="LEXCRU Industrial" className="h-8 w-auto" style={{ background: 'var(--logo-plate)', borderRadius: 8, padding: theme === 'dark' ? '3px 6px' : 0 }} />
          <span className="ml-auto truncate text-sm font-semibold text-accent">{tab.label}</span>
        </header>

        <main className="mx-auto max-w-[1500px] px-4 pb-10 pt-6 sm:px-6 lg:px-8 lg:pt-8">
          <div key={`head${tab.to}`} className="page-head mb-6 flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
            <div className="min-w-0">
              <p className="eyebrow">Step {Math.max(active, 0) + 1} of {TABS.length}</p>
              <p className="page-title mt-1">{tab.label}</p>
              <p className="page-sub">{tab.sub}</p>
              <p className="mt-3 flex min-w-0 items-center gap-2 text-sm text-muted">
                <span>Project</span>
                <span className="truncate rounded-full border border-frame bg-panel px-3 py-0.5 font-medium text-ink shadow-sm">{projectName || 'Untitled'}</span>
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" onClick={() => {
                if (window.confirm('Start a new project? Unsaved changes will be lost.')) {
                  newProject()
                }
              }}><Icon d="M12 5v14M5 12h14" />New</Button>
              <Button variant="secondary" title="Open a complete example project to try every page" onClick={() => {
                if (window.confirm('Open the sample project? Unsaved changes will be lost.')) {
                  loadProject(sampleProject()) // the live calculation recalculates everything
                  flash('ok', 'Opened the sample project.')
                }
              }}><Icon d="M9 3h6M10 3v6l-5 9a2 2 0 002 3h10a2 2 0 002-3l-5-9V3M7.5 15h9" />Sample project</Button>
              <Button variant="secondary" onClick={() => fileRef.current?.click()}><Icon d="M3 7a2 2 0 012-2h4l2 2h8a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2V7z" />Open project</Button>
              <Button onClick={() => downloadProject().catch((e: Error) => flash('error', `Could not save the project: ${e.message}`))}><Icon d="M12 4v11m0 0l-4-4m4 4l4-4M5 20h14" />Save project</Button>
              <input ref={fileRef} type="file" accept={`.${PROJECT_EXT}`} className="hidden" aria-label="Open project file"
                onChange={(e) => { const f = e.target.files?.[0]; if (f) onOpen(f); e.target.value = '' }} />
            </div>
          </div>

          {startupError ? (
            <div className="card-premium text-center">
              <p className="font-medium text-danger">{startupError}</p>
              <p className="mt-1 text-sm text-muted">Start the backend (see README), then try again.</p>
              <Button className="mt-4" onClick={boot}>Try again</Button>
            </div>
          ) : !constants ? (
            <PageSkeleton />
          ) : (
            <div key={`page${location.pathname}`} className="page-enter">
              <Routes>
                <Route path="/water" element={<WaterAnalysis />} />
                <Route path="/scaling" element={<Scaling />} />
                <Route path="/design" element={<DesignSystem />} />
                <Route path="/dashboard" element={<Dashboard />} />
                <Route path="/report" element={<Report />} />
                <Route path="*" element={<Navigate to="/water" replace />} />
              </Routes>
            </div>
          )}
        </main>
      </div>

      {notice && <div key={notice.id} role="status" data-tone={notice.tone} className="toast">{notice.text}</div>}
    </div>
  )
}
