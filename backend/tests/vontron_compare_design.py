"""Compare our Design System engine with the Vontron design reports captured in vontron_cases/design/.

Run from backend/:
    PYTHONPATH=. python tests/vontron_compare_design.py            # every case
    PYTHONPATH=. python tests/vontron_compare_design.py design_01  # one case (prefix)

Each case file comes from tests/vontron_parse_design_report.py. Values are compared in the report's own units to
the number of decimals Vontron prints. When the engine cannot run (element datasheet values missing) only the
values that do not need the engine are compared and the reason is printed.
"""
import json
import sys
from pathlib import Path

from app.calc import design as D
from app.calc.units import bar_to_psi, m3h_to_gpd, m3h_to_gpm, m3h_to_m3d, gfd_to_lmh
from app.calc.water import compute_tds

CASE_DIR = Path(__file__).resolve().parent / "vontron_cases" / "design"
KGAL_M3 = 3.78541  # one thousand US gallons in m3
# Accuracy of the PROVISIONAL fit (see design.json "calibration"): pressures within 0.8 psi, permeate TDS within 5%,
# permeate flow within 0.4% (Vontron solves 5.00 gpm to 5.01-5.02), power / specific energy within 1%.
PRESS_TOL = 1.0
PERM_TDS_REL = 0.05
PERM_FLOW_TOL = 0.02
ENERGY_REL = 0.01

ION_NAME = {"Boron": "B"}
PERM_TDS_TOL = ("rel", PERM_TDS_REL, 0.051)  # relative accuracy of the fit, never below the 1-decimal display step
STAGE_FIELDS = {  # Vontron column -> (our stage key, kind, tolerance)
    "FeedFlow": ("feedFlow", "flow", 0.051), "FeedPress": ("feedPressure", "press", PRESS_TOL),
    "ConcFlow": ("concentrateFlow", "flow", 0.051), "ConcPress": ("concentratePressure", "press", PRESS_TOL),
    "PermFlow": ("permeateFlow", "flow", 0.051), "PermTDS": ("permeateTDS", "tds", PERM_TDS_TOL),
}
ELEMENT_FIELDS = {  # Vontron array-details column -> (our element key, kind, tolerance)
    "Recovery": ("recoveryPct", "frac", 0.0051), "PermFlow": ("permeateFlow", "flow", PERM_FLOW_TOL),
    "PermTDS": ("permeateTDS", "tds", ("rel", PERM_TDS_REL, 0.0051)), "FeedFlow": ("feedFlow", "flow", 0.02),  # element flows differ by 0.01-0.014 gpm (Vontron rounding)
    "FeedTDS": ("feedTDS", "tds", ("rel", 0.001, 0.0501)),  # 0.1%: Vontron's feed TDS is often stale (813.00 vs 813.05)
    "FeedPressure": ("feedPressure", "press", PRESS_TOL),  # Vontron repeats differ by 0.04 psi
}


def load_cases(prefix=""):
    return [p for p in sorted(CASE_DIR.glob("*.json")) if p.stem.startswith(prefix)]


class Units:
    def __init__(self, units):
        self.flow = units.get("flow", "gpm")
        self.press = units.get("pressure", "psi")

    def f(self, m3h):
        return {"gpm": m3h_to_gpm, "gpd": m3h_to_gpd, "m3/h": lambda v: v, "m3/d": m3h_to_m3d}[self.flow](m3h)

    def p(self, bar):
        return bar_to_psi(bar) if self.press == "psi" else bar

    def flux(self, gfd):
        return gfd if self.flow in ("gpm", "gpd") else gfd_to_lmh(gfd)

    def sec(self, kwh_per_m3):
        return kwh_per_m3 * KGAL_M3 if self.flow in ("gpm", "gpd") else kwh_per_m3

    def convert(self, kind, v):
        if v is None:
            return None
        return {"flow": self.f, "press": self.p, "tds": lambda x: x, "frac": lambda x: x / 100.0}[kind](v)


def run_engine(cap):
    inp = cap["input"]
    return D.calculate({"water": inp["water"], "scaling": inp.get("scaling") or {}, "design": inp["design"]})


