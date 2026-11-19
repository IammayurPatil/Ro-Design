"""Paste Vontron's Scaling table into a capture file, then compare it with our engine.

Run from backend/:
    python tests/vontron_paste_scaling.py sc_08                 # reads the clipboard (Windows)
    python tests/vontron_paste_scaling.py sc_08 --stdin         # paste text, finish with Ctrl+Z + Enter
    python tests/vontron_paste_scaling.py sc_08 -f table.txt    # read from a text file
    python tests/vontron_paste_scaling.py --list                # show which cases are still empty

Copy the Scaling table from Vontron (or type it) so each row looks like
    pH        7.6    7.6    8.1
    S&DSI     -0.12  -0.12  0.35
    CaSO4     5.2%   5.2%   18.9%
Row label first, then three values: Feed, Adjusted Feed, Concentrate. Tabs, spaces, commas, a trailing
"%" and "N/A" are all accepted. Rows may come in any order; unknown lines are ignored.

Optional extras (also taken from the pasted text, or from flags):
    Warnings: CaCO3, BaSO4      or  --warnings CaCO3,BaSO4   (--warnings none for an empty list)
    Acid dose: 12.3             or  --acid 12.3
Existing captured values are never overwritten unless --force is given. --dry-run shows what would be written.
"""
import argparse
import json
import re
import subprocess
import sys
from datetime import date
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from vontron_compare_scaling import CASE_DIR, compare_case  # noqa: E402

COLS = ("feed", "adjusted", "concentrate")
ROWS = {  # key -> label regex (matched at the start of a line, case-insensitive)
    "pH": r"ph",
    "TDS": r"tds",
    "HCO3": r"hco3",
    "CO3": r"co3",
    "CO2": r"co2",
    "LSI": r"lsi",
    "SDSI": r"s\s*&\s*dsi|sdsi|s\s*and\s*dsi",
    "CaSO4": r"caso4",
    "BaSO4": r"baso4",
    "SrSO4": r"srso4",
    "CaF2": r"caf2",
    "SiO2": r"sio2",
}
VALUE = re.compile(r"(?<![\w.])(N/?A|[-+−]?\d[\d,]*\.?\d*|[-+−]?\.\d+)\s*%?", re.IGNORECASE)


def find_case(name: str) -> Path:
    hits = [p for p in sorted(CASE_DIR.glob("*.json")) if p.stem == name]
    hits = hits or [p for p in sorted(CASE_DIR.glob("*.json")) if p.stem.startswith(name)]
    if len(hits) != 1:
        sys.exit(f"'{name}' matches {len(hits)} cases: {[p.stem for p in hits] or 'none'}")
    return hits[0]


def to_value(tok: str):
    if tok.upper().replace("/", "") == "NA":
        return "N/A"
    num = float(tok.replace(",", "").replace("−", "-"))
    return int(num) if num == int(num) and "." not in tok else num


def parse(text: str):
    """Return ({col: {key: value}}, warnings or None, acidDose or None, problems)."""
    cols = {c: {} for c in COLS}
    warnings = acid = None
    problems = []
    for raw in text.splitlines():
        line = raw.strip()
        if not line:
            continue
        m = re.match(r"warnings?\s*[:=]\s*(.*)$", line, re.IGNORECASE)
        if m:
            body = m.group(1).strip()
            warnings = [] if body.lower() in ("", "none", "-", "n/a") else [w for w in re.split(r"[,;/\s]+", body) if w]
            continue
        m = re.match(r"acid(?:\s*dose)?\s*[:=]\s*(.*)$", line, re.IGNORECASE)
        if m:
            nums = VALUE.findall(m.group(1))
            acid = to_value(nums[0]) if nums else None
            continue
        for key, pat in ROWS.items():
            m = re.match(rf"(?:{pat})(?![a-z0-9])\s*(?:\([^)]*\))?[\s:|=]*(.*)$", line, re.IGNORECASE)
            if not m:
                continue
            vals = [to_value(t) for t in VALUE.findall(m.group(1))]
            if len(vals) < 3:
                problems.append(f"{key}: found {len(vals)} value(s) in '{line}', need 3 (Feed, Adjusted, Concentrate)")
                break
            if len(vals) > 3:
                problems.append(f"{key}: {len(vals)} values in '{line}', using the first 3")
            for col, v in zip(COLS, vals[:3]):
                cols[col][key] = v
            break
    return cols, warnings, acid, problems


