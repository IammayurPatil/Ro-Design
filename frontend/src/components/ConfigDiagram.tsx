import clsx from 'clsx'
import { useEffect, useId, useMemo, useRef, useState } from 'react'
import type { DesignInput, DesignResult, UnitConstants } from '../types'
import { fmt as fmtNum } from '../utils/format'
import { FLOW_LABEL, flowToDisplay, pressureToDisplay, unitsFor } from '../utils/units'
import { BankView, CardView, GaugeView, NoteView, PipeView, PumpView, TagView, ValveView } from './diagram/parts'
import { buildScene } from './diagram/scene'
import type { Formatters, StreamKind } from './diagram/scene'

const LEGEND: Record<StreamKind, string> = {
  feed: 'Feed',
  interstage: 'Interstage concentrate',
  concentrate: 'Concentrate',
  permeate: 'Permeate',
  recycle: 'Recycle',
}

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

/**
 * System configuration diagram. Drawn from the design inputs, so it follows any number of passes, stages, vessels and
 * elements; the water moves at a speed that follows each pipe's flow; the cards and gauges show the calculated values
 * (dimmed once the inputs have changed since the last calculation).
 */
export function ConfigDiagram({ design, result, stale = false, feedTds = null, units }: {
  design: DesignInput
  result?: DesignResult | null
  /** The inputs changed after the last calculation, or there is none. */
  stale?: boolean
  feedTds?: number | null
  units: UnitConstants
}) {
  const uid = useId().replace(/:/g, '')
  const svgRef = useRef<SVGSVGElement>(null)
  const [paused, setPaused] = useState(prefersReducedMotion)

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
    }
  }, [units, design.unitSet])

  const scene = useMemo(() => buildScene({ design, result, stale: stale || !result, feedTds, fmt }), [design, result, stale, feedTds, fmt])

  // the moving arrows are SVG animations; they follow the same pause switch as the CSS animations
  useEffect(() => {
    const svg = svgRef.current
    if (!svg) return
    if (paused) svg.pauseAnimations?.()
    else svg.unpauseAnimations?.()
  }, [paused, scene])

  return (
    <div className="pfd-scope">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <ul className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted" aria-label="Legend">
          {scene.legend.map((k) => (
            <li key={k} className="flex items-center gap-1.5">
              <span className="inline-block h-1.5 w-5 rounded-full" style={{ background: `var(--pfd-${k})` }} />
              {LEGEND[k]}
            </li>
          ))}
          <li>PV = pressure vessels · ME = membrane elements</li>
        </ul>
        <button
          type="button"
          aria-pressed={paused}
          onClick={() => setPaused((p) => !p)}
          className="rounded-md border border-border bg-panel px-2.5 py-1 text-xs text-ink hover:bg-surface"
        >
          {paused ? '▶ Play flow' : '❚❚ Pause flow'}
        </button>
      </div>

      <div className="overflow-x-auto">
        <svg
          ref={svgRef}
          viewBox={`0 0 ${scene.width} ${scene.height}`}
          className={clsx('pfd h-auto', paused && 'pfd-paused')}
          style={{ width: '100%', maxWidth: scene.width * 1.5, minWidth: scene.width * 0.72 }}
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
          {scene.banks.map((b) => <BankView key={`${b.id}-${b.rows}-${b.elements}`} bank={b} gradId={`${uid}-${b.id}`} />)}
          {scene.valves.map((v) => <ValveView key={v.id} valve={v} />)}
          {scene.pumps.map((p) => <PumpView key={p.id} pump={p} />)}
          {scene.gauges.map((g) => <GaugeView key={g.id} gauge={g} />)}
          {scene.cards.map((c) => <CardView key={c.id} card={c} />)}
          {scene.pipes.map((p) => <TagView key={p.id} pipe={p} />)}
          {scene.notes.map((n) => <NoteView key={n.id} note={n} />)}
          {scene.pills.map((p) => (
            <g key={p.text} transform={`translate(${p.x} ${p.y})`} className="pfd-pill">
              <rect x={-32} y={-9} width={64} height={18} rx={9} />
              <text y={3.6} textAnchor="middle">{p.text}</text>
            </g>
          ))}
        </svg>
      </div>

      {scene.idle && <p className="mt-2 text-xs text-muted">Enter a recovery between 0 and 100 % and a permeate flow above 0 to start the flow.</p>}
    </div>
  )
}
