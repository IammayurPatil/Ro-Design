"""Excel report (openpyxl). The "Report" sheet follows Vontron RO Design Software's design report block by block;
the other sheets hold the water analysis, the element detail and the notes. Numbers are stored as numbers."""
import io

from openpyxl import Workbook
from openpyxl.styles import Font, PatternFill
from openpyxl.utils import get_column_letter

from app.reports.common import REPORT_NOTES, calculate_all, element_detail_table, report_model, water_table

BOLD = Font(bold=True)
HEAD_FILL = PatternFill("solid", fgColor="E8EEFA")
RED = Font(color="B91C1C")
RED_BOLD = Font(color="B91C1C", bold=True)


def _put(ws, r, c, cell, bold=False):
    """Write one report cell: numeric cells keep their value and show the report's decimals."""
    if isinstance(cell, dict):
        x = ws.cell(r, c, cell["v"])
        x.number_format = "0" if cell["dp"] == 0 else "0." + "0" * cell["dp"]
    else:
        x = ws.cell(r, c, cell)
    if bold:
        x.font = BOLD
    return x


def _title(ws, r, text, unit_text=None):
    ws.cell(r, 1, text).font = BOLD
    if unit_text:
        ws.cell(r, 4, unit_text).font = BOLD
    return r + 1


def _table(ws, r, table):
    """Header row (bold, grey) then the rows. Returns the next free row."""
    for c, h in enumerate(table["head"], 1):
        x = ws.cell(r, c, h)
        x.font, x.fill = BOLD, HEAD_FILL
    r += 1 if table["head"] else 0
    for row in table["rows"]:
        for c, v in enumerate(row, 1):
            _put(ws, r, c, v)
        r += 1
    return r


def _report_sheet(ws, m):
    r = _title(ws, 1, "Project Information")
    p = m["project"]
    for a, b, c, d in (("Project Name:", p["name"], "Date:", p["date"]), ("Designed By:", p["designedBy"], "Company:", p["company"])):
        for col, v in enumerate((a, b, c, d), 1):
            ws.cell(r, col, v).font = BOLD
        r += 1
    unit = f"Unit: Flow {m['units']['flow']}, Pressure {m['units']['pressure']}, TDS {m['units']['tds']}"
    if not m["passes"]:
        r = _title(ws, r + 1, "System Summary")
        for t in m["errors"] or ["The design was not calculated."]:
            ws.cell(r, 1, t).font = RED
            r += 1
    for b in m["passes"]:
        n = b["pass"]
        r = _title(ws, r + 1, f"System Summary -- Pass {n}")
        items = b["summary"]
        for i in range(0, len(items), 2):
            for k, it in enumerate(items[i:i + 2]):
                _put(ws, r, 1 + 3 * k, it["label"])
                _put(ws, r, 2 + 3 * k, it["value"])
                _put(ws, r, 3 + 3 * k, it["unit"])
            r += 1
        if b["array"]:
            r = _table(ws, r + 1, {"head": [], "rows": b["array"]["rows"]})
        r = _title(ws, r + 1, f"Summary of All Stages -- Pass {n}", unit)
        r = _table(ws, r, b["stages"])
        r = _title(ws, r + 1, f"Ionic Summary -- Pass {n}", f"Unit: {m['units']['ions']}")
        r = _table(ws, r, b["ions"])
        r = _title(ws, r + 1, f"Array Details -- Pass {n}", unit)
        r = _table(ws, r, b["elements"])
        if b is m["passes"][-1]:  # the client's flux note and disclaimer, once, under the last Array Details table
            for t in m.get("note", []):
                ws.cell(r, 1, t).font = Font(size=8, color="575656")
                r += 1
    w = m["warnings"]
    n = w["passCount"]
    r = _title(ws, r + 1, f"Pass {n} RO System Warnings")
    if w["solubility"] is not None:
        ws.cell(r, 1, f"Pass {n} RO system Solubility Warnings").font = BOLD
        r += 1
        for t in w["solubility"] or ["None"]:
            ws.cell(r, 1, t).font = RED_BOLD if w["solubility"] else BOLD
            r += 1
    ws.cell(r, 1, f"Pass {n} RO system Design Warnings").font = BOLD
    r += 1
    for t in w["design"] or ["None"]:
        ws.cell(r, 1, ("Warning: " + t) if w["design"] else t).font = RED_BOLD if w["design"] else BOLD
        r += 1
    if m["scaling"]:
        r = _title(ws, r + 1, "Scaling Calculations")
        ws.cell(r, 1, m["scaling"]["caption"])
        _table(ws, r + 1, m["scaling"])


def _write(ws, rows, head=None, start_row=None):
    r = start_row or ws.max_row + (2 if ws.max_row > 1 else 0)
    if head:
        for c, v in enumerate(head, 1):
            cell = ws.cell(r, c, v)
            cell.font, cell.fill = BOLD, HEAD_FILL
        r += 1
    for row in rows:
        for c, v in enumerate(row, 1):
            ws.cell(r, c, v)
        r += 1
    return r


def _autosize(ws):
    for col in ws.columns:
        # long text lines (warnings, notes) must not stretch the column, they overflow into the empty cells on the right
        width = max((len(str(c.value)) for c in col if c.value is not None and len(str(c.value)) <= 28), default=8)
        ws.column_dimensions[get_column_letter(col[0].column)].width = min(max(width + 2, 10), 40)


def build(project: dict) -> bytes:
    res = calculate_all(project)
    wb = Workbook()

    ws = wb.active
    ws.title = "Report"
    _report_sheet(ws, report_model(project, res))

    ws = wb.create_sheet("Water Analysis")
    head, rows, totals = water_table(res)
    _write(ws, rows, head, start_row=1)
    _write(ws, totals + [["Temperature (°C)", project["water"]["temperatureC"]], ["pH", project["water"]["pH"]]])
    r = ws.max_row + 2
    for m in res["water"]["messages"]:
        ws.cell(r, 1, m["text"]).font = RED if m["level"] != "info" else Font()
        r += 1

    if res["design"]["engineOk"]:
        ws = wb.create_sheet("Element Detail")
        head, rows = element_detail_table(project, res)
        _write(ws, rows, head, start_row=1)

    ws = wb.create_sheet("Notes")
    _write(ws, [[line] for line in REPORT_NOTES + [m["text"] for m in res["messages"] if m["level"] == "info"]], start_row=1)

    for sheet in wb.worksheets:
        _autosize(sheet)
    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()
