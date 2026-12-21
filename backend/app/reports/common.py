"""Shared report data. Runs every calculation and builds ONE report model that the PDF, the Excel file and the
Report page all draw, so the three always show the same numbers.

The model follows the block order of Vontron RO Design Software's design report (Design_scale_report.pdf):
Project Information, System Summary, Array, Summary of All Stages, Ionic Summary, Array Details, Warnings,
Scaling Calculations. Numbers stay numbers: a numeric cell is {"v": value, "dp": decimals shown}.
"""
import math
import re

from app.calc import design as design_calc
from app.calc import scaling as scaling_calc
from app.calc import water as water_calc
from app.calc.units import (flow_from_m3h, ft2_to_m2, gfd_to_lmh, m3h_to_gpd, pressure_from_bar,
                            unit_set)

# The password the downloaded PDF opens with (static for now). The owner password is a separate one that only the
# program knows, so that a reader who opens the PDF cannot lift the print/copy restrictions.
PDF_PASSWORD = "Lexcru"
PDF_OWNER_PASSWORD = "Lexcru-owner-LX-INDIA"

OPTION_LABELS = {
    "none": "No chemicals added",
    "ph_adjust": "User adjusted pH",
    "softening": "Ion exchange softening",
    "antiscalant": "Dosing Antiscalants",
}

# Last section of the PDF. Wording supplied by the client; keep it as given.
PDF_DISCLAIMER = (
    "Information provided is offered in good faith, but without guarantees. Users of such information assume all risk "
    "and liability and expressly release LX-Lexcru and its subsidiaries, officers and agents from any and all "
    "liability. Because use conditions and applicable laws may differ from one location to another and may change "
    "with time, users of information set forth herein or generated during use of LX-Lexcru are responsible for "
    "determining the suitability of the information. Neither LX-Lexcru nor its subsidiaries assume any liability for "
    "results obtained or damages incurred from the use of information provided, and TO THE FULLEST EXTENT PERMITTED "
    "BY LAW, THEY EXPRESSLY DISCLAIM ALL WARRANTIES, EXPRESS OR IMPLIED, INCLUDING WARRANTIES OF MERCHANTABILITY "
    "AND FITNESS FOR A PARTICULAR PURPOSE. Users will not export or re-export any information or technology received "
    "from LX-Lexcru or its subsidiaries, or the direct products or designs based upon such information or technology, "
    "in violation of the export-control or customs laws or regulations of any country. The LX logo is a trademark of "
    "LX-Lexcru, used under license by LX-Lexcru."
)

# Closing notes of the Excel file (the Report page and the PDF end with PDF_DISCLAIMER instead).
REPORT_NOTES = [
    "All values are calculated from the feed water analysis and the system design inputs shown in this report.",
    "Projected performance is based on the LX element performance data. Actual results may vary with feed water quality, "
    "temperature, fouling and operating conditions.",
]

# Printed under the Array Details table of the last pass. Wording supplied by the client; keep it as given.
REPORT_NOTE = [
    "Permeate Flux reported by LX Design Software is calculated based on ACTIVE membrane area.",
    "DISCLAIMER: NO WARRANTY, EXPRESSED OR IMPLIED,AND NO WARRANTY OF MERCHANTABILITY OR FITNESS, IS GIVEN. "
    "Neither LX INDIA nor LX INDIA Company assume liability for results obtained or damages incurred from the "
    "application of this information. LX INDIA Chemical Company assume no liability, if, as a result of customer's "
    "use of the LX Design Software membrane design software, the customer should be sued for alleged infringement "
    "of any patent not owned or controlled by the LX INDIA  nor LX INDIA.",
]

# Vontron prints the scaling table with these row names
SCALING_ROWS = [("pH", "pH"), ("TDS", "TDS"), ("HCO3", "HCO3"), ("CO3", "CO3"), ("CO2", "CO2"),
                ("LSI", "LSI"), ("SDSI", "Stiff&Davis Index"),
                ("CaSO4", "CaSO4 Saturation %"), ("BaSO4", "BaSO4 Saturation %"),
                ("SrSO4", "SrSO4 Saturation %"), ("CaF2", "CaF2 Saturation %"), ("SiO2", "SiO2 Saturation %")]

