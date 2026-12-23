import { fireEvent, render, screen } from '@testing-library/react'
import { ConfigDiagram } from '../components/ConfigDiagram'
import { pathD } from '../components/diagram/parts'
import { G, PORT, buildScene, dosingFor, gaugeFraction, phFor } from '../components/diagram/scene'
import type { Formatters, Scene } from '../components/diagram/scene'
import { defaultProject } from '../store/projectStore'
import type { DesignInput, DesignResult, ScalingResult, Stage } from '../types'

const fmt: Formatters = {
  flow: (v) => (v === null || v === undefined ? '—' : v.toFixed(2)),
  flowUnit: 'm³/h',
  pressure: (v) => (v === null || v === undefined ? '—' : v.toFixed(1)),
  pressureUnit: 'bar',
  tds: (v) => (v === null || v === undefined ? '—' : v.toFixed(0)),
  percent: (v) => (v === null || v === undefined ? '—' : v.toFixed(2)),
}
const units = {
  gpmToM3h: 0.2271247, gpmToGpd: 1440, m3hToM3d: 24, barToPsi: 14.5038, ft2ToM2: 0.0929, gfdToLmh: 1.698,
  unitSets: {
    gpd_psi: { flow: 'gpd', pressure: 'psi' }, gpm_psi: { flow: 'gpm', pressure: 'psi' },
    m3h_bar: { flow: 'm3/h', pressure: 'bar' }, m3d_bar: { flow: 'm3/d', pressure: 'bar' },
  },
} as never

const stage = (vessels: number, elementsPerVessel: number, backPressure = 0): Stage => ({ vessels, elementsPerVessel, elementModel: 'LX-8040-SW-LE', backPressure })
const design = (passes: Stage[][], over: Partial<DesignInput> = {}): DesignInput => ({
  ...defaultProject().design,
  recoveryPct: 40,
  permeateFlow: 20,
  passes: passes.map((stages) => ({ stages, sameElementInPass: true, sameBackPressure: true })),
  ...over,
})

/** A calculation result with plausible numbers; flows add up like the server's. */
function resultFor(d: DesignInput, opt: { booster?: number; flowScale?: number } = {}): DesignResult {
  const R = d.recoveryPct / 100
  const k = opt.flowScale ?? 1
  const targets = d.passes.map((_, i) => d.permeateFlow / R ** (d.passes.length - 1 - i))
  const passes = d.passes.map((p, pi) => {
    const feed = (targets[pi] / R) * k
    const totalEl = p.stages.reduce((s, st) => s + st.vessels * st.elementsPerVessel, 0)
    let carry = feed
    const stages = p.stages.map((st, si) => {
      const perm = (targets[pi] * k * st.vessels * st.elementsPerVessel) / totalEl
      const conc = carry - perm
      const out = {
        stage: si + 1, vessels: st.vessels, elementsPerVessel: st.elementsPerVessel, elementModel: st.elementModel, backPressure: st.backPressure,
        boosterPressure: si > 0 ? opt.booster ?? 0 : 0, feedFlow: carry, permeateFlow: perm, concentrateFlow: conc,
        feedPressure: 55 - si, concentratePressure: 54 - si, permeateTDS: 200 + si * 100, concentrateTDS: 60000 + si * 5000, elements: [],
      }
      carry = conc
      return out
    })
    return { pass: pi + 1, feedFlow: feed, permeateFlow: targets[pi] * k, feedPressure: 55, stages }
  })
  return {
    system: {
      feedFlow: passes[0].feedFlow, permeateFlow: d.permeateFlow, concentrateFlow: passes[0].feedFlow - d.permeateFlow, recoveryPct: d.recoveryPct,
      totalElements: 14, fluxGfd: 12, fluxLmh: 20, feedPressure: 55, pumpKw: 10, specificEnergy: 3, feedTDS: 35000, permeateTDS: 200, concentrateTDS: 60000,
      recycleFlow: 0, feedIons: null, permeateIons: null, concentrateIons: null,
    },
    passes, messages: [], engineOk: true,
  } as DesignResult
}

const build = (d: DesignInput, over: { result?: DesignResult | null; stale?: boolean } = {}): Scene =>
  buildScene({ design: d, result: over.result ?? null, stale: over.stale ?? true, feedTds: 35000, fmt })
const pipe = (s: Scene, id: string) => s.pipes.find((p) => p.id === id)!
const cardValue = (s: Scene, id: string, label: string) => s.cards.find((c) => c.id === id)!.rows.find((r) => r.label === label)!.value

