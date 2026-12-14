import { create } from 'zustand'
import { createJSONStorage, persist } from 'zustand/middleware'
import type {
  Constants, DesignInput, DesignResult, IonKey, Pass, Project, Results, ScalingInput, ScalingResult, Stage, Water,
  WaterResult,
} from '../types'
import { ION_KEYS } from '../types'
import { scrubProjectInfo } from '../utils/brand'

export const DEFAULT_ELEMENT = 'LX-8040-BW-HR'

export function defaultStage(model = DEFAULT_ELEMENT): Stage {
  return { vessels: 1, elementsPerVessel: 1, elementModel: model, backPressure: 0 }
}

export function defaultPass(model = DEFAULT_ELEMENT): Pass {
  return { stages: [defaultStage(model)], sameElementInPass: true, sameBackPressure: true }
}

export function defaultProject(): Project {
  return {
    version: '1.0',
    project: { name: '', date: new Date().toISOString().slice(0, 10), designedBy: 'Untitled', company: 'Untitled' },
    water: {
      inputUnit: 'mg/L',
      specifyIndividualSolutes: true,
      tdsInput: null,
      temperatureC: 25,
      pH: 7.5,
      waterType: 'RO Permeate SDI < 1',
      ions: Object.fromEntries(ION_KEYS.map((k) => [k, 0])) as Record<IonKey, number>,
    },
    scaling: {
      recoveryPct: 15,
      temperatureC: 25,
      option: 'none',
      phAdjust: { chemical: 'H2SO4', targetPH: 7.5 },
      softening: { caLeakage: 0.1, mgLeakage: 0.1 },
      antiscalant: { doseMgL: null },
    },
    design: {
      unitSet: 'gpm_psi',
      recoveryPct: 15,
      permeateFlow: 1.1355, // m³/h (= 5 gpm)
      feedTempC: 25,
      foulingFactor: 0.85,
      passes: [defaultPass()],
      pumpEfficiencyEnabled: false,
      pumpEfficiencyPct: 80,
      intakeBothEnds: false,
      frontEndPct: 50,
      recycle: { enabled: false, flow: 0 },
    },
    results: { water: null, scaling: null, design: null },
  }
}

/** The project has one feed temperature; water analysis, scaling and design each carry a copy for the calculations. */
function withTemperature(p: Project, t: number): Project {
  return {
    ...p,
    water: { ...p.water, temperatureC: t },
    scaling: { ...p.scaling, temperatureC: t },
    design: { ...p.design, feedTempC: t },
  }
}

/**
 * Vontron capture files (backend/tests/vontron_cases/scaling/*.json) keep their inputs under "input" and have no
 * design section. Turn one into a project so it can be opened directly; anything else is returned unchanged.
 */
function fromCapture(raw: object): object {
  const c = raw as { case?: string; input?: { water?: unknown; scaling?: unknown } }
  if ('water' in raw || !c.input?.water) return raw
  return {
    project: { name: c.case ?? 'capture' },
    water: c.input.water,
    scaling: c.input.scaling,
    design: defaultProject().design,
  }
}

/** Merge an uploaded / persisted project over the defaults so missing fields never crash the UI. */
export function normalizeProject(input: unknown): Project {
  if (!input || typeof input !== 'object') throw new Error('The file is not a project.')
  const raw = fromCapture(input)
  const r = raw as Partial<Project>
  if (!r.water || !r.design) throw new Error('The file is not a project: "water" or "design" is missing.')
  const d = defaultProject()
  const passes = (r.design.passes?.length ? r.design.passes : d.design.passes).map((p) => ({
    ...defaultPass(),
    ...p,
    stages: (p.stages?.length ? p.stages : [defaultStage()]).map((s) => ({ ...defaultStage(), ...s })),
  }))
  const project: Project = {
    version: r.version ?? d.version,
    project: scrubProjectInfo({ ...d.project, ...r.project }),
    // Rule 6: TDS is never stored separately; it is recomputed from the ions.
    water: { ...d.water, ...r.water, ions: { ...d.water.ions, ...(r.water.ions ?? {}) } },
    scaling: {
      ...d.scaling, ...r.scaling,
      phAdjust: { ...d.scaling.phAdjust, ...r.scaling?.phAdjust },
      softening: { ...d.scaling.softening, ...r.scaling?.softening },
      antiscalant: { ...d.scaling.antiscalant, ...r.scaling?.antiscalant },
    },
    design: { ...d.design, ...r.design, passes, recycle: { ...d.design.recycle, ...r.design.recycle } },
    results: { water: null, scaling: null, design: null }, // a cache: always recalculated on load
  }
  // Older files may hold different temperatures. Keep the one that was changed from the default,
  // water analysis first, so a value entered on only one page is not lost.
  const temps = [project.water.temperatureC, project.design.feedTempC, project.scaling.temperatureC]
  return withTemperature(project, temps.find((t) => t !== d.water.temperatureC) ?? d.water.temperatureC)
}

