import { useEffect, useId, useRef } from 'react'
import { createPortal } from 'react-dom'
import type { ElementSpec } from '../types'

/** US gallons per day in one m3/day. */
const GPD_PER_M3D = 1000 / 3.785411784

const num = (v: unknown, dp: number): string => (typeof v === 'number' && Number.isFinite(v) ? v.toFixed(dp) : '—')

/** The specification rows of an element, in the order of the client's performance sheet. */
export function elementSpecRows(spec: ElementSpec | undefined): { label: string; value: string }[] {
  const flow = typeof spec?.testFlowGpd === 'number' ? spec.testFlowGpd / GPD_PER_M3D : null
  return [
    { label: 'Area (ft²)', value: num(spec?.areaFt2, 0) },
    { label: 'Salt Rejection (%)', value: num(spec?.testRejectionPct, 1) },
    { label: 'Min. Salt Rejection (%)', value: num(spec?.minRejectionPct, 1) },
    // an element without a datasheet boron rejection shows NA, as in the sheet
    { label: 'Boron Rejection (%)', value: spec?.boronRejectionPct == null ? 'NA' : num(spec.boronRejectionPct, 0) },
    { label: 'Flux (m²/day)', value: num(flow, 1) },
  ]
}

/** "i" button that opens the specification pop-up of the product. */
export function SpecToggle({ open, onClick }: { open: boolean; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} aria-haspopup="dialog" aria-expanded={open} aria-label="Show specification" title="Show specification"
      className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-border bg-panel px-2.5 text-xs font-semibold text-ink transition hover:border-accent/50 hover:bg-surface">
      <svg aria-hidden viewBox="0 0 24 24" className="h-4 w-4 text-accent" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="12" cy="12" r="9" /><path d="M12 11v5M12 8h.01" />
      </svg>
      Specs
    </button>
  )
}

/**
 * Small pop-up with the specification of one product (the columns of the client's performance sheet). Closes with the cross,
 * Escape or a click on the backdrop;
 * focus moves into the pop-up and returns to the button that opened it.
 */
export function ElementSpecDialog({ model, spec, onClose }: { model: string; spec: ElementSpec | undefined; onClose: () => void }) {
  const rows = elementSpecRows(spec)
  const titleId = useId()
  const closeRef = useRef<HTMLButtonElement>(null)
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose

  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null
    closeRef.current?.focus()
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.stopPropagation(); onCloseRef.current() }
    }
    document.addEventListener('keydown', onKey, true)
    return () => {
      document.removeEventListener('keydown', onKey, true)
      opener?.focus?.()
    }
  }, [])

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div aria-hidden className="dialog-backdrop pointer-events-none absolute inset-0" />
      <div role="dialog" aria-modal="true" aria-labelledby={titleId}
        className="dialog-enter relative w-full max-w-xl rounded-xl border border-border bg-panel p-4 shadow-card">
        <div className="mb-3 flex items-center justify-between gap-3">
          <h2 id={titleId} className="min-w-0 truncate text-sm font-semibold">{model} <span className="font-normal text-muted">· Specification</span></h2>
          <button ref={closeRef} type="button" onClick={onClose} aria-label="Close specification"
            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-muted transition hover:bg-surface hover:text-ink">
            <svg aria-hidden viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="M6 6l12 12M18 6L6 18" /></svg>
          </button>
        </div>
        <div className="overflow-x-auto rounded-lg border border-border">
          <table className="w-full border-collapse text-center text-xs tabular">
            <thead>
              <tr>
                {rows.map((r) => (
                  <th key={r.label} scope="col" className="border-r border-white/30 bg-accent px-2 py-2 font-semibold text-accent-ink last:border-r-0">{r.label}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              <tr className="bg-surface">
                {rows.map((r) => (
                  <td key={r.label} className="border-r border-border px-2 py-2.5 text-sm font-semibold last:border-r-0">{r.value}</td>
                ))}
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </div>,
    document.body,
  )
}
