import { useEffect, useState } from 'react'

export type Theme = 'light' | 'dark'

/** localStorage key of the chosen theme (index.html reads it too, to set the theme before the first paint). */
export const THEME_KEY = 'ro-theme'

const darkQuery = () => (typeof window.matchMedia === 'function' ? window.matchMedia('(prefers-color-scheme: dark)') : null)

function storedTheme(): Theme | null {
  try {
    const t = localStorage.getItem(THEME_KEY)
    return t === 'light' || t === 'dark' ? t : null
  } catch {
    return null
  }
}

/** The theme in use: the user's choice, or the system's until they choose. */
export function currentTheme(): Theme {
  return storedTheme() ?? (darkQuery()?.matches ? 'dark' : 'light')
}

/** The colours come from index.css: :root[data-theme='light' | 'dark']. */
function apply(theme: Theme) {
  document.documentElement.dataset.theme = theme
}

/** Light / dark theme with a toggle. Follows the system setting until the user picks one, then remembers it. */
export function useTheme(): [Theme, () => void] {
  const [theme, setTheme] = useState<Theme>(currentTheme)

  useEffect(() => apply(theme), [theme])

  useEffect(() => {
    const q = darkQuery()
    if (!q) return
    const onChange = () => { if (!storedTheme()) setTheme(q.matches ? 'dark' : 'light') }
    q.addEventListener?.('change', onChange)
    return () => q.removeEventListener?.('change', onChange)
  }, [])

  const toggle = () => setTheme((t) => {
    const next: Theme = t === 'dark' ? 'light' : 'dark'
    try { localStorage.setItem(THEME_KEY, next) } catch { /* private mode: the choice lasts for this visit */ }
    return next
  })
  return [theme, toggle]
}
