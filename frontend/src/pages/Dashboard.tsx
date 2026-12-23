import { ElementProfileCharts, IndexChart, IonCompositionChart, SaturationChart } from '../components/charts'
import { MessagesPanel } from '../components/MessagesPanel'
import { AnimatedValue, Card, Skeleton } from '../components/ui'
import { useProjectStore } from '../store/projectStore'
import type { IndexStatus, Message, Project } from '../types'
import { fmt } from '../utils/format'
import { FLOW_LABEL, flowToDisplay, pressureToDisplay, unitsFor } from '../utils/units'

export function allMessages(project: Project): Message[] {
  const r = project.results
  return [
    ...(r.water?.messages ?? []).map((m) => ({ ...m, page: 'Water Analysis' })),
    ...(r.scaling?.messages ?? []).map((m) => ({ ...m, page: 'Scaling' })),
    ...(r.design?.messages ?? []).map((m) => ({ ...m, page: 'Design System' })),
  ]
}

const STATUS_STYLE: Record<IndexStatus['status'], { color: string; icon: string; label: string }> = {
  green: { color: 'var(--status-good)', icon: '✓', label: 'OK' },
  amber: { color: 'var(--status-warning)', icon: '!', label: 'Near limit' },
  red: { color: 'var(--status-critical)', icon: '✕', label: 'Over limit' },
  'n/a': { color: 'var(--muted)', icon: '–', label: 'N/A' },
}

/** The four headline results, big, on the brand panel. */
function HeroMetric({ label, value, unit }: { label: string; value: string; unit?: string }) {
  return (
    <div className="hero-metric">
      <div className="hero-label">{label}</div>
      <div className="hero-value"><AnimatedValue text={value} />{unit && <span className="hero-unit">{unit}</span>}</div>
    </div>
  )
}

function Kpi({ label, value, unit }: { label: string; value: string; unit?: string }) {
  return (
    <div className="kpi-tile">
      <div className="text-xs font-medium text-muted">{label}</div>
      <div className={`mt-1 font-bold tabular ${value.length > 12 ? 'text-base' : 'text-2xl'}`}>
        <AnimatedValue text={value} />{unit && <span className="ml-1 text-xs font-normal text-muted">{unit}</span>}
      </div>
    </div>
  )
}

export default function Dashboard() {
  const { project, constants, calcError: error } = useProjectStore()
  const U = constants!.units
  const { flow: fu, pressure: pu } = unitsFor(U, project.design.unitSet)
  const r = project.results
  const s = r.design?.system
  const flow = (v?: number | null) => fmt(flowToDisplay(U, v, fu), 2, '—')
  const messages = [...(error ? [{ level: 'error' as const, text: error }] : []), ...allMessages(project)]
  const warnings = messages.filter((m) => m.level !== 'info')

  return (
    <div className="space-y-5">
      <section className="hero-panel">
        <div className="relative z-[1] mb-5">
          <p className="hero-label">Project results</p>
          <h1 className="mt-1 text-xl font-semibold sm:text-2xl">{project.project.name || 'Untitled project'}</h1>
        </div>
        <div className="grid grid-cols-2 gap-x-4 gap-y-5 lg:grid-cols-4">
          <HeroMetric label="Permeate flow" value={flow(s?.permeateFlow)} unit={FLOW_LABEL[fu]} />
          <HeroMetric label="Recovery" value={fmt(s?.recoveryPct, 1, '—')} unit="%" />
          <HeroMetric label="Feed pressure" value={fmt(pressureToDisplay(U, s?.stageFeedPressure ?? s?.feedPressure, pu), 1, '—')} unit={pu} />
          <HeroMetric label="Permeate TDS" value={fmt(s?.permeateTDS, 1, '—')} unit="mg/L" />
        </div>
      </section>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <Kpi label="Feed flow" value={flow(s?.feedFlow)} unit={FLOW_LABEL[fu]} />
        <Kpi label="Concentrate flow" value={flow(s?.concentrateFlow)} unit={FLOW_LABEL[fu]} />
        <Kpi label="Average flux" value={fmt(s?.fluxGfd, 1, '—')} unit="gfd" />
        <Kpi label="Specific energy" value={fmt(s?.specificEnergy, 3, '—')} unit="kWh/m³" />
        <Kpi label="Feed TDS" value={fmt(r.water?.tds, 1, '—')} unit="mg/L" />
        <Kpi label="Water type" value={project.water.waterType} />
      </div>

      <Card tone="green" tinted title="Scaling status (concentrate)">
        {r.scaling ? (
          <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
            {Object.entries(r.scaling.status).map(([name, st]) => {
              const sty = STATUS_STYLE[st.status]
              return (
                <li key={name} className="status-chip flex items-center gap-2 rounded-xl border border-frame bg-panel p-2.5 shadow-sm">
                  <span aria-hidden className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold text-white" style={{ background: sty.color }}>{sty.icon}</span>
                  <div className="min-w-0 flex-1 text-sm">
                    <div className="font-medium">{name}{st.index ? ` (${st.index})` : ''}</div>
                    <div className="text-xs text-muted tabular">
                      {st.value === null ? 'N/A' : st.index ? fmt(st.value, 2) : `${fmt(st.value, 1)} %`} · {sty.label}
                    </div>
                    {/* saturation in % of the limit: the tick marks the limit (a share of 1.25 of it is the full bar) */}
                    {!st.index && st.value !== null && st.limit > 0 && (
                      <div aria-hidden className="limit-bar">
                        <span className="limit-fill" style={{ width: `${Math.min(st.value / st.limit, 1.25) / 1.25 * 100}%`, background: sty.color }} />
                        <span className="limit-tick" style={{ left: `${100 / 1.25}%` }} />
                      </div>
                    )}
                  </div>
                </li>
              )
            })}
          </ul>
        ) : (
          <div role="status" aria-busy="true" className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
            <span className="sr-only">Calculating…</span>
            {Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-14" />)}
          </div>
        )}
        <p className="mt-2 text-xs text-muted">Green: below 80% of the limit · Amber: 80–100% · Red: over the limit.</p>
      </Card>

      <div className="grid gap-4 xl:grid-cols-2">
        <SaturationChart scaling={r.scaling} />
        <IonCompositionChart
          feed={r.water?.ionsMgL ?? null}
          concentrate={r.design?.engineOk ? r.design.system.concentrateIons : r.scaling?.columns.concentrate.ions ?? null}
          permeate={r.design?.engineOk ? r.design.system.permeateIons : null}
        />
        <ElementProfileCharts design={r.design} units={U} unitSet={project.design.unitSet} />
        <IndexChart scaling={r.scaling} />
      </div>

      <MessagesPanel title={`All warnings (${warnings.length})`} messages={warnings} showPage />
    </div>
  )
}
