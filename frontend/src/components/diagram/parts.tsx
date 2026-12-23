// The drawable pieces of the System configuration diagram. They only draw what buildScene() hands them.
import clsx from 'clsx'
import type { CSSProperties } from 'react'
import { G } from './scene'
import type { BankSpec, CardField, CardSpec, DosingSpec, GaugeSpec, NoteSpec, PipeSpec, PumpSpec, StreamKind, ValveSpec } from './scene'

type Vars = CSSProperties & Record<`--${string}`, string | number>
const kindVar = (k: StreamKind) => `var(--pfd-${k})`

/** Orthogonal polyline with rounded corners. */
export function pathD(pts: { x: number; y: number }[], radius = 9): string {
  if (pts.length < 2) return ''
  const f = (n: number) => Math.round(n * 100) / 100
  let d = `M${f(pts[0].x)} ${f(pts[0].y)}`
  for (let i = 1; i < pts.length - 1; i++) {
    const a = pts[i - 1]
    const b = pts[i]
    const c = pts[i + 1]
    const lin = Math.hypot(b.x - a.x, b.y - a.y)
    const lout = Math.hypot(c.x - b.x, c.y - b.y)
    const r = Math.min(radius, lin / 2, lout / 2)
    const p1 = { x: b.x + ((a.x - b.x) / lin) * r, y: b.y + ((a.y - b.y) / lin) * r }
    const p2 = { x: b.x + ((c.x - b.x) / lout) * r, y: b.y + ((c.y - b.y) / lout) * r }
    d += ` L${f(p1.x)} ${f(p1.y)} Q${f(b.x)} ${f(b.y)} ${f(p2.x)} ${f(p2.y)}`
  }
  const end = pts[pts.length - 1]
  return `${d} L${f(end.x)} ${f(end.y)}`
}

/** Period of the dash pattern in .pfd-flow (see index.css); the animation moves it by exactly one period. */
const DASH_PERIOD = 28
const DASH_PERIOD_SMALL = 14

/** A pipe: steel wall, the water inside, flowing streaks and arrows that travel along it at the speed of the flow. */
export function PipeView({ pipe }: { pipe: PipeSpec }) {
  const d = pathD(pipe.pts)
  const active = pipe.flow > 0 && pipe.speed > 0
  const arrows = active ? Math.max(1, Math.round(pipe.length / 70)) : 0
  const dur = active ? pipe.length / pipe.speed : 0
  return (
    <g className="pfd-pipe" data-pipe={pipe.id} data-kind={pipe.kind} data-active={active}>
      <title>{pipe.title}</title>
      <path d={d} className="pfd-pipe-wall" style={{ strokeWidth: pipe.width + 4 }} />
      <path d={d} className="pfd-pipe-water" style={{ stroke: active ? kindVar(pipe.kind) : 'var(--pfd-idle)', strokeWidth: pipe.width }} />
      {active && (
        <path d={d} className="pfd-flow" style={{ strokeWidth: Math.max(pipe.width - 3, 2), '--pfd-dur': `${(DASH_PERIOD / pipe.speed).toFixed(3)}s` } as Vars} />
      )}
      {Array.from({ length: arrows }, (_, i) => (
        <path key={`${d}-${i}`} d="M-2.8 -3.4 L1.8 0 L-2.8 3.4" className="pfd-arrow">
          <animateMotion path={d} dur={`${dur.toFixed(3)}s`} begin={`${(-(i / arrows) * dur).toFixed(3)}s`} repeatCount="indefinite" rotate="auto" />
        </path>
      ))}
    </g>
  )
}

export function TagView({ pipe }: { pipe: PipeSpec }) {
  if (!pipe.tag) return null
  return (
    <g className="pfd-tag" transform={`translate(${pipe.tag.at.x} ${pipe.tag.at.y})`} style={{ '--pfd-tagc': kindVar(pipe.kind) } as Vars} data-stream={pipe.tag.n}>
      <title>{pipe.tag.title}</title>
      <rect x={-12.5} y={-9.5} width={25} height={19} rx={4.5} />
      <text y={4.4} textAnchor="middle">{pipe.tag.n}</text>
    </g>
  )
}

const BLADE = 'M0 0 C2.6 -2.6 5.6 -4.8 8.8 -4.4 C7.4 -2.2 4.6 -0.2 0 1.3 Z'

export function PumpView({ pump }: { pump: PumpSpec }) {
  const r = G.pumpR
  const running = pump.spin > 0
  return (
    <g className="pfd-pump" transform={`translate(${pump.x} ${pump.y})`} data-pump={pump.id} data-running={running}>
      <title>{pump.title}</title>
      <rect x={-15} y={r + 1.5} width={30} height={4.5} rx={1.2} className="pfd-pump-base" />
      <rect x={-10} y={-r - 18} width={20} height={15} rx={2.5} className="pfd-motor" />
      {[-5, 0, 5].map((dx) => <line key={dx} x1={dx} x2={dx} y1={-r - 15} y2={-r - 6} className="pfd-motor-fin" />)}
      <rect x={-2.6} y={-r - 3} width={5.2} height={4} className="pfd-pump-shaft" />
      <circle r={r} className="pfd-pump-body" />
      <g className={clsx('pfd-impeller', running && 'pfd-spin')} style={running ? ({ '--pfd-spin': `${pump.spin.toFixed(2)}s` } as Vars) : undefined}>
        {[0, 60, 120, 180, 240, 300].map((a) => <path key={a} d={BLADE} transform={`rotate(${a})`} />)}
      </g>
      <circle r={2.3} className="pfd-pump-hub" />
      <text y={r + 18} textAnchor="middle" className="pfd-label">{pump.label}</text>
    </g>
  )
}

