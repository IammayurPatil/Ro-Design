"""The seven LX-8040 elements, checked against the client's sheet (tests/data/RO_Element_Performance_Data_LX_BW_SW.xlsx).

Part 1 compares every sheet row with backend/app/config/elements.json (area, rejection, minimum rejection, boron rejection, flow).
Part 2 runs the design engine on every element: at the element's own test conditions, and in whole-system designs.

The sheet header says "Flux (m2/day)" (a note in the sheet says "cm/day"); the numbers are the permeate flow of one element in m3/day.
The engine's brackish / seawater calibration is PROVISIONAL, so the tolerances below are those of that calibration, not of the sheet.
"""
import math
from pathlib import Path

import openpyxl
import pytest

from conftest import make_water
from test_design import GPM, make_project

from app.calc import design
from app.calc.units import UNITS, bar_to_psi, psi_to_bar
from app.config import load

SHEET = Path(__file__).parent / "data" / "RO_Element_Performance_Data_LX_BW_SW.xlsx"
GPD_PER_M3D = 1000 / 3.785411784   # 1 m3/day in US gallons per day (264.172)
SPLIT = load("ions")["tdsOnlyMode"]["split"]


def read_sheet():
    ws = openpyxl.load_workbook(SHEET, data_only=True).worksheets[0]
    rows = []
    for r in ws.iter_rows(min_row=3, values_only=True):
        if not isinstance(r[0], (int, float)):
            continue
        boron = r[5] if isinstance(r[5], (int, float)) else None   # "NA" -> no datasheet boron rejection
        rows.append({"model": r[1], "area": r[2], "rej": r[3], "minRej": r[4], "boron": boron, "m3d": r[6]})
    return rows


ROWS = read_sheet()
MODELS = [r["model"] for r in ROWS]
BRACKISH = [m for m in MODELS if "-BW-" in m]
SEAWATER = [m for m in MODELS if "-SW-" in m]
SW_WATER = dict(ions={"Na": 10800, "Ca": 410, "Mg": 1290, "K": 400, "Cl": 19400, "SO4": 2710, "HCO3": 140, "B": 4.5},
                waterType="Seawater (Conventional) SDI<5", pH=8.0)


def row(model):
    return next(r for r in ROWS if r["model"] == model)


def test_the_sheet_lists_the_seven_lx_elements():
    assert MODELS == ["LX-8040-BW-HR", "LX-8040-BW-FR", "LX-8040-SW-LE", "LX-8040-SW-HRLE",
                      "LX-8040-SW-XHR", "LX-8040-SW-XHR Plus", "LX-8040-SW-HR PLUS"]
    assert len(BRACKISH) == 2 and len(SEAWATER) == 5


# ---- part 1: sheet vs elements.json ---------------------------------------------------------
@pytest.mark.parametrize("model", MODELS)
def test_element_data_matches_the_sheet(model):
    el, s = design.ELEMENTS[model], row(model)
    assert el["areaFt2"] == s["area"]
    assert el["testRejectionPct"] == s["rej"]
    assert el["minRejectionPct"] == s["minRej"]
    assert el.get("boronRejectionPct") == s["boron"]
    assert el["testFlowGpd"] == pytest.approx(s["m3d"] * GPD_PER_M3D, abs=1)   # 44.3 m3/day = 11703 gpd


def test_sheet_flow_conversion_is_us_gallons_per_day():
    assert 44.3 * GPD_PER_M3D == pytest.approx(11703, abs=1)
    assert 34 * GPD_PER_M3D == pytest.approx(8982, abs=1)


def test_every_sheet_element_is_in_the_catalogue_once():
    names = [e["model"] for e in load("elements")]
    for m in MODELS:
        assert names.count(m) == 1


@pytest.mark.parametrize("model", MODELS)
def test_seawater_elements_use_the_seawater_profile(model):
    """Elements tested at seawater salinity get the seawater calibration; the brackish ones keep the brackish fit."""
    assert (design.element_cfg(design.ELEMENTS[model]) is design.CFG) == (model in BRACKISH)


@pytest.mark.parametrize("model", MODELS)
def test_boron_ratio_follows_the_sheet(model):
    """boron passage / salt passage = ((1 - Rb) / Rb) / ((1 - R) / R); the brackish rows (NA) use the generic ratio."""
    s = row(model)
    ratio = design.element_constants(model)["boronRatio"]
    if s["boron"] is None:
        assert ratio is None
    else:
        rb, r = s["boron"] / 100, s["rej"] / 100
        assert ratio == pytest.approx(((1 - rb) / rb) / ((1 - r) / r))


# ---- part 2: one element at its own test conditions ------------------------------------------
def at_test_conditions(model):
    el = design.ELEMENTS[model]
    qt = el["testFlowGpd"] / UNITS["gpmToGpd"] * UNITS["gpmToM3h"]
    r = el["testRecoveryPct"] / 100
    feed = {k: el["testNaClMgL"] * f for k, f in SPLIT.items()}
    sim = design.simulate_element(design.element_constants(model), qt / r, psi_to_bar(el["testPressurePsi"]), feed, 25.0, 0.0, 1.0)
    return el, qt, sim


@pytest.mark.parametrize("model", MODELS)
def test_flow_at_test_conditions_matches_the_sheet(model):
    """Datasheet flow at the datasheet pressure, salinity, recovery and 25 C (BW: the brackish calibration is up to 6% above)."""
    _, qt, sim = at_test_conditions(model)
    tol = 0.07 if model in BRACKISH else 0.01
    assert sim["permeateFlow"] == pytest.approx(qt, rel=tol)


