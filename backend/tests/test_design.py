"""Golden test 10.1 (design part) and behaviour checks for the PROVISIONAL engine.

The engine tests use a SYNTHETIC test element defined here (not in config): the real
LP22-8040 datasheet values are still TODO.
"""
import copy
import math

import pytest

from conftest import assert_close, make_water

from app.calc import design
from app.calc.units import bar_to_psi
from app.calc.units import UNITS

GPM = UNITS["gpmToM3h"]

SYNTHETIC_ELEMENT = {
    "model": "TEST-8040",
    "areaFt2": 400,
    "testFlowGpd": 10500,
    "testRejectionPct": 99.5,
    "testPressurePsi": 225,
    "testNaClMgL": 2000,
    "testRecoveryPct": 15,
    "testTempC": 25,
    "maxPressurePsi": 600,
    "maxFeedGpm": 75,
    "minConcGpm": 12,
    "dpK": 0.002,
}


def make_project(permeate_gpm=5, recovery=15, vessels=1, epv=1, model="LP22-8040", water=None, **design_kw):
    d = {
        "unitSet": "gpm_psi",
        "recoveryPct": recovery,
        "permeateFlow": permeate_gpm * GPM,
        "feedTempC": 25,
        "foulingFactor": 0.85,
        "passes": [{"stages": [{"vessels": vessels, "elementsPerVessel": epv, "elementModel": model,
                                "backPressure": 0}],
                    "sameElementInPass": True, "sameBackPressure": True}],
        "pumpEfficiencyEnabled": False,
        "pumpEfficiencyPct": 80,
        "intakeBothEnds": False,
        "frontEndPct": 50,
        "recycle": {"enabled": False, "flow": 0},
    }
    d.update(design_kw)
    return {
        "version": "1.0",
        "project": {"name": "t", "date": "2026-01-01", "designedBy": "Untitled", "company": "Untitled"},
        "water": water or make_water(specifyIndividualSolutes=False, tdsInput=2000),
        "scaling": {"recoveryPct": recovery, "temperatureC": 25, "option": "none",
                    "phAdjust": {"chemical": "H2SO4", "targetPH": 7.5},
                    "softening": {"caLeakage": 0.1, "mgLeakage": 0.1}},
        "design": d,
        "results": {},
    }


@pytest.fixture
def synthetic(monkeypatch):
    monkeypatch.setattr(design, "ELEMENTS", {**design.ELEMENTS, "TEST-8040": SYNTHETIC_ELEMENT})


# ---- 10.1 design (confirmed formulas) ------------------------------------------------------
def test_nacl_design_flows_and_flux(golden):
    g = golden["design"]["naclSample"]
    r = design.calculate(make_project(g["permeateGpm"], g["recoveryPct"], g["vessels"],
                                      g["elementsPerVessel"], g["elementModel"]))
    s = r["system"]
    assert_close(s["feedFlow"] / GPM, g["expect"]["feedGpm"], label="feed gpm")
    assert_close(s["fluxGfd"], g["expect"]["fluxGfd"], dp=1, label="flux gfd")
    assert math.isclose(s["fluxLmh"], s["fluxGfd"] * 1.698)
    assert math.isclose(s["concentrateFlow"], s["feedFlow"] - s["permeateFlow"])
    assert s["totalElements"] == 1


def test_missing_datasheet_gives_clear_error():
    # XLP12-8040 only has what Vontron's product list shows (flow, rejection, area): no test conditions, no dpK
    r = design.calculate(make_project(model="XLP12-8040"))
    assert r["engineOk"] is False
    errors = [m["text"] for m in r["messages"] if m["level"] == "error"]
    assert errors and "XLP12-8040" in errors[0] and "testPressurePsi" in errors[0] and "dpK" in errors[0]
    assert "testFlowGpd" not in errors[0]
    assert r["system"]["feedPressure"] is None