describe('diagram layout follows the design', () => {
  it('draws a bank per stage, a pump per pass and the cards that go with them', () => {
    const one = build(design([[stage(5, 7), stage(2, 7)]]))
    expect(one.banks.map((b) => b.header)).toEqual(['5 PV × 7 ME', '2 PV × 7 ME'])
    expect(one.pumps.map((p) => p.label)).toEqual(['P-101'])
    expect(one.cards.map((c) => c.id)).toEqual(['src1', 'conc1', 'product'])
    expect(one.cards.map((c) => c.title)).toEqual(['RAW WATER FEED', 'FINAL CONCENTRATE', 'PRODUCT WATER'])
    expect(one.pills.map((p) => p.text)).toEqual(['PASS 1'])

    const two = build(design([[stage(4, 7), stage(2, 7)], [stage(2, 6)]]))
    expect(two.banks).toHaveLength(3)
    expect(two.pumps.map((p) => p.label)).toEqual(['P-101', 'P-201'])
    expect(two.cards.map((c) => c.title)).toEqual(['RAW WATER FEED', 'PASS 1 CONCENTRATE', 'PASS 1 PERMEATE', 'PASS 2 CONCENTRATE', 'PRODUCT WATER'])
    expect(two.pills.map((p) => p.text)).toEqual(['PASS 1', 'PASS 2'])
    expect(two.height).toBeGreaterThan(one.height)
  })

  it('draws at most 8 vessel rows but keeps the real vessel count in the label', () => {
    const s = build(design([[stage(24, 8)]]))
    expect(s.banks[0].rows).toBe(8)
    expect(s.banks[0].rowTops).toHaveLength(8)
    expect(s.banks[0].header).toBe('24 PV × 8 ME')
    expect(s.banks[0].title).toContain('8 of 24 vessels are drawn')
  })

  it('never draws a vessel shorter than five elements, and longer vessels are wider', () => {
    const w = (el: number) => build(design([[stage(2, el)]])).banks[0].vesselW
    expect(w(1)).toBe(w(5))
    expect(w(8)).toBeGreaterThan(w(5))
  })

  it('stays inside its canvas with no overlapping cards or banks, whatever the design', () => {
    const designs = [
      design([[stage(1, 1)]]),
      design([[stage(8, 8), stage(8, 8), stage(8, 8)]]),
      design([[stage(5, 7), stage(2, 7)]], { recycle: { enabled: true, flow: 5 } }),
      design([[stage(6, 7), stage(3, 7)], [stage(3, 7), stage(1, 7)]], { recycle: { enabled: true, flow: 5 } }),
      design([[stage(5, 7, 1), stage(2, 7, 1)]]),
    ]
    for (const d of designs) {
      const s = build(d, { result: resultFor(d, { booster: 4 }), stale: false })
      const boxes = [
        ...s.cards.map((c) => ({ id: c.id, x: c.x, y: c.y, w: c.w, h: c.h })),
        ...s.banks.map((b) => ({ id: b.id, x: b.x, y: b.y - 4, w: b.w, h: b.h + 8 })),
      ]
      for (const b of boxes) {
        expect(b.x).toBeGreaterThanOrEqual(0)
        expect(b.y).toBeGreaterThanOrEqual(0)
        expect(b.x + b.w).toBeLessThanOrEqual(s.width)
        expect(b.y + b.h).toBeLessThanOrEqual(s.height)
      }
      for (let i = 0; i < boxes.length; i++) {
        for (let j = i + 1; j < boxes.length; j++) {
          const a = boxes[i]
          const b = boxes[j]
          const overlap = a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
          expect(overlap, `${a.id} overlaps ${b.id}`).toBe(false)
        }
      }
      for (const p of s.pipes) for (const pt of p.pts) {
        expect(pt.x).toBeGreaterThanOrEqual(0)
        expect(pt.x).toBeLessThanOrEqual(s.width)
        expect(pt.y).toBeGreaterThanOrEqual(0)
        expect(pt.y).toBeLessThanOrEqual(s.height)
      }
    }
  })

  it('connects the cards to the pipes', () => {
    const s = build(design([[stage(5, 7), stage(2, 7)]]))
    const ends = s.pipes.flatMap((p) => [p.pts[0], p.pts[p.pts.length - 1]])
    const has = (x: number, y: number) => ends.some((e) => Math.abs(e.x - x) < 0.01 && Math.abs(e.y - y) < 0.01)
    const src = s.cards.find((c) => c.id === 'src1')!
    expect(has(src.x + src.w, src.y + PORT)).toBe(true)
    for (const id of ['conc1', 'product']) {
      const c = s.cards.find((x) => x.id === id)!
      expect(has(c.x, c.y + PORT), id).toBe(true)
    }
    // and the first bank is fed at the middle of its left manifold
    const b = s.banks[0]
    expect(has(b.x, b.y + b.h / 2)).toBe(true)
  })

  it('sends the permeate of pass 1 back to the feed card of pass 2', () => {
    const s = build(design([[stage(4, 7)], [stage(2, 6)]]))
    const src2 = s.cards.find((c) => c.id === 'src2')!
    const ret = s.pipes.find((p) => p.id === 'perm1')!
    const end = ret.pts[ret.pts.length - 1]
    expect(end.x).toBeCloseTo(src2.x + src2.w / 2)
    expect(end.y).toBeCloseTo(src2.y)
    expect(ret.kind).toBe('permeate')
  })
})