STAGE_HEAD = ["Stage", "Model", "#PV", "#Elem", "FeedFlow", "FeedPress", "ConcFlow", "ConcPress", "PermFlow", "PermTDS"]
ELEMENT_HEAD = ["Element", "Recovery", "PermFlow", "PermTDS", "FeedFlow", "FeedTDS", "FeedPressure"]
ION_UNIT = "mg/L"  # unit of every value in the Ionic Summary
ION_HEAD = [f"Ions ({ION_UNIT})", "Raw Water", "Adjusted Water", "Concentrate", "Back-end Permeate"]
ION_HEAD_LATER_PASS = [f"Ions ({ION_UNIT})", "Raw Water", "Adjusted Water", "Concentrate", "Permeate"]  # Vontron renames the last column from pass 2 on
SCALING_HEAD = ["", "Feed", "Adjusted Feed", "Concentrate"]
# Vontron lists the ions in this order, with CO2 and Boron after SiO2 and the total last
ION_ROWS = [i for i in water_calc.ORDER if i != "B"] + ["CO2", "Boron"]


def calculate_all(project: dict) -> dict:
    water = water_calc.analyze(project["water"])
    scaling = scaling_calc.calculate(project["water"], project["scaling"])
    design = design_calc.calculate(project)
    messages = ([{**m, "page": "Water Analysis"} for m in water["messages"]]
                + [{**m, "page": "Scaling"} for m in scaling["messages"]]
                + [{**m, "page": "Design System"} for m in design["messages"]])
    return {"water": water, "scaling": scaling, "design": design, "messages": messages}


# ---- cells ------------------------------------------------------------------------------------
def num(v, dp):
    """A numeric cell. None becomes the text N/A."""
    return "N/A" if v is None else {"v": v, "dp": dp}


def cell_text(c) -> str:
    """Text of a cell: fixed decimals. Rounds the stored binary value like C's printf, as Vontron does
    (feed TDS 813.05 prints as 813.0)."""
    if isinstance(c, dict):
        return f"{c['v']:.{c['dp']}f}"
    return "" if c is None else str(c)


def _r(v, dp=2):
    return None if v is None else round(v, dp)


# ---- tables for the Water Analysis appendix and the element detail sheet -----------------------
def water_table(res: dict):
    w = res["water"]
    rows = [[ion, _r(w["rows"][ion]["mgL"]), _r(w["rows"][ion]["ppmCaCO3"]), _r(w["rows"][ion]["meq"])]
            for ion in w["order"]]
    totals = [["TDS (mg/L)", _r(w["tds"])], ["Cations (meq/L)", _r(w["cations"], 1)],
              ["Anions (meq/L)", _r(w["anions"], 1)], ["Balance (meq/L)", _r(w["balance"], 1)]]
    return ["Ion", "mg/L", "ppm CaCO3", "meq/L"], rows, totals


def design_units(project: dict):
    us = unit_set(project["design"].get("unitSet", "gpm_psi"))
    return us["flow"], us["pressure"]


def element_detail_table(project: dict, res: dict):
    """Every element with the extra engine values Vontron does not print (pressure drop, NDP, flux)."""
    fu, pu = design_units(project)
    head = ["Pass", "Stage", "Element", f"Feed ({fu})", f"Permeate ({fu})", f"Feed P ({pu})", f"ΔP ({pu})",
            "NDP (bar)", "Recovery (%)", "Flux (gfd)", "Permeate TDS", "Conc TDS"]
    rows = []
    for ps in res["design"]["passes"]:
        for st in ps["stages"]:
            for e in st.get("elements", []):
                rows.append([ps["pass"], st["stage"], e["position"], _r(flow_from_m3h(e["feedFlow"], fu)),
                             _r(flow_from_m3h(e["permeateFlow"], fu), 3),
                             _r(pressure_from_bar(e["feedPressure"], pu)),
                             _r(pressure_from_bar(e["pressureDrop"], pu), 3), _r(e["ndp"]),
                             _r(e["recoveryPct"]), _r(e["fluxGfd"]), _r(e["permeateTDS"]), _r(e["concentrateTDS"])])
    return head, rows


# ---- the Vontron-style report model -------------------------------------------------------------
def _report_date(value) -> str:
    """Vontron prints dd-mm-yyyy. Anything that is not an ISO date is printed as typed."""
    m = re.fullmatch(r"(\d{4})-(\d{2})-(\d{2})", str(value or ""))
    return f"{m.group(3)}-{m.group(2)}-{m.group(1)}" if m else str(value or "")


def _item(label, value, unit=""):
    return {"label": label, "value": value, "unit": unit}


