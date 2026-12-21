// Small shadcn-style primitives built on Tailwind.
import clsx from 'clsx'
import { useEffect, useId, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from 'react'
import { num, parseNum } from '../../utils/format'
import { useAnimatedText } from '../../utils/motion'

export function Button({ variant = 'primary', className, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'success' | 'secondary' | 'ghost' | 'glass' }) {
  return (
    <button
      {...props}
      className={clsx(
        'inline-flex items-center justify-center gap-1.5 rounded-xl px-4 py-2 text-sm font-semibold transition active:translate-y-px active:scale-[0.985] disabled:cursor-not-allowed disabled:opacity-50',
        variant === 'primary' && 'btn-primary text-accent-ink',
        variant === 'success' && 'btn-success text-[var(--success-ink)]',
        variant === 'secondary' && 'btn-secondary border border-frame bg-panel text-ink hover:border-accent/50 hover:bg-surface',
        // for use on the dark header
        variant === 'glass' && 'border border-white/25 bg-white/10 text-white hover:bg-white/20',
        variant === 'ghost' && 'text-ink hover:bg-surface',
        className,
      )}
    />
  )
}

/** Section colours (the bar beside a card title): blue = inputs, violet = project info, teal = more inputs, amber = options, green = results. */
export type CardTone = 'blue' | 'violet' | 'teal' | 'amber' | 'green'

export function Card({ title, children, className, actions, tone, tinted }: { title?: ReactNode; children: ReactNode; className?: string; actions?: ReactNode; tone?: CardTone; tinted?: boolean }) {
  // `tinted` cards (inputs) carry their section colour as a soft wash at the top; the rest of the card stays white.
  const tint = tinted && tone
    ? { background: `linear-gradient(180deg, color-mix(in srgb, var(--tone-${tone}) 5%, var(--panel)), var(--panel) 72px)` }
    : undefined
  return (
    <section style={tint} className={clsx('card-premium', className)}>
      {(title || actions) && (
        <div className="mb-4 flex items-center justify-between gap-2">
          {title && (
            <h2 className="flex items-center gap-2.5 text-base font-bold text-ink">
              {tone && <span aria-hidden className="card-bar" style={{ background: `linear-gradient(180deg, var(--tone-${tone}), color-mix(in srgb, var(--tone-${tone}) 55%, var(--tone-teal)))`, ['--bar' as string]: `var(--tone-${tone})` }} />}
              {title}
            </h2>
          )}
          {actions}
        </div>
      )}
      {children}
    </section>
  )
}

export function Field({ label, children, hint }: { label: ReactNode; children: ReactNode; hint?: ReactNode }) {
  return (
    <label className="flex flex-col gap-1 text-sm">
      <span className="text-[13px] font-medium text-muted">{label}</span>
      {children}
      {hint && <span className="text-xs text-muted">{hint}</span>}
    </label>
  )
}

const inputCls =
  'w-full rounded-xl border border-border bg-panel px-3 py-2 text-sm text-ink tabular transition hover:border-accent/40 disabled:bg-surface disabled:text-muted focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/30'

/**
 * Strip everything but digits and a single decimal point (plus a leading minus when negatives
 * are allowed), so letters, symbols and pasted text never reach the field.
 */
export function cleanNumberText(s: string, allowNegative = false): string {
  const negative = allowNegative && s.trimStart().startsWith('-')
  let seenDot = false
  const body = s.replace(/[^0-9.]/g, '').replace(/\./g, () => (seenDot ? '' : ((seenDot = true), '.')))
  return negative ? `-${body}` : body
}

/**
 * Number input that keeps the user's draft while focused and commits on blur / Enter,
 * so values are not reformatted under the cursor.
 */
export function NumberInput({
  value, onCommit, dp = 2, disabled, min, max, className, ariaLabel, readOnly, autoFocus, selectOnFocus,
}: {
  value: number | null | undefined
  onCommit?: (v: number) => void
  dp?: number
  disabled?: boolean
  readOnly?: boolean
  min?: number
  max?: number
  className?: string
  ariaLabel?: string
  /** Focus the field when it appears and select its text, so typing replaces the value. */
  autoFocus?: boolean
  /** Select the whole value when the field gets focus, so typing replaces it. */
  selectOnFocus?: boolean
}) {
  const [draft, setDraft] = useState<string | null>(null)
  const ref = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (!autoFocus) return
    ref.current?.focus()
    const t = setTimeout(() => ref.current?.select(), 0)
    return () => clearTimeout(t)
  }, [autoFocus])
  const shown = draft ?? num(value ?? null, dp)
  const outOfRange = value !== null && value !== undefined && ((min !== undefined && value < min) || (max !== undefined && value > max))
  useEffect(() => {
    if (disabled) setDraft(null)
  }, [disabled])
  const commit = () => {
    if (draft === null) return
    const v = parseNum(draft)
    setDraft(null)
    if (v !== null && onCommit) onCommit(v)
  }
  const allowNegative = min === undefined || min < 0
  // true between focus and the mouse-up of the same click, which would otherwise clear the selection
  const justFocused = useRef(false)
  return (
    <input
      ref={ref}
      type="text"
      inputMode="decimal"
      aria-label={ariaLabel}
      aria-invalid={outOfRange || undefined}
      className={clsx(inputCls, 'text-right', outOfRange && 'border-danger', readOnly && 'bg-surface', className)}
      value={shown}
      disabled={disabled}
      readOnly={readOnly}
      onFocus={(e) => {
        if (!readOnly) setDraft(num(value ?? null, 6))
        if (selectOnFocus) {
          justFocused.current = true
          const el = e.currentTarget
          setTimeout(() => el.select(), 0) // after the draft re-render, which resets the selection
        }
      }}
      onMouseUp={(e) => {
        if (justFocused.current) e.preventDefault()
        justFocused.current = false
      }}
      onChange={(e) => setDraft(cleanNumberText(e.target.value, allowNegative))}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
        if (e.key === 'Escape') setDraft(null)
      }}
    />
  )
}

