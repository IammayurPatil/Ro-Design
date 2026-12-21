import clsx from 'clsx'
import { useEffect, useRef, useState } from 'react'
import { NavLink, Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { api } from './api/client'
import { Button } from './components/ui'
import { useLiveCalculation } from './hooks'
import Dashboard from './pages/Dashboard'
import DesignSystem from './pages/DesignSystem'
import Report, { downloadProject } from './pages/Report'
import { PROJECT_EXT, decodeProject } from './utils/projectFile'
import { sampleProject } from './sample/sample'
import { useTheme } from './utils/theme'
import Scaling from './pages/Scaling'
import WaterAnalysis from './pages/WaterAnalysis'
import { useProjectStore } from './store/projectStore'

const TABS = [
  { to: '/water', label: 'Water Analysis', icon: 'M12 3s6 6.4 6 11a6 6 0 01-12 0c0-4.6 6-11 6-11z' },
  { to: '/scaling', label: 'Scaling', icon: 'M9 9h10v10H9zM5 15V5h10' },
  { to: '/design', label: 'Design System', icon: 'M4 7h10M18 7h2M4 17h4M12 17h8M16 5v4M10 15v4' },
  { to: '/dashboard', label: 'Dashboard', icon: 'M5 20v-7M12 20V4M19 20v-11' },
  { to: '/report', label: 'Report', icon: 'M7 3h7l5 5v13H7zM14 3v5h5M10 13h6M10 17h6' },
]

function Icon({ d }: { d: string }) {
  return (
    <svg aria-hidden viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d={d} />
    </svg>
  )
}

export default function App() {
  const constants = useProjectStore((s) => s.constants)
  const setConstants = useProjectStore((s) => s.setConstants)
  const newProject = useProjectStore((s) => s.newProject)
  const loadProject = useProjectStore((s) => s.loadProject)
  const [startupError, setStartupError] = useState<string | null>(null)
  const [notice, setNotice] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const location = useLocation()
  useLiveCalculation()
  const projectName = useProjectStore((s) => s.project.project.name)
  const [theme, toggleTheme] = useTheme()

  const boot = () => {
    setStartupError(null)
    api.constants()
      .then(setConstants) // the live calculation starts as soon as the constants are in
      .catch((e: Error) => setStartupError(e.message))
  }
  useEffect(boot, []) // eslint-disable-line react-hooks/exhaustive-deps

  const flash = (tone: 'ok' | 'error', text: string) => {
    setNotice({ tone, text })
    setTimeout(() => setNotice(null), 5000)
  }

  const onOpen = async (file: File) => {
    try {
      const data = await decodeProject(await file.arrayBuffer())
      loadProject(data) // the live calculation recalculates everything
      flash('ok', `Opened ${file.name}.`)
    } catch (e) {
      flash('error', `Could not open ${file.name}: ${(e as Error).message}`)
    }
  }

  return (
    <div className="min-h-screen">
      {/* tall water header: the top block scrolls away, the tab row stays pinned (top = -76px) */}
      <header className="app-header sticky -top-[76px] z-10 overflow-hidden text-white">
        <div aria-hidden className="pointer-events-none absolute inset-0">
          <span className="wave wave-1" />
          <span className="wave wave-2" />
          <span className="wave wave-3" />
            <span className="bubble" style={{ left: '6%', width: 10, height: 10, animationDelay: '0.0s' }} />
            <span className="bubble" style={{ left: '14%', width: 6, height: 6, animationDelay: '3.2s' }} />
            <span className="bubble" style={{ left: '27%', width: 8, height: 8, animationDelay: '6.1s' }} />
            <span className="bubble" style={{ left: '46%', width: 5, height: 5, animationDelay: '1.7s' }} />
            <span className="bubble" style={{ left: '63%', width: 9, height: 9, animationDelay: '4.4s' }} />
            <span className="bubble" style={{ left: '78%', width: 6, height: 6, animationDelay: '7.3s' }} />
            <span className="bubble" style={{ left: '90%', width: 8, height: 8, animationDelay: '2.5s' }} />
        </div>

        <div className="relative mx-auto flex h-[76px] max-w-7xl items-center gap-3.5 px-4">
          <span aria-hidden className="inline-flex h-11 w-11 items-center justify-center rounded-2xl bg-white/15 ring-1 ring-white/30 backdrop-blur">
            <span className="h-4 w-4 rotate-45 rounded-full rounded-tl-none bg-gradient-to-br from-white to-[#2ec58b] shadow-[0_0_14px_rgba(46,197,139,0.7)]" />
          </span>
          <div className="whitespace-nowrap text-xl font-semibold tracking-wide">LX-Lexcru</div>
          <div className="ml-auto text-right leading-tight">
            <div className="text-xl font-semibold tracking-wide">RO Design</div>
            <div className="hidden text-xs text-white/70 sm:block">Reverse osmosis system design</div>
          </div>
          <Button variant="glass" className="px-3" onClick={toggleTheme}
            aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
            title={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}>
            {theme === 'dark'
              ? <Icon d="M12 3v2M12 19v2M4.2 4.2l1.4 1.4M18.4 18.4l1.4 1.4M3 12h2M19 12h2M4.2 19.8l1.4-1.4M18.4 5.6l1.4-1.4M12 8a4 4 0 100 8 4 4 0 000-8z" />
              : <Icon d="M20 14.5A8 8 0 019.5 4a8 8 0 1010.5 10.5z" />}
            <span className="hidden sm:inline">{theme === 'dark' ? 'Light' : 'Dark'}</span>
          </Button>
        </div>

        <nav className="relative mx-auto flex max-w-7xl gap-1.5 overflow-x-auto px-4 pb-[26px] pt-4">
          {TABS.map((t) => (
            <NavLink key={t.to} to={t.to}
              className={({ isActive }) => clsx('flex items-center gap-2 whitespace-nowrap rounded-xl px-4 py-2 text-sm transition',
                isActive ? 'bg-white font-semibold text-[#0e3e8c] shadow-sm' : 'text-white/80 hover:bg-white/10 hover:text-white')}>
              <Icon d={t.icon} />{t.label}
            </NavLink>
          ))}
        </nav>
        <span aria-hidden className="wave-edge" />
      </header>

      <main className="mx-auto max-w-7xl px-4 py-5">
        {/* project actions: kept out of the header so the header stays calm */}
        <div className="mb-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <div className="flex min-w-0 items-center gap-2 text-sm text-muted">
            <span>Project</span>
            <span className="truncate rounded-full border border-frame bg-panel px-3 py-0.5 font-medium text-ink shadow-sm">{projectName || 'Untitled'}</span>
            {notice && (
              <span role="status" className={clsx('ml-2', notice.tone === 'error' ? 'text-danger' : 'text-muted')}>{notice.text}</span>
            )}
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
          <div className="rounded-2xl border border-danger/40 bg-panel p-6 text-center shadow-card">
            <p className="font-medium text-danger">{startupError}</p>
            <p className="mt-1 text-sm text-muted">Start the backend (see README), then try again.</p>
            <Button className="mt-4" onClick={boot}>Try again</Button>
          </div>
        ) : !constants ? (
          <p className="text-sm text-muted">Loading…</p>
        ) : (
          <div key={location.pathname} className="page-enter">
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
  )
}