def _ion_table(head, columns, co2, tds, ph):
    """columns: four ion dicts (raw, adjusted, concentrate, permeate); co2, ph: four values each."""
    rows = []
    for ion in ION_ROWS:
        if ion == "CO2":
            rows.append(["CO2"] + [num(v, 1) for v in co2])
        else:
            key = "B" if ion == "Boron" else ion
            rows.append([ion] + [num(c.get(key, 0.0), 1) for c in columns])
    rows.append(["TDS"] + [num(v, 1) for v in tds])
    rows.append(["pH"] + [num(v, 2) for v in ph])
    return {"head": head, "rows": rows}


def _pass_block(project, res, pi, ps, ctx):
    """One pass: summary, array (pass 1 only), stages, ions, element details."""
    d, sysm, sc = project["design"], res["design"]["system"], res["scaling"]
    fu, pu = ctx["flowUnit"], ctx["pressureUnit"]
    metric = ctx["metric"]
    stages = ps["stages"]

    n_elements = sum(int(s["vessels"]) * int(s["elementsPerVessel"]) for s in stages)
    area_ft2 = sum(int(s["vessels"]) * int(s["elementsPerVessel"]) * design_calc.ELEMENTS[s["elementModel"]]["areaFt2"]
                   for s in stages)
    flux_gfd = m3h_to_gpd(ps["permeateFlow"]) / area_ft2
    first = pi == 0
    q = lambda m3h: flow_from_m3h(m3h, fu)  # noqa: E731
    p = lambda bar: pressure_from_bar(bar, pu)  # noqa: E731

    # pH of raw water, adjusted water, concentrate and permeate. The engine calculates none for a permeate, so it has
    # none for the later passes (which are fed with permeate) or for a feed mixed with recycled concentrate.
    ph = [None] * 4
    if first:
        raw_ph, adjusted_ph = ctx["ph"]
        # the Scaling page's concentrate rule, at this pass' recovery (the Scaling page has a recovery of its own)
        concentrate_ph = adjusted_ph + math.log10(scaling_calc.concentration_factor(ps["recoveryPct"]))
        ph = [raw_ph, None if sysm["recycleFlow"] else adjusted_ph, concentrate_ph, None]

    summary = [
        _item("Feed Flow to Stage 1", num(q(stages[0]["feedFlow"]), 1), fu),
        _item("Permeate Flow", num(q(ps["permeateFlow"]), 1), fu),
        _item("Raw Water Flow to System", num(q(ps["rawFeedFlow"]), 1), fu),
        _item("Recovery", num(ps["recoveryPct"], 1), "%"),
        # pass 1 shows the pump (summary) pressure, later passes the stage 1 feed pressure
        _item("Feed Pressure", num(p(sysm["feedPressure"] if first else ps["feedPressure"]), 1), pu),
        _item("Feed Temp", num(d["feedTempC"], 1), "C"),
        _item("Feed TDS", num(water_calc.compute_tds(ps["feedIons"]), 1), "ppm"),
        _item("Number of Elements", n_elements),
        _item("Total Active Area", num(ft2_to_m2(area_ft2) if metric else area_ft2, 1), "m2" if metric else "ft2"),
        _item("Average System Flux", num(gfd_to_lmh(flux_gfd) if metric else flux_gfd, 1), "lmh" if metric else "gfd"),
        _item("Fouling Factor", num(d["foulingFactor"], 2)),
        _item("Water Type", project["water"].get("waterType") or ""),
    ]
    if first:  # Vontron prints the first four only for pass 1
        dose = (sc.get("acidDose") or {}).get("mgL") or 0.0
        summary += [
            _item("Power", num(sysm["pumpKw"], 2), "KW"),
            _item("Specific Energy", num(sysm["specificEnergy"] * ctx["energyFactor"], 2), ctx["energyUnit"]),
            _item("Chem.Dose", num(dose, 2), "ppm"),
            _item("Ion Exchange Softening", "Yes" if sc["option"] == "softening" else "No"),
            # ours, not Vontron's. Last, so that the items before it stay in their columns (the PDF's are not equally wide)
            _item("Feed pH", num(ph[1], 2)),
        ]

    array = None
    if first:
        def row(label, fn):
            return [label] + [fn(s, i) for i, s in enumerate(stages)]
        array = {"head": [], "rows": [
            row("Array", lambda s, i: s["stage"]),
            row("Elements Model", lambda s, i: s["elementModel"]),
            row("No.of PV", lambda s, i: s["vessels"]),
            row("Elements per PV", lambda s, i: s["elementsPerVessel"]),
            row("Element total no.", lambda s, i: int(s["vessels"]) * int(s["elementsPerVessel"])),
            row("Boostpump pressure", lambda s, i: "N/A" if i == 0 else num(p(s["boosterPressure"]), 1)),
            row("Permeate back pressure", lambda s, i: num(p(s["backPressure"]), 1)),
        ]}

    stage_rows = [[f"{ps['pass']}-{s['stage']}", s["elementModel"], s["vessels"], s["elementsPerVessel"],
                   num(q(s["feedFlow"]), 1), num(p(s["feedPressure"]), 1), num(q(s["concentrateFlow"]), 1),
                   num(p(s["concentratePressure"]), 1), num(q(s["permeateFlow"]), 1), num(s["permeateTDS"], 1)]
                  for s in stages]

    # ions: pass 1 starts from the water analysis, later passes from the previous pass' permeate.
    raw = ctx["rawIons"] if first else res["design"]["passes"][pi - 1]["permeateIons"]
    co2 = ctx["co2"] if first else [ctx["co2"][1]] * 4  # CO2 passes the membrane unchanged (PROVISIONAL, as printed by Vontron)
    columns = [raw, ps["feedIons"], ps["concentrateIons"], ps["permeateIons"]]
    tds = [water_calc.compute_tds(c) for c in columns]
    ions = _ion_table(ION_HEAD if first else ION_HEAD_LATER_PASS, columns, co2, tds, ph)

    # Vontron lists the elements of one vessel per stage (the feed flow shown is the flow of that vessel)
    element_rows = [[f"{s['stage']}-{e['position']}", num(e["recoveryPct"] / 100.0, 2), num(q(e["permeateFlow"]), 2),
                     num(e["permeateTDS"], 2), num(q(e["feedFlow"]), 2), num(e["feedTDS"], 2),
                     num(p(e["feedPressure"]), 2)]
                    for s in stages for e in s["elements"]]
    return {"pass": ps["pass"], "summary": summary, "array": array,
            "stages": {"head": STAGE_HEAD, "rows": stage_rows},
            "ions": ions, "elements": {"head": ELEMENT_HEAD, "rows": element_rows}}


