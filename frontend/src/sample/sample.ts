import type { Project } from '../types'
import { normalizeProject } from '../store/projectStore'
import sample from './sampleProject.json'

/**
 * The built-in sample project: a complete brackish well-water design with every input filled in (all ions, pH
 * adjustment with acid, a two-stage LX array, pump efficiency), so the whole program can be tried without typing.
 * The same file is calculated by the backend tests, so it always opens without errors.
 */
export function sampleProject(): Project {
  const p = normalizeProject(sample)
  return { ...p, project: { ...p.project, date: new Date().toISOString().slice(0, 10) } }
}
