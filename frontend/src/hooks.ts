import { useCallback, useEffect, useState } from 'react'
import { api } from './api/client'
import { useProjectStore } from './store/projectStore'

/** Wrap an async action with busy / error state. */
export function useAction<A extends unknown[]>(fn: (...args: A) => Promise<void>) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const run = useCallback(async (...args: A) => {
    setBusy(true)
    setError(null)
    try {
      await fn(...args)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }, [fn])
  return { run, busy, error }
}

/** Recalculate every page right now (used before the report picture is drawn). */
export async function recalculateAll() {
  const { project, setAllResults } = useProjectStore.getState()
  const r = await api.calculateAll(project)
  setAllResults({ water: r.water, scaling: r.scaling, design: r.design })
}

/** The inputs every result depends on (the project name and date do not matter to the calculations). */
const inputsKey = (s: { project: { water: unknown; scaling: unknown; design: unknown } }) =>
  JSON.stringify([s.project.water, s.project.scaling, s.project.design])

/**
 * Live calculation: every page always shows results for the current inputs. Whenever an input changes (or a project is
 * opened) everything is recalculated after a short pause, so typing is never interrupted. Mount this once, in App.
 */
export function useLiveCalculation() {
  const ready = useProjectStore((s) => !!s.constants)
  const key = useProjectStore(inputsKey)
  // results are a cache that is empty after opening a file or starting a new project, even when the inputs look the same
  const empty = useProjectStore((s) => !s.project.results.water || !s.project.results.scaling || !s.project.results.design)
  useEffect(() => {
    if (!ready) return
    let alive = true
    const t = setTimeout(() => {
      const { project, setAllResults, setWaterResult, setCalcError } = useProjectStore.getState()
      api.calculateAll(project)
        .then((r) => {
          if (!alive) return
          setAllResults({ water: r.water, scaling: r.scaling, design: r.design })
          setCalcError(null)
        })
        .catch(async (e: Error) => {
          if (!alive) return
          setCalcError(e.message)
          // keep the water page working even if the design inputs cannot be calculated
          try {
            const w = await api.analyzeWater(project.water)
            if (alive) setWaterResult(w)
          } catch { /* the message above already tells what is wrong */ }
        })
    }, 200)
    return () => { alive = false; clearTimeout(t) }
  }, [ready, key, empty])
}
