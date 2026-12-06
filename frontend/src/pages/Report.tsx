import clsx from 'clsx'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { api } from '../api/client'
import { ConfigDiagram } from '../components/ConfigDiagram'
import { ElementProfileCharts, IndexChart, IonCompositionChart, SaturationChart } from '../components/charts'
import { MessagesPanel } from '../components/MessagesPanel'
import { Badge, Button } from '../components/ui'
import { recalculateAll, useAction } from '../hooks'
import { isStale, useProjectStore } from '../store/projectStore'
import type { ReportCell, ReportModel, ReportPass, ReportTable } from '../types'
import { fileName, fmt, saveBlob } from '../utils/format'
import { diagramToPng } from '../utils/diagramImage'
import { PROJECT_EXT, encodeProject } from '../utils/projectFile'

/** Saves the project in the program's own encrypted format (.rodx). */
export async function downloadProject() {
  const { project } = useProjectStore.getState()
  // results are a cache; they are recalculated on load
  const bytes = await encodeProject({ ...project, results: {} })
  saveBlob(new Blob([bytes], { type: 'application/octet-stream' }), fileName(project.project.name, project.project.date, PROJECT_EXT))
}

/** Text of a report cell. toFixed rounds the stored binary value like C's printf, as Vontron does (813.05 -> 813.0). */
export function reportCellText(c: ReportCell): string {
  if (c === null || c === undefined) return ''
  return typeof c === 'object' ? c.v.toFixed(c.dp) : String(c)
}

type Tone = 'blue' | 'violet' | 'teal' | 'amber' | 'green'

/** A titled section of the report: a water-drop chip, the title (and the unit line, if any) and a rule under them. */
function Block({ title, unit, tone = 'blue', children }: { title: string; unit?: string; tone?: Tone; children: ReactNode }) {
  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1 border-b border-border pb-2">
        <h3 className="flex items-center gap-2.5 text-sm font-semibold uppercase tracking-wide text-ink">
          <span aria-hidden className="inline-flex h-7 w-7 items-center justify-center rounded-lg"
            style={{ background: `color-mix(in srgb, var(--tone-${tone}) 16%, var(--panel))` }}>
            <span className="h-2.5 w-2.5 rotate-45 rounded-full rounded-tl-none" style={{ background: `var(--tone-${tone})` }} />
          </span>
          <span>{title}</span>
        </h3>
        {unit && <span className="text-xs text-muted">{unit}</span>}
      </div>
      {children}
    </section>
  )
}

const ZEBRA: Record<Tone, string> = { blue: 'zebra-blue', green: 'zebra-green', teal: '', violet: 'zebra-violet', amber: 'zebra-amber' }