def compare_case(path: Path):
    cap = json.loads(path.read_bytes().decode("utf-8"))
    v = cap.get("vontron") or {}
    if not v.get("passes"):
        return 0, [], "no report values captured"
    U = Units(v.get("units") or {})
    res = run_engine(cap)
    system, passes = res["system"], res["passes"]
    engine_ok = res["engineOk"]
    errors = [m["text"] for m in res["messages"] if m["level"] == "error"]
    note = None if engine_ok else "engine cannot run: " + (errors[0] if errors else "unknown error")
    diffs, checked = [], 0

    def check(label, expected, ours, tol):
        nonlocal checked
        if expected is None:
            return
        checked += 1
        if ours is None:
            diffs.append((label, expected, "n/a", None))
        elif abs(ours - expected) > (max(abs(expected) * tol[1], tol[2]) if isinstance(tol, tuple) else tol) + 1e-9:
            diffs.append((label, expected, round(ours, 4), ours - expected))

    modelled = len(cap["input"]["design"]["passes"])  # passes in the engine input (pass 2 needs per-pass recovery / temperature)
    for pi, vp in enumerate(v["passes"]):
        if pi >= modelled:
            note = (note + "; " if note else "") + f"pass {pi + 1} is not compared (the model has one recovery / temperature for all passes)"
            continue
        tag = f"pass {pi + 1}"
        s = vp["summary"]
        ps = passes[pi] if pi < len(passes) else {}
        first = (ps.get("stages") or [{}])[0]
        # --- values that do not need the pressure engine ---
        check(f"{tag} feed flow to stage 1", s.get("feedFlowStage1"), U.f(first["feedFlow"]) if first.get("feedFlow") is not None else None, 0.051)
        check(f"{tag} raw water flow", s.get("rawWaterFlow"), U.f(ps["rawFeedFlow"]) if ps.get("rawFeedFlow") is not None else (
            U.f(system["feedFlow"]) if pi == 0 and system.get("feedFlow") is not None else None), 0.051)
        if pi == 0:
            check(f"{tag} number of elements", s.get("numberOfElements"), system.get("totalElements"), 0.0)
            area = sum(D.ELEMENTS[st["elementModel"]]["areaFt2"] * int(st["vessels"]) * int(st["elementsPerVessel"])
                       for st in cap["input"]["design"]["passes"][0]["stages"])
            check(f"{tag} total active area", s.get("totalActiveArea"), area, 0.051)
            check(f"{tag} average system flux", s.get("averageSystemFlux"),
                  U.flux(system["fluxGfd"]) if system.get("fluxGfd") is not None else None, 0.051)
            check(f"{tag} feed TDS", s.get("feedTDS"), system.get("feedTDS"), 0.051)
        if not engine_ok:
            continue
        # --- values from the pressure / permeate-quality engine ---
        check(f"{tag} permeate flow", s.get("permeateFlow"), U.f(ps["permeateFlow"]), 0.051)
        check(f"{tag} recovery", s.get("recoveryPct"), ps.get("recoveryPct"), 0.051)
        check(f"{tag} feed pressure (summary)", s.get("feedPressure"), U.p(system["feedPressure"] if pi == 0 else ps["feedPressure"]), PRESS_TOL)
        if pi == 0:
            check(f"{tag} power", s.get("power"), system.get("pumpKw"), ("rel", ENERGY_REL, 0.0051))
            check(f"{tag} specific energy", s.get("specificEnergy"),
                  U.sec(system["specificEnergy"]) if system.get("specificEnergy") is not None else None, ("rel", ENERGY_REL, 0.0051))
        for j, row in enumerate(vp.get("stages") or []):
            ost = (ps.get("stages") or [])[j] if j < len(ps.get("stages") or []) else {}
            for col, (key, kind, tol) in STAGE_FIELDS.items():
                if col in row:
                    check(f"{tag} stage {row['id']} {col}", row[col], U.convert(kind, ost.get(key)), tol)
        elements = {}
        for st in ps.get("stages") or []:
            for e in st["elements"]:
                elements[f"{st['stage']}-{e['position']}"] = e
        for row in vp.get("elements") or []:
            oe = elements.get(row["id"], {})
            for col, (key, kind, tol) in ELEMENT_FIELDS.items():
                if col in row:
                    check(f"{tag} element {row['id']} {col}", row[col], U.convert(kind, oe.get(key)), tol)
        ours = {"Concentrate": ps.get("concentrateIons"), "Back-end Permeate": ps.get("permeateIons"),
                "Raw Water": ps.get("feedIons"), "Adjusted Water": ps.get("feedIons")}
        for name, cols in (vp.get("ions") or {}).items():
            if name == "CO2":
                continue
            for col, expected in cols.items():
                src = ours.get(col)
                if src is None:
                    continue
                val = compute_tds(src) if name == "TDS" else src.get(ION_NAME.get(name, name))
                # permeate column: fitted per-ion passage vs 1-decimal values (6% or 0.16 ppm); other columns: one display step plus margin
                tol = ("rel", 0.06, 0.16) if col == "Back-end Permeate" else 0.1
                check(f"{tag} ions {name} {col}", expected, val, tol)
    vw = (v.get("warnings") or {}).get("design") or []
    if engine_ok and modelled == len(v["passes"]):  # the warning list covers every pass, so only compare it when all are modelled
        ours_w = [m for m in res["messages"] if m["level"] == "warning"]
        checked += 1
        if bool(vw) != bool(ours_w):
            diffs.append(("design warnings", vw or "none", [m["text"] for m in ours_w] or "none", None))
    return checked, diffs, note


def main():
    prefix = sys.argv[1] if len(sys.argv) > 1 else ""
    bad = 0
    print(f"{'case':34} {'checked':>8} status")
    for p in load_cases(prefix):
        checked, diffs, note = compare_case(p)
        status = "NOT CAPTURED" if checked == 0 else ("OK" if not diffs else f"{len(diffs)} MISMATCH")
        print(f"{p.stem:34} {checked:>8} {status}")
        if note:
            print(f"      ! {note}")
        for label, vv, oo, dd in diffs:
            extra = "" if dd is None else f"  diff {dd:+.4f}"
            print(f"      - {label}: Vontron={vv}  ours={oo}{extra}")
        bad += len(diffs)
    print(f"\n{bad} mismatch(es).")
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main())
