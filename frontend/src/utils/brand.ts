/** The name of the reference software must never be shown: in project details it is replaced by "LX". */
// [v]: the plain word must not appear in the shipped page
const REFERENCE_NAME = /[v]ontron/gi

export function scrubName(text: string): string {
  return text.replace(REFERENCE_NAME, 'LX')
}

/** Project details (name, designed by, company) with the reference name replaced. Only text fields; no number is touched. */
export function scrubProjectInfo<T extends Record<string, unknown>>(info: T): T {
  const out: Record<string, unknown> = { ...info }
  for (const [k, v] of Object.entries(out)) if (typeof v === 'string') out[k] = scrubName(v)
  return out as T
}
