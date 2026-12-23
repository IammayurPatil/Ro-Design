// Layout of the System configuration diagram.
//
// buildScene() is a pure function: design inputs (+ the calculation result, when there is one) in, a list of
// drawable things out (pipes, vessel banks, pumps, gauges, cards). The React side only draws what it is given, so
// the diagram follows the inputs for any number of passes, stages, vessels and elements, and every layout rule can
// be unit-tested without a browser.
import type { DesignInput, DesignResult, PassResult, ScalingInput, ScalingResult, StageResult } from '../../types'

export type StreamKind = 'feed' | 'interstage' | 'concentrate' | 'permeate' | 'recycle'
export type CardTone = 'feed' | 'permeate' | 'concentrate'
export interface Pt { x: number; y: number }

/** Number formatting is injected so the scene stays independent of the unit set. */
export interface Formatters {
  flow: (m3h: number | null | undefined) => string
  flowUnit: string
  pressure: (bar: number | null | undefined) => string
  pressureUnit: string
  tds: (mgL: number | null | undefined) => string
  percent: (v: number | null | undefined) => string
  /** A flow as a plain number in the displayed unit; needed to edit flows in the diagram. */
  flowValue?: (m3h: number) => number | null
}

/** A chemical injected into the raw water feed. */
export interface DosingInput { chemical: ScalingInput['phAdjust']['chemical'] | 'antiscalant'; doseMgL: number | null }

/** What the chosen scaling option doses: the calculated acid / NaOH dose, or the antiscalant dose the user typed. */
export function dosingFor(scaling: ScalingInput, result: ScalingResult | null | undefined): DosingInput | null {
  if (scaling.option === 'antiscalant') return { chemical: 'antiscalant', doseMgL: scaling.antiscalant.doseMgL }
  if (scaling.option !== 'ph_adjust') return null
  const chemical = scaling.phAdjust.chemical
  const dose = result?.acidDose
  // a result for the chemical chosen before is not shown under the new name
  return { chemical, doseMgL: dose && dose.chemical === chemical ? dose.mgL : null }
}

/** pH of the raw water, and of the water after any acid / NaOH dosing. Both follow straight from the inputs. */
export interface PhInput { raw: number; adjusted: number }

export function phFor(water: { pH: number }, scaling: ScalingInput): PhInput {
  return { raw: water.pH, adjusted: scaling.option === 'ph_adjust' ? scaling.phAdjust.targetPH : water.pH }
}

export interface SceneInput {
  design: DesignInput
  result: DesignResult | null | undefined
  /** True when the inputs changed after the last calculation (or there is no calculation). */
  stale: boolean
  /** Raw feed TDS in mg/L (from the water analysis, or the calculation when it is current). */
  feedTds: number | null
  dosing?: DosingInput | null
  ph?: PhInput | null
  fmt: Formatters
}

export interface PipeSpec {
  id: string
  kind: StreamKind
  pts: Pt[]
  /** Length of the polyline, used to time the moving arrows. */
  length: number
  /** m³/h. 0 means no flow: the pipe is drawn grey and does not animate. */
  flow: number
  /** Stroke width of the water inside the pipe. */
  width: number
  /** Travel speed of the flow marks, px per second. 0 when idle. */
  speed: number
  /** The numbered box on the stream; its title (flow, TDS, pressure) is shown on hover. */
  tag?: { n: number; at: Pt; title: string }
  title: string
}

/** An input shown on a card: the diagram lets the user type a new value there. */
export type CardField = 'feedTemp' | 'feedTds' | 'permeateFlow' | 'recovery'
export interface CardEdit { field: CardField; value: number | null; dp: number; min?: number; max?: number }
export interface CardRow { label: string; value: string; unit?: string; calc?: boolean; edit?: CardEdit }
export interface CardSpec {
  id: string
  x: number
  y: number
  w: number
  h: number
  title: string
  tone: CardTone
  rows: CardRow[]
}

export interface BankSpec {
  id: string
  pass: number
  stage: number
  x: number
  y: number
  w: number
  h: number
  /** Where the vessels start and how wide they are (between the two manifolds). */
  vesselX: number
  vesselW: number
  rows: number
  rowTops: number[]
  vessels: number
  elements: number
  header: string
  footer: string
  model: string
  /** Stage recovery 0..1; tints the water inside the vessels (null when unknown). */
  recovery: number | null
  /** Travel speed of the water inside the vessels, px per second. 0 when idle. */
  speed: number
  title: string
  /** A feed pipe enters the rear end from above, so the header takes less room. */
  rearIntake: boolean
}

export interface PumpSpec {
  id: string
  x: number
  y: number
  label: string
  booster: boolean
  /** Seconds per turn of the impeller; 0 when the pump is not running. */
  spin: number
  title: string
}

export interface ValveSpec { id: string; x: number; y: number; rotate: number }

