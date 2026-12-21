import { useMemo, useState } from 'react'
import { api } from '../api/client'
import { IonGrid } from '../components/IonGrid'
import { MessagesPanel } from '../components/MessagesPanel'
import { AnimatedValue, Button, Card, Checkbox, Field, NumberInput, Radio, Select, TextInput } from '../components/ui'
import { useProjectStore } from '../store/projectStore'
import type { BalanceAdjustment, InputUnit, IonKey, Message, Water } from '../types'
import { fmt } from '../utils/format'

/** TDS in the middle of a ring that shows the cations (blue) against the anions (green). Decoration: the numbers are listed below it. */
function TdsRing({ tds, cations, anions }: { tds?: number; cations?: number; anions?: number }) {
  const total = (cations ?? 0) + (anions ?? 0)
  const share = total > 0 ? ((cations ?? 0) / total) * 100 : 0
  // the ring fills in (CSS --share); with no ions it stays an empty grey ring
  const ring = total > 0
    ? { ['--share' as string]: `${share}%` }
    : { background: 'var(--border)', animation: 'none', boxShadow: 'none' }
  return (
    <div aria-hidden className="tds-ring mx-auto mb-3 flex h-36 w-36 items-center justify-center rounded-full" style={ring}>
      <div className="flex h-28 w-28 flex-col items-center justify-center rounded-full bg-panel">
        <AnimatedValue className="text-2xl font-bold tabular" text={fmt(tds, 1, '—')} />
        <span className="text-xs text-muted">TDS mg/L</span>
      </div>
    </div>
  )
}

