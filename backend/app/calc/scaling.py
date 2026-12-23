"""Scaling: CF, CO2, LSI, S&DSI, Ksp saturation, silica, chemical options (prompt section 5)."""
import math

from app.calc.units import round_half_up
from app.calc.water import IONS, ORDER, compute_tds, effective_ions
from app.config import load

CFG = load("scaling")
SILICA = load("silica_table")
CHARGED = [k for k in ORDER if IONS[k]["charge"] != 0]
SALTS = ["CaSO4", "BaSO4", "SrSO4", "CaF2"]
WARN_ORDER = ["CaCO3", "CaSO4", "BaSO4", "SrSO4", "CaF2", "SiO2"]
OPTIONS = ("none", "ph_adjust", "softening", "antiscalant")


# ---- basic helpers -------------------------------------------------------------------------
def concentration_factor(recovery_pct: float) -> float:
    return 1.0 / (1.0 - recovery_pct / 100.0)


def molarity(ion: str, mgl: float) -> float:
    return mgl / (IONS[ion]["molWt"] * 1000.0)


def ionic_strength(ions: dict) -> float:
    """I = 1/2 sum(c z^2) over charged ions, plus B counted as a monovalent ion (SiO2 and CO2 excluded).

    Counting B (borate, z = 1) reproduces sc_09's BaSO4/SrSO4/CaF2 saturation within ~0.1%."""
    i = sum(molarity(k, ions.get(k, 0)) * IONS[k]["charge"] ** 2 for k in CHARGED)
    i += molarity("B", ions.get("B", 0)) * CFG["ksp"].get("boronChargeInI", 0) ** 2
    return 0.5 * i


def co2_mgl(hco3: float, ph: float) -> float:
    return hco3 * 10 ** (CFG["co2"]["pK"] - ph)


def permeate_ph(hco3_mgl: float, co2_mgl_value: float, temp_c: float = 25.0):
    """pH of a permeate from the carbonate equilibrium, as the ROSA report of another company calculates it.

    CO2 passes the membrane, so its concentration is the feed's; the HCO3 is the permeate's. With K1 = 10^-pK1(T):
        pH = pK1 + log10([HCO3]/[CO2])                       (mol/L)
    The CO2 itself also supplies some H+ and HCO3-, which matters once the permeate has almost no HCO3 left (the
    permeate of a second pass). Charge balance, [H+] + [HCO3 reported] = K1 [CO2] / [H+], gives
        [H+] = (sqrt(h^2 + 4 K1 [CO2]) - h) / 2,  h = [HCO3 reported]
    which is the formula above whenever h is much larger than sqrt(K1 [CO2]). None when the CO2 is zero."""
    if not co2_mgl_value or co2_mgl_value <= 0:
        return None
    c = CFG["permeatePh"]
    k, t = c["pK1"], float(temp_c) + 273.15
    k1 = 10 ** -(k["a"] + k["b"] * t + k["c"] / t + k["d"] * math.log10(t) + k["e"] / t ** 2)
    h = max(hco3_mgl or 0.0, 0.0) / c["hco3MolWt"] / 1000.0
    co2 = co2_mgl_value / c["co2MolWt"] / 1000.0
    return -math.log10((math.sqrt(h * h + 4 * k1 * co2) - h) / 2)


def _sdsi_k(I: float, c: dict) -> float:
    """K(I): the quadratic fit up to confirmedMaxIonicStrength, then straight lines through the seawater anchors."""
    quad = lambda x: c["c0"] + c["c1"] * x + c["c2"] * x * x
    top = c["confirmedMaxIonicStrength"]
    if I <= top:
        return quad(I)
    pts = [(top, quad(top))] + [tuple(p) for p in c["highIAnchors"]]
    if I >= pts[-1][0]:
        return pts[-1][1]
    for (x0, y0), (x1, y1) in zip(pts, pts[1:]):
        if x0 <= I <= x1:
            return y0 + (y1 - y0) * (I - x0) / (x1 - x0)


def sdsi(ph: float, ca: float, hco3: float, I: float, T: float, floor_scale: float = 1.0):
    c = CFG["sdsi"]
    # Vontron shows a (hugely negative) value, not N/A, when Ca or HCO3 is 0: it behaves as if each were a tiny floor.
    ca = ca if ca > 0 else c["zeroFloorMgL"] * floor_scale  # the floor concentrates with the water
    hco3 = hco3 if hco3 > 0 else c["zeroFloorMgL"] * floor_scale
    # TODO-CONFIRM: coefficients confirmed for I = 0.02-0.13 only (seawater provisional)
    K = _sdsi_k(I, c) + c["cT"] * (T - 25)
    p_ca = -math.log10(ca / c["caDivisor"])
    p_alk = -math.log10(hco3 / c["alkDivisor"])
    return ph - p_ca - p_alk - K