def test_lp22_datasheet_values_complete():
    """LP22-8040: test conditions from the Vontron datasheets, dpK fitted to Vontron design reports (PROVISIONAL)."""
    el = design.ELEMENTS["LP22-8040"]
    assert (el["testPressurePsi"], el["testNaClMgL"], el["testRecoveryPct"], el["testTempC"]) == (225, 2000, 15, 25)
    assert (el["testFlowGpd"], el["testRejectionPct"], el["areaFt2"]) == (10500, 99.7, 400)
    assert [k for k in design.REQUIRED_DATASHEET if el.get(k) is None] == []
    assert el["dpK"] == 0.0111


def test_default_lp22_design_matches_vontron_report():
    """Vontron design report, 5 gpm / 15% / 1 element LP22-8040, sc_01 water (design_01b); see vontron_cases/design."""
    water = make_water({"Na": 129.2, "Ca": 75.0, "Mg": 28.0, "K": 6.0, "Ba": 0.05, "Sr": 1.0, "Cl": 180.0, "HCO3": 260.0,
                        "F": 0.8, "NO3": 5.0, "SO4": 110.0, "SiO2": 18.0}, pH=7.6)
    r = design.calculate(make_project(water=water))
    assert r["engineOk"], r["messages"]
    s = r["system"]
    stage = r["passes"][0]["stages"][0]
    assert abs(bar_to_psi(stage["feedPressure"]) - 152.9) < 1.0           # stage feed pressure
    assert abs(bar_to_psi(s["feedPressure"]) - 155.9) < 1.0               # summary = stage + 3 psi
    assert math.isclose(bar_to_psi(s["feedPressure"] - s["stageFeedPressure"]), 3.0, rel_tol=1e-6)
    assert abs(s["pumpKw"] - 2.77) < 0.03                                        # 80% pump efficiency although unchecked
    assert abs(s["permeateTDS"] - 4.21) < 0.13


def test_element_permeate_flow_limit_for_ro_permeate():
    """Vontron warns above the element's rated flow (10500 gpd = 7.292 gpm) for the 'RO Permeate SDI < 1' water type."""
    water = make_water({"Na": 129.2, "Cl": 180.0}, pH=7.6)
    ok = design.calculate(make_project(permeate_gpm=5, water=water))
    high = design.calculate(make_project(permeate_gpm=8, water=water))
    assert not any("element permeate flow" in m["text"] for m in ok["messages"])
    assert any("element permeate flow" in m["text"] and "7.292" in m["text"] for m in high["messages"])


# ---- engine with a synthetic element -------------------------------------------------------
def test_engine_hits_target_permeate(synthetic):
    p = make_project(permeate_gpm=20, recovery=50, vessels=2, epv=6, model="TEST-8040")
    r = design.calculate(p)
    assert r["engineOk"], r["messages"]
    s = r["system"]
    target = 20 * GPM
    assert abs(s["simulatedPermeateFlow"] - target) / target <= 0.001
    assert s["feedPressure"] > 0
    assert 0 < s["permeateTDS"] < s["feedTDS"] < s["concentrateTDS"]
    elements = r["passes"][0]["stages"][0]["elements"]
    assert len(elements) == 6
    # pressure falls along the vessel; flux falls too
    assert all(a["feedPressure"] > b["feedPressure"] for a, b in zip(elements, elements[1:]))
    assert elements[0]["fluxGfd"] > elements[-1]["fluxGfd"]
    # mass balance per element
    for el in elements:
        assert math.isclose(el["feedFlow"], el["permeateFlow"] + el["concentrateFlow"], rel_tol=1e-9)


def test_engine_two_stages_and_pump(synthetic):
    p = make_project(permeate_gpm=30, recovery=70, model="TEST-8040", pumpEfficiencyEnabled=True,
                     pumpEfficiencyPct=80)
    p["design"]["passes"][0]["stages"] = [
        {"vessels": 2, "elementsPerVessel": 6, "elementModel": "TEST-8040", "backPressure": 0},
        {"vessels": 1, "elementsPerVessel": 6, "elementModel": "TEST-8040", "backPressure": 0},
    ]
    r = design.calculate(p)
    assert r["engineOk"], r["messages"]
    s = r["system"]
    assert s["totalElements"] == 18
    expected_kw = s["feedFlow"] * s["stageFeedPressure"] / (36 * 0.8)  # power uses the stage pressure, not the summary one
    assert math.isclose(s["pumpKw"], expected_kw, rel_tol=1e-9)
    assert math.isclose(bar_to_psi(s["feedPressure"] - s["stageFeedPressure"]), 3.0, rel_tol=1e-6)
    assert math.isclose(s["specificEnergy"], s["pumpKw"] / s["permeateFlow"], rel_tol=1e-9)
    st1, st2 = r["passes"][0]["stages"]
    assert math.isclose(st2["feedFlow"], st1["concentrateFlow"], rel_tol=1e-9)


