# RO Design Web App (Vontron-compatible)

A web app that reproduces the calculations of **Vontron RO Design Software Ver 6.1**:
water analysis, scaling indices and an RO system design.

- **Backend:** Python 3.11+ / FastAPI / Pydantic v2 (no scipy / numpy: the root finder is a local copy of Brent's method). **All calculations run here.**
- **Frontend:** React 18 + TypeScript + Vite, React Router, Zustand (persisted to localStorage),
  Tailwind CSS (small shadcn-style components in `src/components/ui`), Recharts.
- **No database.** The current project lives in the browser (localStorage). Projects are saved and
  opened as `.json` files. `results` in the file is only a cache and is always recalculated on load.
- Internal units: **mg/L, °C, m³/h, bar**. Other units are converted for display only.
- TDS is **always recomputed from the ions** (Vontron's stale-TDS bug is not replicated).

## Guides
- **Developer guide** (`docs/DEVELOPER_GUIDE.md`): set up, run, test, and build the protected release.
- **Client guide** (`docs/CLIENT_GUIDE.md`): how the client starts and uses the program; it is shipped inside the release.

## Share it with a client (protected local build)
```bash
python release/build_release.py        # -> dist/RO-Design-<version>-windows.zip
```
The zip holds a compiled program (no Python source, constants compiled in, no tests or Vontron reports) that serves the page
and the API on 127.0.0.1 only. The client needs no Python or Node. See the developer guide for what this does and does not protect.

## Run it

### Docker
```bash
docker compose up --build
# open http://localhost:8080
```

### Locally
```bash
# backend (terminal 1)
cd backend
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8010

# frontend (terminal 2)
cd frontend
npm install
npm run dev            # http://localhost:5174 (proxies /api to http://127.0.0.1:8010)
```
If port 8010 is taken, start the backend on another port and set
`VITE_BACKEND_URL=http://127.0.0.1:<port>` before `npm run dev`.

## Tests
```bash
cd backend  && python -m pytest        # golden tests + engine + API + reports + local mode (147 pass, 30 expected failures)
cd frontend && npm test                # Vitest + React Testing Library (13 tests)
cd frontend && npm run typecheck
```
The golden values (prompt section 10) are in `backend/tests/golden_cases.json` together with the
tolerances. Default tolerance: ±0.01 on the displayed value. Wider tolerances are listed in the file,
each with a reason (see "Known differences" below).

## Pages
1. **Water Analysis**: ion entry in mg/L, ppm CaCO₃ or meq/L, TDS-only mode, charge balance, Auto Balance.
2. **Scaling**: Feed / Adjusted Feed / Concentrate table, 4 chemical options, Vontron warning texts.
3. **Design System**: passes, stages, vessels, elements, options, configuration diagram, Calculation.
4. **Dashboard**: KPI cards, scaling traffic lights, 4 charts, all warnings, "Out of date" + Recalculate all.
5. **Report**: on-screen preview, PDF (A4), Excel and project JSON. The report follows the block order of Vontron's design report
   (`Design_scale_report.pdf`): Project Information, System Summary, Array, Summary of All Stages, Ionic Summary, Array Details,
   Warnings, Scaling Calculations, one page per pass. The water analysis, charts and disclaimer follow as an appendix.
   The PDF, the Excel "Report" sheet and the page draw one model (`report_model()` in `backend/app/reports/common.py`).
   Printed like Vontron: numbers use the printf rounding of the stored value (feed TDS 813.05 prints as 813.0).
   As in Vontron, the second pass block is shorter (no Power / Specific Energy / Chem.Dose / Softening, no Array block) and the
   solubility warnings and the Scaling Calculations table appear only for a one-pass system.
   The Vontron logo is not reproduced. File name: `{ProjectName}_{YYYYMMDD}.pdf|xlsx|json`.

## API
| Method | Path | |
|---|---|---|
| POST | `/api/water/analyze` | water → table, TDS, balance, messages |
| POST | `/api/water/auto-balance` | water → balanced water + analysis |
| POST | `/api/scaling/calculate` | `{water, scaling}` → 3-column table + messages |
| POST | `/api/design/calculate` | project → system / stage / element results + messages |
| POST | `/api/calculate-all` | project → all results |
| POST | `/api/report/pdf`, `/api/report/xlsx` | project → file |
| POST | `/api/report/data` | project → the report model the page draws (Vontron's block order) |
| GET | `/api/elements`, `/api/water-types` | reference data |
| GET | `/api/config/ions`, `/api/config/units` | constants the UI needs for unit display / entry |

## Configuration (every constant lives here)
`backend/app/config/`: `ions.json`, `scaling.json`, `silica_table.json`, `elements.json`,
`water_types.json`, `design.json`, `units.json`. Keys starting with `_` are notes. Code that uses
a provisional value is tagged `# TODO-CONFIRM`.

## PROVISIONAL items (config-driven, need confirmation)
| # | Item | Where |
|---|---|---|
| 1 | Imbalance warning threshold (5% of max(cations, anions)) | `ions.json` → `balance.imbalanceWarningFraction` |
| 2 | Auto Balance when cations > anions (adds Cl) | `ions.json` → `balance.cationExcessIon` |
| 3 | S&DSI coefficients above I = 0.13 (seawater) | `scaling.json` → `sdsi` |
| 4 | LSI "behaviour A" and the LSI temperature effect | `scaling.json` → `lsi.lsiMode` |
| 5 | CaCO₃ (LSI) warning threshold (LSI > 0) | `scaling.json` → `warnings.lsiThreshold` |
| 6 | General Ksp(I, T) form (confirmed for TC-Water A only) | `scaling.json` → `ksp.salts` |
| 7 | Replicate the SrSO₄ jump at TDS 4000 (client decision) | `scaling.json` → `ksp.replicateVontronSrSO4Jump` |
| 8 | Antiscalant warning limits | `scaling.json` → `warnings.antiscalantLimits` |
| 9 | pH adjustment (acid) logic | `scaling.json` → `phAdjust` |
| 10 | Ion exchange softening logic | `scaling.json` → `softening` |
| 11 | Dashboard LSI amber band (0.2 below threshold) | `scaling.json` → `trafficLight.lsiAmberBand` |
| 12 | The design engine: TCF, osmotic pressure, CPF, pressure drop (exponent 1.42 fitted), `calibration.aScale` 1.064 and `bScale` 1.016 and a flux dependent polarisation factor `cpf` (fitted to Vontron reports), salt-passage temperature coefficients `tcf.kSalt` 6250 / `kSaltLow` 8130, a flux term above 25 C (`saltFluxExponentPer10C` 0.37) and a salt-side polarisation exponent `saltCpExponent` 0.43, inter-stage loss 5 psi, summary pressure +3 psi, default pump efficiency 80% | `design.json` |
| 13 | Per-ion passage ratios (fitted to the 1-decimal Vontron permeate tables of all single-pass reports; trace ions still 1.0) | `design.json` → `ionPassageRatio` |
| 14 | Element datasheets: the 37 Vontron models have flow, rejection, area; only LP22-8040 has test conditions and a fitted `dpK` | `elements.json` |
| 15 | Design limits per water type (only the element permeate limit for "RO Permeate SDI < 1" is confirmed) | `water_types.json` |
| 16 | Booster pressure (currently 0), "Intake on both ends" (not modelled) | `calc/design.py` |
| 17 | Two passes: both passes use the same recovery | `calc/design.py` |

Behaviours **inferred from the golden data** (config flags, default on):
- `ions.json` → `rounding.roundMgLTo2Decimals`: mg/L is rounded to 2 decimals before converting
  (Na 786.47 → ppm 1714.50, not 1714.51).
- `scaling.json` → `concentrateTds.useRoundedFeedTds`: TDS_conc = round(TDS_feed, 2) × CF
  (979.92 × 4 = 3919.68, not 3919.69). Matches all 7 golden rows exactly.

## Design engine status
The confirmed formulas (feed / concentrate flow, flux in gfd and LMH) always run. The pressure /
permeate-quality simulation runs for **LP22-8040** with constants fitted to the Vontron design reports
(`backend/tests/vontron_cases/design/`; 1 to 4 elements per vessel, 1 and 2 vessels, 3 / 5 / 8 gpm, fouling
1.0 / 0.85 / 0.7): stage feed pressure within 1 psi, element flows within 0.03 gpm, permeate TDS within 4.5%,
pump power within 1%. Every other element
model still shows the flows and flux plus a clear error that lists the missing fields (test pressure,
NaCl, recovery and `dpK` = bar per (m³/h)^1.42 of average element flow in `elements.json`). Captured so far: 1 to 4
elements per vessel, 1 and 2 vessels, two stages, recovery 10 to 25%, 10, 25 and 35 C, back pressure, pump efficiency 70%.
**Not modelled:** pass 2 as Vontron does it (own recovery, flow, temperature and fouling per pass, three recirculation
loops); the model has one recovery and temperature for all passes. Permeate TDS is within 4.5% at 10, 25 and 35 C
(3 to 29 gfd, recovery 10 to 25%); far above the rated flux (136 gfd at 35 C) it is not
fitted; 15, 20 and 45 C have no capture. Other
waters and recycle have no capture yet. See
`backend/tests/vontron_cases/README.md`, section 6, for how to add a captured case.

## Known differences from Vontron (open items)
All are within the documented test tolerances and come from the inputs in the prompt, not from tuning:
- **Saturation % (CaSO₄/BaSO₄/SrSO₄/CaF₂):** up to ~0.1% high (e.g. BaSO₄ feed 242.61 vs 242.48).
  The K constants are given to 3 significant figures. Tolerance: 0.15% relative.
- **Concentrate SiO₂ %:** up to 0.6% off (65%: 40.13 vs 40.37). Linear interpolation of the
  25-point table is exact at the table points (golden 10.7) but not between them, where concentrate pH
  values fall. Vontron likely uses a finer table or a curve.
- **S&DSI at 10 °C and 35 °C:** 0.010–0.013 low (exact at 25 °C), so the temperature term is not quite linear.
- **Feed SiO₂ at 10 °C / 35 °C:** up to 0.02 off with the factor (T + 35.8) / 60.8.
#   R o - D e s i g n  
 #   R o - D e s i g n  
 #   R o - D e s i g n  
 