def read_text(args) -> str:
    if args.file:
        return Path(args.file).read_text(encoding="utf-8-sig")
    if args.stdin:
        print("Paste the Vontron table, then Ctrl+Z and Enter (Ctrl+D on Linux/Mac):", file=sys.stderr)
        return sys.stdin.read()
    try:
        out = subprocess.run(["powershell", "-NoProfile", "-Command", "Get-Clipboard -Raw"],
                             capture_output=True, text=True, check=True)
        return out.stdout
    except (OSError, subprocess.CalledProcessError):
        sys.exit("Could not read the clipboard; use --stdin or -f <file>.")


def captured_count(cap) -> int:
    v = cap["vontron"]
    return sum(1 for c in COLS for x in (v.get(c) or {}).values() if x is not None)


def list_cases():
    for p in sorted(CASE_DIR.glob("*.json")):
        cap = json.loads(p.read_text(encoding="utf-8"))
        n = captured_count(cap)
        state = "empty" if n == 0 else f"{n}/36 values"
        extra = "  (known issue)" if cap.get("knownIssue") else ""
        print(f"{p.stem:24} {state}{extra}")


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("case", nargs="?", help="case name or unique prefix, e.g. sc_08")
    ap.add_argument("-f", "--file", help="read the pasted table from this text file")
    ap.add_argument("--stdin", action="store_true", help="read the pasted table from stdin")
    ap.add_argument("--warnings", help="comma-separated warning names, or 'none'")
    ap.add_argument("--acid", type=float, help="acid dose shown by Vontron")
    ap.add_argument("--force", action="store_true", help="overwrite values that are already captured")
    ap.add_argument("--dry-run", action="store_true", help="parse and compare but do not write the file")
    ap.add_argument("--list", action="store_true", help="list cases and how much is captured")
    args = ap.parse_args()

    if args.list or not args.case:
        list_cases()
        return
    path = find_case(args.case)
    cap = json.loads(path.read_text(encoding="utf-8"))
    cols, warnings, acid, problems = parse(read_text(args))
    if args.warnings is not None:
        warnings = [] if args.warnings.lower() == "none" else [w for w in re.split(r"[,;\s]+", args.warnings) if w]
    if args.acid is not None:
        acid = args.acid

    found = sum(len(v) for v in cols.values())
    print(f"{path.stem}: parsed {found} values" + (f", warnings={warnings}" if warnings is not None else ""))
    for p in problems:
        print("  note:", p)
    missing = [f"{c} {k}" for c in COLS for k in ROWS if k not in cols[c]]
    if missing:
        print(f"  not in pasted text ({len(missing)}): " + ", ".join(missing[:12]) + (" ..." if len(missing) > 12 else ""))
    if not found:
        sys.exit("Nothing recognised. Each row needs a label (pH, TDS, HCO3, ...) followed by 3 values.")

    # Merge, refusing to clobber existing captures unless --force.
    v = cap["vontron"]
    skipped = []
    for c in COLS:
        v.setdefault(c, {})
        for k, val in cols[c].items():
            old = v[c].get(k)
            if old is not None and old != val and not args.force:
                skipped.append(f"{c} {k}: kept {old}, pasted {val}")
                continue
            v[c][k] = val
    if skipped:
        print("  kept existing values (use --force to overwrite):")
        for s in skipped:
            print("   ", s)
    if warnings is not None:
        v["warnings"] = warnings
    if acid is not None:
        v["acidDose"] = acid
    cap["capturedOn"] = str(date.today())

    if args.dry_run:
        print("Dry run: file not written.")
    else:
        path.write_text(json.dumps(cap, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
        print(f"Wrote {path}")

    checked, diffs = compare_case(path) if not args.dry_run else _compare_in_memory(cap, path)
    print(f"Compared {checked} values with our engine: {len(diffs)} difference(s)")
    for label, vont, ours, _ in diffs:
        print(f"  {label}: Vontron={vont} ours={ours}")
    if v.get("warnings") is None:
        print("  reminder: 'warnings' is still empty. Add the red-message names with --warnings (or 'none').")


def _compare_in_memory(cap, path):
    import tempfile
    with tempfile.TemporaryDirectory() as d:
        tmp = Path(d) / path.name
        tmp.write_text(json.dumps(cap), encoding="utf-8")
        return compare_case(tmp)


if __name__ == "__main__":
    main()