export default function WaterAnalysis() {
  const { project, constants, setWater, setIon, setProjectInfo, setWaterResult, calcError } = useProjectStore()
  const water = project.water
  const analysis = project.results.water
  const [apiError, setApiError] = useState<string | null>(null)
  const [balancing, setBalancing] = useState(false)
  // What the last Auto Balance changed. Kept only while the water is exactly as the balance left it:
  // any later edit creates a new water object, which hides the note.
  const [balanced, setBalanced] = useState<{ water: Water; adjustment: BalanceAdjustment } | null>(null)
  const adjustment = balanced && balanced.water === water ? balanced.adjustment : null
  const changed = adjustment ? { [adjustment.ion]: adjustment.fromMgL } as Partial<Record<IonKey, number>> : undefined
  const changedCount = adjustment ? Object.keys(changed!).length : 0

  // The results update live (see useLiveCalculation in App): nothing to press, nothing to wait for here.

  const order = constants!.ions.order
  const cations = useMemo(() => order.filter((k) => constants!.ions.ions[k].group === 'cation'), [order, constants])
  const others = useMemo(() => order.filter((k) => constants!.ions.ions[k].group !== 'cation'), [order, constants])
  const locked = !water.specifyIndividualSolutes
  // Individual mode: show what the user entered (no flicker while the analysis refreshes).
  // TDS-only mode: show the Na / Cl split computed by the backend.
  const shownIons = (locked ? analysis?.ionsMgL ?? water.ions : water.ions) as Record<IonKey, number>
  const v = constants!.ions.validation

  const autoBalance = async () => {
    setBalancing(true)
    try {
      const r = await api.autoBalance(water)
      setWater(r.water)
      setWaterResult(r.analysis)
      setBalanced(r.adjustment ? { water: useProjectStore.getState().project.water, adjustment: r.adjustment } : null)
      setApiError(null)
    } catch (e) {
      setApiError((e as Error).message)
    } finally {
      setBalancing(false)
    }
  }

  const messages: Message[] = [
    ...((apiError || calcError) ? [{ level: 'error' as const, text: (apiError || calcError)! }] : []),
    ...(analysis?.messages ?? []),
  ]

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
      <div className="space-y-4">
        <Card tone="violet" tinted title="Project">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Field label="Project name"><TextInput value={project.project.name} onChange={(e) => setProjectInfo({ name: e.target.value })} /></Field>
            <Field label="Date"><TextInput type="date" value={project.project.date} onChange={(e) => setProjectInfo({ date: e.target.value })} /></Field>
            <Field label="Designed by"><TextInput value={project.project.designedBy} onChange={(e) => setProjectInfo({ designedBy: e.target.value })} /></Field>
            <Field label="Company"><TextInput value={project.project.company} onChange={(e) => setProjectInfo({ company: e.target.value })} /></Field>
          </div>
        </Card>

        <Card tone="blue" tinted title="Feed water">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Field label="Water type">
              <Select value={water.waterType} onChange={(waterType) => setWater({ waterType })}
                options={constants!.waterTypes.map((t) => ({ value: t.name, label: t.name }))} />
            </Field>
            <Field label={`Temperature (°C, ${v.temperatureC.min}–${v.temperatureC.max})`}>
              <NumberInput value={water.temperatureC} min={v.temperatureC.min} max={v.temperatureC.max} dp={1}
                onCommit={(temperatureC) => setWater({ temperatureC })} ariaLabel="Temperature" />
            </Field>
            <Field label={`pH (${v.pH.min}–${v.pH.max})`}>
              <NumberInput value={water.pH} min={v.pH.min} max={v.pH.max} onCommit={(pH) => setWater({ pH })} ariaLabel="pH" />
            </Field>
            <Field label="TDS (mg/L)" hint={locked ? 'Split into Na and Cl.' : 'Calculated from the ions.'}>
              <NumberInput
                ariaLabel="TDS"
                value={locked ? water.tdsInput : analysis?.tds ?? null}
                readOnly={!locked}
                min={0}
                onCommit={(tdsInput) => setWater({ tdsInput: Math.max(tdsInput, 0) })}
              />
            </Field>
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-x-8 gap-y-3">
            <Checkbox label="Specify individual solutes" checked={water.specifyIndividualSolutes}
              onChange={(on) => {
                if (on) {
                  // keep the Na / Cl split as the starting point for individual entry
                  setWater({ specifyIndividualSolutes: true, ...(analysis ? { ions: { ...analysis.ionsMgL } } : {}) })
                } else {
                  setWater({ specifyIndividualSolutes: false, tdsInput: water.tdsInput ?? Math.round((analysis?.tds ?? 0) * 100) / 100 })
                }
              }} />
            <div className="flex items-center gap-3">
              <span className="text-sm text-muted">Enter ions in:</span>
              <Radio<InputUnit> name="inputUnit" value={water.inputUnit} onChange={(inputUnit) => setWater({ inputUnit })}
                options={[{ value: 'mg/L', label: 'mg/L' }, { value: 'ppmCaCO3', label: 'ppm CaCO₃' }, { value: 'meq/L', label: 'meq/L' }]} />
            </div>
          </div>
        </Card>

        <Card tone="teal" title="Ions" actions={<Button variant="success" onClick={autoBalance} disabled={balancing || !analysis || Math.abs(analysis.balance) < 0.05}>{balancing ? 'Balancing…' : 'Auto Balance'}</Button>}>
          <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,27rem),1fr))] gap-6">
            <IonGrid title="Cations" ions={cations} mgL={shownIons} analysis={analysis} constants={constants!.ions}
              inputUnit={water.inputUnit} locked={locked} onChange={setIon} changed={changed} />
            <IonGrid title="Anions / neutral" ions={others} mgL={shownIons} analysis={analysis} constants={constants!.ions}
              inputUnit={water.inputUnit} locked={locked} onChange={setIon} changed={changed} />
          </div>
          {adjustment && (
            <div className="mt-4 rounded-md border border-frame bg-surface p-3 text-sm" role="status" aria-label="Auto balance details">
              <p className="font-semibold">Auto Balance changed {changedCount} ion: {adjustment.ion}</p>
              <p className="mt-1 text-muted">
                {adjustment.group === 'anion' ? 'Anions' : 'Cations'} were short by {fmt(adjustment.addedMeq, 1)} meq/L
                (cations {fmt(adjustment.cationsBefore, 1)}, anions {fmt(adjustment.anionsBefore, 1)}), so{' '}
                {adjustment.ion} was increased from {fmt(adjustment.fromMgL, 2)} to {fmt(adjustment.toMgL, 2)} mg/L
                (+{fmt(adjustment.addedMgL, 2)} mg/L). All other ions are unchanged.
              </p>
            </div>
          )}
        </Card>
      </div>

      <div className="space-y-4">
        <Card tone="green" title="Summary">
          <TdsRing tds={analysis?.tds} cations={analysis?.cations} anions={analysis?.anions} />
          {!!analysis && analysis.tds > 0 && (
            <p className={`mx-auto mb-4 w-fit rounded-full px-4 py-1 text-xs font-semibold text-white ${analysis.imbalance ? 'bg-[var(--status-critical)]' : 'bg-[var(--tone-green)]'}`}>
              {analysis.imbalance ? 'Not balanced' : 'Balanced'} · {fmt(analysis.balance, 1)}
            </p>
          )}
          <dl className="grid grid-cols-2 gap-y-2 text-sm tabular">
            <dt className="text-muted">TDS (mg/L)</dt><dd className="text-right font-semibold">{fmt(analysis?.tds, 2, '—')}</dd>
            <dt className="text-muted">Cations (meq/L)</dt><dd className="text-right">{fmt(analysis?.cations, 1, '—')}</dd>
            <dt className="text-muted">Anions (meq/L)</dt><dd className="text-right">{fmt(analysis?.anions, 1, '—')}</dd>
            <dt className="text-muted">Balance (meq/L)</dt>
            <dd className={`text-right ${analysis?.imbalance ? 'font-semibold text-danger' : ''}`}>{fmt(analysis?.balance, 1, '—')}</dd>
            {adjustment && (<><dt className="text-muted">Ions changed by Auto Balance</dt><dd className="text-right">{changedCount} ({adjustment.ion})</dd></>)}
          </dl>
          <p className="mt-3 text-xs text-muted">Boron is counted as boric acid in the TDS.</p>
        </Card>
        <MessagesPanel messages={messages} />
      </div>
    </div>
  )
}
