"""Water Analysis: unit conversions, TDS, charge balance, auto balance (prompt section 4)."""
import copy
from decimal import ROUND_HALF_EVEN, Decimal

from app.calc.units import round_half_up
from app.config import load

CFG = load("ions")
IONS = CFG["ions"]
ORDER = CFG["order"]
CATIONS = [k for k in ORDER if IONS[k]["group"] == "cation"]
ANIONS = [k for k in ORDER if IONS[k]["group"] == "anion"]


def _round_mgl(v: float) -> float:
    if CFG["rounding"]["roundMgLTo2Decimals"]:
        return round_half_up(v, CFG["rounding"]["mgLDecimals"])
    return v


def _lock(ions: dict) -> dict:
    """Vontron never lets CO3 be entered; it is always 0 (config lockedIons)."""
    for k in CFG.get("lockedIons", []):
        ions[k] = 0.0
    return ions


def effective_ions(water: dict) -> dict:
    """mg/L of every ion as used by the calculation.

    In TDS-only mode ("Specify Individual Solutes" unticked) every ion is 0 except Na and Cl,
    which are split from the TDS input.
    """
    if not water.get("specifyIndividualSolutes", True):
        tds = float(water.get("tdsInput") or 0)
        ions = {k: 0.0 for k in ORDER}
        for ion, frac in CFG["tdsOnlyMode"]["split"].items():
            ions[ion] = _round_mgl(tds * frac)
        return _lock(ions)
    src = water.get("ions") or {}
    return _lock({k: float(src.get(k) or 0) for k in ORDER})


def meq(ion: str, mgl: float):
    eq = IONS[ion]["eqWt"]
    return None if eq is None else mgl / eq


def ppm_caco3(ion: str, mgl: float):
    f = IONS[ion]["caco3Factor"]
    return None if f is None else mgl * f


def compute_tds(ions: dict) -> float:
    """TDS = sum of all ions (incl. SiO2) with boron counted as boric acid."""
    factor = CFG["tds"]["boronAsBoricAcidFactor"]
    return sum(v for k, v in ions.items() if k != "B" and k in IONS) + ions.get("B", 0) * factor


def charge_totals(ions: dict):
    cations = sum(meq(k, ions.get(k, 0)) for k in CATIONS)
    anions = sum(meq(k, ions.get(k, 0)) for k in ANIONS)
    if CFG["balance"].get("balanceFromRoundedTotals"):
        # Vontron adds the per-ion meq as displayed (2 decimals), rounds each total to 1 decimal,
        # then subtracts. Confirmed: 8.55 -> 8.6 vs 8.56 -> 8.6 (balance 0.0); 10.0 - 7.6 = 2.4.
        # Summed as exact decimals, then rounded half-to-even like Vontron (VB): 19.35 -> 19.4 but 19.45 -> 19.4.
        # In floats 13.04 + 3.99 + 2.06 + 0.26 = 19.349999... would wrongly round to 19.3.
        def total(group):
            t = sum(Decimal(repr(round_half_up(meq(k, ions.get(k, 0)), 2))) for k in group)
            return float(t.quantize(Decimal("0.1"), rounding=ROUND_HALF_EVEN))
        cations, anions = total(CATIONS), total(ANIONS)
        return cations, anions, round_half_up(cations - anions, 1)
    return cations, anions, cations - anions


def _validate(water: dict) -> list:
    msgs = []
    v = CFG["validation"]
    t = water.get("temperatureC")
    if t is None or not (v["temperatureC"]["min"] <= t <= v["temperatureC"]["max"]):
        msgs.append({"level": "error",
                     "text": f"Temperature must be between {v['temperatureC']['min']} and "
                             f"{v['temperatureC']['max']} °C."})
    ph = water.get("pH")
    if ph is None or not (v["pH"]["min"] <= ph <= v["pH"]["max"]):
        msgs.append({"level": "error",
                     "text": f"pH must be between {v['pH']['min']} and {v['pH']['max']}."})
    if not water.get("specifyIndividualSolutes", True) and not water.get("tdsInput"):
        msgs.append({"level": "info", "text": "Enter the TDS of the water."})
    if any((water.get("ions") or {}).get(k, 0) < 0 for k in ORDER):
        msgs.append({"level": "error", "text": "Ion concentrations cannot be negative."})
    return msgs


def analyze(water: dict) -> dict:
    ions = effective_ions(water)
    rows = {
        k: {"mgL": ions[k], "ppmCaCO3": ppm_caco3(k, ions[k]), "meq": meq(k, ions[k]),
            "group": IONS[k]["group"]}
        for k in ORDER
    }
    cations, anions, balance = charge_totals(ions)
    biggest = max(cations, anions)
    fraction = abs(balance) / biggest if biggest > 0 else 0.0
    # Confirmed: absolute threshold on the displayed (1-decimal) balance, not a percentage.
    imbalance = abs(balance) > CFG["balance"]["imbalanceWarningMeq"] + 1e-9
    messages = []
    if imbalance:
        messages.append({"level": "warning", "text": CFG["balance"]["warningText"]})
    messages += _validate(water)
    return {
        "rows": rows,
        "order": ORDER,
        "ionsMgL": ions,
        "tds": compute_tds(ions),
        "cations": cations,
        "anions": anions,
        "balance": balance,
        "imbalanceFraction": fraction,
        "imbalance": imbalance,
        "messages": messages,
    }


def auto_balance_detail(water: dict):
    """Return (balanced water copy, adjustment). The adjustment says which ion was changed and by how much
    (None when the water is already balanced)."""
    out = copy.deepcopy(water)
    ions = effective_ions(water)
    cations, anions, balance = charge_totals(ions)
    b = abs(balance)
    if CFG["balance"]["autoBalanceRoundTo1Decimal"]:
        b = round_half_up(b, 1)
    if b == 0:
        return out, None
    if balance < 0:
        ion = CFG["balance"]["anionExcessIon"]
    else:
        ion = CFG["balance"]["cationExcessIon"]
    per_meq = CFG["balance"]["correctionMgPerMeq"].get(ion, IONS[ion]["eqWt"])
    before = ions[ion]
    ions[ion] = _round_mgl(before + b * per_meq)
    # Balancing switches the water to individual solutes so the correction is kept.
    out["specifyIndividualSolutes"] = True
    out["ions"] = ions
    adjustment = {
        "ion": ion,
        "group": IONS[ion]["group"],
        "fromMgL": before,
        "toMgL": ions[ion],
        "addedMgL": ions[ion] - before,
        "addedMeq": b,
        "cationsBefore": cations,
        "anionsBefore": anions,
        "balanceBefore": balance,
    }
    return out, adjustment


def auto_balance(water: dict) -> dict:
    """Return a copy of the water with Na (anion excess) or Cl (cation excess) adjusted."""
    return auto_balance_detail(water)[0]
