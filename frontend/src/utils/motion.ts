import { useEffect, useRef, useState } from 'react'

/** True when the user asked the system for less motion. */
export function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

/** A formatted number such as "1,234.50" or "-0.35" (nothing else: units and words are never animated). */
const NUMBER = /^-?[\d,]*\d(\.\d+)?$/

function parse(text: string): { value: number; dp: number } | null {
  const t = text.trim()
  if (!NUMBER.test(t)) return null
  const value = Number(t.replace(/,/g, ''))
  return Number.isFinite(value) ? { value, dp: t.includes('.') ? t.length - t.indexOf('.') - 1 : 0 } : null
}

const show = (value: number, dp: number) => value.toLocaleString('en-US', { minimumFractionDigits: dp, maximumFractionDigits: dp })

/**
 * Counts from the number on screen to the new one. The text it ends on is always exactly `text`, so what the
 * user finally reads is the calculated value, never an interpolated one. Text that is not a plain number
 * (a dash, a water type) and reduced-motion users get the text at once.
 */
export function useAnimatedText(text: string, ms = 650): string {
  const target = parse(text)
  const [shown, setShown] = useState(() => (target && !prefersReducedMotion() ? show(0, target.dp) : text))
  const current = useRef(0)

  useEffect(() => {
    const to = parse(text)
    if (!to || prefersReducedMotion() || typeof requestAnimationFrame !== 'function') {
      current.current = to?.value ?? 0
      setShown(text)
      return
    }
    const from = current.current
    const start = performance.now()
    let frame = 0
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / ms)
      const eased = 1 - (1 - t) ** 3
      current.current = from + (to.value - from) * eased
      setShown(t < 1 ? show(current.current, to.dp) : text)
      if (t < 1) frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [text, ms])

  return shown
}
