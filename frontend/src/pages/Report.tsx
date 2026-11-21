import { useEffect, useState, type ReactNode } from 'react'
import { api } from '../api/client'
import { ElementProfileCharts, IndexChart, IonCompositionChart, SaturationChart } from '../components/charts'
import { MessagesPanel } from '../components/MessagesPanel'
import { Badge, Button } from '../components/ui'
import { recalculateAll, useAction } from '../hooks'
import { isStale, useProjectStore } from '../store/projectStore'
import type { ReportCell, ReportModel, ReportPass, ReportTable } from '../types'
import { fileName, fmt, saveBlob } from '../utils/format'

export function downloadProjectJson() {
  const { project } = useProjectStore.getState()
  // results are a cache; they are recalculated on load
  const blob = new Blob([JSON.stringify({ ...project, results: {} }, null, 2)], { type: 'application/json' })
  saveBlob(blob, fileName(project.project.name, project.project.date, 'json'))
}

/** Text of a report cell. toFixed rounds the stored binary value like C's printf, as Vontron does (813.05 -> 813.0). */
export function reportCellText(c: ReportCell): string {
  if (c === null || c === undefined) return ''
  return typeof c === 'object' ? c.v.toFixed(c.dp) : String(c)
}

function Block({ title, unit, children }: { title: string; unit?: string; children: ReactNode }) {
  return (
    <section className="space-y-1">
      <h3 className="flex flex-wrap gap-x-8 text-sm font-semibold"><span>{title}</span>{unit && <span>{unit}</span>}</h3>
      {children}
    </section>
  )
}

