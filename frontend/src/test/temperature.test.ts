import { beforeEach, describe, expect, it } from 'vitest'
import { defaultProject, normalizeProject, useProjectStore } from '../store/projectStore'
import type { Project } from '../types'

const temps = (p: Project) => [p.water.temperatureC, p.scaling.temperatureC, p.design.feedTempC]
const store = () => useProjectStore.getState()

describe('feed temperature', () => {
  beforeEach(() => store().newProject())

  it('is the same everywhere, whichever page edits it', () => {
    store().setWater({ temperatureC: 31 })
    expect(temps(store().project)).toEqual([31, 31, 31])
    store().setScaling({ temperatureC: 18 })
    expect(temps(store().project)).toEqual([18, 18, 18])
    store().setDesign({ feedTempC: 12 })
    expect(temps(store().project)).toEqual([12, 12, 12])
  })

  it('keeps a temperature that an older file holds in only one place', () => {
    const p = defaultProject()
    expect(temps(normalizeProject({ ...p, design: { ...p.design, feedTempC: 35 } }))).toEqual([35, 35, 35])
    expect(temps(normalizeProject({ ...p, scaling: { ...p.scaling, temperatureC: 10 } }))).toEqual([10, 10, 10])
    expect(temps(normalizeProject({ ...p, water: { ...p.water, temperatureC: 30 }, design: { ...p.design, feedTempC: 35 } })))
      .toEqual([30, 30, 30])
  })
})