def test_engine_temperature_effect(synthetic):
    p25 = make_project(permeate_gpm=20, recovery=50, vessels=2, epv=6, model="TEST-8040")
    p10 = copy.deepcopy(p25)
    p10["design"]["feedTempC"] = 10
    assert design.calculate(p10)["system"]["feedPressure"] > design.calculate(p25)["system"]["feedPressure"]


def test_engine_recycle_converges(synthetic):
    p = make_project(permeate_gpm=20, recovery=50, vessels=2, epv=6, model="TEST-8040",
                     recycle={"enabled": True, "flow": 5 * GPM})
    r = design.calculate(p)
    assert r["engineOk"], r["messages"]
    assert r["system"]["recycleFlow"] > 0
    assert math.isclose(r["system"]["feedFlow"], 40 * GPM, rel_tol=1e-9)


def test_engine_limit_warnings(synthetic):
    # 1 vessel with 1 element pushing 60 gpm of permeate: way over the 75 gpm feed limit
    p = make_project(permeate_gpm=12, recovery=15, vessels=1, epv=1, model="TEST-8040")
    r = design.calculate(p)
    texts = " ".join(m["text"] for m in r["messages"])
    assert "75" in texts


def test_tcf():
    assert math.isclose(design.tcf(25), 1.0)
    assert design.tcf(10) < 1 < design.tcf(35)
    assert math.isclose(design.tcf(10), math.exp(3020 * (1 / 298.15 - 1 / 283.15)))


# ---- Vontron reports at 35 C, with back pressure and with two stages (design_13, design_14, design_15) ----
SC01_WATER = {"Na": 129.2, "Ca": 75.0, "Mg": 28.0, "K": 6.0, "Ba": 0.05, "Sr": 1.0, "Cl": 180.0, "HCO3": 260.0,
              "F": 0.8, "NO3": 5.0, "SO4": 110.0, "SiO2": 18.0}


def _sc01(**kw):
    return make_project(water=make_water(SC01_WATER, pH=7.6), pumpEfficiencyEnabled=True, pumpEfficiencyPct=70, **kw)


def test_35c_report_pressure_power_and_permeate_tds():
    """design_13: 1 element, 5 gpm, 15%, 35 C, pump efficiency 70%: stage feed 118.2 psi, 2.45 kW, permeate TDS 8.25."""
    r = design.calculate(_sc01(feedTempC=35))
    assert r["engineOk"], r["messages"]
    s = r["system"]
    assert abs(bar_to_psi(s["stageFeedPressure"]) - 118.2) < 1.0
    assert abs(s["pumpKw"] - 2.45) < 0.03
    assert abs(s["permeateTDS"] - 8.25) < 0.4


def test_pump_power_matches_vontron_ro_1t_h_report_at_70_percent():
    """RO_1T_H (12-12-2026): 538969.6 gpd at stage feed 8709.86 psi gives 2026.13 kW, i.e. 70% efficiency (box checked).
    Unchecked, the same flow and pressure would give 1772.6 kW (80%)."""
    q_m3h = 538969.6 * 3.785411784e-3 / 24
    p_bar = 8709.86 / 14.5037738
    assert abs(q_m3h * p_bar / (36 * 0.70) - 2026.13) < 0.5
    on = design.calculate(_sc01(feedTempC=35))["system"]
    assert on["pumpEfficiencyPct"] == 70
    off = design.calculate(make_project(water=make_water(SC01_WATER, pH=7.6), feedTempC=35))["system"]
    assert off["pumpEfficiencyPct"] == 80
    assert math.isclose(on["pumpKw"] * 0.70, off["pumpKw"] * 0.80, rel_tol=1e-9)