export function DosingView({ dosing }: { dosing: DosingSpec }) {
  const { x, y, w, h, lineX, lineY } = dosing
  return (
    <g className="pfd-dosing" data-dosing>
      <title>{`${dosing.name}: ${dosing.value}, injected into the raw water feed`}</title>
      <line x1={lineX} y1={y} x2={lineX} y2={lineY} className="pfd-dosing-line" />
      <circle cx={lineX} cy={lineY} r={4} className="pfd-dosing-point" />
      <rect x={x} y={y} width={w} height={h} rx={4.5} className="pfd-dosing-box" />
      <text x={x + w / 2} y={y + 16} textAnchor="middle" className="pfd-dosing-name">{dosing.name}</text>
      <text x={x + w / 2} y={y + 32} textAnchor="middle" className="pfd-dosing-value">{dosing.value}</text>
    </g>
  )
}

export function ValveView({ valve }: { valve: ValveSpec }) {
  return (
    <g className="pfd-valve" transform={`translate(${valve.x} ${valve.y}) rotate(${valve.rotate})`} data-valve={valve.id}>
      <path d="M-7.5 -5.5 L7.5 5.5 V-5.5 L-7.5 5.5 Z" />
      <line x1={0} y1={0} x2={0} y2={-11} />
      <rect x={-4.5} y={-14.5} width={9} height={3.4} rx={1.2} />
    </g>
  )
}

export function GaugeView({ gauge }: { gauge: GaugeSpec }) {
  const dx = gauge.stemTo.x - gauge.x
  const dy = gauge.stemTo.y - gauge.y
  return (
    <g className="pfd-gauge" transform={`translate(${gauge.x} ${gauge.y})`} data-gauge={gauge.id} data-kind={gauge.kind}
      style={{ '--pfd-gc': kindVar(gauge.kind) } as Vars}>
      <title>{gauge.title}</title>
      <line x1={0} y1={11.6} x2={dx} y2={dy} className="pfd-stem" />
      <g transform="scale(1.45)">
        <circle r={8.2} className="pfd-gauge-face" />
        <path d="M-5.6 3.9 A6.9 6.9 0 1 1 5.6 3.9" className="pfd-gauge-arc" />
        <g className="pfd-needle" style={{ transform: `rotate(${(-135 + 270 * gauge.frac).toFixed(1)}deg)` }}><line x1={0} y1={1} x2={0} y2={-5.6} /></g>
        <circle r={1.2} className="pfd-gauge-pin" />
        <text y={7.6} textAnchor="middle" className="pfd-gauge-tag">PI</text>
        <text y={-12.5} textAnchor="middle" className={clsx('pfd-gauge-value', gauge.calc && 'pfd-calc')}>{gauge.text}</text>
      </g>
    </g>
  )
}

export function NoteView({ note }: { note: NoteSpec }) {
  return <text x={note.x} y={note.y} textAnchor={note.anchor} className="pfd-note" style={note.kind ? { fill: kindVar(note.kind) } : undefined}>{note.text}</text>
}

/** Dashed hit area of an editable value (hidden from the exported picture). Opens the editor on click / Enter / Space. */
function EditHit({ x, y, w, h, label, onOpen }: { x: number; y: number; w: number; h: number; label: string; onOpen: (el: SVGGElement) => void }) {
  return (
    <g className="pfd-edit" role="button" tabIndex={0} aria-label={label}
      onClick={(e) => onOpen(e.currentTarget)}
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onOpen(e.currentTarget) } }}>
      <title>{label}</title>
      <rect x={x} y={y} width={w} height={h} rx={4} className="pfd-edit-hit" />
      {/* pencil: says "this is an input" */}
      <path className="pfd-edit-pen" transform={`translate(${x + w - 12} ${y + h / 2 - 4.5}) scale(0.375)`}
        d="M3 17.25V21h3.75L17.81 9.94l-3.75-3.75L3 17.25zM20.71 7.04a1 1 0 000-1.41l-2.34-2.34a1 1 0 00-1.41 0l-1.83 1.83 3.75 3.75 1.83-1.83z" />
    </g>
  )
}