/** Vontron's table look: no vertical lines, a thin rule under every row. */
function RuleTable({ table, center = false, labelBold = false }: { table: ReportTable; center?: boolean; labelBold?: boolean }) {
  const align = center ? 'text-center' : 'text-left'
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[420px] border-collapse text-sm tabular">
        {table.head.length > 0 && (
          <thead><tr className="border-b border-border">{table.head.map((h, i) => <th key={i} className={`px-1 py-1 font-normal ${align}`}>{h}</th>)}</tr></thead>
        )}
        <tbody>
          {table.rows.map((row, ri) => (
            <tr key={ri} className="border-b border-border">
              {row.map((c, ci) => <td key={ci} className={`px-1 py-1 ${align} ${labelBold && ci === 0 ? 'font-medium' : ''}`}>{reportCellText(c)}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function Summary({ items }: { items: ReportPass['summary'] }) {
  const rows = []
  for (let i = 0; i < items.length; i += 2) rows.push(items.slice(i, i + 2))
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[520px] border-collapse text-sm tabular">
        <tbody>
          {rows.map((pair, ri) => (
            <tr key={ri} className="border-b border-border">
              {pair.map((it, k) => (
                <FragmentCells key={k} label={it.label} value={reportCellText(it.value)} unit={it.unit} />
              ))}
              {pair.length === 1 && <td colSpan={3} />}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function FragmentCells({ label, value, unit }: { label: string; value: string; unit: string }) {
  return (
    <>
      <td className="px-1 py-1">{label}</td>
      <td className="px-1 py-1">{value}</td>
      <td className="px-1 py-1 pr-6 text-muted">{unit}</td>
    </>
  )
}

function PassSection({ model, block }: { model: ReportModel; block: ReportPass }) {
  const n = block.pass
  const unit = `Unit: Flow ${model.units.flow}, Pressure ${model.units.pressure}, TDS ${model.units.tds}`
  return (
    <div className="space-y-5" data-testid={`report-pass-${n}`}>
      <Block title={`System Summary -- Pass ${n}`}><Summary items={block.summary} /></Block>
      {block.array && <div className="max-w-xl"><RuleTable table={block.array} /></div>}
      <Block title={`Summary of All Stages -- Pass ${n}`} unit={unit}><RuleTable table={block.stages} center /></Block>
      <Block title={`Ionic Summary -- Pass ${n}(ppm)`}><div className="max-w-3xl"><RuleTable table={block.ions} /></div></Block>
      <Block title={`Array Details -- Pass ${n}`} unit={unit}><RuleTable table={block.elements} center /></Block>
    </div>
  )
}

function Warnings({ model }: { model: ReportModel }) {
  const w = model.warnings
  const n = w.passCount
  return (
    <Block title={`${n} Pass RO System Warnings`}>
      <div className="space-y-3 text-sm">
        {w.solubility !== null && (
          <div>
            <div>{n} pass RO system Solubility Warnings</div>
            {w.solubility.length ? w.solubility.map((t, i) => <div key={i} className="text-danger">{t}</div>) : <div className="pl-2">None</div>}
          </div>
        )}
        <div>
          <div>{n} pass RO system Design Warnings</div>
          {w.design.length ? w.design.map((t, i) => <div key={i} className="pl-2 text-danger">Warning: {t}</div>) : <div className="pl-2">None</div>}
        </div>
      </div>
    </Block>
  )
}

export default function Report() {
  const { project, signatures, constants } = useProjectStore()
  const [dlError, setDlError] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [model, setModel] = useState<ReportModel | null>(null)
  const [modelError, setModelError] = useState<string | null>(null)
  const recalc = useAction(recalculateAll)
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

  const download = async (kind: 'pdf' | 'xlsx') => {
    setBusy(kind)
    setDlError(null)
    try {
      const blob = kind === 'pdf' ? await api.reportPdf(project) : await api.reportXlsx(project)
      saveBlob(blob, fileName(info.name, info.date, kind))
    } catch (e) {
      setDlError((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Button onClick={() => download('pdf')} disabled={!!busy}>{busy === 'pdf' ? 'Preparing…' : 'Download PDF'}</Button>
        <Button onClick={() => download('xlsx')} disabled={!!busy}>{busy === 'xlsx' ? 'Preparing…' : 'Download Excel'}</Button>
        <Button variant="secondary" onClick={downloadProjectJson}>Download project JSON</Button>
        {stale && (
          <>
            <Badge tone="danger">Charts out of date</Badge>
            <Button variant="secondary" onClick={() => recalc.run()} disabled={recalc.busy}>Recalculate all</Button>
          </>
        )}
        <span className="text-xs text-muted">The PDF and Excel files are always calculated fresh from the current inputs.</span>
      </div>
      {(dlError || recalc.error || modelError) && <MessagesPanel messages={[{ level: 'error', text: (dlError || recalc.error || modelError)! }]} />}

      <article className="mx-auto max-w-5xl space-y-6 rounded-lg border border-border bg-panel p-4 sm:p-8">
        <header className="border-b border-border pb-3">
          <h1 className="text-xl font-semibold">RO System Design Report</h1>
        </header>

        {!model && !modelError && <p className="text-sm text-muted">Calculating the report…</p>}
        {model && (
          <>
            <Block title="Project Information">
              <RuleTable labelBold table={{ head: [], rows: [
                ['Project Name:', model.project.name, 'Date:', model.project.date],
                ['Designed By:', model.project.designedBy, 'Company:', model.project.company],
              ] }} />
            </Block>
            {model.passes.length === 0 && (
              <Block title="System Summary">
                {(model.errors.length ? model.errors : ['The design was not calculated.']).map((t, i) => <p key={i} className="text-sm text-danger">{t}</p>)}
              </Block>
            )}
            {model.passes.map((b) => <PassSection key={b.pass} model={model} block={b} />)}
            <Warnings model={model} />
            {model.scaling && (
              <Block title="Scaling Calculations">
                <p className="text-sm text-muted">{model.scaling.caption}</p>
                <div className="max-w-2xl"><RuleTable table={model.scaling} /></div>
              </Block>
            )}
          </>
        )}

        <section className="space-y-4 border-t border-border pt-4">
          <h2 className="font-semibold">Appendix</h2>
          <h3 className="text-sm font-semibold">Water analysis</h3>
          {r.water ? (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[420px] text-sm tabular">
                <thead><tr className="text-muted"><th className="text-left font-medium">Ion</th><th className="text-right font-medium">mg/L</th><th className="text-right font-medium">ppm CaCO₃</th><th className="text-right font-medium">meq/L</th></tr></thead>
                <tbody>
                  {r.water.order.map((ion) => (
                    <tr key={ion} className="border-t border-border">
                      <td>{ion}</td>
                      <td className="text-right">{fmt(r.water!.rows[ion].mgL)}</td>
                      <td className="text-right">{fmt(r.water!.rows[ion].ppmCaCO3, 2, 'n.a')}</td>
                      <td className="text-right">{fmt(r.water!.rows[ion].meq, 2, 'n.a')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="mt-2 text-sm tabular">
                TDS {fmt(r.water.tds)} mg/L · Cations {fmt(r.water.cations, 1)} · Anions {fmt(r.water.anions, 1)} · Balance {fmt(r.water.balance, 1)} meq/L ·
                Temperature {fmt(project.water.temperatureC, 1)} °C · pH {fmt(project.water.pH)}
              </p>
            </div>
          ) : <p className="text-sm text-muted">Not calculated.</p>}

          <h3 className="text-sm font-semibold">Charts</h3>
          <div className="grid gap-4 lg:grid-cols-2">
            <SaturationChart scaling={r.scaling} />
            <IndexChart scaling={r.scaling} />
            <IonCompositionChart feed={r.water?.ionsMgL ?? null}
              concentrate={r.design?.engineOk ? r.design.system.concentrateIons : r.scaling?.columns.concentrate.ions ?? null}
              permeate={r.design?.engineOk ? r.design.system.permeateIons : null} />
            <ElementProfileCharts design={r.design} units={U} unitSet={project.design.unitSet} />
          </div>

          <h3 className="text-sm font-semibold">Notes and disclaimer</h3>
          <ul className="list-disc space-y-1 pl-5 text-sm text-muted">
            <li>Water Analysis and the core Scaling formulas reproduce Vontron RO Design Software 6.1 (verified by golden tests).</li>
            <li>Provisional (not yet confirmed against Vontron): the design engine (pressures, permeate quality, energy), pH adjustment, softening,
              antiscalant limits, the CaCO₃ (LSI) warning threshold, the general Ksp form, S&DSI above I = 0.13, the SrSO₄ step at TDS 4000 and the design limits per water type.</li>
            <li>Missing element datasheet values are reported as errors, not guessed.</li>
          </ul>
        </section>
      </article>
    </div>
  )
}
