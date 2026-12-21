import { act, render, renderHook, screen } from '@testing-library/react'
import { AnimatedValue } from '../components/ui'
import { useAnimatedText } from '../utils/motion'

function stubMotion(reduced: boolean) {
  window.matchMedia = ((q: string) => ({ matches: reduced && q.includes('reduce'), addEventListener() {}, removeEventListener() {} })) as never
}

describe('animated numbers', () => {
  afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks() })

  it('count up and always end on exactly the calculated text', () => {
    stubMotion(false)
    vi.useFakeTimers()
    let now = 0
    vi.spyOn(performance, 'now').mockImplementation(() => now)
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => setTimeout(() => cb(now), 16) as unknown as number)
    vi.stubGlobal('cancelAnimationFrame', (id: number) => clearTimeout(id))
    const { result } = renderHook(() => useAnimatedText('1,234.50', 600))
    expect(result.current).toBe('0.00') // starts from zero, with the same number of decimals
    now = 300
    act(() => { vi.advanceTimersByTime(20) })
    const mid = Number(result.current.replace(/,/g, ''))
    expect(mid).toBeGreaterThan(0)
    expect(mid).toBeLessThan(1234.5)
    now = 700
    act(() => { vi.advanceTimersByTime(20) })
    expect(result.current).toBe('1,234.50')
    vi.unstubAllGlobals()
  })

  it('show text that is not a plain number at once, and so does reduced motion', () => {
    stubMotion(false)
    expect(renderHook(() => useAnimatedText('—')).result.current).toBe('—')
    expect(renderHook(() => useAnimatedText('Well Water SDI < 3')).result.current).toBe('Well Water SDI < 3')
    stubMotion(true)
    expect(renderHook(() => useAnimatedText('42.62')).result.current).toBe('42.62')
  })

  it('give screen readers the final value even while counting', () => {
    stubMotion(false)
    render(<AnimatedValue text="20.00" />)
    expect(screen.getByText('20.00', { selector: '.sr-only' })).toBeInTheDocument()
  })
})