/** A pressure gauge. */
export interface GaugeSpec {
  id: string
  x: number
  y: number
  /** The point on the pipe the stem is attached to. */
  stemTo: Pt
  text: string
  /** Needle position 0..1. */
  frac: number
  /** The value needs a calculation; it is dimmed when the calculation is out of date. */
  calc: boolean
  title: string
  /** The stream the gauge sits on: its ring, needle and reading take the colour of that stream. */
  kind: StreamKind
}

export interface NoteSpec { id: string; x: number; y: number; text: string; anchor: 'start' | 'middle' | 'end'; kind?: StreamKind }

/** The injection point on the raw water feed: a box below the pipe and the line from it up to the pipe. */
export interface DosingSpec { x: number; y: number; w: number; h: number; lineX: number; lineY: number; name: string; value: string }

export interface Scene {
  width: number
  height: number
  /** No usable recovery / permeate flow: nothing flows. */
  idle: boolean
  pipes: PipeSpec[]
  banks: BankSpec[]
  pumps: PumpSpec[]
  valves: ValveSpec[]
  gauges: GaugeSpec[]
  cards: CardSpec[]
  junctions: { x: number; y: number; kind: StreamKind }[]
  pills: { x: number; y: number; text: string }[]
  notes: NoteSpec[]
  dosing: DosingSpec | null
  legend: StreamKind[]
  label: string
}

// ---- geometry (SVG user units) ----
export const G = {
  margin: 16,
  rowPitch: 20,
  vesselH: 14,
  elementW: 13,
  capW: 6,
  manifoldW: 7,
  maxRows: 8,
  /** A vessel is never drawn shorter than 7 elements, so small designs still read as vessels. */
  minDrawnElements: 7,
  cardW: 172,
  cardHead: 25,
  cardRow: 32,
  pumpR: 12,
  bankGap: 84,
  boosterGap: 124,
} as const

const cardHeight = (rows: number) => G.cardHead + rows * G.cardRow + 4
/** y of a pipe port measured from the top of a card: the middle of its first data row. */
export const PORT = G.cardHead + G.cardRow / 2

const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y)
const polyLength = (pts: Pt[]) => pts.slice(1).reduce((s, p, i) => s + dist(pts[i], p), 0)
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)

/** Middle of the longest straight run of a polyline: where its stream tag sits. */
function midOfLongest(pts: Pt[]): Pt {
  let best = -1
  let bi = 1
  for (let i = 1; i < pts.length; i++) {
    const d = dist(pts[i - 1], pts[i])
    if (d > best) { best = d; bi = i }
  }
  return { x: (pts[bi - 1].x + pts[bi].x) / 2, y: (pts[bi - 1].y + pts[bi].y) / 2 }
}

/** Needle position: against the smallest round full-scale value above the reading, so the needle is always visible. */
export function gaugeFraction(bar: number | null | undefined): number {
  if (bar === null || bar === undefined || !(bar > 0)) return 0
  const full = [10, 20, 40, 60, 80, 100, 150, 200].find((s) => s >= bar * 1.12) ?? 200
  return clamp(bar / full, 0, 1)
}

// ---- flows ----
interface StageInfo {
  vessels: number
  elements: number
  model: string
  backPressure: number
  feedFlow: number
  permeateFlow: number
  concentrateFlow: number
  feedPressure: number | null
  boosterPressure: number
  concentratePressure: number | null
  permeateTds: number | null
  concentrateTds: number | null
}
interface PassInfo {
  pumpFlow: number
  permeateFlow: number
  stages: StageInfo[]
  feedPressure: number | null
  permeateTds: number | null
  recycle: number
}
interface Flows { ok: boolean; passes: PassInfo[]; rawFeed: number; recovery: number | null }

/** Streams are mixed by flow and TDS adds up linearly, so the mixed permeate TDS is the flow-weighted mean. */
function mixedPermeateTds(stages: StageInfo[]): number | null {
  const q = stages.reduce((s, x) => s + x.permeateFlow, 0)
  if (!(q > 0) || stages.some((s) => s.permeateTds === null)) return null
  return stages.reduce((s, x) => s + x.permeateFlow * (x.permeateTds as number), 0) / q
}

