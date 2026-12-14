import { act, renderHook } from '@testing-library/react'
import { THEME_KEY, currentTheme, useTheme } from '../utils/theme'

describe('light and dark theme', () => {
  beforeEach(() => { localStorage.clear(); delete document.documentElement.dataset.theme })

  it('switches between light and dark, sets the page colours and remembers the choice', () => {
    localStorage.setItem(THEME_KEY, 'light')
    const { result } = renderHook(() => useTheme())
    expect(result.current[0]).toBe('light')
    expect(document.documentElement.dataset.theme).toBe('light')
    act(() => result.current[1]())
    expect(result.current[0]).toBe('dark')
    expect(document.documentElement.dataset.theme).toBe('dark')
    expect(localStorage.getItem(THEME_KEY)).toBe('dark')
    act(() => result.current[1]())
    expect(document.documentElement.dataset.theme).toBe('light')
    expect(localStorage.getItem(THEME_KEY)).toBe('light')
  })

  it('starts with the saved choice, otherwise with the system setting', () => {
    localStorage.setItem(THEME_KEY, 'dark')
    expect(currentTheme()).toBe('dark')
    localStorage.removeItem(THEME_KEY)
    const mm = window.matchMedia
    window.matchMedia = ((q: string) => ({ matches: q.includes('dark'), addEventListener() {}, removeEventListener() {} })) as never
    try {
      expect(currentTheme()).toBe('dark')
      localStorage.setItem(THEME_KEY, 'nonsense')
      expect(currentTheme()).toBe('dark')
    } finally {
      window.matchMedia = mm
    }
  })
})