describe('diagram flows', () => {
  it('works the flows out from the inputs before there is a calculation', () => {
    const s = build(design([[stage(5, 7), stage(2, 7)]]))
    expect(cardValue(s, 'src1', 'FLOW')).toBe('50.00') // 20 / 0.40
    expect(cardValue(s, 'conc1', 'FLOW')).toBe('30.00')
    expect(cardValue(s, 'product', 'FLOW')).toBe('20.00')
    expect(cardValue(s, 'product', 'RECOVERY')).toBe('40.00')
    // pressures and TDS need a calculation
    expect(cardValue(s, 'product', 'TDS')).toBe('—')
    expect(s.gauges.find((g) => g.id === 'pi1-1')!.text).toBe('—')
  })

  it('uses the same recovery in every pass, like the server', () => {
    const s = build(design([[stage(4, 7)], [stage(2, 6)]]))
    expect(cardValue(s, 'src1', 'FLOW')).toBe('125.00') // 20 / 0.4 / 0.4
    expect(cardValue(s, 'src2', 'FLOW')).toBe('50.00')
    expect(cardValue(s, 'product', 'FLOW')).toBe('20.00')
  })

  it('shows the calculated pressures and TDS once there is a current result', () => {
    const d = design([[stage(5, 7), stage(2, 7)]])
    const s = build(d, { result: resultFor(d), stale: false })
    expect(s.gauges.find((g) => g.id === 'pi1-1')!.text).toBe('55.0 bar')
    expect(s.gauges.find((g) => g.id === 'pi1-2')!.text).toBe('54.0 bar')
    expect(cardValue(s, 'src1', 'TDS')).toBe('35000')
    expect(cardValue(s, 'conc1', 'TDS')).toBe('65000')
    expect(cardValue(s, 'product', 'TDS')).not.toBe('—')
  })

  it("takes the server's flows only while they describe the current inputs", () => {
    const d = design([[stage(5, 7), stage(2, 7)]])
    const r = resultFor(d, { flowScale: 2 }) // the server says twice the flow
    const fresh = build(d, { result: r, stale: false })
    const stale = build(d, { result: r, stale: true })
    expect(pipe(fresh, 'feed1').flow).toBeCloseTo(100)
    expect(pipe(stale, 'feed1').flow).toBeCloseTo(50)
  })

  it('ignores a result whose shape no longer matches the design', () => {
    const before = design([[stage(5, 7)]])
    const after = design([[stage(5, 7), stage(2, 7)]])
    const s = build(after, { result: resultFor(before), stale: false })
    expect(s.gauges.find((g) => g.id === 'pi1-1')!.text).toBe('—')
    expect(s.banks).toHaveLength(2)
  })

  it('moves faster where more water flows, and not at all where none does', () => {
    const s = build(design([[stage(5, 7), stage(2, 7)]]))
    const feed = pipe(s, 'feed1')
    const permeate = pipe(s, 'perm1-drop2')
    expect(feed.flow).toBeGreaterThan(permeate.flow)
    expect(feed.speed).toBeGreaterThan(permeate.speed)
    expect(feed.width).toBeGreaterThan(permeate.width)
    expect(s.pumps[0].spin).toBeGreaterThan(0)

    const idle = build(design([[stage(5, 7)]], { recoveryPct: 0 }))
    expect(idle.idle).toBe(true)
    expect(idle.pipes.every((p) => p.flow === 0 && p.speed === 0)).toBe(true)
    expect(idle.pumps[0].spin).toBe(0)
    expect(idle.banks[0].speed).toBe(0)
    expect(cardValue(idle, 'src1', 'FLOW')).toBe('—')
  })

  it('treats a recovery of 100 % or more, or no permeate flow, as nothing flowing', () => {
    expect(build(design([[stage(2, 4)]], { recoveryPct: 100 })).idle).toBe(true)
    expect(build(design([[stage(2, 4)]], { permeateFlow: 0 })).idle).toBe(true)
    expect(build(design([[stage(2, 4)]])).idle).toBe(false)
  })

  it('collects the permeate of every stage into one header', () => {
    const d = design([[stage(5, 7), stage(2, 7)]])
    const s = build(d, { result: resultFor(d), stale: false })
    const first = pipe(s, 'perm1-1')
    const second = pipe(s, 'perm1-drop2')
    const header = pipe(s, 'perm1-h2')
    expect(header.flow).toBeCloseTo(first.flow + second.flow)
    expect(header.flow).toBeCloseTo(20)
  })
})

