"""Turn a Vontron "Design / scale report" PDF into a capture file for the Design System tab.

Run from backend/ (standalone: it only needs PyMuPDF, run it with -I because the PDF comes from outside the repo):
    python -I tests/vontron_parse_design_report.py tests/vontron_cases/design/reports/design_02_perm3.pdf
    python -I tests/vontron_parse_design_report.py <pdf> --permeate 3 --recovery 15 --pump-eff 80 --dump

The case file is written to tests/vontron_cases/design/<pdf name>.json. The report holds almost every input and
output (system summary, stage table, ion table, per-element table, warnings, scaling table). It does NOT print:
  - the pump efficiency box, "intake on both ends" and the recirculation setting  -> pass --pump-eff / --intake / --recycle
  - the exact typed values (the report rounds to 1 decimal)                        -> pass --permeate / --recovery / --temp / --fouling
  - the water                                                                      -> default is the sc_01 water; --water <json path>
Compare with:  python tests/vontron_compare_design.py
"""
import argparse
import json
import re
import sys
from datetime import date
from pathlib import Path

try:
    import fitz  # PyMuPDF
except ImportError:  # pragma: no cover
    sys.exit("PyMuPDF is required: pip install pymupdf")

HERE = Path(__file__).resolve().parent
CASE_DIR = HERE / "vontron_cases" / "design"
PROJECT_DIR = HERE / "vontron_cases" / "projects"
UNITS = json.loads((HERE.parent / "app" / "config" / "units.json").read_text(encoding="utf-8"))

NUM = re.compile(r"^[-+]?(\d[\d,]*\.?\d*|\.\d+)$")
ROW_ID = re.compile(r"^\d+-\d+$")

# label printed in the System Summary block -> (key, kind)
SUMMARY_FIELDS = [
    ("Feed Flow to Stage 1", "feedFlowStage1", "num"),
    ("PermeateFlow", "permeateFlow", "num"),
    ("Raw Water Flow to System", "rawWaterFlow", "num"),
    ("Recovery", "recoveryPct", "num"),
    ("Feed Pressure", "feedPressure", "num"),
    ("Feed Temp", "feedTempC", "num"),
    ("Feed TDS", "feedTDS", "num"),
    ("Number of Elements", "numberOfElements", "num"),
    ("Total Active Area", "totalActiveArea", "num"),
    ("Average System Flux", "averageSystemFlux", "num"),
    ("Fouling Factor", "foulingFactor", "num"),
    ("WaterType", "waterType", "text:Power"),
    ("Power", "power", "num"),
    ("Specific Energy", "specificEnergy", "num"),
    ("Chem.Dose", "chemDose", "num"),
    ("Ion Exchange Softening", "ionExchangeSoftening", "word"),
    ("Array", "array", "num"),
    ("Elements Model", "elementsModel", "word"),
    ("No.of PV", "pvCount", "num"),
    ("Elements per PV", "elementsPerPV", "num"),
    ("Boostpump pressure", "boostPumpPressure", "numOrNA"),
    ("Permeate back pressure", "permeateBackPressure", "num"),
]
SCALING_ROWS = [
    ("pH", "pH"), ("TDS", "TDS"), ("HCO3", "HCO3"), ("CO3", "CO3"), ("CO2", "CO2"), ("LSI", "LSI"),
    ("Stiff&Davis Index", "SDSI"), ("CaSO4 Saturation %", "CaSO4"), ("BaSO4 Saturation %", "BaSO4"),
    ("SrSO4 Saturation %", "SrSO4"), ("CaF2 Saturation %", "CaF2"), ("SiO2 Saturation %", "SiO2"),
]


def to_num(tok: str):
    v = float(tok.replace(",", ""))
    return int(v) if v == int(v) and "." not in tok else v


def read_lines(pdf: Path):
    doc = fitz.open(str(pdf))
    lines = []
    for page in doc:
        lines.extend(l.strip() for l in page.get_text().splitlines())
    return [l for l in lines if l]


def find_all(lines, pattern):
    rx = re.compile(pattern)
    return [i for i, l in enumerate(lines) if rx.search(l)]