def lsi(ph: float, ca: float, hco3: float, tds: float, T: float, floor_scale: float = 1.0):
    if tds <= 0:
        return None
    c = CFG["lsi"]
    ca = ca if ca > 0 else c["zeroFloorMgL"] * floor_scale  # see sdsi(): Vontron floors a zero Ca / HCO3 instead of N/A
    hco3 = hco3 if hco3 > 0 else c["zeroFloorMgL"] * floor_scale
    if c["lsiMode"] not in ("standard", "buttonPress"):
        raise ValueError(f"Unsupported lsiMode {c['lsiMode']!r}")
    A = (math.log10(tds) - c["aOffset"]) / c["aDivisor"]
    B = c["bSlope"] * math.log10(T + 273.15) + c["bIntercept"]
    C = math.log10(ca * c["caToCaCO3"]) - c["cOffset"]
    D = math.log10(hco3)  # Vontron uses HCO3 mg/L directly, not as CaCO3
    phs = c["base"] + A + B - C - D
    value = ph - phs
    # "buttonPress" = Vontron after pressing its Scale Calculation button: 0.9 x the standard LSI
    # (fits all 17 captured feed/concentrate values within 0.01).
    return value * c["buttonPressScale"] if c["lsiMode"] == "buttonPress" else value


def _ksp_form(s: dict, I: float, T: float) -> float:
    ref = CFG["ksp"]["refTempK"]
    return s["K"] * I ** s["n"] * math.exp(s["E"] * (1 / ref - 1 / (T + 273.15)))


def ksp(salt_key: str, I: float, T: float) -> float:
    # TODO-CONFIRM: general Ksp(I, T) form is provisional
    k = CFG["ksp"]
    s = k["salts"][salt_key]
    top = k["confirmedMaxIonicStrength"]
    anchors = k["highIAnchors"].get(salt_key.split("_")[0])
    if I <= top or not anchors:
        return _ksp_form(s, I, T)
    # Above the confirmed range: log-log interpolation from the formula at `top` through the Vontron 25 C
    # seawater anchors, extrapolated along the last segment. Temperature keeps the formula's exp term.
    pts = [(top, _ksp_form(s, top, 25.0))] + [tuple(a) for a in anchors]
    i = next((j for j in range(len(pts) - 1) if I <= pts[j + 1][0]), len(pts) - 2)
    (x0, y0), (x1, y1) = pts[i], pts[i + 1]
    ksp25 = math.exp(math.log(y0) + (math.log(I) - math.log(x0)) * (math.log(y1) - math.log(y0)) / (math.log(x1) - math.log(x0)))
    return ksp25 * math.exp(s["E"] * (1 / k["refTempK"] - 1 / (T + 273.15)))


def _sr_key(tds: float) -> str:
    k = CFG["ksp"]
    # TODO-CONFIRM: replicateSrSO4Jump awaits a client decision
    if k["replicateSrSO4Jump"] and tds > k["srso4TdsThreshold"]:
        return "SrSO4_highTDS"
    return "SrSO4"


def saturation_pct(salt: str, ions: dict, I: float, T: float, tds: float) -> float:
    key = _sr_key(tds) if salt == "SrSO4" else salt
    s = CFG["ksp"]["salts"][key]
    product = molarity(s["cation"], ions.get(s["cation"], 0)) * \
        molarity(s["anion"], ions.get(s["anion"], 0)) ** s["anionPower"]
    if product <= 0:
        return 0.0
    if I <= 0:
        return None
    return product / ksp(key, I, T) * 100.0


def silica_table_value(ph: float) -> float:
    pts = SILICA["points"]
    if ph <= pts[0][0]:
        return pts[0][1]
    if ph >= pts[-1][0]:
        return pts[-1][1]
    for (x0, y0), (x1, y1) in zip(pts, pts[1:]):
        if x0 <= ph <= x1:
            return y0 + (y1 - y0) * (ph - x0) / (x1 - x0)
    return pts[-1][1]


def silica_limit(ph: float, T: float) -> float:
    return silica_table_value(ph) * (T + SILICA["tempOffset"]) / SILICA["tempDivisor"]


def silica_pct(sio2: float, ph: float, T: float) -> float:
    return sio2 / silica_limit(ph, T) * 100.0