interface State {
  project: Project
  /** Live calculation status (not saved). */
  calcError: string | null
  setCalcError: (e: string | null) => void
  constants: Constants | null
  setConstants: (c: Constants) => void
  setProjectInfo: (p: Partial<Project['project']>) => void
  setWater: (w: Partial<Water>) => void
  setIon: (ion: IonKey, mgL: number) => void
  setScaling: (s: Partial<ScalingInput>) => void
  setDesign: (d: Partial<DesignInput>) => void
  setPassCount: (n: number) => void
  setStageCount: (pass: number, n: number) => void
  updatePass: (pass: number, p: Partial<Pass>) => void
  updateStage: (pass: number, stage: number, s: Partial<Stage>) => void
  setWaterResult: (r: WaterResult) => void
  setScalingResult: (r: ScalingResult) => void
  setDesignResult: (r: DesignResult) => void
  setAllResults: (r: Required<Results>) => void
  newProject: () => void
  loadProject: (raw: unknown) => void
}

export const useProjectStore = create<State>()(
  persist(
    (set) => ({
      project: defaultProject(),
      calcError: null,
      setCalcError: (calcError) => set({ calcError }),
      constants: null,
      setConstants: (constants) => set({ constants }),
      setProjectInfo: (p) => set((s) => ({ project: { ...s.project, project: scrubProjectInfo({ ...s.project.project, ...p }) } })),
      setWater: (w) =>
        set((s) => {
          const project = { ...s.project, water: { ...s.project.water, ...w } }
          return { project: w.temperatureC === undefined ? project : withTemperature(project, w.temperatureC) }
        }),
      setIon: (ion, mgL) =>
        set((s) => ({
          project: { ...s.project, water: { ...s.project.water, ions: { ...s.project.water.ions, [ion]: mgL } } },
        })),
      setScaling: (sc) =>
        set((s) => {
          const project = { ...s.project, scaling: { ...s.project.scaling, ...sc } }
          return { project: sc.temperatureC === undefined ? project : withTemperature(project, sc.temperatureC) }
        }),
      setDesign: (d) =>
        set((s) => {
          const project = { ...s.project, design: { ...s.project.design, ...d } }
          return { project: d.feedTempC === undefined ? project : withTemperature(project, d.feedTempC) }
        }),
      setPassCount: (n) =>
        set((s) => {
          const passes = [...s.project.design.passes]
          while (passes.length < n) passes.push(defaultPass(passes[0]?.stages[0]?.elementModel))
          passes.length = n
          return { project: { ...s.project, design: { ...s.project.design, passes } } }
        }),
      setStageCount: (pi, n) =>
        set((s) => {
          const passes = s.project.design.passes.map((p, i) => {
            if (i !== pi) return p
            const stages = [...p.stages]
            while (stages.length < n) stages.push(defaultStage(stages[0]?.elementModel))
            stages.length = n
            return { ...p, stages }
          })
          return { project: { ...s.project, design: { ...s.project.design, passes } } }
        }),
      updatePass: (pi, patch) =>
        set((s) => ({
          project: {
            ...s.project,
            design: { ...s.project.design, passes: s.project.design.passes.map((p, i) => (i === pi ? { ...p, ...patch } : p)) },
          },
        })),
      updateStage: (pi, si, patch) =>
        set((s) => ({
          project: {
            ...s.project,
            design: {
              ...s.project.design,
              passes: s.project.design.passes.map((p, i) =>
                i !== pi ? p : { ...p, stages: p.stages.map((st, j) => (j === si ? { ...st, ...patch } : st)) }),
            },
          },
        })),
      setWaterResult: (r) =>
        set((s) => ({
          project: { ...s.project, results: { ...s.project.results, water: r } },
        })),
      setScalingResult: (r) =>
        set((s) => ({
          project: { ...s.project, results: { ...s.project.results, scaling: r } },
        })),
      setDesignResult: (r) =>
        set((s) => ({
          project: { ...s.project, results: { ...s.project.results, design: r } },
        })),
      setAllResults: (r) =>
        set((s) => ({
          project: { ...s.project, results: r },
        })),
      newProject: () => set({ project: defaultProject() }),
      loadProject: (raw) => set({ project: normalizeProject(raw) }),
    }),
    {
      name: 'ro-design-project',
      storage: createJSONStorage(() => localStorage),
      partialize: (s) => ({ project: s.project }),
      merge: (persisted, current) => {
        const p = persisted as Partial<State> | undefined
        if (!p?.project) return current
        try {
          return { ...current, project: normalizeProject(p.project) }
        } catch {
          return current
        }
      },
    },
  ),
)