def table(lines, start, row_id_rx=None):
    """Read a table that begins after line `start`: header tokens, then rows. Returns (header, rows, next_index)."""
    i = start
    if i < len(lines) and lines[i].startswith("Unit:"):
        i += 1
    header = []
    if row_id_rx is not None:
        while i < len(lines) and not row_id_rx.match(lines[i]):
            header.extend(lines[i].split())  # some headers share one text line
            i += 1
        rows = []
        n = len(header) - 1
        while i < len(lines) and row_id_rx.match(lines[i]) and i + n < len(lines) + 1:
            vals = lines[i + 1:i + 1 + n]
            if len(vals) < n:
                break
            rows.append((lines[i], vals))
            i += 1 + n
        return header, rows, i
    # name + numeric run rows (ion table): header = tokens until the first "name followed by a number"
    while i + 1 < len(lines) and not (not NUM.match(lines[i]) and NUM.match(lines[i + 1])):
        header.append(lines[i])
        i += 1
    rows = []
    while i + 1 < len(lines) and not NUM.match(lines[i]) and NUM.match(lines[i + 1]):
        name = lines[i]
        i += 1
        vals = []
        while i < len(lines) and NUM.match(lines[i]):
            vals.append(to_num(lines[i]))
            i += 1
        rows.append((name, vals))
    return header, rows, i


def parse_summary(body: str) -> dict:
    out = {}
    body = body.replace("Water Type", "WaterType")  # pass 2 prints the label with a space
    body = body.replace("Permeate Flow", "PermeateFlow")  # our own report prints the label with a space
    for label, key, kind in SUMMARY_FIELDS:
        lab = re.escape(label)
        if kind == "num":
            m = re.search(lab + r":?\s+([-+]?(?:\d[\d,]*\.?\d*|\.\d+))\b", body)
            if m:
                out[key] = to_num(m.group(1))
        elif kind == "numOrNA":
            m = re.search(lab + r":?\s+(N/A|[-+]?(?:\d[\d,]*\.?\d*|\.\d+))", body)
            if m:
                out[key] = m.group(1) if m.group(1) == "N/A" else to_num(m.group(1))
        elif kind.startswith("text:"):
            m = re.search(lab + r":?\s+(.+?)\s+" + re.escape(kind[5:]), body) or re.search(lab + r":?\s+(.+)$", body)
            if m:
                out[key] = m.group(1).strip()
        else:
            m = re.search(lab + r":?\s+(\S+)", body)
            if m:
                out[key] = m.group(1)
    return out


STAGE_LABELS = [("Array", "array"), ("Elements Model", "model"), ("No.of PV", "pv"), ("Elements per PV", "elementsPerPV"),
                ("Element total no.", "elementTotal"),  # our own row, the reference report has none
                ("Boostpump pressure", "boostPumpPressure"), ("Permeate back pressure", "permeateBackPressure")]


def parse_stage_config(body: str) -> list:
    """The per-stage columns of the summary block (Array / model / PV / elements / booster / back pressure)."""
    pos = []
    for label, key in STAGE_LABELS:
        m = re.search(r"(?<![A-Za-z.])" + re.escape(label) + r"(?![A-Za-z])", body)
        if m:
            pos.append((m.start(), m.end(), key))
    pos.sort()
    cols = {}
    for i, (s, e, key) in enumerate(pos):
        nxt = pos[i + 1][0] if i + 1 < len(pos) else len(body)
        cols[key] = body[e:nxt].split()
    n = max((len(v) for v in cols.values()), default=0)
    out = []
    for j in range(n):
        rec = {}
        for key, vals in cols.items():
            if j < len(vals):
                v = vals[j]
                rec[key] = to_num(v) if NUM.match(v) else v
        out.append(rec)
    return out


