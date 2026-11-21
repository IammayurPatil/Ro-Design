# Scaling module vs Vontron: where our numbers differ, and why

Our scaling engine (`backend/app/calc/scaling.py`, constants in `backend/app/config/scaling.json`) is compared with
Vontron RO Design Software 6.1 using the capture files in `scaling/`. Each file holds the inputs and the values
Vontron displayed. Run the comparison with:

    cd backend
    python tests/vontron_compare_scaling.py        # table of every case and each mismatch
    python -m pytest tests -q                       # mismatching cases with a `knownIssue` note show as xfail

Almost every number matches within tolerance. The differences below are deliberate (we keep the "standard" behaviour)
or are Vontron quirks we cannot reproduce from the data we have. Cases that still differ carry a `knownIssue` note in
their JSON file.

## 1. Differences we deliberately keep

### 1.1 LSI: Vontron shows two different values for the same water

Vontron's LSI depends on **how the table was produced**:

| State | How you get it | LSI |
|---|---|---|
| Standard | Retype the pH in the Water tab, open the Scaling tab, **do not press** Scale Calculation (the table fills itself) | the textbook formula |
| Button press | Press **Scale Calculation** (and for the pH option, the button in the "Adjusted pH values" box) | **0.9 x** the standard LSI |

The 0.9 factor fits every captured value to within 0.01 (feed, adjusted and concentrate). In the button-press state
the Feed column is not recalculated by the Adjusted pH button, so it keeps the standard value.

- **Our default is the standard formula** (`lsi.lsiMode = "standard"`).
- `lsi.lsiMode = "buttonPress"` (factor `lsi.buttonPressScale = 0.9`) reproduces the button-press values. It is not used.
- Effect: cases captured in the button-press state show an LSI mismatch of about 10%. Affected: the pH-adjust cases
  (sc_22 to sc_28, sc_ph_hcl_6p5, sc_ph_target_above) and the softening cases (sc_29 to sc_31, sc_soft_*), because
  those options need the button. sc_01 to sc_05 and sc_17 to sc_19 were recaptured in the standard state and now match.
  S&DSI and all saturation percentages are the same in both states.

### 1.2 Silica limit (resolved: we follow the standard state)