describe('diagram options', () => {
  it('draws booster pumps only where the calculation reports booster pressure', () => {
    const d = design([[stage(5, 7), stage(3, 7), stage(2, 7)]])
    expect(build(d, { result: resultFor(d, { booster: 0 }), stale: false }).pumps.map((p) => p.id)).toEqual(['pump1'])
    const withBp = build(d, { result: resultFor(d, { booster: 6 }), stale: false })
    expect(withBp.pumps.map((p) => p.label)).toEqual(['P-101', 'BP-102', 'BP-103'])
    // room is made for them
    const without = build(d, { result: resultFor(d, { booster: 0 }), stale: false })
    expect(withBp.width).toBeGreaterThan(without.width)
  })

  it('draws the recycle loop only when it is on and has a flow', () => {
    const base = design([[stage(5, 7), stage(2, 7)]])
    expect(build(base).pipes.some((p) => p.kind === 'recycle')).toBe(false)
    expect(build({ ...base, recycle: { enabled: true, flow: 0 } }).pipes.some((p) => p.kind === 'recycle')).toBe(false)
    expect(build({ ...base, recycle: { enabled: false, flow: 8 } }).pipes.some((p) => p.kind === 'recycle')).toBe(false)

    const s = build({ ...base, recycle: { enabled: true, flow: 8 } })
    const loop = s.pipes.filter((p) => p.kind === 'recycle')
    expect(loop).toHaveLength(1)
    expect(loop[0].flow).toBe(8)
    expect(s.legend).toContain('recycle')
    // the pump sees feed plus recycle; the raw feed card and the net concentrate do not
    expect(pipe(s, 'feed1b').flow).toBeCloseTo(58)
    expect(cardValue(s, 'src1', 'FLOW')).toBe('50.00')
    expect(cardValue(s, 'conc1', 'FLOW')).toBe('30.00')
    expect(pipe(s, 'conc1a').flow).toBeCloseTo(38)
  })

  it('draws a valve and a label for every stage with permeate back pressure', () => {
    const none = build(design([[stage(5, 7), stage(2, 7)]]))
    expect(none.valves.filter((v) => v.id.startsWith('bpv'))).toHaveLength(0)
    const s = build(design([[stage(5, 7, 1.2), stage(2, 7, 1.2)]]))
    expect(s.valves.filter((v) => v.id.startsWith('bpv'))).toHaveLength(2)
    expect(s.notes.filter((n) => n.text.startsWith('back P'))).toHaveLength(2)
    expect(s.height).toBeGreaterThan(none.height)
  })

  it('keeps every back-pressure label clear of the next stage and of the concentrate card', () => {
    // the client's case: small later stages, a long product name and back pressure on every stage
    const xhr = (st: Stage): Stage => ({ ...st, elementModel: 'LX-8040-SW-XHR Plus' })
    for (const unit of ['bar', 'psi']) {
      const d = design([[stage(7, 7, 0.2), stage(1, 7, 0.2), stage(1, 1, 0.2)].map(xhr), [stage(1, 1)].map(xhr)])
      const s = buildScene({ design: d, result: resultFor(d), stale: false, feedTds: 35000,
        fmt: { ...fmt, pressureUnit: unit, pressure: (v) => (v === null || v === undefined ? '—' : (v * 14.5).toFixed(2)) } })
      const banks = s.banks.filter((b) => b.pass === 1)
      const notes = s.notes.filter((n) => n.text.startsWith('back P'))
      expect(notes).toHaveLength(3)
      // generous text widths: 12px bold note, 11.5px spaced stage label, 12.5px product name
      const noteEnd = (n: (typeof notes)[number]) => n.x + n.text.length * 12 * 0.62
      notes.forEach((n, i) => {
        const next = banks[i + 1]
        if (next) {
          const labelHalf = Math.max(next.footer.length * 11.5 * 0.7, next.model.length * 12.5 * 0.6) / 2
          const labelLeft = Math.min(next.x, next.x + next.w / 2 - 4 - labelHalf)
          expect(noteEnd(n), `${unit}: label of stage ${i + 1}`).toBeLessThan(labelLeft)
        } else {
          expect(noteEnd(n), `${unit}: label of the last stage`).toBeLessThan(s.cards.find((c) => c.id === 'conc1')!.x)
        }
      })
    }
  })

  it('lists only the streams that are drawn in the legend', () => {
    expect(build(design([[stage(2, 4)]])).legend).toEqual(['feed', 'concentrate', 'permeate'])
    expect(build(design([[stage(2, 4), stage(1, 4)]])).legend).toEqual(['feed', 'interstage', 'concentrate', 'permeate'])
  })

  it('shows flow, TDS and pressure on every numbered box', () => {
    const d = design([[stage(5, 7), stage(2, 7)], [stage(2, 6)]], { recycle: { enabled: true, flow: 5 } })
    const s = build(d, { result: resultFor(d), stale: false })
    const tagged = s.pipes.filter((p) => p.tag)
    for (const p of tagged) expect(p.tag!.title, p.id).toMatch(/^Flow: [\d.]+ m³\/h\nTDS: \d+ mg\/L\nPressure: [\d.]+ bar$/)
    expect(pipe(s, 'feed1a').tag!.title).toBe('Flow: 125.00 m³/h\nTDS: 35000 mg/L\nPressure: 55.0 bar')
    expect(pipe(s, 'inter1-1').tag!.title).toContain('TDS: 60000 mg/L\nPressure: 54.0 bar')
    // the same stream number shows the same water at both places it appears
    expect(pipe(s, 'feed2').tag).toMatchObject({ n: pipe(s, 'perm1-h2').tag!.n, title: pipe(s, 'perm1-h2').tag!.title })
  })

  it('shows a dash on a numbered box for what is not calculated yet', () => {
    const s = build(design([[stage(5, 7)]]))
    expect(pipe(s, 'conc1').tag!.title).toBe('Flow: 30.00 m³/h\nTDS: —\nPressure: —')
  })

  it('has pressure gauges only, no TDS analyzers', () => {
    const s = build(design([[stage(5, 7), stage(2, 7)], [stage(2, 6)]]))
    expect(s.gauges.map((g) => g.id)).toEqual(['pi1-1', 'pi1-2', 'pi2-1'])
  })

  it('numbers every stream once and gives each tag a pipe', () => {
    const s = build(design([[stage(5, 7), stage(2, 7)]]))
    const tags = s.pipes.filter((p) => p.tag).map((p) => p.tag!.n)
    expect(new Set(tags).size).toBe(tags.length)
    expect(tags[0]).toBe(1)
  })
})

describe('gauge needle', () => {
  it('sits at zero without a reading and inside the dial with one', () => {
    expect(gaugeFraction(null)).toBe(0)
    expect(gaugeFraction(0)).toBe(0)
    for (const bar of [3, 12, 55, 83, 150]) {
      const f = gaugeFraction(bar)
      expect(f).toBeGreaterThan(0)
      expect(f).toBeLessThanOrEqual(1)
    }
  })
})