def parse_report(pdf: Path) -> dict:
    lines = read_lines(pdf)
    flat = " ".join(lines)
    units = {}
    m = re.search(r"Unit:\s*Flow\s+(\S+?),\s*Pressure\s+(\S+?),\s*TDS\s+(\S+)", flat)
    if m:
        units = {"flow": m.group(1), "pressure": m.group(2), "tds": m.group(3)}

    def first(pattern, after=0):
        return next((j for j in range(after, len(lines)) if re.match(pattern, lines[j])), None)

    pass_numbers = sorted({int(re.search(r"Pass (\d+)", lines[j]).group(1)) for j in find_all(lines, r"^Summary of All Stages -- Pass \d+")})
    passes = []
    for n in pass_numbers:
        si = first(rf"^Summary of All Stages -- Pass {n}\b")
        hi = first(rf"^System Summary -- Pass {n}\b")
        if hi is None:  # pass 2+ has no "System Summary" heading: its block starts after the "Company:" value of the page header
            company = [j for j in range(si) if lines[j].startswith("Company:")]
            hi = (company[-1] + 1) if company else 0
        body = " ".join(lines[hi + 1:si])
        summary = parse_summary(body)
        p = {"pass": n, "summary": summary, "stageConfig": parse_stage_config(body), "stages": [], "ions": {}, "elements": []}
        header, rows, _ = table(lines, si + 1, ROW_ID)
        for rid, vals in rows:
            rec = {"id": rid}
            for h, v in zip(header[1:], vals):
                rec[h] = to_num(v) if NUM.match(v) else v
            p["stages"].append(rec)
        ii = first(rf"^Ionic Summary -- Pass {n}\b")
        if ii is not None:
            header, rows, _ = table(lines, ii + 1)
            cols = ["Back-end Permeate" if c == "Permeate" else c for c in header[1:]]
            for name, vals in rows:
                p["ions"][name] = dict(zip(cols, vals))
        ai = first(rf"^Array Details -- Pass {n}\b")
        if ai is not None:
            header, rows, _ = table(lines, ai + 1, ROW_ID)
            for rid, vals in rows:
                rec = {"id": rid}
                for h, v in zip(header[1:], vals):
                    rec[h] = to_num(v)
                p["elements"].append(rec)
        passes.append(p)

    warn_sol = re.findall(r"(\w+)(?:/LSI)? Saturation limits\s+exceeded", flat)  # ours labels CaCO3 "CaCO3/LSI"
    design_warn = []
    for di in find_all(lines, r"Design Warnings"):
        j = di + 1
        while j < len(lines) and not lines[j].startswith("Scaling Calculations"):
            design_warn.append(lines[j].strip())
            j += 1
    design_warn = [w for w in design_warn if w and w.lower() != "none"]

    scaling = {}
    if "Scaling Calculations" in flat:
        body = flat.split("Scaling Calculations", 1)[1]
        for label, key in SCALING_ROWS:
            rx = r"(?<![A-Za-z])" + re.escape(label) + r"\s+(-?\d[\d.]*)\s+(-?\d[\d.]*)\s+(-?\d[\d.]*)"
            m = re.search(rx, body)
            if m:
                scaling[key] = [to_num(m.group(k)) for k in (1, 2, 3)]
    return {"units": units, "passes": passes,
            "warnings": {"solubility": warn_sol, "design": design_warn},
            "scaling": scaling}


# ---- units ------------------------------------------------------------------------------------
def flow_to_m3h(v: float, unit: str) -> float:
    if unit == "gpm":
        return v * UNITS["gpmToM3h"]
    if unit == "gpd":
        return v / UNITS["gpmToGpd"] * UNITS["gpmToM3h"]
    if unit in ("m3/h", "m³/h"):
        return v
    if unit in ("m3/d", "m³/d"):
        return v / UNITS["m3hToM3d"]
    raise SystemExit(f"Unknown flow unit {unit!r}")


def pressure_to_bar(v: float, unit: str) -> float:
    if unit == "psi":
        return v / UNITS["barToPsi"]
    if unit == "bar":
        return v
    raise SystemExit(f"Unknown pressure unit {unit!r}")


