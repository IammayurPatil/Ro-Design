import clsx from 'clsx'
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react'
import type { DesignInput, DesignResult, UnitConstants } from '../types'
import { fmt as fmtNum } from '../utils/format'
import { FLOW_LABEL, flowToDisplay, pressureToDisplay, unitsFor } from '../utils/units'
import { BankView, CardView, DosingView, GaugeView, NoteView, PipeView, PumpView, TagView, ValveView } from './diagram/parts'
import { buildScene } from './diagram/scene'
import type { BankSpec, CardEdit, CardField, CardSpec, DosingInput, Formatters, PhInput, StreamKind } from './diagram/scene'
import { NumberInput, Select } from './ui'

const LEGEND: Record<StreamKind, string> = {
  feed: 'Feed',
  interstage: 'Interstage concentrate',
  concentrate: 'Concentrate',
  permeate: 'Permeate',
  recycle: 'Recycle',
}

// ---- zoom: 1 = one drawing unit per pixel. 'fit' stretches the drawing to the width of the page.
type Zoom = number | 'fit'
const ZOOM_KEY = 'ro-diagram-zoom'
const ZOOM_MIN = 0.4
const ZOOM_MAX = 2
const ZOOM_STEP = 0.1
const ZOOM_DEFAULT = 0.8

function readZoom(): Zoom {
  try {
    const v = localStorage.getItem(ZOOM_KEY)
    if (v === 'fit') return 'fit'
    const n = Number(v)
    if (v !== null && Number.isFinite(n) && n >= ZOOM_MIN && n <= ZOOM_MAX) return n
  } catch { /* storage not available */ }
  return ZOOM_DEFAULT
}

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

/** What the diagram can change when it is editable. Each handler gets the value as the user typed it (display units). */
export interface DiagramEdit {
  onFeedTemp: (c: number) => void
  /** Only given when the water is entered as a TDS (with individual ions the TDS is calculated, not typed). */
  onFeedTds?: (mgL: number) => void
  onPermeateFlow: (displayValue: number) => void
  /** The system recovery in %. */
  onRecovery: (systemPct: number) => void
  onStage: (pass: number, stage: number, patch: { vessels?: number; elementsPerVessel?: number }) => void
  onModel: (pass: number, stage: number, model: string) => void
  models: { value: string; label: string }[]
}

type Box = { left: number; top: number; bottom: number }
type Editing =
  | { kind: 'field'; field: CardField; title: string; label: string; edit: CardEdit; at: Box }
  | { kind: 'bank'; bank: BankSpec; at: Box }

const FIELD_UNIT: Record<CardField, (f: Formatters) => string> = {
  feedTemp: () => '°C', feedTds: () => 'mg/L', permeateFlow: (f) => f.flowUnit, recovery: () => '%',
}

/**
 * The small editor that opens next to a value or a bank. It closes on Escape, on a click outside and when focus moves
 * away. A single value also closes when it is applied with Enter (that leaves no focus); with `sticky` (several fields)
 * it stays open so the next field can be edited straight away.
 */
function Editor({ at, width, label, sticky = false, onClose, children }: { at: Box; width: number; label: string; sticky?: boolean; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const away = (e: PointerEvent) => {
      const t = e.target as Element | null
      if (ref.current && t && !ref.current.contains(t) && !t.closest('.pfd-edit')) onClose()
    }
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() } // focus may be nowhere after Enter
    document.addEventListener('pointerdown', away)
    document.addEventListener('keydown', esc)
    return () => { document.removeEventListener('pointerdown', away); document.removeEventListener('keydown', esc) }
  }, [onClose])
  return (
    <div ref={ref} role="dialog" aria-label={label}
      className="absolute z-20 space-y-2 rounded-xl border border-frame bg-panel p-2.5 text-ink shadow-card"
      style={{ left: at.left, top: at.bottom + 6, width }}
      onBlur={(e) => {
        const to = e.relatedTarget as Node | null
        if (!e.currentTarget.contains(to) && (to || !sticky)) onClose()
      }}>
      {children}
    </div>
  )
}

/**
 * System configuration diagram. Drawn from the design inputs, so it follows any number of passes, stages, vessels and
 * elements; the water moves at a speed that follows each pipe's flow; the cards and gauges show the calculated values
 * (dimmed once the inputs have changed since the last calculation).
 */