describe('pipe path', () => {
  it('rounds the corners and keeps the ends', () => {
    const d = pathD([{ x: 0, y: 0 }, { x: 40, y: 0 }, { x: 40, y: 30 }], 8)
    expect(d.startsWith('M0 0')).toBe(true)
    expect(d).toContain('Q40 0 40 8')
    expect(d.endsWith('L40 30')).toBe(true)
    expect(pathD([{ x: 1, y: 1 }])).toBe('')
  })

  it('does not round a corner more than half of its shorter side', () => {
    expect(pathD([{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 100 }], 20)).toContain('Q10 0 10 5')
  })
})

describe('chemical dosing on the feed', () => {
  const d = design([[stage(5, 7)]])
  const sc = defaultProject().scaling
  const scene = (scaling: typeof sc, result: ScalingResult | null = null) =>
    buildScene({ design: d, result: null, stale: true, feedTds: 35000, dosing: dosingFor(scaling, result), fmt })

  it('shows nothing without a dosing option', () => {
    expect(scene(sc).dosing).toBeNull()
    expect(scene({ ...sc, option: 'softening' }).dosing).toBeNull()
  })

  it('shows the antiscalant dose as typed, and says when there is none', () => {
    expect(scene({ ...sc, option: 'antiscalant' }).dosing).toMatchObject({ name: 'ANTISCALANT', value: 'dose not set' })
    expect(scene({ ...sc, option: 'antiscalant', antiscalant: { doseMgL: 3 } }).dosing!.value).toBe('3 mg/L')
  })

  it('shows the calculated dose of the chosen chemical only', () => {
    const scaling = { ...sc, option: 'ph_adjust' as const, phAdjust: { chemical: 'HCl' as const, targetPH: 6.5 } }
    const result = { acidDose: { chemical: 'HCl', meqPerL: 1, mgL: 36 } } as ScalingResult
    expect(scene(scaling, result).dosing).toMatchObject({ name: 'HCl DOSING', value: '36 mg/L' })
    expect(scene({ ...scaling, phAdjust: { chemical: 'NaOH', targetPH: 8 } }, result).dosing!.value).toBe('—')
  })

  it('draws the injection point', () => {
    const { container } = render(<ConfigDiagram design={d} units={units} dosing={{ chemical: 'antiscalant', doseMgL: 3 }} />)
    expect(container.querySelector('.pfd-dosing')!.textContent).toContain('3.00 mg/L')
  })
})

describe('pH and pressure on the cards', () => {
  const scaling = (option: string) => ({ option, phAdjust: { chemical: 'H2SO4', targetPH: 6.5 } }) as never
  const rowsOf = (ph: ReturnType<typeof phFor>) => {
    const d = { ...design([[stage(4, 6)]]), recoveryPct: 70 }
    const fmt = { flow: String, flowUnit: 'm3/h', pressure: String, pressureUnit: 'bar', tds: String, percent: String }
    const s = buildScene({ design: d, result: null, stale: true, feedTds: 1000, ph, fmt })
    return Object.fromEntries(s.cards.map((c) => [c.id, Object.fromEntries(c.rows.map((r) => [r.label, r.value]))]))
  }

  it('shows the raw water pH on the feed card and pressure and pH on the concentrate card', () => {
    const rows = rowsOf(phFor({ pH: 7.6 }, scaling('none')))
    expect(rows.src1.pH).toBe('7.60')
    expect(rows.conc1.pH).toBe('8.12') // 7.6 + log10(1 / (1 - 0.7))
    expect(rows.conc1).toHaveProperty('PRESSURE')
  })

  it('starts the concentrate pH from the dosed water', () => {
    const rows = rowsOf(phFor({ pH: 7.6 }, scaling('ph_adjust')))
    expect(rows.src1.pH).toBe('7.60')
    expect(rows.conc1.pH).toBe('7.02')
  })
})