# ---- one column of the result table ---------------------------------------------------------
def column(ions: dict, ph: float, T: float, co2: float = None, tds: float = None, cf: float = 1.0,
           caf2_ca_scale: float = 1.0) -> dict:
    tds = compute_tds(ions) if tds is None else tds
    I = ionic_strength(ions)
    ca, hco3 = ions.get("Ca", 0), ions.get("HCO3", 0)
    col = {
        "pH": ph,
        "TDS": tds,
        "HCO3": hco3,
        "CO3": ions.get("CO3", 0),
        "CO2": co2_mgl(hco3, ph) if co2 is None else co2,
        "LSI": lsi(ph, ca, hco3, tds, T, cf),
        "SDSI": sdsi(ph, ca, hco3, I, T, cf),
        "ionicStrength": I,
        "SiO2": silica_pct(ions.get("SiO2", 0), ph, T),
        "ions": dict(ions),
    }
    for s in SALTS:
        # After softening Vontron's CaF2 behaves as if Ca were 1000x larger (see CFG["softening"]["caf2CaScale"]).
        src = {**ions, "Ca": ions.get("Ca", 0) * caf2_ca_scale} if s == "CaF2" else ions
        col[s] = saturation_pct(s, src, I, T, tds)
    return col


def _softening_caf2_scale() -> float:
    """Vontron's Ca x1000 CaF2 quirk after softening appears only in its button-press state (like the 0.9x LSI),
    so it is applied only in lsiMode "buttonPress". The standard state shows the plain values."""
    return CFG["softening"]["caf2CaScale"] if CFG["lsi"]["lsiMode"] == "buttonPress" else 1.0


# ---- chemical options -------------------------------------------------------------------------
def _ph_adjust(ions: dict, ph: float, opts: dict, messages: list):
    """Acid dosing, fitted to Vontron (H2SO4 to pH 6.0 / 6.5 / 7.0 on the sc_01 water).

    Vontron treats the HCO3 lost (mg/L) as if it were mg/L as CaCO3: dose (meq/L) = HCO3 lost / 50. The same number
    of mmol/L of CO2 appears, and the target pH fixes how much HCO3 is lost:
        CO2_old + dose * CO2 mol wt = (HCO3_old - lost) * 10^(pK - target)
    Returns (ions, pH, dose, tds_delta). TDS is not the sum of the ions: it rises by the acid's tdsMgPerMeq per meq of dose
    (H2SO4 +5.0, HCl -13.512, from two HCl captures).
    """
    pk = CFG["co2"]["pK"]
    target = float(opts.get("targetPH", ph))
    chem = opts.get("chemical", "H2SO4")
    p = CFG["phAdjust"]
    acid = p["acids"].get(chem)
    if acid is None:
        messages.append({"level": "error", "text": f"Unknown chemical {chem!r}. Use H2SO4, HCl or NaOH."})
        return dict(ions), ph, None, 0.0
    hco3 = ions.get("HCO3", 0)
    co2 = co2_mgl(hco3, ph)
    q = 10 ** (pk - target)
    eq = acid["hco3MgPerMeq"]
    k = p["co2MolWt"] / eq                                  # CO2 mg/L gained per mg/L HCO3 lost
    # A target above the feed pH is allowed (Vontron raises HCO3 and removes acid ions): the dose is then negative.
    lost = min((hco3 * q - co2) / (k + q), hco3)
    meq = lost / eq
    out = dict(ions)
    out["HCO3"] = hco3 - lost
    out[acid["addsIon"]] = max(out.get(acid["addsIon"], 0) + meq * acid["ionMgPerMeq"], 0.0)
    # The reported dose of a base (NaOH) is positive when it raises the pH. The ions follow the same sign as for HCl.
    sign = -1.0 if acid.get("type") == "base" else 1.0
    dose = {"chemical": chem, "meqPerL": sign * meq, "mgL": sign * meq * acid["doseMgPerMeq"]}
    return out, target, dose, meq * acid["tdsMgPerMeq"]


def _soften(ions: dict, opts: dict):
    """Ion exchange softening. TODO-CONFIRM (no Vontron data)."""
    s = CFG["softening"]
    ca_leak = float(opts.get("caLeakage", 0))
    mg_leak = float(opts.get("mgLeakage", 0))
    out = dict(ions)
    ca, mg = ions.get("Ca", 0), ions.get("Mg", 0)
    ca_new, mg_new = min(ca, ca_leak), min(mg, mg_leak)
    out["Ca"], out["Mg"] = ca_new, mg_new
    ba, sr = ions.get("Ba", 0), ions.get("Sr", 0)
    out["Ba"], out["Sr"] = 0.0, 0.0   # Vontron shows BaSO4 / SrSO4 = 0.00 after softening: Ba and Sr are removed too
    out["Na"] = ions.get("Na", 0) + ((ca - ca_new) / s["caEqWt"] + (mg - mg_new) / s["mgEqWt"]
                                     + ba / s["baEqWt"] + sr / s["srEqWt"]) * s["naEqWt"]
    return out


def warning_text(x: str) -> str:
    label = "CaCO3/LSI" if x == "CaCO3" else x
    return CFG["warnings"]["textTemplate"].replace("{X}", label)


