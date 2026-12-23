import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { api, WrongPasswordError } from '../api/client'
import { IonGrid } from '../components/IonGrid'
import { MessagesPanel } from '../components/MessagesPanel'
import { cleanNumberText } from '../components/ui'
import Report, { reportCellText } from '../pages/Report'
import { normalizeProject, useProjectStore } from '../store/projectStore'
import type { IonConstants, IonKey, ReportModel } from '../types'
import { ION_KEYS } from '../types'
import { sampleProject } from '../sample/sample'
import { ElementSpecDialog, elementSpecRows } from '../components/ElementSpecs'
import { offeredElementOptions } from '../utils/elements'
import * as format from '../utils/format'
import { fileName, fmt } from '../utils/format'
import { flowFromDisplay, flowToDisplay, fromMgL, toMgL } from '../utils/units'

const units = {
  gpmToM3h: 0.2271, gpmToGpd: 1440, m3hToM3d: 24, barToPsi: 14.504, ft2ToM2: 0.0929, gfdToLmh: 1.698,
  unitSets: {
    gpd_psi: { flow: 'gpd', pressure: 'psi' }, gpm_psi: { flow: 'gpm', pressure: 'psi' },
    m3h_bar: { flow: 'm3/h', pressure: 'bar' }, m3d_bar: { flow: 'm3/d', pressure: 'bar' },
  },
} as const

const ionConstants: IonConstants = {
  ions: {
    Na: { group: 'cation', charge: 1, eqWt: 23.0, caco3Factor: 2.18, molWt: 22.99 },
    Ca: { group: 'cation', charge: 2, eqWt: 20.04, caco3Factor: 2.5, molWt: 40.078 },
    SiO2: { group: 'neutral', charge: 0, eqWt: null, caco3Factor: null, molWt: 60.08 },
  } as IonConstants['ions'],
  order: ['Na', 'Ca', 'SiO2'] as IonKey[],
  rounding: { roundMgLTo2Decimals: true, mgLDecimals: 2 },
  validation: { temperatureC: { min: 1, max: 45 }, pH: { min: 1, max: 13 } },
}

describe('format', () => {
  it('rounds half up and shows N/A for null', () => {
    expect(fmt(1714.505, 2)).toBe('1,714.51')
    expect(fmt(-1.45, 1)).toBe('-1.5')
    expect(fmt(null)).toBe('N/A')
  })
  it('builds report file names', () => {
    expect(fileName('Plant A', '2026-11-08', 'pdf')).toBe('Plant_A_20261108.pdf')
    expect(fileName('', '2026-01-02', 'json')).toBe('Project_20260102.json')
  })
})

describe('units', () => {
  it('converts flows for display and back', () => {
    expect(flowToDisplay(units as never, 0.2271, 'gpm')).toBeCloseTo(1)
    expect(flowToDisplay(units as never, 0.2271, 'gpd')).toBeCloseTo(1440)
    expect(flowFromDisplay(units as never, 5, 'gpm')).toBeCloseTo(1.1355)
  })
  it('converts typed ion values to mg/L like Vontron', () => {
    expect(toMgL(ionConstants, 'Ca', 200, 'ppmCaCO3')).toBe(80)
    expect(toMgL(ionConstants, 'Na', 8.02, 'meq/L')).toBe(184.46)
    expect(fromMgL(ionConstants, 'SiO2', 20, 'meq/L')).toBeNull()
  })
})

describe('project store', () => {
  it('normalizes an uploaded file and drops cached results', () => {
    const p = normalizeProject({ water: { pH: 7.6, ions: { Na: 150 } }, design: { recoveryPct: 50 }, results: { water: { tds: 1 } } })
    expect(p.water.ions.Na).toBe(150)
    expect(p.water.ions.Ca).toBe(0)
    expect(p.design.passes[0].stages[0].elementModel).toBe('LX-8040-BW-HR')
    expect(p.results.water).toBeNull()
  })
  it('rejects files that are not projects', () => {
    expect(() => normalizeProject({ foo: 1 })).toThrow()
  })
  it('opens a Vontron capture file (inputs under "input", no design) as a project', () => {
    const p = normalizeProject({
      case: 'sc_17_seawater_30',
      input: { water: { pH: 8.1, ions: { Na: 10760 } }, scaling: { recoveryPct: 30 } },
      vontron: {},
    })
    expect(p.project.name).toBe('sc_17_seawater_30')
    expect(p.water.pH).toBe(8.1)
    expect(p.water.ions.Na).toBe(10760)
    expect(p.scaling.recoveryPct).toBe(30)
    expect(p.design.passes[0].stages[0].elementModel).toBe('LX-8040-BW-HR')
  })
  it('persists to localStorage', () => {
    useProjectStore.getState().setWater({ pH: 8.1 })
    expect(localStorage.getItem('ro-design-project')).toContain('8.1')
  })
})