describe('ConfigDiagram', () => {
  const d = design([[stage(5, 7), stage(2, 7)]])
  afterEach(() => {
    vi.restoreAllMocks()
    delete (SVGSVGElement.prototype as { pauseAnimations?: unknown }).pauseAnimations
    delete (SVGSVGElement.prototype as { unpauseAnimations?: unknown }).unpauseAnimations
  })

  it('describes the configuration for assistive technology and animates the flowing pipes', () => {
    const { container } = render(<ConfigDiagram design={d} result={resultFor(d)} units={units} />)
    const svg = container.querySelector('svg')!
    expect(svg.getAttribute('aria-label')).toBe('System configuration, 1 pass (vessels × elements): pass 1: 5 × 7 + 2 × 7')
    expect(container.querySelectorAll('.pfd-pipe[data-active="true"]').length).toBeGreaterThan(5)
    expect(container.querySelectorAll('animateMotion').length).toBeGreaterThan(5) // the moving arrows
    expect(container.querySelectorAll('.pfd-bank')).toHaveLength(2)
    expect(screen.getByText('RAW WATER FEED')).toBeInTheDocument()
    expect(screen.getByText('PRODUCT WATER')).toBeInTheDocument()
  })

  it('shows values in the selected unit set', () => {
    const { container, rerender } = render(<ConfigDiagram design={{ ...d, unitSet: 'm3h_bar' }} result={resultFor(d)} units={units} />)
    expect(container.textContent).toContain('m³/h')
    expect(container.textContent).toContain('bar')
    rerender(<ConfigDiagram design={{ ...d, unitSet: 'gpm_psi' }} result={resultFor(d)} units={units} />)
    expect(container.textContent).toContain('gpm')
    expect(container.textContent).toContain('psi')
  })

  it('marks calculated values out of date when the inputs have changed since', () => {
    const { container, rerender } = render(<ConfigDiagram design={d} result={resultFor(d)} stale={false} units={units} />)
    expect(container.querySelector('svg')!.getAttribute('data-stale')).toBe('false')
    rerender(<ConfigDiagram design={d} result={resultFor(d)} stale units={units} />)
    expect(container.querySelector('svg')!.getAttribute('data-stale')).toBe('true')
    rerender(<ConfigDiagram design={d} result={null} stale={false} units={units} />) // no result counts as out of date
    expect(container.querySelector('svg')!.getAttribute('data-stale')).toBe('true')
  })

  it('redraws when the design changes', () => {
    const { container, rerender } = render(<ConfigDiagram design={d} units={units} />)
    expect(container.querySelectorAll('.pfd-bank')).toHaveLength(2)
    expect(container.querySelectorAll('.pfd-pump')).toHaveLength(1)
    rerender(<ConfigDiagram design={design([[stage(4, 7), stage(2, 7)], [stage(2, 6)]])} units={units} />)
    expect(container.querySelectorAll('.pfd-bank')).toHaveLength(3)
    expect(container.querySelectorAll('.pfd-pump')).toHaveLength(2)
  })

  it('pauses and resumes every animation from one button', () => {
    const pause = vi.fn()
    const resume = vi.fn()
    ;(SVGSVGElement.prototype as unknown as { pauseAnimations: () => void }).pauseAnimations = pause
    ;(SVGSVGElement.prototype as unknown as { unpauseAnimations: () => void }).unpauseAnimations = resume
    const { container } = render(<ConfigDiagram design={d} units={units} />)
    const svg = container.querySelector('svg')!
    expect(svg.classList.contains('pfd-paused')).toBe(false)
    expect(resume).toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: /pause flow/i }))
    expect(svg.classList.contains('pfd-paused')).toBe(true)
    expect(pause).toHaveBeenCalled()
    expect(screen.getByRole('button', { name: /play flow/i })).toHaveAttribute('aria-pressed', 'true')

    resume.mockClear()
    fireEvent.click(screen.getByRole('button', { name: /play flow/i }))
    expect(svg.classList.contains('pfd-paused')).toBe(false)
    expect(resume).toHaveBeenCalled()
  })

  it('starts paused for people who asked their system for reduced motion', () => {
    vi.spyOn(window, 'matchMedia').mockImplementation((q: string) => ({ matches: q.includes('reduce'), media: q } as MediaQueryList))
    const { container } = render(<ConfigDiagram design={d} units={units} />)
    expect(container.querySelector('svg')!.classList.contains('pfd-paused')).toBe(true)
    expect(screen.getByRole('button', { name: /play flow/i })).toBeInTheDocument()
  })

  it('says what to enter when nothing can flow', () => {
    render(<ConfigDiagram design={{ ...d, recoveryPct: 0 }} units={units} />)
    expect(screen.getByText(/Enter a recovery between 0 and 100/)).toBeInTheDocument()
  })
})

it('keeps its geometry constants in step with the cards', () => {
  expect(PORT).toBe(G.cardHead + G.cardRow / 2)
})