/** Report table: tinted head, alternating rows. Numbers are printed like Vontron (printf rounding). */
function DataTable({ table, center = false, tone = 'teal', className }: { table: ReportTable; center?: boolean; tone?: Tone; className?: string }) {
  const align = center ? 'text-center' : 'text-left'
  return (
    <div className={clsx('overflow-x-auto', className)}>
      <table className={clsx('zebra w-full min-w-[420px] text-sm tabular', ZEBRA[tone])}>
        {table.head.length > 0 && (
          <thead><tr>{table.head.map((h, i) => <th key={i} className={clsx('px-2 py-1.5', i === 0 ? 'text-left' : align)}>{h}</th>)}</tr></thead>
        )}
        <tbody>
          {table.rows.map((row, ri) => (
            <tr key={ri}>
              {row.map((c, ci) => <td key={ci} className={clsx('px-2 py-1.5', ci === 0 ? 'text-left font-medium' : align)}>{reportCellText(c)}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

/** Label / value tiles (project details, system summary). */
function Tiles({ items, cols = 'sm:grid-cols-2 lg:grid-cols-4' }: { items: { label: string; value: string; unit?: string }[]; cols?: string }) {
  return (
    <dl className={clsx('grid grid-cols-1 gap-2.5', cols)}>
      {items.map((it, i) => (
        <div key={`${it.label}-${i}`} className="rounded-xl border border-border bg-surface px-3 py-2">
          <dt className="text-[11px] font-semibold uppercase tracking-wide text-muted">{it.label}</dt>
          <dd className="mt-0.5 flex items-baseline gap-1.5 break-words text-base font-semibold tabular">
            <span>{it.value || '—'}</span>
            {it.unit && <span className="text-xs font-normal text-muted">{it.unit}</span>}
          </dd>
        </div>
      ))}
    </dl>
  )
}

function PassSection({ model, block, note }: { model: ReportModel; block: ReportPass; note?: string[] }) {
  const n = block.pass
  const unit = `Unit: Flow ${model.units.flow}, Pressure ${model.units.pressure}, TDS ${model.units.tds}`
  return (
    <div className="space-y-7" data-testid={`report-pass-${n}`}>
      <Block title={`System Summary -- Pass ${n}`} tone="blue">
        <Tiles cols="sm:grid-cols-2 lg:grid-cols-3"
          items={block.summary.filter((it) => it.label).map((it) => ({ label: it.label, value: reportCellText(it.value), unit: it.unit }))} />
      </Block>
      {block.array && <div className="max-w-xl"><DataTable table={block.array} tone="blue" /></div>}
      <Block title={`Summary of All Stages -- Pass ${n}`} unit={unit} tone="teal"><DataTable table={block.stages} center /></Block>
      <Block title={`Ionic Summary -- Pass ${n}(ppm)`} tone="green"><DataTable table={block.ions} tone="green" /></Block>
      <Block title={`Array Details -- Pass ${n}`} unit={unit} tone="violet">
        <DataTable table={block.elements} center tone="violet" />
        {note && note.length > 0 && (
          <div className="space-y-1.5 rounded-xl border border-border bg-surface px-4 py-3 text-xs leading-relaxed text-muted" data-testid="report-note">
            {note.map((t, i) => <p key={i} className={i === 0 ? 'font-medium text-ink' : undefined}>{t}</p>)}
          </div>
        )}
      </Block>
    </div>
  )
}

function WarningList({ heading, items, prefix = '' }: { heading: string; items: string[]; prefix?: string }) {
  return (
    <div className="space-y-1.5">
      <div className="text-sm font-medium">{heading}</div>
      {items.length ? (
        <ul className="space-y-1.5">
          {items.map((t, i) => (
            <li key={i} className="flex gap-2 rounded-lg border border-danger/30 bg-danger/5 px-3 py-2 text-sm font-medium text-danger">
              <span aria-hidden>⚠</span><span>{prefix}{t}</span>
            </li>
          ))}
        </ul>
      ) : (
        <div className="flex items-center gap-2 rounded-lg border border-border bg-surface px-3 py-2 text-sm text-muted">
          <span aria-hidden className="text-[var(--tone-green)]">✓</span>None
        </div>
      )}
    </div>
  )
}

function Warnings({ model }: { model: ReportModel }) {
  const w = model.warnings
  const n = w.passCount
  return (
    <Block title={`${n} Pass RO System Warnings`} tone="amber">
      <div className="space-y-4">
        {w.solubility !== null && <WarningList heading={`${n} pass RO system Solubility Warnings`} items={w.solubility} />}
        <WarningList heading={`${n} pass RO system Design Warnings`} items={w.design} prefix="Warning: " />
      </div>
    </Block>
  )
}

export default function Report() {
  const { project, signatures, constants } = useProjectStore()
  const [dlError, setDlError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [model, setModel] = useState<ReportModel | null>(null)
  const [modelError, setModelError] = useState<string | null>(null)
  const recalc = useAction(recalculateAll)
  const diagramRef = useRef<HTMLDivElement>(null)
  const U = constants!.units
  const r = project.results
  const info = project.project
  const stale = (['water', 'scaling', 'design'] as const).some((k) => isStale(project, signatures, k))

  // the report body is calculated by the server from the current inputs, so it is never out of date
  const inputKey = JSON.stringify([project.project, project.water, project.scaling, project.design])
  useEffect(() => {
    let alive = true
    api.reportData(project).then((m) => { if (alive) { setModel(m); setModelError(null) } })
      .catch((e: Error) => { if (alive) setModelError(e.message) })
    return () => { alive = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inputKey])

  const downloadPdf = async () => {
    setBusy(true)
    setDlError(null)
    try {
      // the picture must show the current numbers, so recalculate first when the inputs changed
      if (stale) {
        await recalculateAll().catch(() => undefined)
        await new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done())))
      }
      // the system configuration picture is drawn in the browser; if that fails the report is still produced
      let picture: string | undefined
      const svg = diagramRef.current?.querySelector<SVGSVGElement>('svg.pfd')
      if (svg) picture = await diagramToPng(svg).catch(() => undefined)
      saveBlob(await api.reportPdf(project, picture), fileName(info.name, info.date, 'pdf'))
    } catch (e) {
      setDlError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-4">
      <div className="mx-auto flex max-w-5xl flex-wrap items-center gap-2">
        <Button onClick={downloadPdf} disabled={busy}>{busy ? 'Preparing…' : 'Download PDF'}</Button>
        {stale && (
          <>
            <Badge tone="danger">Charts out of date</Badge>
            <Button variant="secondary" onClick={() => recalc.run()} disabled={recalc.busy}>Recalculate all</Button>
          </>
        )}
        <span className="text-xs text-muted">The PDF is calculated fresh from the current inputs and includes the system configuration picture.</span>
      </div>
      {(dlError || recalc.error || modelError) && <MessagesPanel messages={[{ level: 'error', text: (dlError || recalc.error || modelError)! }]} />}

      <article className="mx-auto max-w-5xl overflow-hidden rounded-2xl border border-border bg-panel shadow-card">
        <header className="app-header relative overflow-hidden px-5 py-6 text-white sm:px-8">
          <div aria-hidden className="pointer-events-none absolute inset-0">
            <span className="wave wave-1" />
            <span className="wave wave-2" />
            <span className="wave wave-3" />
          </div>
          <div className="relative flex items-center gap-3.5">
            <span aria-hidden className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-white/15 ring-1 ring-white/30">
              <span className="h-4 w-4 rotate-45 rounded-full rounded-tl-none bg-gradient-to-br from-cyan-100 to-sky-400 shadow-[0_0_14px_rgba(125,211,252,0.8)]" />
            </span>
            <div className="leading-tight">
              <h1 className="text-xl font-semibold tracking-wide sm:text-2xl">RO System Design Report</h1>
              <p className="mt-1 text-xs text-white/75">Reverse osmosis system design · calculated from the current inputs</p>
            </div>
          </div>
        </header>

        <div className="space-y-8 p-5 sm:p-8">
          {!model && !modelError && <p className="text-sm text-muted">Calculating the report…</p>}
          {model && (
            <>
              <Block title="Project Information" tone="violet">
                <Tiles items={[
                  { label: 'Project name', value: model.project.name },
                  { label: 'Date', value: model.project.date },
                  { label: 'Designed by', value: model.project.designedBy },
                  { label: 'Company', value: model.project.company },
                ]} />
              </Block>
              {model.passes.length === 0 && (
                <Block title="System Summary" tone="blue">
                  {(model.errors.length ? model.errors : ['The design was not calculated.']).map((t, i) => (
                    <p key={i} className="rounded-lg border border-danger/30 bg-danger/5 px-3 py-2 text-sm font-medium text-danger">{t}</p>
                  ))}
                </Block>
              )}
              {model.passes.map((b, i) => <PassSection key={b.pass} model={model} block={b} note={i === model.passes.length - 1 ? model.note : undefined} />)}
              <Warnings model={model} />
              {model.scaling && (
                <Block title="Scaling Calculations" tone="green">
                  <p className="text-sm text-muted">{model.scaling.caption}</p>
                  <DataTable table={model.scaling} tone="green" className="max-w-2xl" />
                </Block>
              )}
            </>
          )}

          <Block title="System Configuration" tone="violet">
            <div ref={diagramRef} className="rounded-xl border border-border bg-panel p-3">
              <ConfigDiagram design={project.design} result={r.design} stale={stale || !r.design} units={U}
                feedTds={(!stale && r.design?.system.feedTDS) || r.water?.tds || null} />
            </div>
          </Block>

          <section className="space-y-6 border-t border-border pt-6">
            <h2 className="text-lg font-semibold">Appendix</h2>

            <Block title="Water analysis" tone="blue">
              {r.water ? (
                <div className="space-y-3">
                  <div className="overflow-x-auto">
                    <table className="zebra zebra-blue w-full min-w-[420px] text-sm tabular">
                      <thead><tr><th className="text-left">Ion</th><th className="text-right">mg/L</th><th className="text-right">ppm CaCO₃</th><th className="text-right">meq/L</th></tr></thead>
                      <tbody>
                        {r.water.order.map((ion) => (
                          <tr key={ion}>
                            <td className="py-1 font-medium">{ion}</td>
                            <td className="text-right">{fmt(r.water!.rows[ion].mgL)}</td>
                            <td className="text-right">{fmt(r.water!.rows[ion].ppmCaCO3, 2, 'n.a')}</td>
                            <td className="text-right">{fmt(r.water!.rows[ion].meq, 2, 'n.a')}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <Tiles cols="grid-cols-2 sm:grid-cols-3 lg:grid-cols-6" items={[
                    { label: 'TDS', value: fmt(r.water.tds), unit: 'mg/L' },
                    { label: 'Cations', value: fmt(r.water.cations, 1), unit: 'meq/L' },
                    { label: 'Anions', value: fmt(r.water.anions, 1), unit: 'meq/L' },
                    { label: 'Balance', value: fmt(r.water.balance, 1), unit: 'meq/L' },
                    { label: 'Temperature', value: fmt(project.water.temperatureC, 1), unit: '°C' },
                    { label: 'pH', value: fmt(project.water.pH) },
                  ]} />
                </div>
              ) : <p className="text-sm text-muted">Not calculated.</p>}
            </Block>

            <Block title="Charts" tone="teal">
              <div className="grid gap-4 lg:grid-cols-2">
                <SaturationChart scaling={r.scaling} />
                <IndexChart scaling={r.scaling} />
                <IonCompositionChart feed={r.water?.ionsMgL ?? null}
                  concentrate={r.design?.engineOk ? r.design.system.concentrateIons : r.scaling?.columns.concentrate.ions ?? null}
                  permeate={r.design?.engineOk ? r.design.system.permeateIons : null} />
                <ElementProfileCharts design={r.design} units={U} unitSet={project.design.unitSet} />
              </div>
            </Block>

            <Block title="Notes and disclaimer" tone="amber">
              <ul className="list-disc space-y-1.5 rounded-xl border border-border bg-surface py-3 pl-8 pr-4 text-sm text-muted">
                <li>Water Analysis and the core Scaling formulas reproduce Vontron RO Design Software 6.1 (verified by golden tests).</li>
                <li>Provisional (not yet confirmed against Vontron): the design engine (pressures, permeate quality, energy), pH adjustment, softening,
                  antiscalant limits, the CaCO₃ (LSI) warning threshold, the general Ksp form, S&DSI above I = 0.13, the SrSO₄ step at TDS 4000 and the design limits per water type.</li>
                <li>Missing element datasheet values are reported as errors, not guessed.</li>
              </ul>
            </Block>
          </section>
        </div>
      </article>
    </div>
  )
}