def test_back_pressure_adds_one_to_one():
    """design_14 vs design_13: a permeate back pressure of 20 psi raises the feed pressure by exactly 20 psi."""
    base = design.calculate(_sc01(feedTempC=35))["system"]["stageFeedPressure"]
    p = _sc01(feedTempC=35)
    p["design"]["passes"][0]["stages"][0]["backPressure"] = 20 / 14.504
    high = design.calculate(p)["system"]["stageFeedPressure"]
    assert math.isclose(bar_to_psi(high - base), 20.0, abs_tol=0.01)


def test_two_stages_with_inter_stage_loss_and_stage_back_pressures():
    """design_15 (pass 1): 2 stages x 1 element, back pressure 20 / 0 psi: stage feeds 76.8 / 69.2 psi, 1.59 kW."""
    p = _sc01(feedTempC=35)
    d = p["design"]["passes"][0]
    d["stages"] = [{"vessels": 1, "elementsPerVessel": 1, "elementModel": "LP22-8040", "backPressure": 20 / 14.504},
                   {"vessels": 1, "elementsPerVessel": 1, "elementModel": "LP22-8040", "backPressure": 0}]
    d["sameBackPressure"] = False
    r = design.calculate(p)
    assert r["engineOk"], r["messages"]
    st1, st2 = r["passes"][0]["stages"]
    assert abs(bar_to_psi(st1["feedPressure"]) - 76.8) < 1.0
    assert abs(bar_to_psi(st2["feedPressure"]) - 69.2) < 1.0
    assert math.isclose(bar_to_psi(st1["concentratePressure"] - st2["feedPressure"]), 5.0, abs_tol=1e-6)  # inter-stage loss
    assert abs(r["system"]["pumpKw"] - 1.59) < 0.03
    assert abs(st1["permeateTDS"] - 12.7) < 0.64 and abs(st2["permeateTDS"] - 11.9) < 0.6  # 35 C, flux 7.9 / 9.9 gfd


def test_salt_passage_depends_on_flux_above_25c_only():
    """Permeate TDS x flux is constant at 25 C but grows with flux at 35 C (design_02b, design_01, design_16, design_13)."""
    def perm_tds(temp, gpm):
        r = design.calculate(_sc01(feedTempC=temp, permeate_gpm=gpm))
        assert r["engineOk"], r["messages"]
        return r["system"]["permeateTDS"]

    assert abs(perm_tds(25, 3) - 6.98) < 0.35 and abs(perm_tds(25, 5) - 4.21) < 0.21   # 25 C: 6.98 / 4.21 ppm
    assert abs(perm_tds(35, 3) - 11.0) < 0.55 and abs(perm_tds(35, 5) - 8.25) < 0.42   # 35 C: 11.0 / 8.25 ppm
    assert perm_tds(35, 3) * 3 < perm_tds(35, 5) * 5                                  # TDS x flux rises with flux at 35 C
    assert abs(perm_tds(25, 3) * 3 - perm_tds(25, 5) * 5) < 0.06 * perm_tds(25, 5) * 5  # and is constant at 25 C


def test_salt_flux_factor_is_neutral_at_or_below_25c_and_at_the_reference_flux():
    ref = design.CFG["tcf"]["saltFluxRefGfd"]
    assert design.salt_flux_factor(25, 5) == design.salt_flux_factor(10, 50) == 1.0
    assert math.isclose(design.salt_flux_factor(35, ref), 1.0)
    assert design.salt_flux_factor(35, 2 * ref) > 1 > design.salt_flux_factor(35, ref / 2)


def test_cold_water_report_10c():
    """design_18: 1 element, 5 gpm, 10 C: permeate TDS 1.01 (4.21 at 25 C), stage feed pressure 254.0 psi."""
    r = design.calculate(_sc01(feedTempC=10))
    assert r["engineOk"], r["messages"]
    assert abs(r["system"]["permeateTDS"] - 1.01) < 0.06
    assert abs(bar_to_psi(r["system"]["stageFeedPressure"]) - 254.0) < 1.0