def _limits(option: str):
    w = CFG["warnings"]
    if option == "antiscalant":
        # TODO-CONFIRM: antiscalant limits are provisional
        a = w["antiscalantLimits"]
        return a["lsiThreshold"], a["saturationLimitPct"]
    return w["lsiThreshold"], w["saturationLimitPct"]


def index_status(conc: dict, option: str) -> dict:
    """Traffic light per index for the dashboard: green / amber / red."""
    lsi_thr, sat = _limits(option)
    amber = CFG["trafficLight"]["amberFraction"]
    out = {}
    for name in SALTS + ["SiO2"]:
        v = conc.get(name)
        lim = sat[name]
        if v is None:
            out[name] = {"value": None, "limit": lim, "status": "n/a"}
            continue
        status = "red" if v > lim else "amber" if v >= amber * lim else "green"
        out[name] = {"value": v, "limit": lim, "status": status}
    v = conc.get("LSI")
    if v is None:
        out["CaCO3"] = {"value": None, "limit": lsi_thr, "status": "n/a", "index": "LSI"}
    else:
        # LSI is a difference, not a ratio: amber within a band below the threshold. TODO-CONFIRM
        band = CFG["trafficLight"]["lsiAmberBand"]
        status = "red" if v > lsi_thr else "amber" if v > lsi_thr - band else "green"
        out["CaCO3"] = {"value": v, "limit": lsi_thr, "status": status, "index": "LSI"}
    return out


# ---- main entry --------------------------------------------------------------------------
def calculate(water: dict, scaling: dict) -> dict:
    messages = []
    recovery = float(scaling.get("recoveryPct", 0))
    T = float(scaling.get("temperatureC", water.get("temperatureC", 25)))
    option = scaling.get("option", "none")
    if option not in OPTIONS:
        messages.append({"level": "error", "text": f"Unknown option {option!r}."})
        option = "none"
    if not (0 <= recovery < 100):
        messages.append({"level": "error", "text": "Recovery must be at least 0% and below 100%."})
        recovery = min(max(recovery, 0), 99)
    if not (1 <= T <= 45):
        messages.append({"level": "error", "text": "Temperature must be between 1 and 45 °C."})

    feed_ions = effective_ions(water)
    if feed_ions.get("Ba", 0) <= 0:
        # Vontron shows a tiny BaSO4 value even at Ba = 0 (it scales with recovery like a real Ba), so use a floor
        feed_ions["Ba"] = CFG["ksp"]["zeroBaMgL"]
    feed_ph = float(water.get("pH", 7))
    feed = column(feed_ions, feed_ph, T)

    acid_dose = None
    if option == "ph_adjust":
        # fitted to Vontron captures (see README)
        adj_ions, adj_ph, acid_dose, tds_delta = _ph_adjust(feed_ions, feed_ph, scaling.get("phAdjust") or {}, messages)
        adjusted = column(adj_ions, adj_ph, T, tds=feed["TDS"] + tds_delta)
    elif option == "softening":
        # fitted to Vontron captures (see README)
        caf2_scale = _softening_caf2_scale()
        adjusted = column(_soften(feed_ions, scaling.get("softening") or {}), feed_ph, T, tds=feed["TDS"],  # TDS unchanged
                          caf2_ca_scale=caf2_scale)
    else:
        adjusted = column(feed_ions, feed_ph, T)

    cf = concentration_factor(recovery)
    conc_ions = {k: v * cf for k, v in adjusted["ions"].items()}
    ct = CFG["concentrateTds"]
    feed_tds = round_half_up(adjusted["TDS"], ct["decimals"]) if ct["useRoundedFeedTds"] else adjusted["TDS"]
    # CO2 passes through the membrane: concentrate CO2 = adjusted CO2
    concentrate = column(conc_ions, adjusted["pH"] + math.log10(cf), T, co2=adjusted["CO2"], tds=feed_tds * cf, cf=cf,
                           caf2_ca_scale=_softening_caf2_scale() if option == "softening" else 1.0)

    lsi_thr, sat = _limits(option)
    exceeded = []
    if concentrate["LSI"] is not None and concentrate["LSI"] > lsi_thr:  # TODO-CONFIRM threshold
        exceeded.append("CaCO3")
    for name in SALTS + ["SiO2"]:
        v = concentrate[name]
        if v is not None and v > sat[name]:
            exceeded.append(name)
    for x in WARN_ORDER:
        if x in exceeded:
            messages.append({"level": "warning", "text": warning_text(x), "index": x})

    return {
        "cf": cf,
        "recoveryPct": recovery,
        "temperatureC": T,
        "option": option,
        "columns": {"feed": feed, "adjusted": adjusted, "concentrate": concentrate},
        "acidDose": acid_dose,
        "status": index_status(concentrate, option),
        "messages": messages,
    }
