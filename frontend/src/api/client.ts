import type {
  BalanceAdjustment, Constants, DesignResult, ElementSpec, IonConstants, Message, Project, ScalingInput, ScalingResult,
  ReportModel, UnitConstants, Water, WaterResult, WaterTypeInfo,
} from '../types'

const BASE = (import.meta.env.VITE_API_URL as string | undefined) ?? ''

export class ApiError extends Error {}

/** The PDF password was not accepted. */
export class WrongPasswordError extends ApiError {
  constructor() { super('Incorrect Password') }
}

async function request<T>(path: string, body?: unknown): Promise<T> {
  let res: Response
  try {
    res = await fetch(`${BASE}${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  } catch {
    throw new ApiError('Cannot reach the calculation server. Is the backend running?')
  }
  if (!res.ok) {
    let detail = `${res.status} ${res.statusText}`
    try {
      const j = await res.json()
      if (j.detail) detail = Array.isArray(j.detail) ? j.detail.map((d: { msg: string }) => d.msg).join('; ') : String(j.detail)
    } catch { /* not JSON */ }
    throw new ApiError(`The server rejected the request: ${detail}`)
  }
  return res.json() as Promise<T>
}

async function download(path: string, body: unknown): Promise<Blob> {
  let res: Response
  try {
    res = await fetch(`${BASE}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  } catch {
    throw new ApiError('Cannot reach the calculation server. Is the backend running?')
  }
  if (res.status === 403) throw new WrongPasswordError()
  if (!res.ok) throw new ApiError(`Report failed: ${res.status} ${res.statusText}`)
  return res.blob()
}

export interface AllResults { water: WaterResult; scaling: ScalingResult; design: DesignResult; messages: Message[] }

export const api = {
  analyzeWater: (water: Water) => request<WaterResult>('/api/water/analyze', water),
  autoBalance: (water: Water) => request<{ water: Water; analysis: WaterResult; adjustment: BalanceAdjustment | null }>('/api/water/auto-balance', water),
  calculateScaling: (water: Water, scaling: ScalingInput) => request<ScalingResult>('/api/scaling/calculate', { water, scaling }),
  calculateDesign: (project: Project) => request<DesignResult>('/api/design/calculate', stripResults(project)),
  calculateAll: (project: Project) => request<AllResults>('/api/calculate-all', stripResults(project)),
  reportData: (project: Project) => request<ReportModel>('/api/report/data', stripResults(project)),
  /** `password`: the PDF password (the server refuses the PDF without it). `diagramPng`: the System configuration picture (PNG data URL) to print in the report; optional. */
  reportPdf: (project: Project, password: string, diagramPng?: string) => download('/api/report/pdf', { ...stripResults(project), password, downloadedAt: localTimestamp(), ...(diagramPng ? { diagramPng } : {}) }),
  async constants(): Promise<Constants> {
    const [ions, units, elements, waterTypes] = await Promise.all([
      request<IonConstants>('/api/config/ions'),
      request<UnitConstants>('/api/config/units'),
      request<ElementSpec[]>('/api/elements'),
      request<WaterTypeInfo[]>('/api/water-types'),
    ])
    return { ions, units, elements, waterTypes }
  },
}

/** The user's own date and time, without a time zone: the PDF footer prints it as it is. */
export function localTimestamp(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`
}

function stripResults(p: Project) {
  return { ...p, results: {} }
}
