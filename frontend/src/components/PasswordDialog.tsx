import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { createPortal } from 'react-dom'
import { Button } from './ui'

/**
 * Asks for the PDF password. `onSubmit` returns an error text when the password is refused (the dialog then stays
 * open and shows it) or null when it was accepted (the dialog is closed by the caller).
 */
export function PasswordDialog({ onSubmit, onCancel }: { onSubmit: (password: string) => Promise<string | null>; onCancel: () => void }) {
  const titleId = useId()
  const errorId = useId()
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const input = useRef<HTMLInputElement>(null)

  useEffect(() => {
    input.current?.focus()
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !busy) onCancel() }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [busy, onCancel])

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (busy) return
    setBusy(true)
    setError(null)
    const refused = await onSubmit(password)
    setBusy(false)
    if (refused) {
      setError(refused)
      setPassword('')
      input.current?.focus()
    }
  }

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) onCancel() }}>
      <div aria-hidden className="dialog-backdrop pointer-events-none absolute inset-0" />
      <form role="dialog" aria-modal="true" aria-labelledby={titleId} onSubmit={submit}
        className="dialog-enter relative w-full max-w-sm space-y-3 rounded-xl border border-frame bg-panel p-5 shadow-card">
        <h2 id={titleId} className="text-sm font-semibold">Enter the password to download the PDF</h2>
        <input ref={input} type="password" autoComplete="off" aria-label="Password" aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined} value={password} onChange={(e) => setPassword(e.target.value)}
          className="w-full rounded-lg border border-frame bg-panel px-3 py-2 text-sm text-ink outline-none focus:border-accent" />
        {error && <p id={errorId} role="alert" className="text-sm font-semibold text-danger">{error}</p>}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onCancel} disabled={busy}>Cancel</Button>
          <Button type="submit" disabled={busy || password === ''}>{busy ? 'Preparing…' : 'Download'}</Button>
        </div>
      </form>
    </div>,
    document.body,
  )
}