function collect(inp: SceneInput): Flows {
  const { design, result } = inp
  const R = design.recoveryPct / 100
  const qp = design.permeateFlow
  const n = design.passes.length
  const ok = R > 0 && R < 1 && qp > 0 && n > 0
  // the same closed form as the server (design.py, "confirmed formulas"): every pass runs at the same recovery
  const targets = design.passes.map((_, i) => (ok ? qp / R ** (n - 1 - i) : 0))
  const feeds = targets.map((t) => (ok ? t / R : 0))
  const recycle = ok && design.recycle.enabled && design.recycle.flow > 0 ? design.recycle.flow : 0

  const structureMatches = !!result && result.passes.length === n
    && result.passes.every((p, i) => p.stages.length === design.passes[i].stages.length)
  const engine = result && result.engineOk && structureMatches ? result : null
  // flows come from the server only while they describe the current inputs; otherwise they are worked out from the inputs
  const measured = !!engine && !inp.stale

  const passes: PassInfo[] = design.passes.map((pass, pi) => {
    const eng: PassResult | undefined = engine?.passes[pi]
    const pumpFlow = measured && eng ? eng.feedFlow : feeds[pi] + (pi === 0 ? recycle : 0)
    const totalEl = pass.stages.reduce((s, st) => s + st.vessels * st.elementsPerVessel, 0) || 1
    let carry = pumpFlow
    const stages: StageInfo[] = pass.stages.map((st, si) => {
      const e: StageResult | undefined = eng?.stages[si]
      let feedFlow = carry
      let permeateFlow = (targets[pi] * st.vessels * st.elementsPerVessel) / totalEl // equal flux per element
      let concentrateFlow = Math.max(feedFlow - permeateFlow, 0)
      if (measured && e && num(e.feedFlow) !== null && num(e.permeateFlow) !== null && num(e.concentrateFlow) !== null) {
        feedFlow = e.feedFlow as number
        permeateFlow = e.permeateFlow as number
        concentrateFlow = e.concentrateFlow as number
      }
      carry = concentrateFlow
      return {
        vessels: st.vessels,
        elements: st.elementsPerVessel,
        model: pass.sameElementInPass ? pass.stages[0].elementModel : st.elementModel,
        backPressure: pass.sameBackPressure ? pass.stages[0].backPressure : st.backPressure,
        feedFlow: ok ? feedFlow : 0,
        permeateFlow: ok ? permeateFlow : 0,
        concentrateFlow: ok ? concentrateFlow : 0,
        feedPressure: num(e?.feedPressure),
        boosterPressure: num(e?.boosterPressure) ?? 0,
        concentratePressure: num(e?.concentratePressure),
        permeateTds: num(e?.permeateTDS),
        concentrateTds: num(e?.concentrateTDS),
      }
    })
    return {
      pumpFlow: ok ? pumpFlow : 0,
      permeateFlow: stages.reduce((s, x) => s + x.permeateFlow, 0),
      stages,
      // the stage 1 feed pressure of the pass: the value of the report's System Summary and Summary of All Stages
      feedPressure: stages[0]?.feedPressure ?? num(eng?.feedPressure) ?? null,
      permeateTds: mixedPermeateTds(stages),
      recycle: pi === 0 ? recycle : 0,
    }
  })

  const sys = engine && !inp.stale ? engine.system : null
  return {
    ok,
    passes,
    rawFeed: ok ? sys?.feedFlow ?? feeds[0] : 0,
    recovery: num(sys?.recoveryPct) ?? (ok ? (qp / feeds[0]) * 100 : null),
  }
}

// ---- the scene ----
interface Lane {
  rows: number[]
  bankH: number[]
  bankW: number[]
  vesselW: number[]
  tallest: number
  booster: boolean[]
  /** Run of pipe before each stage (0 for the first): wider after a stage whose back-pressure label sits in it. */
  gaps: number[]
  /** Right edge of the last bank. */
  endX: number
  top: number
  cy: number
  yHeader: number
}