def report_model(project: dict, res: dict | None = None) -> dict:
    res = res or calculate_all(project)
    info, d = project["project"], project["design"]
    fu, pu = design_units(project)
    metric = fu in ("m3/h", "m3/d")
    sc, design = res["scaling"], res["design"]
    n_passes = len(d["passes"])
    ctx = {
        "flowUnit": fu, "pressureUnit": pu, "metric": metric,
        "energyUnit": "KWh/m3" if metric else "KWh/kgal",
        "energyFactor": 1.0 if metric else 3.78541,  # 1000 US gallons in m3
        "rawIons": water_calc.effective_ions(project["water"]),
        "ph": [sc["columns"]["feed"]["pH"], sc["columns"]["adjusted"]["pH"]],
        "co2": [sc["columns"]["feed"]["CO2"], sc["columns"]["adjusted"]["CO2"], sc["columns"]["concentrate"]["CO2"],
                sc["columns"]["adjusted"]["CO2"]],
    }
    passes = ([_pass_block(project, res, i, ps, ctx) for i, ps in enumerate(design["passes"])]
              if design["engineOk"] else [])
    design_warnings = [m["text"] for m in design["messages"] if m["level"] == "warning"]
    # Vontron prints the solubility warnings and the scaling table only for a one-pass system
    scaling = None
    if n_passes == 1:
        cols = sc["columns"]
        scaling = {"head": SCALING_HEAD,
                   "rows": [[label] + [num(cols[c][key], 2) for c in ("feed", "adjusted", "concentrate")]
                            for key, label in SCALING_ROWS],
                   "caption": f"{OPTION_LABELS.get(sc['option'], sc['option'])}, recovery {sc['recoveryPct']:g}%, "
                              f"temperature {sc['temperatureC']:g} °C"}
    return {
        "project": {"name": info.get("name") or "", "date": _report_date(info.get("date")),
                    "designedBy": info.get("designedBy") or "", "company": info.get("company") or ""},
        "units": {"flow": fu, "pressure": pu, "tds": "ppm", "ions": ION_UNIT},
        "passes": passes,
        "errors": [m["text"] for m in design["messages"] if m["level"] == "error"],
        "warnings": {"passCount": n_passes,
                     "solubility": [m["text"] for m in sc["messages"] if m["level"] == "warning"] if n_passes == 1 else None,
                     "design": design_warnings},
        "scaling": scaling,
        "note": REPORT_NOTE,
        "disclaimer": PDF_DISCLAIMER,  # last section of the Report page and the PDF
    }
