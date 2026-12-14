import { MessagesPanel } from '../components/MessagesPanel'
import { ResultTable } from '../components/ResultTable'
import { Card, Field, NumberInput, Radio, Select } from '../components/ui'
import { useProjectStore } from '../store/projectStore'
import type { Message, ScalingOption } from '../types'
import { fmt } from '../utils/format'

const OPTIONS: { value: ScalingOption; label: string }[] = [
  { value: 'none', label: 'No chemicals added' },
  { value: 'ph_adjust', label: 'User adjusted pH' },
  { value: 'softening', label: 'Ion exchange softening' },
  { value: 'antiscalant', label: 'Dosing Antiscalants' },
]

export default function Scaling() {
  const { project, setScaling, calcError: error } = useProjectStore() // results update live as the inputs change
  const sc = project.scaling
  const result = project.results.scaling

  const messages: Message[] = [
    ...(error ? [{ level: 'error' as const, text: error }] : []),
    ...(result?.messages ?? []),
  ]

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
      <div className="space-y-4">
        <Card tone="blue" tinted title="Scaling inputs">
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Recovery (%)">
              <NumberInput value={sc.recoveryPct} min={0} max={99} dp={1} onCommit={(recoveryPct) => setScaling({ recoveryPct })} ariaLabel="Recovery" />
            </Field>
            <Field label="Temp (°C)">
              <NumberInput value={sc.temperatureC} min={1} max={45} dp={1} onCommit={(temperatureC) => setScaling({ temperatureC })} ariaLabel="Temperature" />
            </Field>
            <Field label="Feed water">
              <span className="py-1 text-sm tabular">pH {fmt(project.water.pH, 2)} · TDS {fmt(project.results.water?.tds, 2, '—')} mg/L</span>
            </Field>
          </div>
          <div className="mt-4">
            <Radio name="scalingOption" value={sc.option} options={OPTIONS} onChange={(option) => setScaling({ option })} />
          </div>
          {sc.option === 'ph_adjust' && (
            <div className="mt-4 grid gap-3 rounded-xl border border-border bg-panel p-3 sm:grid-cols-3">
              <Field label="Dosing chemical">
                <Select value={sc.phAdjust.chemical} onChange={(chemical) => setScaling({ phAdjust: { ...sc.phAdjust, chemical } })}
                  options={[{ value: 'H2SO4', label: 'H₂SO₄ (sulfuric acid)' }, { value: 'HCl', label: 'HCl (hydrochloric acid)' }, { value: 'NaOH', label: 'NaOH (sodium hydroxide)' }]} />
              </Field>
              <Field label="Target pH">
                <NumberInput value={sc.phAdjust.targetPH} min={1} max={13} onCommit={(targetPH) => setScaling({ phAdjust: { ...sc.phAdjust, targetPH } })} ariaLabel="Target pH" />
              </Field>
              <Field label="Chemical dose (mg/L)" hint="Calculated from the target pH.">
                <NumberInput value={result?.acidDose?.mgL ?? null} disabled ariaLabel="Chemical dose" />
              </Field>
            </div>
          )}
          {sc.option === 'antiscalant' && (
            <div className="mt-4 grid gap-3 rounded-xl border border-border bg-panel p-3 sm:grid-cols-3">
              <Field label="Antiscalant dose (mg/L)" hint="From your supplier. Shown in the diagram only; the results do not change. 0 clears it.">
                <NumberInput value={sc.antiscalant.doseMgL} min={0} onCommit={(v) => setScaling({ antiscalant: { doseMgL: v > 0 ? v : null } })} ariaLabel="Antiscalant dose" />
              </Field>
            </div>
          )}
          {sc.option === 'softening' && (
            <div className="mt-4 grid gap-3 rounded-xl border border-border bg-panel p-3 sm:grid-cols-2">
              <Field label="Ca leakage (mg/L)">
                <NumberInput value={sc.softening.caLeakage} min={0} onCommit={(caLeakage) => setScaling({ softening: { ...sc.softening, caLeakage } })} ariaLabel="Ca leakage" />
              </Field>
              <Field label="Mg leakage (mg/L)">
                <NumberInput value={sc.softening.mgLeakage} min={0} onCommit={(mgLeakage) => setScaling({ softening: { ...sc.softening, mgLeakage } })} ariaLabel="Mg leakage" />
              </Field>
            </div>
          )}
        </Card>

        <Card tone="green" title="Results">
          {result ? <ResultTable result={result} /> : <p className="text-sm text-muted">Calculating…</p>}
        </Card>
      </div>
      <MessagesPanel messages={messages} />
    </div>
  )
}