describe('components', () => {
  it('shows warnings in the messages panel', () => {
    render(<MessagesPanel messages={[{ level: 'warning', text: 'Warning:Ions out of Balance.' }]} />)
    expect(screen.getByText('Warning:Ions out of Balance.')).toBeInTheDocument()
  })
  it('only lets the selected unit column be edited; neutral ions show n.a', () => {
    const onChange = vi.fn()
    render(
      <IonGrid title="Ions" ions={['Na', 'SiO2']} mgL={{ Na: 150, SiO2: 20 } as Record<IonKey, number>} analysis={null}
        constants={ionConstants} inputUnit="ppmCaCO3" locked={false} onChange={onChange} />,
    )
    const inputs = screen.getAllByRole('textbox')
    expect(inputs).toHaveLength(1) // Na ppm only (SiO2 has no ppm column)
    expect(screen.getAllByText('n.a')).toHaveLength(2)
    fireEvent.focus(inputs[0])
    fireEvent.change(inputs[0], { target: { value: '200' } })
    fireEvent.blur(inputs[0])
    expect(onChange).toHaveBeenCalledWith('Na', 91.74)
  })
  it('accepts only numbers in numeric fields', () => {
    expect(cleanNumberText('12abc.5')).toBe('12.5')
    expect(cleanNumberText('1.2.3')).toBe('1.23')
    expect(cleanNumberText('1,234 mg')).toBe('1234')
    expect(cleanNumberText('-5')).toBe('5') // negatives are off by default
    expect(cleanNumberText('-5', true)).toBe('-5')
    expect(cleanNumberText('abc')).toBe('')
    const onChange = vi.fn()
    render(
      <IonGrid title="Ions" ions={['Na']} mgL={{ Na: 150 } as Record<IonKey, number>} analysis={null}
        constants={ionConstants} inputUnit="mg/L" locked={false} onChange={onChange} />,
    )
    const input = screen.getByRole('textbox') as HTMLInputElement
    fireEvent.focus(input)
    fireEvent.change(input, { target: { value: '12e3-x' } })
    expect(input.value).toBe('123')
  })
  it('selects the whole ion value on focus so typing replaces it', () => {
    vi.useFakeTimers()
    render(
      <IonGrid title="Ions" ions={['Na']} mgL={{ Na: 150 } as Record<IonKey, number>} analysis={null}
        constants={ionConstants} inputUnit="mg/L" locked={false} onChange={vi.fn()} />,
    )
    const input = screen.getByRole('textbox') as HTMLInputElement
    fireEvent.focus(input)
    vi.runAllTimers()
    vi.useRealTimers()
    expect([input.selectionStart, input.selectionEnd]).toEqual([0, input.value.length])
    expect(input.value.length).toBeGreaterThan(0)
  })
  it('marks the ion changed by Auto Balance and shows its value before', () => {
    render(
      <IonGrid title="Ions" ions={['Na', 'SiO2']} mgL={{ Na: 200, SiO2: 20 } as Record<IonKey, number>} analysis={null}
        constants={ionConstants} inputUnit="mg/L" locked={false} onChange={vi.fn()} changed={{ Na: 150 }} />,
    )
    expect(screen.getAllByText('balanced')).toHaveLength(1)
    expect(screen.getAllByText(/^was /)[0]).toHaveTextContent('was 150.00')
  })
})