The silica limit also depends on the state. At pH 7.6 Vontron shows a limit of 127.3 (SiO2 14.14%) in the standard state
and 126.1 (14.29%) in the other (unretyped) state. The original golden data (`golden_cases.json`) was read in the
unretyped state. We follow the standard state: `silica_table.json` uses **127.3 at pH 7.0, 7.5 and 7.6**, and
the five golden SiO2 values that depended on it were updated (the originals are listed in the golden file's `_notes`).
Every silica value in every capture now matches, including the 8.62 point read from sc_19.

## 2. Vontron quirks we cannot reproduce exactly

### 2.1 Stale TDS (813.00 instead of 813.05)

In many sc_01-water captures Vontron shows TDS 813.00 while the ions add up to 813.05 (it leaves out Ba 0.05).
Retyping a field refreshes it to 813.05. Our value is the sum of the ions. Affects the TDS rows of sc_01 to sc_07 and
sc_recovery_0.

### 2.2 Display rounding on the concentrate

Vontron multiplies an already-rounded 2-decimal adjusted value by the concentration factor. Our engine keeps more
digits. This leaves concentrate TDS and HCO3 up to about 0.03 away from Vontron in the HCl pH-adjust cases. The same
happens in the seawater cases sc_17 to sc_19: Vontron's feed TDS is 35120.80 and ours is 35120.79 (the ion sum), so the
concentrate TDS is 0.013 to 0.035 away.

## 3. Behaviours we copied from Vontron that look odd

These were inferred from captures. Each has a `PROVISIONAL / TODO-CONFIRM` note in `scaling.json` where the data is thin.

| Behaviour | What Vontron does | Evidence |
|---|---|---|
| Zero Ca or HCO3 | Shows a very negative LSI/S&DSI (about -13) instead of N/A, as if each ion had a tiny floor value. LSI and S&DSI use slightly different floors | sc_10, sc_20, sc_21 (one TDS-only water; the Ca/HCO3 split is unverified) |
| Zero Ba | Shows a tiny BaSO4 (0.04%), equal to an effective Ba of 1e-5 mg/L that concentrates with recovery | sc_08, Ba = 0.001 / 0.01 checks |
| Boron | Counted as a monovalent ion in the ionic strength (used for Ksp) | sc_09 only (one water containing boron) |
| Seawater (ionic strength above 0.13) | Ksp and S&DSI `K` do not follow the brackish formulas. We interpolate through points read from Vontron, and S&DSI `K` is not monotonic above I = 1.3 | sc_08, sc_16 to sc_19 (one seawater water, 20 to 70% recovery; the Ksp interpolation predicted held-out points, the S&DSI points are fitted) |
| pH adjust: acid dose | Treats HCO3 mg/L as mg/L as CaCO3: dose (meq/L) = HCO3 lost / ~50. The same mmol/L of CO2 appears. TDS is not the ion sum: it changes by +5.0 (H2SO4) or -13.512 (HCl) mg/L per meq | H2SO4 at pH 6.0, 6.5, 7.0; HCl at 6.0 and 6.5; NaOH uses the same rule with its own constants |
| pH adjust: NaOH | Behaves like HCl for the ions (Cl goes up when the pH is lowered, down when raised; Na is untouched). TDS = feed TDS minus the NaOH dose (mg/L). Concentrate pH is shown as 10.00 where the formula gives 10.02 (looks capped at 10) | NaOH to 7.0, 8.5, 9.5 (sc_26 to sc_28) |
| pH adjust: target above the feed pH | Allowed. The dose is negative: HCO3 rises, the acid ion falls, TDS rises. No message | HCl to 8.5 only (H2SO4 assumed symmetrical) |
| Softening: what is removed | Ca and Mg drop to the leakage values; **Ba and Sr go to 0**; TDS is unchanged (813.00 stays 813.00 in Adjusted and Concentrate). Mg leakage has no visible effect | sc_soft_default, sc_soft_leak1, sc_29 to sc_31 |
| Softening: CaF2 (button-press state only) | After pressing the softening button Vontron behaves as if Ca were **1000 times larger** (CaF2 rises from 5.57% to 8.22% although Ca falls to 0.1 mg/L). In the standard state it shows plain values (sc_soft_leak1: 0.08 / 2.70). We copy the quirk only with `lsi.lsiMode = buttonPress` | five leakage combinations, within 0.3% (button-press captures) |
| Dosing antiscalants | No input box and no change to the ions. The Adjusted column equals the Feed and the Concentrate and warnings are exactly those of "No chemicals" (same limits, nothing relaxed). We already did the same | sc_antiscalant_85 (warnings CaCO3, BaSO4, SrSO4, CaF2 at 85% recovery; matches) |
| Auto balance, cation excess (Water tab) | The balance is computed from the per-ion meq as displayed (2 decimals), summed exactly and each total rounded **half-to-even** (19.35 -> 19.4, 19.45 -> 19.4), then subtracted. Cl is raised by that balance x 35.5 mg/meq (100 -> 557.95 for balance 12.9). Vontron's Water-tab TDS shows one truncated decimal (1182.9 where the ions sum to 1182.95) | water_07_cation_excess |
| CaCO3 warning | Shown when the concentrate LSI is above about 0: warns at +0.03 and +0.10, not at -0.03 or -0.10 (displayed LSI, standard state). The exact cut-off is somewhere between -0.03 and +0.03; we use 0 | sc_lsi_m10, m03, p03, p10 (all four match) |
| Saturation warning limit | One limit of **85%** fits every warning seen: CaF2 warns at 87.79 and 90.12, not at 81.64; SrSO4 warns at 97.05, not at 65.46; CaSO4 warns at 101.37, not at 70.83; SiO2 warns at 115.84, not at 71.86. Only CaF2 and SrSO4 are tightly bracketed; CaSO4, BaSO4 and SiO2 are assumed to share it (config: `warnings.saturationLimitPct`; the antiscalant limits are the same) | sc_09 at 72, 74, 75, 80%, sc_08, sc_sr_above |
| SrSO4 constants switch at concentrate TDS 4000 | Confirmed: SrSO4 on the concentrate is 13.60% at TDS 3980 and 97.05% at TDS 4020 (and then warns). Ours gives 13.60 / 97.02 | sc_sr_below, sc_sr_above |

The Ksp constants (`ksp.salts`) were also nudged by about 0.1% so the saturation percentages match to the second
decimal. The BaSO4, CaSO4, SrSO4 and CaF2 formulas agree with Vontron within about 0.1% over I = 0.014 to 2.3 and
10 to 40 C.

### 3.1 Softening: the open differences were button-press artifacts

The softening captures above (sc_soft_default, sc_soft_leak1, sc_29 to sc_31) were taken after pressing the button in the
softening box. In that state Vontron shows the 0.9 x LSI, the Ca x1000 CaF2 and an S&DSI about 0.14 higher than ours.
Reading the table in the standard state (without pressing the button) gives plain values, and our default (standard)
engine matches them (checked by hand on sc_soft_leak1). The remaining differences in those JSON files are therefore
button-press artifacts, not engine errors. The old concentrate CaF2/CaSO4 ~8% gap was never explained and is also
confined to the button-press captures.

## 4. Coverage and limits

Every case in `scaling/` and `water/` now has a Vontron capture. What is still thin (one water or one capture, marked
`PROVISIONAL / TODO-CONFIRM` in `scaling.json`):

- Seawater Ksp / S&DSI points (one seawater water, 20 to 70% recovery).
- Zero Ca / HCO3 floors (one TDS-only water) and boron in the ionic strength (one water).
- CaSO4, BaSO4 and SiO2 warning limits (only CaF2 and SrSO4 are tightly bracketed).
- Silica limit at pH 7.0 to 7.6 (127.3) is confirmed by many captures; the silica table between other points is linear
  interpolation (checked at pH 5 to 10 on the golden water and at the concentrate pHs of the captures).
- NaOH and HCl targets above or below the tested pH; H2SO4 above the feed pH is untested.
- Softening was captured only in the button-press state; the standard state was checked by hand on one case.
- The Design System tab (pressures, permeate quality) has one Vontron capture (`design/design_01_default_1element`) and is
  still provisional: the element datasheet values are missing, so only flows and flux are compared (see section 6).

## 5. How to capture a case in a repeatable way

1. Open `projects/scaling_<case>.json` in our app, or type the same water into Vontron's Water Analysis tab.
2. Retype the pH (and refresh TDS) so Vontron is not showing stale values.
3. For "No chemicals": read the Scaling tab **without** pressing the button to get the standard state. If you press
   it, note that in the case, because LSI and the silica limit change.
4. For the other options: pick the option, fill its box, press the button in that box, and screenshot the Scaling tab
   including the Messages box.
5. Paste the values with `python tests/vontron_paste_scaling.py <case>` or edit the JSON, then run the comparison.

Remember to restart the backend (`uvicorn app.main:app --reload --port 8010`) after changing code or config. The
frontend sends requests to port 8010 (`frontend/vite.config.ts`), and an old process on that port keeps serving old numbers.

## 6. Design System captures (Vontron design reports)

Vontron's printed design report ("Design_scale_report.pdf") contains every Design result: system summary (feed pressure,
power, specific energy, flux), the stage table, the ion table (raw / adjusted / concentrate / permeate), the per-element
table, the warnings and the Scaling table. One PDF per case is therefore enough; no screenshots are needed.

