// One axis rule for every chart (the PDF report uses the same one: _nice_axis in backend/app/reports/pdf.py):
// the range follows the data and the ticks are round numbers (steps of 1, 2, 2.5 or 5).

export interface Axis { domain: [number, number]; ticks: number[]; decimals: number }

interface Options {
  /** Bars are read by their length, so their axis starts at 0. A line chart fits the data instead. */
  fromZero?: boolean
  /** The most steps the axis is divided into. */
  intervals?: number
  /** Room beyond the data for the labels, as a share of the data range. */
  headroom?: number
}

/** A line chart never zooms in further than this share of its largest value, so that rounding noise stays flat. */
const MIN_LINE_SPAN = 0.05

export function niceAxis(values: (number | null | undefined)[], { fromZero = true, intervals = 10, headroom = 0.1 }: Options = {}): Axis {
  const nums = values.filter((v): v is number => typeof v === 'number' && Number.isFinite(v))
  let lo = nums.length ? Math.min(...nums) : 0
  let hi = nums.length ? Math.max(...nums) : 0
  const positive = lo >= 0
  if (fromZero) {
    lo = Math.min(lo, 0)
    hi = Math.max(hi, 0)
  } else {
    const least = Math.max(Math.abs(lo), Math.abs(hi)) * MIN_LINE_SPAN
    if (hi - lo < least) [lo, hi] = [(lo + hi - least) / 2, (lo + hi + least) / 2]
  }
  const span = hi - lo || 1
  let bottom = fromZero && lo === 0 ? 0 : lo - headroom * span
  if (positive) bottom = Math.max(bottom, 0)
  const top = fromZero && hi === 0 && lo < 0 ? 0 : hi + headroom * span

  const rough = (top - bottom || 1) / intervals
  const magnitude = 10 ** Math.floor(Math.log10(rough))
  const step = [1, 2, 2.5, 5, 10].find((m) => m * magnitude >= rough * (1 - 1e-9))! * magnitude
  let decimals = 0
  while (decimals < 8 && Math.abs(step * 10 ** decimals - Math.round(step * 10 ** decimals)) > 1e-6) decimals++
  const first = Math.floor(bottom / step + 1e-9)
  const last = Math.max(Math.ceil(top / step - 1e-9), first + 1)
  const ticks = Array.from({ length: last - first + 1 }, (_, i) => Number(((first + i) * step).toFixed(decimals)))
  return { domain: [ticks[0], ticks[ticks.length - 1]], ticks, decimals }
}