describe('editing in the diagram', () => {
  const d = design([[stage(5, 7), stage(2, 7)]])
  const handlers = () => ({
    onFeedTemp: vi.fn(), onFeedTds: vi.fn(), onPermeateFlow: vi.fn(), onRecovery: vi.fn(), onStage: vi.fn(), onModel: vi.fn(),
    models: [{ value: 'LX-8040-SW-LE', label: 'LX-8040-SW-LE' }, { value: 'LX-8040-BW-HR', label: 'LX-8040-BW-HR' }],
  })
  const typeAndEnter = (label: string | RegExp, text: string) => {
    const input = screen.getByRole('textbox', { name: label })
    fireEvent.focus(input)
    fireEvent.change(input, { target: { value: text } })
    fireEvent.keyDown(input, { key: 'Enter' })
    fireEvent.blur(input) // Enter blurs the field, like a browser (nothing else gets focus)
  }

  it('is read-only without the edit prop', () => {
    const { container } = render(<ConfigDiagram design={d} result={resultFor(d)} units={units} />)
    expect(container.querySelector('.pfd-edit')).toBeNull()
  })

  it('edits the feed temperature, permeate flow and recovery on the cards', () => {
    const h = handlers()
    render(<ConfigDiagram design={d} result={resultFor(d)} units={units} edit={h} />)

    fireEvent.click(screen.getByRole('button', { name: /edit raw water feed temp/i }))
    typeAndEnter(/raw water feed temp/i, '31.5')
    expect(h.onFeedTemp).toHaveBeenCalledWith(31.5)

    fireEvent.click(screen.getByRole('button', { name: /edit product water recovery/i }))
    typeAndEnter(/product water recovery/i, '55')
    expect(h.onRecovery).toHaveBeenCalledWith(55)

    fireEvent.click(screen.getByRole('button', { name: /edit product water flow/i }))
    typeAndEnter(/product water flow/i, '12.5')
    expect(h.onPermeateFlow).toHaveBeenCalledWith(12.5)
  })

  it('keeps typed values inside their limits', () => {
    const h = handlers()
    render(<ConfigDiagram design={d} result={resultFor(d)} units={units} edit={h} />)
    fireEvent.click(screen.getByRole('button', { name: /edit raw water feed temp/i }))
    typeAndEnter(/raw water feed temp/i, '90')
    expect(h.onFeedTemp).toHaveBeenCalledWith(45)
  })

  it('edits the vessels, elements and product of a stage', () => {
    const h = handlers()
    render(<ConfigDiagram design={d} result={resultFor(d)} units={units} edit={h} />)
    fireEvent.click(screen.getByRole('button', { name: /edit pass 1 stage 2 vessels/i }))
    typeAndEnter('Pressure vessels', '3')
    expect(h.onStage).toHaveBeenCalledWith(0, 1, { vessels: 3 })
    typeAndEnter('Elements per vessel', '12')
    expect(h.onStage).toHaveBeenCalledWith(0, 1, { elementsPerVessel: 8 })
    fireEvent.change(screen.getByRole('combobox', { name: 'Element product' }), { target: { value: 'LX-8040-BW-HR' } })
    expect(h.onModel).toHaveBeenCalledWith(0, 1, 'LX-8040-BW-HR')
  })

  it('lets the feed TDS be typed only when the page allows it', () => {
    const h = handlers()
    const { onFeedTds: _unused, ...withoutTds } = h
    const { unmount } = render(<ConfigDiagram design={d} result={resultFor(d)} units={units} edit={withoutTds} feedTds={35000} />)
    expect(screen.queryByRole('button', { name: /edit raw water feed tds/i })).toBeNull() // calculated from the ions: not editable
    unmount()
    render(<ConfigDiagram design={d} result={resultFor(d)} units={units} edit={h} feedTds={35000} />)
    fireEvent.click(screen.getByRole('button', { name: /edit raw water feed tds/i }))
    typeAndEnter(/raw water feed tds/i, '40000')
    expect(h.onFeedTds).toHaveBeenCalledWith(40000)
  })

  it('closes the editor on Escape', () => {
    render(<ConfigDiagram design={d} result={resultFor(d)} units={units} edit={handlers()} />)
    fireEvent.click(screen.getByRole('button', { name: /edit raw water feed temp/i }))
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' })
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})

describe('zoom', () => {
  const d = design([[stage(5, 7), stage(2, 7)]])
  beforeEach(() => localStorage.removeItem('ro-diagram-zoom'))
  const width = (c: HTMLElement) => parseFloat((c.querySelector('svg.pfd') as SVGElement).style.width)
  const sceneWidth = (c: HTMLElement) => Number((c.querySelector('svg.pfd') as SVGElement).getAttribute('viewBox')!.split(' ')[2])

  it('starts below life size and zooms in and out in steps of 10 %', () => {
    const { container } = render(<ConfigDiagram design={d} result={resultFor(d)} units={units} />)
    const w = sceneWidth(container)
    expect(width(container)).toBeCloseTo(w * 0.8, 1)
    fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }))
    expect(width(container)).toBeCloseTo(w * 0.9, 1)
    fireEvent.click(screen.getByRole('button', { name: 'Zoom out' }))
    fireEvent.click(screen.getByRole('button', { name: 'Zoom out' }))
    expect(width(container)).toBeCloseTo(w * 0.7, 1)
    expect(screen.getByRole('button', { name: /reset zoom/i })).toHaveTextContent('70%')
  })

  it('resets to 100 %, fits the width, and remembers the choice', () => {
    const { container, unmount } = render(<ConfigDiagram design={d} result={resultFor(d)} units={units} />)
    fireEvent.click(screen.getByRole('button', { name: /reset zoom/i }))
    expect(width(container)).toBeCloseTo(sceneWidth(container), 1)
    fireEvent.click(screen.getByRole('button', { name: 'Fit to width' }))
    expect((container.querySelector('svg.pfd') as SVGElement).style.width).toBe('100%')
    unmount()
    const again = render(<ConfigDiagram design={d} result={resultFor(d)} units={units} />)
    expect(screen.getByRole('button', { name: /reset zoom/i })).toHaveTextContent('Fit')
    again.unmount()
  })

  it('stops at the limits', () => {
    localStorage.setItem('ro-diagram-zoom', '0.4')
    render(<ConfigDiagram design={d} result={resultFor(d)} units={units} />)
    expect(screen.getByRole('button', { name: 'Zoom out' })).toBeDisabled()
  })
})

describe('intake on both ends', () => {
  const scene = (intakeBothEnds: boolean, frontEndPct = 50) => {
    const design = { ...defaultProject().design, intakeBothEnds, frontEndPct }
    const text = (v: number | null | undefined) => String(v ?? '')
    return buildScene({ design, result: null, stale: true, feedTds: 1000, fmt: { flow: text, flowUnit: 'm3/h', pressure: text, pressureUnit: 'bar', tds: text, percent: text } })
  }
  const pipe = (s: ReturnType<typeof scene>, id: string) => s.pipes.find((p) => p.id === id)!

  it('splits the feed by the front-end percentage', () => {
    expect(scene(false).pipes.some((p) => p.id.startsWith('intake'))).toBe(false)
    const s = scene(true, 70)
    const total = pipe(s, 'feed1').flow
    expect(pipe(s, 'intake1-front').flow).toBeCloseTo(total * 0.7)
    expect(pipe(s, 'intake1-rear').flow).toBeCloseTo(total * 0.3)
    expect(pipe(s, 'intake1-front').speed).toBeGreaterThan(pipe(s, 'intake1-rear').speed)
  })

  it('stops the side that gets no water', () => {
    expect(pipe(scene(true, 100), 'intake1-rear').speed).toBe(0)
    expect(pipe(scene(true, 0), 'intake1-front').speed).toBe(0)
  })

  it('keeps the split label inside the drawing, below the recycle loop, for any number of vessels', () => {
    const text = (v: number | null | undefined) => String(v ?? '')
    const fmt = { flow: text, flowUnit: 'm3/h', pressure: text, pressureUnit: 'bar', tds: text, percent: text }
    for (const vessels of [1, 3, 6, 8, 20]) {
      for (const recycle of [false, true]) {
        const base = defaultProject().design
        const design = {
          ...base, intakeBothEnds: true, recycle: { enabled: recycle, flow: 1 },
          passes: [{ ...base.passes[0], stages: [{ ...base.passes[0].stages[0], vessels }] }],
        }
        const s = buildScene({ design, result: null, stale: true, feedTds: 1000, fmt })
        const labelTop = s.notes.find((n) => n.id === 'intake1-note')!.y - 10
        const loop = s.pipes.find((p) => p.id === 'recycle1')
        expect(labelTop).toBeGreaterThan(loop ? Math.min(...loop.pts.map((p) => p.y)) + 4 : 0)
      }
    }
  })
})