1. Set the case in Vontron (same water as `scaling_sc_01_base_75`, retype the pH 7.6 first), press **Calculation** and print
   the report to PDF.
2. Save it as `backend/tests/vontron_cases/design/reports/<case>.pdf`, for example `design_02_perm3.pdf`.
3. Turn it into a case file (the PDF comes from outside the repo, so run Python with `-I`):

       cd backend
       python -I tests/vontron_parse_design_report.py tests/vontron_cases/design/reports/design_02_perm3.pdf

   The report does not print the Pump Efficiency box, "intake on both ends" or the recirculation setting. Add
   `--pump-eff 70`, `--intake 50` or `--recycle 2` when they were used. It also rounds typed values to 1 decimal: add
   `--permeate`, `--recovery`, `--temp` or `--fouling` with the exact numbers you typed when they have more decimals.
4. Compare with the engine: `PYTHONPATH=. python tests/vontron_compare_design.py` (pytest runs the same check).

What the first reports (`design_01`, `design_01b`, `design_02` to `design_08`, all LP22-8040, 1 to 4 elements, 1 or 2 vessels) showed:

- The average system flux is permeate / area (18.0 gfd for 5 gpm on 400 ft2). The 19.7 in `design_01` and the 11.8 in `design_02`
  (expected 10.8) are stale Vontron values, like the stale TDS, so those two stay known issues.
