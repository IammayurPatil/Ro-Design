import type { InputUnit, IonConstants, IonKey, WaterResult } from '../types'
import { fmt } from '../utils/format'
import { fromMgL, toMgL } from '../utils/units'
import { NumberInput } from './ui'

const COLS: { unit: InputUnit; label: string; key: 'mgL' | 'ppmCaCO3' | 'meq' }[] = [
  { unit: 'mg/L', label: 'mg/L', key: 'mgL' },
  { unit: 'ppmCaCO3', label: 'ppm CaCO₃', key: 'ppmCaCO3' },
  { unit: 'meq/L', label: 'meq/L', key: 'meq' },
]

const ION_LABEL: Partial<Record<IonKey, string>> = {
  NH4: 'NH₄', CO3: 'CO₃', HCO3: 'HCO₃', NO3: 'NO₃', SO4: 'SO₄', SiO2: 'SiO₂',
}

/** Vontron 6.1 never allows CO3 to be typed (always 0), so it is read-only here too. */
const READ_ONLY_IONS: IonKey[] = ['CO3']

/**
 * Ion table. Only the column of the selected input unit is editable; B and SiO2 show "n.a"
 * in the other two columns. Values shown come from the backend analysis when available.
 */
export function IonGrid({
  title, ions, mgL, analysis, constants, inputUnit, locked, onChange, changed,
}: {
  title: string
  ions: IonKey[]
  mgL: Record<IonKey, number>
  analysis: WaterResult | null | undefined
  constants: IonConstants
  inputUnit: InputUnit
  locked: boolean
  onChange: (ion: IonKey, mgL: number) => void
  /** Ions changed by the last Auto Balance, with their value before (mg/L). Marked in the table. */
  changed?: Partial<Record<IonKey, number>>
}) {
  // the bar under each ion is its meq/L against the largest one of this table
  const meqOf = (ion: IonKey) => (constants.ions[ion].eqWt === null ? 0 : analysis?.rows?.[ion]?.meq ?? fromMgL(constants, ion, mgL[ion] ?? 0, 'meq/L') ?? 0)
  const largest = Math.max(0, ...ions.map(meqOf))
  const barColour = constants.ions[ions[0]].group === 'cation' ? 'var(--tone-blue)' : 'var(--tone-teal)'
  return (
    // on a narrow screen the table scrolls sideways instead of squeezing the input fields
    <div className="overflow-x-auto rounded-lg">
    <table className="zebra w-full min-w-[26rem] text-sm tabular">
      <thead>
        <tr className="text-left text-muted">
          <th className="py-2 pr-2 font-semibold">{title}</th>
          {COLS.map((c) => (
            <th key={c.unit} className="px-1 py-2 text-right font-semibold">{c.label}</th>
          ))}
        </tr>
      </thead>
      <tbody>
        {ions.map((ion) => {
          const neutral = constants.ions[ion].eqWt === null
          const before = changed?.[ion]
          const wasChanged = before !== undefined
          return (
            <tr key={ion} style={wasChanged ? { background: 'color-mix(in srgb, var(--accent) 14%, transparent)' } : undefined} data-changed={wasChanged || undefined}>
              <th scope="row" className="py-1 pr-2 text-left font-medium">
                {ION_LABEL[ion] ?? ion}
                {wasChanged && <span className="ml-1.5 rounded bg-accent px-1.5 py-0.5 text-[10px] font-semibold uppercase text-accent-ink">balanced</span>}
                <span aria-hidden className="mt-1 block h-1.5 w-14 overflow-hidden rounded-full" style={{ background: `color-mix(in srgb, ${barColour} 12%, var(--panel))` }}>
                  <span className="block h-full rounded-full transition-[width] duration-500"
                    style={{ width: largest > 0 && meqOf(ion) > 0 ? `${Math.max(6, (meqOf(ion) / largest) * 100)}%` : 0, background: barColour }} />
                </span>
              </th>
              {COLS.map((c) => {
                const notApplicable = neutral && c.unit !== 'mg/L'
                const editable = c.unit === inputUnit && !locked && !notApplicable && !READ_ONLY_IONS.includes(ion)
                const row = analysis?.rows?.[ion]
                const value = row ? row[c.key] : fromMgL(constants, ion, mgL[ion] ?? 0, c.unit)
                return (
                  <td key={c.unit} className="px-1 py-0.5 text-right">
                    {notApplicable ? (
                      <span className="text-muted">n.a</span>
                    ) : editable ? (
                      <NumberInput
                        ariaLabel={`${ion} ${c.label}`}
                        className="w-24"
                        selectOnFocus
                        value={fromMgL(constants, ion, mgL[ion] ?? 0, c.unit)}
                        min={0}
                        onCommit={(v) => onChange(ion, toMgL(constants, ion, Math.max(v, 0), c.unit))}
                      />
                    ) : (
                      <span className="inline-block w-24 px-2">{fmt(value, 2)}</span>
                    )}
                    {wasChanged && !notApplicable && (
                      <div className="pr-2 text-[11px] text-muted" title="Value before Auto Balance">
                        was {fmt(fromMgL(constants, ion, before, c.unit), 2)}
                      </div>
                    )}
                  </td>
                )
              })}
            </tr>
          )
        })}
      </tbody>
    </table>
    </div>
  )
}