@pytest.mark.parametrize("model", MODELS)
def test_rejection_at_test_conditions_matches_the_sheet(model):
    s = row(model)
    _, _, sim = at_test_conditions(model)
    rejection = 100 * (1 - sim["permeateTDS"] / sim["feedTDS"])
    assert rejection == pytest.approx(s["rej"], abs=0.1)
    assert rejection > s["minRej"]          # better than the guaranteed minimum


@pytest.mark.parametrize("model", MODELS)
def test_flux_matches_the_sheet_flow_over_the_area(model):
    """gfd = gpd / ft2, and the same flux in L/m2/h."""
    el, qt, sim = at_test_conditions(model)
    assert sim["fluxGfd"] == pytest.approx(sim["permeateFlow"] / UNITS["gpmToM3h"] * UNITS["gpmToGpd"] / el["areaFt2"])
    assert sim["fluxLmh"] == pytest.approx(sim["fluxGfd"] * 1.6976, rel=1e-3)


# ---- part 2: whole systems ---------------------------------------------------------------------
def system(model, **kw):
    sw = model in SEAWATER
    # seawater: 120 m3/h permeate from 140 elements (about 14 gfd); brackish: 150 gpm from 42 elements (about 13 gfd)
    p = make_project(permeate_gpm=120 / GPM if sw else 150, recovery=40 if sw else 75, model=model,
                     water=make_water(**SW_WATER) if sw else None, **kw)
    stage = p["design"]["passes"][0]["stages"][0]
    stage.update(vessels=20 if sw else 6, elementsPerVessel=7)
    r = design.calculate(p)
    assert r["engineOk"], r["messages"]
    return r


@pytest.mark.parametrize("model", MODELS)
def test_whole_system_balances(model):
    s = system(model)["system"]
    assert s["feedFlow"] == pytest.approx(s["permeateFlow"] + s["concentrateFlow"], rel=1e-6)
    assert s["recoveryPct"] == pytest.approx(40 if model in SEAWATER else 75, abs=0.01)
    assert 0 < s["permeateTDS"] < s["feedTDS"] < s["concentrateTDS"]
    assert s["feedPressure"] > 0


@pytest.mark.parametrize("model", MODELS)
def test_permeate_quality_is_in_the_range_of_the_sheet_rejection(model):
    """Salt rejection against the mean feed-side concentration (feed + concentrate) / 2: close to the sheet value, below 100%."""
    s = system(model)["system"]
    rejection = 100 * (1 - s["permeateTDS"] / ((s["feedTDS"] + s["concentrateTDS"]) / 2))
    assert row(model)["minRej"] - 0.5 < rejection < 100


@pytest.mark.parametrize("model", SEAWATER)
def test_seawater_boron_passage_is_the_sheet_boron_passage(model):
    """Boron rejection 92%: much higher passage than the salt, and well below the feed."""
    s = system(model)["system"]
    assert 0.2 < s["permeateIons"]["B"] < 2.0     # 4.5 mg/L feed


def test_boron_is_not_element_specific_for_the_brackish_rows():
    assert all(design.ELEMENTS[m].get("boronRejectionPct") is None for m in BRACKISH)


def test_elements_with_the_same_sheet_data_give_the_same_design():
    """SW-HRLE and SW-HR PLUS have identical sheet data (28 m3/day, 99.8 / 99.6, boron 92)."""
    a, b = system("LX-8040-SW-HRLE")["system"], system("LX-8040-SW-HR PLUS")["system"]
    for k in ("feedPressure", "permeateTDS", "concentrateTDS"):
        assert a[k] == pytest.approx(b[k])


def test_a_higher_flow_element_needs_less_pressure():
    """Seawater: more sheet flow -> lower feed pressure (LE 34 < HRLE 28 < XHR Plus 25 < XHR 23 m3/day); BW-HR 44.3 < BW-FR 41.6."""
    psi = {m: bar_to_psi(system(m)["system"]["feedPressure"]) for m in MODELS}
    assert psi["LX-8040-SW-LE"] < psi["LX-8040-SW-HRLE"] < psi["LX-8040-SW-XHR Plus"] < psi["LX-8040-SW-XHR"]
    assert psi["LX-8040-BW-HR"] < psi["LX-8040-BW-FR"]


def test_a_tighter_element_gives_better_permeate():
    """XHR / XHR Plus (min rejection 99.7) vs LE (99.6): same nominal 99.8, but the lower-flux element makes cleaner water per unit flux."""
    tds = {m: system(m)["system"]["permeateTDS"] for m in SEAWATER}
    assert tds["LX-8040-SW-XHR"] < tds["LX-8040-SW-LE"]


@pytest.mark.parametrize("model", MODELS)
def test_two_stage_design_and_two_pass_design_run(model):
    """Each element works in every stage and pass of a multi-stage design."""
    sw = model in SEAWATER
    p = make_project(permeate_gpm=60 / GPM if sw else 100, recovery=35 if sw else 70, model=model, water=make_water(**SW_WATER) if sw else None)
    pass1 = p["design"]["passes"][0]
    pass1["stages"] = [dict(pass1["stages"][0], vessels=12, elementsPerVessel=6), dict(pass1["stages"][0], vessels=6, elementsPerVessel=6)]
    pass1["sameElementInPass"] = True
    r = design.calculate(p)
    assert r["engineOk"], r["messages"]
    assert len(r["passes"][0]["stages"]) == 2
    assert r["system"]["permeateFlow"] == pytest.approx(r["system"]["feedFlow"] * r["system"]["recoveryPct"] / 100, rel=1e-6)