describe('stream colours and gauges along the concentrate line', () => {
  // 3 stages; every stage loses 0.8 bar in its vessels and 0.3 bar in the pipe to the next stage
  const threeStages = () => {
    const d = design([[stage(5, 7), stage(3, 7), stage(2, 7)]])
    const r = resultFor(d)
    r.passes[0].feedPressure = 60
    r.passes[0].stages.forEach((s, i) => { s.feedPressure = 60 - 1.1 * i; s.concentratePressure = s.feedPressure! - 0.8 })
    return { d, r }
  }

  it('assigns the streams: raw feed, then concentrate all the way out, and product (index.css colours them dark blue, red, sky blue)', () => {
    const { d, r } = threeStages()
    const s = build(d, { result: r, stale: false })
    expect(pipe(s, 'feed1').kind).toBe('feed')
    // from the first vessel on, the concentrate stays red: the lines between the stages and the final concentrate
    expect(s.pipes.filter((p) => p.id.startsWith('inter1-')).map((p) => p.kind)).toEqual(['interstage', 'interstage'])
    expect(pipe(s, 'conc1').kind).toBe('concentrate')
    // every permeate pipe, drops and header, is the product colour
    expect(s.pipes.filter((p) => p.id.startsWith('perm1')).every((p) => p.kind === 'permeate')).toBe(true)
  })

  it('gives every gauge the colour of the pipe it sits on', () => {
    const { d, r } = threeStages()
    const s = build(d, { result: r, stale: false })
    expect(s.gauges.map((g) => [g.id, g.kind])).toEqual([['pi1-1', 'feed'], ['pi1-2', 'interstage'], ['pi1-3', 'interstage']])
  })

  it('reads, after each vessel, the pressure that leaves it: the same as the tag on that pipe and the stage table', () => {
    const { d, r } = threeStages()
    const s = build(d, { result: r, stale: false })
    const st = r.passes[0].stages
    // pump gauge: the feed of stage 1; then the concentrate pressure after stage 1 and after stage 2; then the final concentrate card
    expect(s.gauges.find((g) => g.id === 'pi1-1')!.text).toBe('60.0 bar')
    expect(s.gauges.find((g) => g.id === 'pi1-2')!.text).toBe(`${st[0].concentratePressure!.toFixed(1)} bar`) // 59.2
    expect(s.gauges.find((g) => g.id === 'pi1-3')!.text).toBe(`${st[1].concentratePressure!.toFixed(1)} bar`) // 58.1
    expect(cardValue(s, 'conc1', 'PRESSURE')).toBe(st[2].concentratePressure!.toFixed(1)) // 57.0
    // and each is the very pressure printed on the tag of the pipe next to it
    for (const [gauge, id] of [['pi1-2', 'inter1-1'], ['pi1-3', 'inter1-2']] as const) {
      const tag = pipe(s, id).tag!.title
      expect(tag).toContain(`Pressure: ${s.gauges.find((g) => g.id === gauge)!.text}`)
    }
    // the feed of the next stage (after the pipe loss) stays available on the gauge's tooltip
    expect(s.gauges.find((g) => g.id === 'pi1-2')!.title).toContain(`${st[1].feedPressure!.toFixed(1)} bar`)
  })

  it('shows the stage 1 feed pressure of the report on the pump gauge and the raw feed card', () => {
    const d = design([[stage(5, 7), stage(2, 7)]])
    const r = resultFor(d)
    r.system.feedPressure = 55.3 // Vontron's summary figure (stage 1 + 3 psi) is not what the report or the diagram print
    r.passes[0].stages[0].feedPressure = 55
    const s = build(d, { result: r, stale: false })
    expect(s.gauges.find((g) => g.id === 'pi1-1')!.text).toBe('55.0 bar')
    expect(cardValue(s, 'src1', 'PRESSURE')).toBe('55.0')
  })

  it('reads the boosted feed pressure when a booster pump follows the vessel', () => {
    const d = design([[stage(5, 7), stage(2, 7)]])
    const r = resultFor(d, { booster: 3 })
    const s = build(d, { result: r, stale: false })
    expect(s.gauges.find((g) => g.id === 'pi1-2')!.text).toBe(`${r.passes[0].stages[1].feedPressure!.toFixed(1)} bar`)
  })
})