- Vontron's solver is only reproducible to about 0.05 psi (152.90 vs 152.94 on a repeat) and solves 5.00 gpm to 5.01-5.02.
- Fouling factor enters the flux linearly. Stage feed pressure: 131.6 / 152.9 / 184.4 psi at fouling 1.0 / 0.85 / 0.7, and
  94.7 / 152.9 / 240.3 psi at 3 / 5 / 8 gpm. The datasheet model needs the membrane permeability multiplied by 1.089
  (`design.json` calibration.aScale) to match (all within 0.8 psi); the cause is not known.
- Stage pressure drop 1.2 / 2.6 / 5.0 psi at 3 / 5 / 8 gpm gives an exponent of 1.42 (the spec's 1.75 is too high).
- The summary Feed Pressure is exactly 3.0 psi above the stage feed pressure in all reports (it may change with more elements or stages).
- Power = feed flow x stage feed pressure / (36 x 0.8): Vontron uses 80% pump efficiency although the box is unchecked.
- The permeate ion table needs a per-ion passage (`ionPassageRatio`; refitted to all reports: SO4 0.183, Ca 0.66, Mg 0.73, Cl 0.82, Na 1.21, HCO3 1.42, K 2.05, NO3 5.9, SiO2 0.39).
- Permeate TDS at 8 gpm (flux above the element's rated 26.25 gfd) was 8% higher than our model gave; the flux dependent polarisation below fixed it.
- Vontron warns when an element's permeate flow exceeds its rated flow (7.292 gpm = 10500 gpd) for the "RO Permeate SDI < 1" water type.
- "Ion Exchange Softening: Yes" in the first two PDFs and "No" later: it shows whether that option is selected on the Scaling tab.
- Several elements per vessel (`design_04_elem2`, `design_05_elem4`) and two vessels (`design_06_vessels2`) already match with the same constants:
  stage feed pressure within 0.5 psi, element permeate flows within 0.02 gpm. In the stage table "#Elem" means elements per vessel; with
  several vessels the element table lists one vessel (feed flow per vessel) while the stage table shows the whole stage. The summary
  pressure is still exactly stage + 3.0 psi. A joint refit of all eight cases changed nothing material (permeability 1.089, dpK 0.0084-0.0111,
  exponent 1.42-1.53), so the constants were left alone. The pressure drop per element inside a vessel is not smooth in Vontron's reports
  (first element 2.1 to 3.1 psi); only the vessel total is matched.
- Recovery (`design_09_recovery10`, `design_10_recovery25`, both run on 2 vessels x 1 element, feed 33.327 gpm): stage feed pressure within
  0.5 psi, element flows and power match. Permeate TDS was 3% high at 10% and 7% high at 25% element recovery; `design_19_recovery25_1x1`
  (25% on one element at 18 gfd: 4.51 vs 4.21 ppm at 15%) showed the same, so the concentration polarisation acts on the salt passage with the
  exponent 0.43 (`design.json` saltCpExponent) and all three now match within 3%. In Vontron, typing the
  Recovery keeps the feed flow and recalculates the permeate flow (and shows a warning to return to the Scaling tab); our Design page
  keeps the permeate flow and changes the feed flow instead.
- Temperature, pump efficiency and back pressure (`design_13_pump70`, `design_14_back20`; both were run at 35 C): stage feed pressure within
  0.8 psi at 35 C (the water-flux temperature factor with K = 2640 works), pump power matches with the typed efficiency (70%), back pressure
  adds exactly 1 psi per psi. The permeate TDS rises with temperature much faster than the water flux: 8.25 ppm at 35 C against 4.21 at 25 C
  for the same flux (see the 35 C and 10 C paragraph below for the final fit).
- Two stages (`design_15_stage2`, a 2-pass report; the engine input is pass 1 only): the report shows back pressure 20 psi on stage 1 and 0.0
  on stage 2 although "Same Back Pressure for all stages" was ticked, and our element model reproduces both stages' flows with exactly those
  values. Stage 2 feed pressure is 5.0 psi below the stage 1 concentrate pressure (`interStagePressureDropPsi`, one report only). Pressures,
  flows and power match; the permeate TDS at 35 C and 8 to 10 gfd was 22 to 27% high before the flux term below was added.
- High flux at 25% recovery (`design_20_t35_perm8_rec25`, `design_21_t25_perm8_rec25`: 8 gpm = 28.8 gfd, feed 32 gpm; both were run at 25%,
  not 15%): the feed pressure was 2.1 psi (25 C) and 1.2 psi (35 C) lower than ours and the permeate TDS 7% / 9% off, so the error grows with
  both recovery and flux (-0.2 psi at 15% / 28.8 gfd, -0.7 at 25% / 18 gfd). The concentration polarisation factor is therefore
  beta = exp(0.735 x r^0.68 x (flux / 18 gfd)^0.76) (`design.json` cpf); the permeability multiplier became 1.064 and bScale 1.016. Now every
  captured single-pass case is within 1 psi and the permeate TDS within 4.5%. Only the flux 18 gfd reference was kept from the old form.
- 35 C and 10 C (`design_16_t35_perm3`, `design_17_t35_perm38`, `design_18_temp10`, `design_02b_perm3_repeat`): permeate TDS times flux is
  constant at 25 C (76 ppm x gfd at 3, 5 gpm) but not at 35 C: 119 at 10.8 gfd, 148 at 18 gfd, and 892 at 136.8 gfd. Above 25 C the salt
  passage B is therefore multiplied by (flux / 18 gfd) ^ (0.37 x (T - 25) / 10) (`design.json` tcf.saltFluxExponentPer10C, fitted to the
  35 C reports at 7.9 to 28.8 gfd), with coefficients kSalt 6250 (25 C and above) and kSaltLow 8130 (below 25 C, fitted to the one
  10 C report). The constants were refitted together after each new report. The temperature scaling of the exponent is a guess (only
  35 C is known) and there is no data at 15, 20 or 45 C. HCO3 in the permeate is too high at 10 C and too low at 35 C / 28.8 gfd
  (design_20: 3.29 vs 3.5 ppm, a known issue). The 38 gpm report (`design_17`, a typed 38 instead of 8 gpm: 136.8 gfd, 253 gpm feed,
  three design warnings) is outside the design limits and not fitted: Vontron 6.52 ppm, ours 3.2, pressure 5.4 psi high. The repeat `design_02b` (25 C, 3 gpm) shows flux 10.8, so the 11.8 in `design_02` was stale; `design_16` shows
  the same stale 11.8 (10.8 expected).
- Pass 2 is not modelled: Vontron has its own recovery (85%), permeate, feed temperature and fouling factor per pass, and three recirculation
  loops (pass 1 concentrate to pass 1 feed, pass 2 concentrate to pass 1 feed, pass 2 concentrate to pass 2 feed with a Max button). The pass 1
  summary Feed Pressure is stage + 3.0 psi; the pass 2 summary shows its stage feed pressure only. The 2-pass report prints Power and Specific
  Energy for pass 1 only.
- The parser has a quirk to remember when editing it: the stage table "#Elem" is elements per vessel and the first column of the element table
  is stage-element ("2-1" = stage 2, element 1), while stage rows are pass-stage.
- Still open: a feed flow of 33.34 gpm for 5.00 gpm at 15%.