describe('report page', () => {
  const table = (head: string[], rows: ReportModel['passes'][0]['stages']['rows']) => ({ head, rows })
  const model: ReportModel = {
    project: { name: 'RO_1T_H', date: '16-11-2026', designedBy: 'Untitled', company: 'Untitled' },
    units: { flow: 'gpm', pressure: 'psi', tds: 'ppm', ions: 'mg/L' },
    passes: [{
      pass: 1,
      summary: [
        { label: 'Feed Flow to Stage 1', value: { v: 33.34, dp: 1 }, unit: 'gpm' },
        { label: 'Permeate Flow', value: { v: 5.004, dp: 1 }, unit: 'gpm' },
        { label: 'Feed TDS', value: { v: 813.05, dp: 1 }, unit: 'ppm' },
      ],
      array: null,
      stages: table(['Stage', 'Model'], [['1-1', 'LP22-8040']]),
      ions: table(['Ions', 'Raw Water'], [['Na', { v: 129.2, dp: 1 }]]),
      elements: table(['Element', 'Recovery'], [['1-1', { v: 0.15, dp: 2 }]]),
    }],
    errors: [],
    warnings: { passCount: 1, solubility: ['CaCO3 Saturation limits  exceeded'], design: [] },
    scaling: { head: ['', 'Feed'], rows: [['pH', { v: 7.6, dp: 2 }]], caption: 'No chemicals added, recovery 70%, temperature 25 °C' },
  }

  it('prints numeric cells like Vontron (printf rounding)', () => {
    expect(reportCellText({ v: 813.05, dp: 1 })).toBe('813.0')
    expect(reportCellText({ v: 0.15, dp: 2 })).toBe('0.15')
    expect(reportCellText(null)).toBe('')
    expect(reportCellText('1-1')).toBe('1-1')
  })

  it('draws the blocks of the report model in Vontron order', async () => {
    vi.spyOn(api, 'reportData').mockResolvedValue({ ...model, disclaimer: 'Information provided is offered in good faith.' })
    useProjectStore.getState().setConstants({ units: units as never, ions: ionConstants, elements: [], waterTypes: [] })
    render(<Report />)
    await screen.findByText('System Summary -- Pass 1') // the report loads from the (mocked) server
    const headings = screen.getAllByRole('heading', { level: 3 })
    const names = headings.map((h) => h.textContent)
    const order = ['Project Information', 'System Summary -- Pass 1', 'Summary of All Stages -- Pass 1', 'Ionic Summary -- Pass 1',
      'Array Details -- Pass 1', 'Pass 1 RO System Warnings', 'Scaling Calculations', 'Disclaimer']
    const at = order.map((o) => names.findIndex((n) => n?.startsWith(o)))
    expect(at.every((i) => i >= 0)).toBe(true)
    expect([...at].sort((a, b) => a - b)).toEqual(at)
    expect(screen.getByText('813.0')).toBeInTheDocument()
    expect(screen.getByText(/CaCO3 Saturation limits/)).toBeInTheDocument()
    expect(screen.getByText('16-11-2026')).toBeInTheDocument()
    expect(screen.getByTestId('report-disclaimer')).toHaveTextContent('Information provided is offered in good faith.')
    expect(names[names.length - 1]).toBe('Disclaimer') // the last section, as in the PDF
  })

  describe('PDF password', () => {
    const open = async () => {
      vi.spyOn(api, 'reportData').mockResolvedValue({ ...model, disclaimer: 'x' })
      useProjectStore.getState().setConstants({ units: units as never, ions: ionConstants, elements: [], waterTypes: [] })
      render(<Report />)
      await screen.findByText('System Summary -- Pass 1')
      fireEvent.click(screen.getByRole('button', { name: 'Download PDF' }))
      return screen.getByLabelText('Password')
    }
    const type = (box: HTMLElement, text: string) => {
      fireEvent.change(box, { target: { value: text } })
      fireEvent.click(screen.getByRole('button', { name: 'Download' }))
    }

    it('asks for the password first and builds nothing until it is given', async () => {
      const pdf = vi.spyOn(api, 'reportPdf')
      const box = await open()
      expect(box).toHaveAttribute('type', 'password')
      expect(pdf).not.toHaveBeenCalled()
    })

    it('shows "Incorrect Password" and keeps the dialog open when the server refuses the password', async () => {
      const pdf = vi.spyOn(api, 'reportPdf').mockRejectedValue(new WrongPasswordError())
      const box = await open()
      type(box, 'wrong')
      expect(await screen.findByRole('alert')).toHaveTextContent('Incorrect Password')
      expect(pdf).toHaveBeenCalledWith(expect.anything(), 'wrong', undefined)
      expect(screen.getByLabelText('Password')).toHaveValue('') // cleared for another try
    })

    it('downloads the PDF and closes the dialog when the password is accepted', async () => {
      const pdf = vi.spyOn(api, 'reportPdf').mockResolvedValue(new Blob(['%PDF-'], { type: 'application/pdf' }))
      const save = vi.spyOn(format, 'saveBlob').mockImplementation(() => undefined)
      const box = await open()
      type(box, 'LX-Lexcru@2026')
      await waitFor(() => expect(save).toHaveBeenCalledTimes(1))
      expect(pdf).toHaveBeenCalledWith(expect.anything(), 'LX-Lexcru@2026', undefined)
      await waitFor(() => expect(screen.queryByLabelText('Password')).not.toBeInTheDocument())
    })

    it('can be cancelled without a download', async () => {
      const pdf = vi.spyOn(api, 'reportPdf')
      await open()
      fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
      expect(screen.queryByLabelText('Password')).not.toBeInTheDocument()
      expect(pdf).not.toHaveBeenCalled()
    })
  })
})

