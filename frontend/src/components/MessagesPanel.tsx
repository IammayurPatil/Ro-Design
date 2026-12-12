import clsx from 'clsx'
import type { Message } from '../types'
import { Card } from './ui'

export function MessagesPanel({ messages, title = 'Messages', showPage = false }: { messages: Message[]; title?: string; showPage?: boolean }) {
  return (
    <Card title={title}>
      {messages.length === 0 ? (
        <div className="flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-sm font-medium"
          style={{ background: 'color-mix(in srgb, var(--success) 13%, var(--panel))', color: 'color-mix(in srgb, var(--success) 70%, var(--ink))' }}>
          <svg aria-hidden viewBox="0 0 24 24" className="h-5 w-5 shrink-0" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M12 21a9 9 0 100-18 9 9 0 000 18zM8 12.5l2.8 2.8L16 9.5" />
          </svg>
          <p>No messages.</p>
        </div>
      ) : (
        <ul className="space-y-1.5 text-sm" aria-live="polite">
          {messages.map((m, i) => (
            <li
              key={i}
              className={clsx('flex gap-2', m.level === 'info' ? 'text-muted' : 'font-medium text-danger')}
            >
              <span aria-hidden>{m.level === 'info' ? 'ℹ' : '⚠'}</span>
              <span>
                {showPage && m.page && <span className="mr-1 text-muted">[{m.page}]</span>}
                {m.text}
              </span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  )
}
