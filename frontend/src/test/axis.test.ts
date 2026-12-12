import { describe, expect, it } from 'vitest'
import { niceAxis } from '../utils/axis'

describe('chart axis', () => {
  it('starts bars at 0 and uses round steps that cover the data', () => {
    expect(niceAxis([0.15, 34.5, 85], { intervals: 10 }).ticks).toEqual([0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100])
    expect(niceAxis([1477.8, 7309.3]).domain).toEqual([0, 9000])
    expect(niceAxis([1.65, 1.85]).ticks).toEqual([0, 0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 2.25])
  })

  it('covers negative bars', () => {
    const { domain, ticks } = niceAxis([-0.52, 1.2])
    expect(domain[0]).toBeLessThan(-0.52)
    expect(domain[1]).toBeGreaterThan(1.2)
    expect(ticks).toContain(0)
  })

  it('fits a line chart to its data', () => {
    const { domain } = niceAxis([101, 118.2], { fromZero: false, intervals: 8 })
    expect(domain).toEqual([95, 120])
  })

  it('works with equal, zero and missing values', () => {
    expect(niceAxis([12, 12], { fromZero: false }).ticks.length).toBeGreaterThan(1)
    expect(niceAxis([0, 0]).ticks.length).toBeGreaterThan(1)
    expect(niceAxis([null, undefined]).ticks.length).toBeGreaterThan(1)
  })
})