def test_recovery_25_percent_on_one_element_report():
    """design_19: 1 element, 25% recovery, feed 20 gpm, permeate 5 gpm, 25 C: stage feed 154.1 psi, 1.68 kW, permeate TDS 4.51 (4.21 at 15%)."""
    p = make_project(permeate_gpm=5, recovery=25, water=make_water(SC01_WATER, pH=7.6))
    r = design.calculate(p)
    assert r["engineOk"], r["messages"]
    s = r["system"]
    assert abs(s["feedFlow"] * 4.403 - 20.0) < 0.05  # m3/h -> gpm
    assert abs(bar_to_psi(s["stageFeedPressure"]) - 154.1) < 1.0
    assert abs(s["pumpKw"] - 1.68) < 0.03
    assert abs(s["permeateTDS"] - 4.51) < 0.27
    base = design.calculate(make_project(permeate_gpm=5, recovery=15, water=make_water(SC01_WATER, pH=7.6)))["system"]["permeateTDS"]
    assert 1.03 < s["permeateTDS"] / base < 1.12  # Vontron: +7% from 15% to 25% recovery at the same flux


def test_high_flux_reports_at_25_and_35c():
    """design_21 / design_20: 1 element, 25% recovery, 8 gpm (28.8 gfd): stage feed 242.0 / 184.1 psi, permeate TDS 3.10 / 7.43 ppm.
    Needs the flux dependent polarisation (design.json cpf.fluxExponent): without it the pressures were 2.1 / 1.2 psi low."""
    for temp, psi, tds in ((25, 242.0, 3.10), (35, 184.1, 7.43)):
        p = make_project(permeate_gpm=8, recovery=25, water=make_water(SC01_WATER, pH=7.6), feedTempC=temp)
        r = design.calculate(p)
        assert r["engineOk"], r["messages"]
        assert abs(bar_to_psi(r["system"]["stageFeedPressure"]) - psi) < 1.0, temp
        assert abs(r["system"]["permeateTDS"] - tds) < 0.06 * tds, temp
        assert any("Maximum recommended element permeate flow" in m["text"] for m in r["messages"])  # 8 gpm > 7.292 gpm


def test_polarisation_factor_defaults_to_the_usual_form_when_neutral(monkeypatch):
    monkeypatch.setitem(design.CFG["cpf"], "recoveryExponent", 1.0)
    monkeypatch.setitem(design.CFG["cpf"], "fluxExponent", 0.0)
    monkeypatch.setitem(design.CFG["cpf"], "coefficient", 0.7)
    assert math.isclose(design.cpf(0.25, 5.0), math.exp(0.7 * 0.25))
    assert math.isclose(design.cpf(0.25, 50.0), math.exp(0.7 * 0.25))


def test_lx_sw_le_boron_rejection_follows_the_element_datasheet():
    """LX-8040-SW-LE lists 92% boron rejection: permeate boron must be far above the salt-like passage (PROVISIONAL engine)."""
    w = make_water(ions={"Na": 10800, "Ca": 410, "Mg": 1290, "K": 400, "Cl": 19400, "SO4": 2710, "HCO3": 140, "B": 4.5},
                   waterType="Seawater (Conventional) SDI<5", pH=8.0)
    p = make_project(permeate_gpm=120 / GPM, recovery=40, model="LX-8040-SW-LE", water=w)
    p["design"]["passes"][0]["stages"][0].update(vessels=20, elementsPerVessel=7)
    s = design.calculate(p)["system"]
    assert s["feedPressure"] == pytest.approx(58.0, abs=1.0)  # seawater calibration (design.json seawaterProfile, PROVISIONAL)
    assert 0.3 < s["permeateIons"]["B"] < 1.5          # roughly 75-92% rejection of 4.5 mg/L


@pytest.mark.parametrize("pct", [0, -50, 0.5, 101])
def test_pump_efficiency_out_of_range_is_an_error_not_a_crash(pct):
    r = design.calculate(make_project(pumpEfficiencyEnabled=True, pumpEfficiencyPct=pct))
    assert not r["engineOk"]
    assert "Pump efficiency must be between 1% and 100%." in [m["text"] for m in r["messages"]]