export function buildScene(inp: SceneInput): Scene {
  const { design, fmt } = inp
  const c = collect(inp)
  const nPass = design.passes.length
  const M = G.margin

  // ---------- horizontal layout, shared by all lanes ----------
  const cardRight = M + G.cardW
  const valveX = cardRight + 66
  const pumpX = valveX + 46
  const firstBankX = pumpX + G.pumpR + 76
  // "intake on both ends": the raw feed splits before the first stage of pass 1
  const bothEnds = design.intakeBothEnds
  const splitX = firstBankX - 20

  // ---------- labels that sit beside a bank: their width decides how far apart the banks are ----------
  /** Rough width of bold diagram text: em is the average glyph width plus the letter spacing, in em. */
  const textW = (text: string, px: number, em: number) => text.length * px * em
  const backNote = (bar: number) => `back P ${fmt.pressure(bar)} ${fmt.pressureUnit}`
  /** Distance from the right edge of a bank to the far end of its back-pressure label (the label starts right of the drop). */
  const backNoteRun = (bar: number) => -G.manifoldW / 2 + 14 + textW(backNote(bar), 12, 0.66) + 10
  /** How far the stage and product labels under a bank reach past its left edge (they are centred under the bank). */
  const labelOverhang = (pi: number, si: number, bankW: number) => {
    const wide = Math.max(textW(`PASS ${pi + 1} STAGE ${si + 1}`, 11.5, 0.72), textW(c.passes[pi].stages[si].model, 12.5, 0.62))
    return Math.max(0, wide / 2 - (bankW / 2 - 4))
  }

  // ---------- each lane: sizes first, then vertical position ----------
  let laneTop = 6
  const lanes: Lane[] = design.passes.map((pass, pi) => {
    const rows = pass.stages.map((st) => clamp(Math.round(st.vessels) || 1, 1, G.maxRows))
    const bankH = rows.map((r) => r * G.rowPitch - (G.rowPitch - G.vesselH))
    const drawnEl = pass.stages.map((st) => Math.max(clamp(Math.round(st.elementsPerVessel) || 1, 1, 8), G.minDrawnElements))
    const vesselW = drawnEl.map((n) => 2 * G.capW + n * G.elementW)
    const bankW = vesselW.map((w) => w + 2 * G.manifoldW)
    const booster = pass.stages.map((_, si) => si > 0 && c.passes[pi].stages[si].boosterPressure > 0.0005)
    // a back-pressure label sits right of its stage's drop, level with the labels under the next bank: keep them apart
    const gaps = pass.stages.map((_, si) => {
      if (si === 0) return 0
      const usualGap = booster[si] ? G.boosterGap : G.bankGap
      const bar = c.passes[pi].stages[si - 1].backPressure
      return bar > 0 ? Math.max(usualGap, backNoteRun(bar) + labelOverhang(pi, si, bankW[si])) : usualGap
    })
    let x = firstBankX
    pass.stages.forEach((_, si) => {
      x += gaps[si] + bankW[si]
    })
    const tallest = Math.max(...bankH)
    const aboveCy = Math.max(tallest / 2 + 12, 52)
    const usual = laneTop + (c.passes[pi].recycle > 0 ? 56 : 30) + aboveCy
    // the rear intake and its label run above the first bank (below the recycle loop, if any): the taller the bank, the
    // further down the lane has to start
    const rearNeeds = bothEnds && pi === 0 ? laneTop + bankH[0] / 2 + (c.passes[pi].recycle > 0 ? 104 : 66) : 0
    const cy = Math.max(usual, rearNeeds)
    // a stage with permeate back pressure draws a valve and a label on its drop, which needs a longer drop
    const backRoom = c.passes[pi].stages.some((s) => s.backPressure > 0) ? 22 : 0
    // the permeate header and the product card stay below the concentrate card (4 rows in pass 1, 3 later)
    const yHeader = cy + Math.max(tallest / 2 + 46, cardHeight(pi === 0 ? 4 : 3) + 10) + backRoom
    const lane: Lane = { rows, bankH, bankW, vesselW, tallest, booster, gaps, endX: x, top: laneTop, cy, yHeader }
    laneTop = yHeader + 32 // room for the pipe that carries this permeate to the next pass
    return lane
  })
  // x of the right-hand cards; a recycle loop needs a longer run for its tee and tags
  // (the back-pressure label of a last stage runs towards these cards too)
  const XR = Math.max(...lanes.map((l, pi) => {
    const lastBar = c.passes[pi].stages[c.passes[pi].stages.length - 1].backPressure
    return l.endX + Math.max(c.passes[0].recycle > 0 ? 176 : 122, lastBar > 0 ? backNoteRun(lastBar) + 6 : 0)
  }))
  const width = XR + G.cardW + M

  // ---------- outputs ----------
  const pipes: PipeSpec[] = []
  const banks: BankSpec[] = []
  const pumps: PumpSpec[] = []
  const valves: ValveSpec[] = []
  const gauges: GaugeSpec[] = []
  const cards: CardSpec[] = []
  const junctions: Scene['junctions'] = []
  const pills: Scene['pills'] = []
  const notes: NoteSpec[] = []
  const kinds = new Set<StreamKind>(['feed', 'concentrate', 'permeate'])
  let tagNo = 0

  // the biggest flow in the drawing is the fastest and widest pipe
  const qMax = Math.max(...c.passes.flatMap((p) => [p.pumpFlow, ...p.stages.flatMap((s) => [s.feedFlow, s.concentrateFlow, s.permeateFlow])]), 1e-9)
  const speedOf = (q: number) => (q > 0 ? 26 + 62 * Math.sqrt(q / qMax) : 0)
  const widthOf = (q: number) => (q > 0 ? 5 + 3.5 * Math.sqrt(q / qMax) : 5)
  const spinOf = (q: number) => (q > 0 ? 1.8 - 1.1 * Math.sqrt(q / qMax) : 0)
  const flowText = (q: number) => (c.ok ? `${fmt.flow(q)} ${fmt.flowUnit}` : 'no flow')
  const pText = (bar: number | null) => (bar === null ? '' : `, ${fmt.pressure(bar)} ${fmt.pressureUnit}`)

  /** The water in a numbered stream. A pipe cannot get a numbered box without it. */
  interface Water { tds: number | null; pressure: number | null }
  const tagTitle = (flow: number, w: Water) => [
    `Flow: ${c.ok ? flowText(flow) : '—'}`,
    `TDS: ${w.tds === null ? '—' : `${fmt.tds(w.tds)} mg/L`}`,
    `Pressure: ${w.pressure === null ? '—' : `${fmt.pressure(w.pressure)} ${fmt.pressureUnit}`}`,
  ].join('\n')

  /** Adds a pipe and returns the number of its stream tag (undefined when it carries no tag). */
  const addPipe = (id: string, kind: StreamKind, pts: Pt[], flow: number, title: string, tag: (Water & { at?: Pt; n?: number }) | false): number | undefined => {
    const n = tag ? tag.n ?? ++tagNo : undefined
    pipes.push({
      id, kind, pts, length: polyLength(pts), flow, width: widthOf(flow), speed: speedOf(flow), title,
      tag: tag && n !== undefined ? { n, at: tag.at ?? midOfLongest(pts), title: tagTitle(flow, tag) } : undefined,
    })
    kinds.add(kind)
    return n
  }

  let prevPermeate: Water & { tag?: number; flow: number } = { flow: 0, tds: null, pressure: null }

  design.passes.forEach((pass, pi) => {
    const lane = lanes[pi]
    const info = c.passes[pi]
    const p = pi + 1
    const { cy, yHeader, top } = lane
    const last = pass.stages.length - 1
    const lastSt = info.stages[last]
    const hasRec = info.recycle > 0
    const feedKind: StreamKind = pi === 0 ? 'feed' : 'permeate'
    const toNext = pi < nPass - 1 // the permeate of this pass is the feed of the next

    pills.push({ x: pumpX, y: top + 12, text: `PASS ${p}` })

    // ---- source card: raw feed, or the permeate of the pass before ----
    const srcRows: CardRow[] = pi === 0
      ? [
        { label: 'FLOW', value: c.ok ? fmt.flow(c.rawFeed) : '—', unit: fmt.flowUnit },
        { label: 'TDS', value: fmt.tds(inp.feedTds), unit: 'mg/L', edit: { field: 'feedTds', value: inp.feedTds, dp: 2, min: 0 } },
        { label: 'pH', value: inp.ph ? inp.ph.raw.toFixed(2) : '—' },
        { label: 'TEMP', value: String(design.feedTempC), unit: '°C', edit: { field: 'feedTemp', value: design.feedTempC, dp: 1, min: 1, max: 45 } },
        // the same reading as the gauge after the high-pressure pump
        { label: 'PRESSURE', value: info.feedPressure !== null ? fmt.pressure(info.feedPressure) : '—', unit: fmt.pressureUnit, calc: true },
      ]
      : [
        { label: 'FLOW', value: c.ok ? fmt.flow(prevPermeate.flow) : '—', unit: fmt.flowUnit },
        { label: 'TDS', value: fmt.tds(prevPermeate.tds), unit: 'mg/L', calc: true },
      ]
    cards.push({
      id: `src${p}`, x: M, y: cy - PORT, w: G.cardW, h: cardHeight(srcRows.length),
      title: pi === 0 ? 'RAW WATER FEED' : `PASS ${pi} PERMEATE`, tone: feedKind === 'feed' ? 'feed' : 'permeate', rows: srcRows,
    })

    // ---- feed line: card -> valve -> pump -> first bank ----
    const feedTitle = pi === 0 ? 'Raw water feed' : `Pass ${pi} permeate, the feed of pass ${p}`
    const tagAt = { x: cardRight + 16, y: cy }
    const recX = cardRight + 42 // where the recycle joins the feed
    // the raw feed reports the same pressure as its card
    const feedWater: Water = pi === 0 ? { tds: inp.feedTds, pressure: info.feedPressure } : { tds: prevPermeate.tds, pressure: prevPermeate.pressure }
    const split = bothEnds && pi === 0
    const feedEnd = split ? splitX : firstBankX
    if (hasRec) {
      addPipe(`feed${p}a`, feedKind, [{ x: cardRight, y: cy }, { x: recX, y: cy }], c.rawFeed, `${feedTitle}: ${flowText(c.rawFeed)}`, { ...feedWater, at: tagAt })
      addPipe(`feed${p}b`, feedKind, [{ x: recX, y: cy }, { x: feedEnd, y: cy }], info.pumpFlow, `Feed plus recycle to the pump: ${flowText(info.pumpFlow)}`, false)
      junctions.push({ x: recX, y: cy, kind: 'recycle' })
    } else {
      addPipe(`feed${p}`, feedKind, [{ x: cardRight, y: cy }, { x: feedEnd, y: cy }], info.pumpFlow, `${feedTitle}: ${flowText(info.pumpFlow)}`,
        { ...feedWater, at: tagAt, n: pi > 0 ? prevPermeate.tag : undefined })
    }
    if (split) {
      const pct = clamp(design.frontEndPct, 0, 100)
      const front = (info.pumpFlow * pct) / 100
      const rear = info.pumpFlow - front
      const yRear = cy - lane.bankH[0] / 2 - 38
      const rearX = firstBankX + lane.bankW[0] - G.manifoldW / 2
      const share = (v: number) => `${Math.round(v * 10) / 10}%`
      addPipe(`intake${p}-front`, feedKind, [{ x: splitX, y: cy }, { x: firstBankX, y: cy }], front,
        `Front-end intake, ${share(pct)}: ${flowText(front)}`, false)
      addPipe(`intake${p}-rear`, feedKind, [{ x: splitX, y: cy }, { x: splitX, y: yRear }, { x: rearX, y: yRear }, { x: rearX, y: cy - lane.bankH[0] / 2 - 4 }], rear,
        `Rear-end intake, ${share(100 - pct)}: ${flowText(rear)}`, false)
      junctions.push({ x: splitX, y: cy, kind: feedKind })
      notes.push({ id: `intake${p}-note`, x: (splitX + rearX) / 2, y: yRear - 9, text: `FRONT ${share(pct)} · REAR ${share(100 - pct)}`, anchor: 'middle', kind: feedKind })
    }
    valves.push({ id: `valve${p}`, x: valveX, y: cy, rotate: 0 })
    pumps.push({
      id: `pump${p}`, x: pumpX, y: cy, label: `P-${p}01`, booster: false, spin: spinOf(info.pumpFlow),
      title: `High-pressure pump P-${p}01: ${flowText(info.pumpFlow)}${pText(info.feedPressure)}`,
    })
    const pumpGaugeX = pumpX + G.pumpR + 26
    gauges.push({
      id: `pi${p}-1`, x: pumpGaugeX, y: cy - 31, stemTo: { x: pumpGaugeX, y: cy },
      text: info.feedPressure !== null ? `${fmt.pressure(info.feedPressure)} ${fmt.pressureUnit}` : '—',
      frac: gaugeFraction(info.feedPressure), calc: true, title: `Pump discharge pressure, pass ${p}`, kind: feedKind,
    })

    // ---- recycle loop (pass 1 only): from after the last bank back to the pump suction ----
    const concX = lane.endX + 44 // where the recycle leaves the concentrate
    const concWater: Water = { tds: lastSt.concentrateTds, pressure: lastSt.concentratePressure }
    if (hasRec) {
      const yRec = top + 40
      addPipe(`recycle${p}`, 'recycle', [{ x: concX, y: cy }, { x: concX, y: yRec }, { x: recX, y: yRec }, { x: recX, y: cy }], info.recycle,
        `Concentrate recycled to the pump suction: ${flowText(info.recycle)}`, { ...concWater, at: { x: (concX + recX) / 2, y: yRec } })
      notes.push({ id: `recycle${p}-note`, x: (concX + recX) / 2 + 18, y: yRec - 9, text: `RECYCLE ${fmt.flow(info.recycle)} ${fmt.flowUnit}`, anchor: 'start', kind: 'recycle' })
      junctions.push({ x: concX, y: cy, kind: 'concentrate' })
    }

    // ---- banks, booster pumps and the lines between stages ----
    let bx = firstBankX
    const drops: number[] = []
    pass.stages.forEach((_, si) => {
      const st = info.stages[si]
      if (si > 0) {
        const gap = lane.gaps[si]
        const to = bx + gap
        const prev = info.stages[si - 1]
        addPipe(`inter${p}-${si}`, 'interstage', [{ x: bx, y: cy }, { x: to, y: cy }], prev.concentrateFlow,
          `Pass ${p}, stage ${si} concentrate, the feed of stage ${si + 1}: ${flowText(prev.concentrateFlow)}${pText(prev.concentratePressure)}`,
          { tds: prev.concentrateTds, pressure: prev.concentratePressure, at: { x: bx + 20, y: cy } })
        if (lane.booster[si]) {
          pumps.push({
            id: `bp${p}-${si + 1}`, x: bx + gap / 2 - 4, y: cy, label: `BP-${p}0${si + 1}`, booster: true, spin: spinOf(st.feedFlow),
            title: `Booster pump before stage ${si + 1}: adds ${fmt.pressure(st.boosterPressure)} ${fmt.pressureUnit}`,
          })
        }
        const gx = lane.booster[si] ? to - 28 : bx + gap / 2 + 8
        // Without a booster pump the gauge reads the water that has just left the previous vessel: the same pressure as
        // the stream tag on this pipe and the concentrate pressure of that stage in the report, so the gauges along the
        // concentrate line (stage 1, stage 2, ... final concentrate) always follow one another. After a booster pump it
        // reads the boosted feed of this stage.
        const reading = lane.booster[si] ? st.feedPressure : prev.concentratePressure
        gauges.push({
          id: `pi${p}-${si + 1}`, x: gx, y: cy - 31, stemTo: { x: gx, y: cy },
          text: reading !== null ? `${fmt.pressure(reading)} ${fmt.pressureUnit}` : '—',
          frac: gaugeFraction(reading), calc: true, kind: 'interstage',
          title: lane.booster[si]
            ? `Feed pressure of stage ${si + 1}, pass ${p}, after the booster pump`
            : `Pressure of the concentrate leaving stage ${si}, pass ${p}`
              + (st.feedPressure !== null ? ` (the feed of stage ${si + 1} is ${fmt.pressure(st.feedPressure)} ${fmt.pressureUnit} after the pipe loss)` : ''),
        })
        bx = to
      }
      const h = lane.bankH[si]
      const rows = lane.rows[si]
      const y0 = cy - h / 2
      banks.push({
        id: `bank${p}-${si + 1}`, pass: p, stage: si + 1, x: bx, y: y0, w: lane.bankW[si], h,
        vesselX: bx + G.manifoldW, vesselW: lane.vesselW[si], rows,
        rowTops: Array.from({ length: rows }, (_, r) => y0 + r * G.rowPitch),
        vessels: st.vessels, elements: st.elements,
        header: `${st.vessels} PV × ${st.elements} ME`, footer: `PASS ${p} STAGE ${si + 1}`, model: st.model,
        recovery: st.feedFlow > 0 && st.permeateFlow > 0 ? clamp(st.permeateFlow / st.feedFlow, 0, 1) : null,
        speed: speedOf(st.feedFlow),
        rearIntake: bothEnds && pi === 0 && si === 0,
        title: `Pass ${p}, stage ${si + 1}: ${st.vessels} pressure vessel${st.vessels === 1 ? '' : 's'} × ${st.elements} element${st.elements === 1 ? '' : 's'} (${st.model})`
          + (st.vessels > rows ? `. ${rows} of ${st.vessels} vessels are drawn` : '')
          + (c.ok ? `. Feed ${flowText(st.feedFlow)}, permeate ${flowText(st.permeateFlow)}, concentrate ${flowText(st.concentrateFlow)}` : ''),
      })
      bx += lane.bankW[si]
      drops.push(bx - G.manifoldW / 2)
    })

    // ---- concentrate out of the last stage ----
    const concTitle = nPass > 1 ? `Pass ${p} concentrate` : 'Final concentrate'
    const netConc = Math.max(lastSt.concentrateFlow - info.recycle, 0)
    if (hasRec) {
      addPipe(`conc${p}a`, 'concentrate', [{ x: lane.endX, y: cy }, { x: concX, y: cy }], lastSt.concentrateFlow,
        `Pass ${p} concentrate leaving stage ${last + 1}: ${flowText(lastSt.concentrateFlow)}${pText(lastSt.concentratePressure)}`, { ...concWater, at: { x: lane.endX + 20, y: cy } })
      addPipe(`conc${p}b`, 'concentrate', [{ x: concX, y: cy }, { x: XR, y: cy }], netConc, `${concTitle}: ${flowText(netConc)}`, { ...concWater, at: { x: (concX + XR - 28) / 2, y: cy } })
    } else {
      addPipe(`conc${p}`, 'concentrate', [{ x: lane.endX, y: cy }, { x: XR, y: cy }], netConc, `${concTitle}: ${flowText(netConc)}`, concWater)
    }
    const concRows: CardRow[] = [
      { label: 'FLOW', value: c.ok ? fmt.flow(netConc) : '—', unit: fmt.flowUnit },
      { label: 'TDS', value: fmt.tds(lastSt.concentrateTds), unit: 'mg/L', calc: true },
      { label: 'PRESSURE', value: fmt.pressure(lastSt.concentratePressure), unit: fmt.pressureUnit, calc: true },
    ]
    if (pi === 0) {
      // pass 1 only (later passes are fed with permeate, whose pH is not calculated). The same rule as the report's
      // Ionic Summary: the adjusted feed pH + log10 of the concentration factor at this pass' recovery
      const pH = c.ok && inp.ph ? (inp.ph.adjusted + Math.log10(1 / (1 - design.recoveryPct / 100))).toFixed(2) : '—'
      concRows.push({ label: 'pH', value: pH })
    }
    cards.push({
      id: `conc${p}`, x: XR, y: cy - PORT, w: G.cardW, h: cardHeight(concRows.length),
      title: nPass > 1 ? `PASS ${p} CONCENTRATE` : 'FINAL CONCENTRATE', tone: 'concentrate', rows: concRows,
    })

    // ---- permeate: a drop from every bank into one header ----
    const flows = info.stages.map((s) => s.permeateFlow)
    const upTo = (i: number) => flows.slice(0, i + 1).reduce((a, b) => a + b, 0)
    const bankBottom = (si: number) => cy + lane.bankH[si] / 2 + 3
    // the stream tag sits mid-drop, lower when the valve takes the upper part
    const tagY = (si: number) => bankBottom(si) + (yHeader - bankBottom(si)) * (info.stages[si].backPressure > 0 ? 0.72 : 0.5)
    const dropTitle = (si: number) => `Pass ${p}, stage ${si + 1} permeate: ${flowText(flows[si])}${info.stages[si].permeateTds !== null ? `, ${fmt.tds(info.stages[si].permeateTds)} mg/L TDS` : ''}`
    // the end of the header: the product card, or - when another pass follows - a pipe back to that pass's feed card
    const tail: Pt[] = toNext
      ? [{ x: XR + 30, y: yHeader }, { x: XR + 30, y: yHeader + 22 }, { x: M + G.cardW / 2, y: yHeader + 22 }, { x: M + G.cardW / 2, y: lanes[pi + 1].cy - PORT }]
      : [{ x: XR, y: yHeader }]
    // permeate is at the back pressure of its stage; where stages join, the header is at the lowest of them
    const dropWater = (si: number): Water => ({ tds: info.stages[si].permeateTds, pressure: info.stages[si].backPressure })
    const headerWater = (si: number): Water => {
      const joined = info.stages.slice(0, si + 1)
      return { tds: mixedPermeateTds(joined), pressure: Math.min(...joined.map((s) => s.backPressure)) }
    }
    let permTag: number | undefined
    drops.forEach((dx, si) => {
      const isLast = si === drops.length - 1
      const next: Pt[] = isLast ? tail : [{ x: drops[si + 1], y: yHeader }]
      if (si === 0) {
        // the first drop turns into the header
        const pts: Pt[] = [{ x: dx, y: bankBottom(0) }, { x: dx, y: yHeader }, ...next]
        const n = addPipe(isLast ? `perm${p}` : `perm${p}-1`, 'permeate', pts, upTo(0), isLast ? `Pass ${p} permeate: ${flowText(upTo(0))}` : dropTitle(0),
          { ...dropWater(0), at: isLast ? undefined : { x: dx, y: tagY(0) } })
        if (isLast) permTag = n
      } else {
        // later drops join the header; from there on it carries everything collected so far
        addPipe(`perm${p}-drop${si + 1}`, 'permeate', [{ x: dx, y: bankBottom(si) }, { x: dx, y: yHeader }], flows[si], dropTitle(si),
          { ...dropWater(si), at: { x: dx, y: tagY(si) } })
        junctions.push({ x: dx, y: yHeader, kind: 'permeate' })
        const n = addPipe(`perm${p}-h${si + 1}`, 'permeate', [{ x: dx, y: yHeader }, ...next], upTo(si), `Pass ${p} permeate: ${flowText(upTo(si))}`, isLast ? headerWater(si) : false)
        if (isLast) permTag = n
      }
      if (info.stages[si].backPressure > 0) {
        const vy = bankBottom(si) + 13
        valves.push({ id: `bpv${p}-${si + 1}`, x: dx, y: vy, rotate: 90 })
        notes.push({ id: `bpv${p}-${si + 1}-note`, x: dx + 14, y: vy + 3, text: backNote(info.stages[si].backPressure), anchor: 'start' })
      }
    })
    prevPermeate = { tag: permTag, flow: info.permeateFlow, ...headerWater(last) }

    // ---- the last pass ends in the product card ----
    if (!toNext) {
      const rows: CardRow[] = [
        { label: 'FLOW', value: c.ok ? fmt.flow(info.permeateFlow) : '—', unit: fmt.flowUnit,
          edit: fmt.flowValue ? { field: 'permeateFlow', value: fmt.flowValue(design.permeateFlow), dp: 2, min: 0 } : undefined },
        { label: 'TDS', value: fmt.tds(info.permeateTds), unit: 'mg/L', calc: true },
        { label: 'RECOVERY', value: c.ok ? fmt.percent(c.recovery) : '—', unit: '%',
          // the system recovery: every pass runs at the same recovery R, so it is R^passes
          edit: { field: 'recovery', value: 100 * (design.recoveryPct / 100) ** nPass, dp: 2, min: 1, max: 99 } },
      ]
      cards.push({ id: 'product', x: XR, y: yHeader - PORT, w: G.cardW, h: cardHeight(rows.length), title: 'PRODUCT WATER', tone: 'permeate', rows })
    }
  })

  // ---------- chemical dosing into the raw water feed, ahead of the valve, pump and any recycle ----------
  let dosing: DosingSpec | null = null
  if (inp.dosing) {
    const { chemical, doseMgL } = inp.dosing
    const cy = lanes[0].cy
    const isAntiscalant = chemical === 'antiscalant'
    dosing = {
      x: cardRight + 6, y: cy + 42, w: 108, h: 40, lineX: cardRight + 34, lineY: cy,
      name: isAntiscalant ? 'ANTISCALANT' : `${chemical === 'H2SO4' ? 'H₂SO₄' : chemical} DOSING`,
      value: doseMgL !== null ? `${fmt.tds(doseMgL)} mg/L` : isAntiscalant ? 'dose not set' : '—',
    }
  }

  const lastLane = lanes[nPass - 1]
  const stagesText = design.passes.map((ps, i) => `pass ${i + 1}: ${ps.stages.map((s) => `${s.vessels} × ${s.elementsPerVessel}`).join(' + ')}`).join('; ')
  return {
    width,
    height: lastLane.yHeader - PORT + cardHeight(3) + 8,
    idle: !c.ok,
    pipes, banks, pumps, valves, gauges, cards, junctions, pills, notes, dosing,
    legend: (['feed', 'interstage', 'concentrate', 'permeate', 'recycle'] as StreamKind[]).filter((k) => kinds.has(k)),
    label: `System configuration, ${nPass} pass${nPass === 1 ? '' : 'es'} (vessels × elements): ${stagesText}`,
  }
}