export function CardView({ card, onEdit, canEdit }: { card: CardSpec; onEdit?: (card: CardSpec, field: CardField, anchor: SVGGElement) => void; canEdit?: (field: CardField) => boolean }) {
  const { w, h } = card
  const head = G.cardHead
  return (
    <g className="pfd-card" transform={`translate(${card.x} ${card.y})`} data-card={card.id}>
      <rect width={w} height={h} rx={4.5} className="pfd-card-body" />
      <path d={`M0 ${head} V4.5 Q0 0 4.5 0 H${w - 4.5} Q${w} 0 ${w} 4.5 V${head} Z`} style={{ fill: `var(--pfd-${card.tone === 'feed' ? 'feed' : card.tone})` }} />
      <text x={10} y={17.2} className="pfd-card-title">{card.title}</text>
      {card.rows.map((row, i) => {
        const y = head + i * G.cardRow
        return (
          <g key={row.label}>
            {i > 0 && <line x1={0} x2={w} y1={y} y2={y} className="pfd-card-rule" />}
            <text x={10} y={y + 11.5} className="pfd-card-label">{row.label}</text>
            <text x={10} y={y + 28} className={clsx('pfd-card-value', row.calc && 'pfd-calc')}>
              {row.value}
              {row.unit && <tspan dx={4} className="pfd-card-unit">{row.unit}</tspan>}
            </text>
            {onEdit && row.edit && (canEdit?.(row.edit.field) ?? true) && (
              <EditHit x={5} y={y + 13.5} w={w - 10} h={17} label={`Edit ${card.title.toLowerCase()} ${row.label.toLowerCase()}`}
                onOpen={(el) => onEdit(card, row.edit!.field, el)} />
            )}
          </g>
        )
      })}
    </g>
  )
}

/** A bank of pressure vessels between two manifolds, with the water moving through the elements. */
export function BankView({ bank, gradId, onEdit }: { bank: BankSpec; gradId: string; onEdit?: (bank: BankSpec, anchor: SVGGElement) => void }) {
  const { vesselX, vesselW, rowTops } = bank
  const active = bank.speed > 0
  const inner = G.capW
  const elements = Math.min(Math.max(bank.elements, 1), 8)
  const sepStep = (vesselW - 2 * inner) / elements // each element takes an equal share of the vessel
  const rec = bank.recovery ?? 0.2
  const bars = [bank.x, bank.x + bank.w - G.manifoldW]
  return (
    <g className="pfd-bank pfd-pop" data-bank={bank.id}>
      <title>{bank.title}</title>
      <defs>
        <linearGradient id={gradId} gradientUnits="userSpaceOnUse" x1={vesselX} y1={0} x2={vesselX + vesselW} y2={0}>
          <stop offset="0" style={{ stopColor: bank.stage === 1 && bank.pass === 1 ? 'var(--pfd-feed)' : bank.stage === 1 ? 'var(--pfd-permeate)' : 'var(--pfd-interstage)', stopOpacity: 0.34 }} />
          <stop offset="1" style={{ stopColor: 'var(--pfd-concentrate)', stopOpacity: 0.2 + 0.5 * rec }} />
        </linearGradient>
      </defs>
      {rowTops.map((ty, r) => (
        <g key={r} className="pfd-vessel-row">
          <rect x={vesselX} y={ty} width={vesselW} height={G.vesselH} rx={5.5} className="pfd-vessel" />
          <rect x={vesselX + 2} y={ty + 2} width={vesselW - 4} height={G.vesselH - 4} rx={4} fill={`url(#${gradId})`} />
          {Array.from({ length: elements - 1 }, (_, k) => (
            <line key={k} x1={vesselX + inner + (k + 1) * sepStep} x2={vesselX + inner + (k + 1) * sepStep} y1={ty + 1.5} y2={ty + G.vesselH - 1.5} className="pfd-element-sep" />
          ))}
          {active && (
            <line x1={vesselX + inner} x2={vesselX + vesselW - inner} y1={ty + G.vesselH / 2} y2={ty + G.vesselH / 2}
              className="pfd-flow pfd-flow-sm" style={{ strokeWidth: 3.2, '--pfd-dur': `${(DASH_PERIOD_SMALL / bank.speed).toFixed(3)}s` } as Vars} />
          )}
        </g>
      ))}
      {bars.map((bx) => <rect key={bx} x={bx} y={bank.y - 4} width={G.manifoldW} height={bank.h + 8} rx={2.6} className="pfd-manifold" />)}
      <text x={bank.x + bank.w / 2 - (bank.rearIntake ? 7 : 0)} y={bank.y - 9} textAnchor="middle" className="pfd-bank-head">{bank.header}</text>
      {onEdit && (
        <EditHit x={bank.x + bank.w / 2 - (bank.rearIntake ? 61 : 66)} y={bank.y - 26} w={bank.rearIntake ? 110 : 132} h={21} label={`Edit pass ${bank.pass} stage ${bank.stage} vessels and elements`}
          onOpen={(el) => onEdit(bank, el)} />
      )}
      <text x={bank.x + bank.w / 2 - 4} y={bank.y + bank.h + 19} textAnchor="middle" className="pfd-bank-foot">{bank.footer}</text>
      <text x={bank.x + bank.w / 2 - 4} y={bank.y + bank.h + 33} textAnchor="middle" className="pfd-bank-model">{bank.model}</text>
    </g>
  )
}