def build_inputs(parsed: dict, args) -> dict:
    units = parsed["units"]
    if not parsed["passes"]:
        raise SystemExit("No 'System Summary' block found: is this a Vontron design report?")
    p1 = parsed["passes"][0]["summary"]
    permeate = args.permeate if args.permeate is not None else p1.get("permeateFlow")
    recovery = args.recovery if args.recovery is not None else p1.get("recoveryPct")
    temp = args.temp if args.temp is not None else p1.get("feedTempC", 25)
    fouling = args.fouling if args.fouling is not None else p1.get("foulingFactor", 0.85)
    back = p1.get("permeateBackPressure", 0) or 0
    passes_cfg = []
    same_back = True
    for p in parsed["passes"][:args.passes] if args.passes else parsed["passes"]:
        stages = []
        for j, st in enumerate(p["stages"]):
            # "#Elem" in the stage table is the number of elements per vessel (confirmed with 2 and 4 element reports)
            cfg = p["stageConfig"][j] if j < len(p.get("stageConfig") or []) else {}
            stage_back = cfg.get("permeateBackPressure", back)
            if j > 0 and stage_back != stages[0]["_backPsi"]:
                same_back = False
            stages.append({"vessels": int(st.get("#PV", 1)), "elementsPerVessel": int(st.get("#Elem", 1)),
                           "elementModel": st.get("Model"), "_backPsi": stage_back,
                           "backPressure": round(pressure_to_bar(stage_back or 0, units.get("pressure", "psi")), 6)})
        if not stages:
            s = p["summary"]
            stages = [{"vessels": int(s.get("pvCount", 1)), "elementsPerVessel": int(s.get("elementsPerPV", 1)),
                       "elementModel": s.get("elementsModel"), "backPressure": 0}]
        for s in stages:
            s.pop("_backPsi", None)
        passes_cfg.append({"stages": stages, "sameElementInPass": True, "sameBackPressure": same_back})
    unit_set = {"gpm": "gpm_psi", "gpd": "gpd_psi", "m3/h": "m3h_bar", "m3/d": "m3d_bar"}.get(units.get("flow"), "gpm_psi")
    design = {
        "unitSet": unit_set, "recoveryPct": recovery,
        "permeateFlow": round(flow_to_m3h(permeate, units.get("flow", "gpm")), 6),
        "feedTempC": temp, "foulingFactor": fouling, "passes": passes_cfg,
        "pumpEfficiencyEnabled": args.pump_eff is not None, "pumpEfficiencyPct": args.pump_eff if args.pump_eff is not None else 80,
        "intakeBothEnds": bool(args.intake), "frontEndPct": args.intake if args.intake else 50,
        "recycle": {"enabled": args.recycle is not None, "flow": args.recycle or 0},
    }
    return design


def load_water(spec: str, parsed: dict) -> dict:
    path = Path(spec)
    if not path.exists():
        path = PROJECT_DIR / f"scaling_{spec}.json"
    data = json.loads(path.read_bytes().decode("utf-8"))
    water = data.get("water") or (data.get("input") or {}).get("water")
    if not water:
        raise SystemExit(f"No water found in {path}")
    ions = parsed["passes"][0]["ions"]
    raw = {name: row.get("Raw Water") for name, row in ions.items()}
    diffs = []
    for k, v in water["ions"].items():
        shown = raw.get(k) if k != "B" else raw.get("Boron")
        if shown is not None and abs(round(float(v), 1) - shown) > 0.051:
            diffs.append(f"{k}: file {v} vs report {shown}")
    if diffs:
        print("WARNING: the water in", path.name, "differs from the report's Raw Water column:", "; ".join(diffs), file=sys.stderr)
    return water


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("pdf", type=Path)
    ap.add_argument("--case", help="case name (default: the PDF file name)")
    ap.add_argument("--out", type=Path)
    ap.add_argument("--water", default="sc_01_base_75", help="project/capture JSON path or scaling case name (default sc_01 water)")
    ap.add_argument("--scaling-recovery", type=float, default=70, help="recovery on the Scaling tab when the report was printed")
    ap.add_argument("--permeate", type=float, help="exact permeate flow typed, in the report's flow unit")
    ap.add_argument("--recovery", type=float)
    ap.add_argument("--temp", type=float)
    ap.add_argument("--fouling", type=float)
    ap.add_argument("--pump-eff", type=float, help="tick Pump Efficiency and use this %%")
    ap.add_argument("--intake", type=float, help="tick 'intake on both ends' with this front-end %%")
    ap.add_argument("--recycle", type=float, help="tick recirculation with this recycle flow (report flow unit)")
    ap.add_argument("--passes", type=int, help="build the engine input from the first N passes only (the model has one recovery and temperature for all passes)")
    ap.add_argument("--dump", action="store_true", help="print the parsed report")
    args = ap.parse_args()

    parsed = parse_report(args.pdf)
    if args.dump:
        print(json.dumps(parsed, indent=2, ensure_ascii=False))
    case = args.case or args.pdf.stem
    out = args.out or CASE_DIR / f"{case}.json"
    design = build_inputs(parsed, args)
    water = load_water(args.water, parsed)
    old = json.loads(out.read_bytes().decode("utf-8")) if out.exists() else {}
    cap = {
        "case": case,
        "title": old.get("title") or case,
        "source": args.pdf.name,
        "capturedOn": date.today().isoformat(),
        "input": {"water": water,
                  "scaling": {"recoveryPct": args.scaling_recovery, "temperatureC": 25, "option": "none"},
                  "design": design},
        "vontron": parsed,
    }
    for k in ("observations", "knownIssue"):
        if k in old:
            cap[k] = old[k]
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(cap, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"wrote {out}")


if __name__ == "__main__":
    main()