export function ConfigDiagram({ design, result, stale = false, feedTds = null, dosing = null, ph = null, units, edit }: {
  design: DesignInput
  /** Makes the values on the cards and the vessel counts editable right in the drawing. */
  edit?: DiagramEdit
  result?: DesignResult | null
  /** The inputs changed after the last calculation, or there is none. */
  stale?: boolean
  feedTds?: number | null
  /** The chemical dosed into the raw water feed (see dosingFor). */
  dosing?: DosingInput | null
  /** Feed pH values for the feed and concentrate cards (see phFor). */
  ph?: PhInput | null
  units: UnitConstants
}) {
  const uid = useId().replace(/:/g, '')
  const svgRef = useRef<SVGSVGElement>(null)
  const [paused, setPaused] = useState(prefersReducedMotion)
  const [zoom, setZoomState] = useState<Zoom>(readZoom)
  const setZoom = (z: Zoom) => {
    setZoomState(z)
    try { localStorage.setItem(ZOOM_KEY, String(z)) } catch { /* not saved */ }
  }
  /** The scale on screen right now (needed to step from "fit"). */
  const currentScale = (width: number) => (zoom === 'fit' ? (svgRef.current?.getBoundingClientRect().width || width) / width : zoom)
  const stepZoom = (dir: 1 | -1, width: number) => {
    const next = Math.round((currentScale(width) + dir * ZOOM_STEP) * 10) / 10
    setZoom(Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, next)))
  }

  const fmt = useMemo<Formatters>(() => {
    const { flow: fu, pressure: pu } = unitsFor(units, design.unitSet)
    const flowDp = fu === 'gpd' || fu === 'm3/d' ? 1 : 2
    return {
      flow: (v) => fmtNum(flowToDisplay(units, v, fu), flowDp, '—'),
      flowUnit: FLOW_LABEL[fu],
      pressure: (v) => fmtNum(pressureToDisplay(units, v, pu), pu === 'psi' ? 1 : 2, '—'),
      pressureUnit: pu,
      tds: (v) => fmtNum(v, 2, '—'),
      percent: (v) => fmtNum(v, 2, '—'),
      flowValue: (v) => flowToDisplay(units, v, fu),
    }
  }, [units, design.unitSet])

  const scene = useMemo(() => buildScene({ design, result, stale: stale || !result, feedTds, dosing, ph, fmt }), [design, result, stale, feedTds, dosing, ph, fmt])

  const boxRef = useRef<HTMLDivElement>(null)
  const [editing, setEditing] = useState<Editing | null>(null)
  const anchor = (el: Element): Box => {
    const b = boxRef.current?.getBoundingClientRect()
    const r = el.getBoundingClientRect()
    const left = r.left - (b?.left ?? 0)
    return { left: Math.max(0, Math.min(left, (b?.width ?? 400) - 232)), top: r.top - (b?.top ?? 0), bottom: r.bottom - (b?.top ?? 0) }
  }
  const openField = (card: CardSpec, field: CardField, el: SVGGElement) => {
    const row = card.rows.find((r) => r.edit?.field === field)
    if (!row?.edit) return
    setEditing({ kind: 'field', field, title: card.title, label: row.label, edit: row.edit, at: anchor(el) })
  }
  const commitField = (field: CardField, v: number, e: CardEdit) => {
    if (!edit) return
    const x = Math.min(e.max ?? Infinity, Math.max(e.min ?? -Infinity, v))
    if (field === 'feedTemp') edit.onFeedTemp(x)
    else if (field === 'feedTds') edit.onFeedTds?.(x)
    else if (field === 'permeateFlow') edit.onPermeateFlow(x)
    else edit.onRecovery(x)
  }
  // an editor that is open while the drawing is rebuilt without its bank would point at nothing
  useEffect(() => { setEditing((e) => (e && e.kind === 'bank' && !scene.banks.some((b) => b.id === e.bank.id) ? null : e)) }, [scene])

  // the moving arrows are SVG animations; they follow the same pause switch as the CSS animations
  useEffect(() => {
    const svg = svgRef.current
    if (!svg) return
    if (paused) svg.pauseAnimations?.()
    else svg.unpauseAnimations?.()
  }, [paused, scene])

  return (
    <div className="pfd-scope relative" ref={boxRef}>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <ul className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted" aria-label="Legend">
          {scene.legend.map((k) => (
            <li key={k} className="flex items-center gap-1.5">
              <span className="inline-block h-1.5 w-5 rounded-full" style={{ background: `var(--pfd-${k})` }} />
              {LEGEND[k]}
            </li>
          ))}
          <li>PV = pressure vessels · ME = membrane elements</li>
          {edit && (
            <li className="flex items-center gap-1.5 font-medium text-ink">
              <span aria-hidden className="inline-flex h-4 w-9 items-center justify-end rounded pr-0.5 text-accent"
                style={{ border: '1px solid color-mix(in srgb, var(--accent) 55%, transparent)', background: 'color-mix(in srgb, var(--accent) 9%, transparent)' }}>
                <svg viewBox="0 0 24 24" className="h-2.5 w-2.5" fill="currentColor"><path d="M3 17.25V21h3.75L17.81 9.94l-3.75-3.75L3 17.25zM20.71 7.04a1 1 0 000-1.41l-2.34-2.34a1 1 0 00-1.41 0l-1.83 1.83 3.75 3.75 1.83-1.83z" /></svg>
              </span>
              Editable: click to change
            </li>
          )}
        </ul>
        <div className="flex flex-wrap items-center gap-2">
          <div role="group" aria-label="Zoom" className="inline-flex items-center overflow-hidden rounded-md border border-frame bg-panel text-xs text-ink">
            <button type="button" aria-label="Zoom out" title="Zoom out" disabled={zoom !== 'fit' && zoom <= ZOOM_MIN + 1e-9}
              onClick={() => stepZoom(-1, scene.width)} className="px-2.5 py-1 text-sm hover:bg-surface disabled:opacity-40">−</button>
            <button type="button" aria-label="Reset zoom to 100%" title="Reset to 100%" onClick={() => setZoom(1)}
              className="min-w-[3.25rem] border-x border-border px-2 py-1 tabular hover:bg-surface">
              {zoom === 'fit' ? 'Fit' : `${Math.round(zoom * 100)}%`}
            </button>
            <button type="button" aria-label="Zoom in" title="Zoom in" disabled={zoom !== 'fit' && zoom >= ZOOM_MAX - 1e-9}
              onClick={() => stepZoom(1, scene.width)} className="px-2.5 py-1 text-sm hover:bg-surface disabled:opacity-40">+</button>
            <button type="button" aria-label="Fit to width" title="Fit to the width of the page" aria-pressed={zoom === 'fit'} onClick={() => setZoom('fit')}
              className={clsx('border-l border-border px-2.5 py-1 hover:bg-surface', zoom === 'fit' && 'bg-surface font-semibold')}>Fit</button>
          </div>
          <button
            type="button"
            aria-pressed={paused}
            onClick={() => setPaused((p) => !p)}
            className="rounded-md border border-frame bg-panel px-2.5 py-1 text-xs text-ink hover:bg-surface"
          >
            {paused ? '▶ Play flow' : '❚❚ Pause flow'}
          </button>
        </div>
      </div>

      <div className="overflow-x-auto">
        <svg
          ref={svgRef}
          viewBox={`0 0 ${scene.width} ${scene.height}`}
          className={clsx('pfd h-auto', paused && 'pfd-paused')}
          style={zoom === 'fit' ? { width: '100%', maxWidth: scene.width * 1.5, minWidth: scene.width * 0.4 } : { width: scene.width * zoom, maxWidth: 'none' }}
          role="img"
          aria-label={scene.label}
          data-stale={stale || !result}
          data-idle={scene.idle}
        >
          <defs>
            <pattern id={`${uid}-grid`} width={20} height={20} patternUnits="userSpaceOnUse">
              <path d="M20 0H0V20" className="pfd-grid-line" />
            </pattern>
          </defs>
          <rect width={scene.width} height={scene.height} fill={`url(#${uid}-grid)`} />

          {scene.pipes.map((p) => <PipeView key={p.id} pipe={p} />)}
          {scene.junctions.map((j, i) => <circle key={i} cx={j.x} cy={j.y} r={3.6} className="pfd-junction" style={{ fill: `var(--pfd-${j.kind})` }} />)}
          {scene.banks.map((b) => (
            <BankView key={`${b.id}-${b.rows}-${b.elements}`} bank={b} gradId={`${uid}-${b.id}`}
              onEdit={edit ? (bank, el) => setEditing({ kind: 'bank', bank, at: anchor(el) }) : undefined} />
          ))}
          {scene.valves.map((v) => <ValveView key={v.id} valve={v} />)}
          {scene.pumps.map((p) => <PumpView key={p.id} pump={p} />)}
          {scene.gauges.map((g) => <GaugeView key={g.id} gauge={g} />)}
          {scene.cards.map((c) => (
            <CardView key={c.id} card={c} canEdit={(f) => f !== 'feedTds' || !!edit?.onFeedTds}
              onEdit={edit ? openField : undefined} />
          ))}
          {scene.dosing && <DosingView dosing={scene.dosing} />}
          {scene.pipes.map((p) => <TagView key={p.id} pipe={p} />)}
          {scene.notes.map((n) => <NoteView key={n.id} note={n} />)}
          {scene.pills.map((p) => (
            <g key={p.text} transform={`translate(${p.x} ${p.y})`} className="pfd-pill">
              <rect x={-40} y={-11.5} width={80} height={23} rx={11.5} />
              <text y={4.4} textAnchor="middle">{p.text}</text>
            </g>
          ))}
        </svg>
      </div>

      {edit && editing?.kind === 'field' && (
        <Editor at={editing.at} width={200} label={`Edit ${editing.title.toLowerCase()} ${editing.label.toLowerCase()}`} onClose={() => setEditing(null)}>
          <label className="block space-y-1">
            <span className="text-[11px] font-semibold uppercase tracking-wide text-muted">{editing.title} · {editing.label}</span>
            <span className="flex items-center gap-2">
              <NumberInput autoFocus value={editing.edit.value} dp={editing.edit.dp} min={editing.edit.min} max={editing.edit.max}
                ariaLabel={`${editing.title} ${editing.label}`} onCommit={(v) => commitField(editing.field, v, editing.edit)} />
              <span className="text-xs text-muted">{FIELD_UNIT[editing.field](fmt)}</span>
            </span>
          </label>
          <p className="text-[11px] text-muted">Enter to apply · Esc to cancel</p>
        </Editor>
      )}
      {edit && editing?.kind === 'bank' && (
        <Editor sticky at={editing.at} width={232} label={`Edit pass ${editing.bank.pass} stage ${editing.bank.stage}`} onClose={() => setEditing(null)}>
          <div className="text-[11px] font-semibold uppercase tracking-wide text-muted">Pass {editing.bank.pass} · Stage {editing.bank.stage}</div>
          <div className="grid grid-cols-2 gap-2">
            <label className="space-y-1"><span className="text-[11px] text-muted">Pressure vessels</span>
              <NumberInput autoFocus value={editing.bank.vessels} dp={0} min={1} ariaLabel="Pressure vessels"
                onCommit={(v) => edit.onStage(editing.bank.pass - 1, editing.bank.stage - 1, { vessels: Math.max(1, Math.round(v)) })} /></label>
            <label className="space-y-1"><span className="text-[11px] text-muted">Elements / vessel</span>
              <NumberInput value={editing.bank.elements} dp={0} min={1} max={8} ariaLabel="Elements per vessel"
                onCommit={(v) => edit.onStage(editing.bank.pass - 1, editing.bank.stage - 1, { elementsPerVessel: Math.min(8, Math.max(1, Math.round(v))) })} /></label>
          </div>
          <label className="block space-y-1"><span className="text-[11px] text-muted">Product</span>
            <Select value={editing.bank.model} options={edit.models} ariaLabel="Element product"
              onChange={(m) => { edit.onModel(editing.bank.pass - 1, editing.bank.stage - 1, m); setEditing({ ...editing, bank: { ...editing.bank, model: m } }) }} /></label>
          <p className="text-[11px] text-muted">Enter to apply · Esc to close</p>
        </Editor>
      )}
      {scene.idle && <p className="mt-2 text-xs text-muted">Enter a recovery between 0 and 100 % and a permeate flow above 0 to start the flow.</p>}
    </div>
  )
}