describe('element products', () => {
  it('offers the seven LX elements of the client sheet and no Vontron model', () => {
    const models = ['XLP12-8040', 'SW8040LE-400', 'LX-8040-BW-HR', 'LX-8040-BW-FR', 'LX-8040-SW-LE', 'LX-8040-SW-HRLE',
      'LX-8040-SW-XHR', 'LX-8040-SW-XHR Plus', 'LX-8040-SW-HR PLUS']
    const values = offeredElementOptions(models.map((model) => ({ model }))).map((o) => o.value)
    expect(values).toEqual(models.slice(2))
    expect(values).toHaveLength(7)
  })

  const BW = { model: 'LX-8040-BW-HR', areaFt2: 400, testFlowGpd: 11703, testRejectionPct: 99.7, minRejectionPct: 99.5, boronRejectionPct: null }
  const SW = { model: 'LX-8040-SW-LE', areaFt2: 400, testFlowGpd: 8982, testRejectionPct: 99.8, minRejectionPct: 99.6, boronRejectionPct: 92 }

  it('lists the specification like the client sheet: area, rejections, boron, flux', () => {
    expect(elementSpecRows(BW).map((r) => [r.label, r.value])).toEqual([
      ['Area (ft²)', '400'], ['Salt Rejection (%)', '99.7'], ['Min. Salt Rejection (%)', '99.5'], ['Boron Rejection (%)', 'NA'], ['Flux (m²/day)', '44.3']])
    expect(elementSpecRows(SW).map((r) => r.value)).toEqual(['400', '99.8', '99.6', '92', '34.0'])
    expect(elementSpecRows(undefined).map((r) => r.value)).toEqual(['—', '—', '—', 'NA', '—'])
  })

  it('opens the specification as a pop-up with the sheet columns, and closes it again', () => {
    const onClose = vi.fn()
    render(<ElementSpecDialog model="LX-8040-SW-LE" spec={SW} onClose={onClose} />)
    const dialog = screen.getByRole('dialog', { name: /LX-8040-SW-LE/ })
    expect(dialog).toHaveAttribute('aria-modal', 'true')
    expect(screen.getAllByRole('columnheader').map((h) => h.textContent)).toEqual(
      ['Area (ft²)', 'Salt Rejection (%)', 'Min. Salt Rejection (%)', 'Boron Rejection (%)', 'Flux (m²/day)'])
    expect(screen.getAllByRole('cell').map((c) => c.textContent)).toEqual(['400', '99.8', '99.6', '92', '34.0'])
    expect(screen.getByRole('button', { name: 'Close specification' })).toHaveFocus() // the cross takes the focus
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(onClose).toHaveBeenCalledTimes(1)
    fireEvent.mouseDown(dialog.parentElement!) // the backdrop
    expect(onClose).toHaveBeenCalledTimes(2)
    fireEvent.mouseDown(dialog) // inside the pop-up: stays open
    expect(onClose).toHaveBeenCalledTimes(2)
  })
})

describe('reference name', () => {
  it('is replaced by LX in the project details of a saved or opened project, and nothing else changes', () => {
    const raw = { project: { name: 'Vontron run', designedBy: 'Vontron check', company: 'VONTRON' }, water: { pH: 7.6 }, design: { recoveryPct: 42 } }
    const p = normalizeProject(raw)
    expect(p.project).toMatchObject({ name: 'LX run', designedBy: 'LX check', company: 'LX' })
    expect(p.water.pH).toBe(7.6)
    expect(p.design.recoveryPct).toBe(42)
  })

  it('is replaced while typing the project details', () => {
    useProjectStore.getState().setProjectInfo({ designedBy: 'Vontron check' })
    expect(useProjectStore.getState().project.project.designedBy).toBe('LX check')
  })
})

describe('sample project', () => {
  it('fills every input so the whole program can be tried', () => {
    const p = sampleProject()
    expect(p.project.name).toMatch(/^Sample project/)
    expect(p.project.date).toBe(new Date().toISOString().slice(0, 10))
    // every ion is given except CO3, which is never typed (calculated from pH and HCO3)
    for (const k of ION_KEYS) expect(p.water.ions[k] > 0, k).toBe(k !== 'CO3')
    expect(p.scaling.option).toBe('ph_adjust')
    expect(p.scaling.recoveryPct).toBe(p.design.recoveryPct)
    expect([p.water.temperatureC, p.scaling.temperatureC, p.design.feedTempC]).toEqual([28, 28, 28])
    expect(p.design.passes[0].stages.map((s) => s.vessels)).toEqual([4, 2])
    expect(p.design.passes[0].stages.every((s) => s.elementModel.startsWith('LX-'))).toBe(true)
    expect(p.design.pumpEfficiencyEnabled).toBe(true)
  })

  it('loads into the project store', () => {
    useProjectStore.getState().loadProject(sampleProject())
    expect(useProjectStore.getState().project.water.ions.Na).toBe(480)
  })
})