export function TextInput(props: React.InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} className={clsx(inputCls, props.className)} />
}

export function Select<T extends string>({ value, onChange, options, disabled, ariaLabel }: {
  value: T
  onChange: (v: T) => void
  options: { value: T; label: string }[]
  disabled?: boolean
  ariaLabel?: string
}) {
  return (
    <select aria-label={ariaLabel} className={inputCls} value={value} disabled={disabled} onChange={(e) => onChange(e.target.value as T)}>
      {options.map((o) => (
        <option key={o.value} value={o.value}>{o.label}</option>
      ))}
    </select>
  )
}

export function Checkbox({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: ReactNode; disabled?: boolean }) {
  const id = useId()
  return (
    <div className="flex items-center gap-2 text-sm">
      <input id={id} type="checkbox" className="h-4 w-4 accent-[var(--accent)]" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <label htmlFor={id} className={clsx(disabled && 'text-muted')}>{label}</label>
    </div>
  )
}

export function Radio<T extends string>({ name, value, options, onChange }: { name: string; value: T; options: { value: T; label: string }[]; onChange: (v: T) => void }) {
  return (
    <div role="radiogroup" className="flex flex-wrap gap-x-4 gap-y-2 text-sm">
      {options.map((o) => (
        <label key={o.value} className="flex cursor-pointer items-center gap-1.5">
          <input type="radio" name={name} className="accent-[var(--accent)]" checked={value === o.value} onChange={() => onChange(o.value)} />
          {o.label}
        </label>
      ))}
    </div>
  )
}

export function Badge({ children, tone = 'neutral' }: { children: ReactNode; tone?: 'neutral' | 'danger' | 'accent' }) {
  return (
    <span
      className={clsx(
        'inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium',
        tone === 'neutral' && 'bg-surface text-muted border border-border',
        tone === 'danger' && 'bg-danger/10 text-danger border border-danger/40',
        tone === 'accent' && 'bg-accent/10 text-accent border border-accent/40',
      )}
    >
      {children}
    </span>
  )
}

/** A number that counts up to its value. Screen readers get the final text at once; reduced-motion users see no counting. */
export function AnimatedValue({ text, className }: { text: string; className?: string }) {
  const shown = useAnimatedText(text)
  return (
    <span className={className}>
      <span className="sr-only">{text}</span>
      <span aria-hidden>{shown}</span>
    </span>
  )
}

/** Placeholder block shown while something loads. */
export function Skeleton({ className, style }: { className?: string; style?: React.CSSProperties }) {
  return <div aria-hidden className={clsx('skeleton', className)} style={style} />
}
