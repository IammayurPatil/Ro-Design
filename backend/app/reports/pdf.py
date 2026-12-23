"""PDF report (ReportLab, A4). The first pages follow Vontron RO Design Software's design report block by block;
the system configuration picture, water analysis, charts and the disclaimer come after them. The look follows the
program's water theme (ocean header band, aqua table heads, zebra rows)."""
import base64
import binascii
import io
import math
from datetime import datetime
from xml.sax.saxutils import escape

from reportlab.graphics.charts.barcharts import VerticalBarChart
from reportlab.graphics.charts.legends import Legend
from reportlab.graphics.charts.linecharts import HorizontalLineChart
from reportlab.graphics.shapes import Drawing, Line, String
from reportlab.graphics.widgets.markers import makeMarker
from reportlab.lib import colors
from reportlab.lib.enums import TA_CENTER
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.lib.pdfencrypt import StandardEncryption
from reportlab.lib.utils import ImageReader
from reportlab.platypus import (CondPageBreak, Flowable, HRFlowable, Image, KeepTogether, Paragraph, SimpleDocTemplate,
                                Spacer, Table, TableStyle)

from app.calc.units import pressure_from_bar
from app.reports.logo_data import LOGO_ASPECT, LOGO_PNG_B64
from app.reports.common import (PDF_DISCLAIMER, PDF_OWNER_PASSWORD, PDF_PASSWORD, REPORT_NOTE, calculate_all,
                                cell_text, design_units, element_detail_table, report_model, water_table)

# the colours of the program (the LEXCRU logo): navy, green and lime on white
NAVY, OCEAN, TEAL = colors.HexColor("#134094"), colors.HexColor("#1b52b6"), colors.HexColor("#0aa537")
AQUA, ZEBRA, RULE = colors.HexColor("#e8eefa"), colors.HexColor("#f4f7fb"), colors.HexColor("#dde4ef")
INK = colors.HexColor("#16203a")

STYLES = getSampleStyleSheet()
BODY = STYLES["BodyText"].clone("bodyw", fontSize=8, leading=10, spaceBefore=3)
H2 = STYLES["Heading2"].clone("h2w", textColor=NAVY, fontName="Helvetica-Bold",
                              fontSize=11, leading=13, spaceBefore=6, spaceAfter=2)
H3 = STYLES["Heading3"].clone("h3w", textColor=OCEAN, fontName="Helvetica-Bold",
                              fontSize=9, leading=11, spaceBefore=5, spaceAfter=3)
DISCLAIMER = BODY.clone("disclaimer", fontName="Helvetica-Bold", fontSize=9, leading=11.5)
DISCLAIMER_TITLE = H3.clone("disclaimerTitle", fontSize=16, leading=19, spaceBefore=6, spaceAfter=0)  # the word "Disclaimer"
RED = BODY.clone("red", textColor=colors.HexColor("#b91c1c"))
FEED_C, CONC_C = colors.HexColor("#134094"), colors.HexColor("#0aa537")
# ion composition: the same groups and colours as the Dashboard chart
ION_GROUPS = [(name, ions, colors.HexColor(c)) for name, ions, c in [
    ("Na", ["Na"], "#134094"), ("Cl", ["Cl"], "#0aa537"), ("Ca", ["Ca"], "#0b2a63"), ("Mg", ["Mg"], "#afca05"),
    ("HCO3", ["HCO3"], "#5a85d1"), ("SO4", ["SO4"], "#067a2c"), ("SiO2", ["SiO2"], "#a9bfe8"),
    ("Other", ["K", "Ba", "Sr", "NH4", "B", "CO3", "F", "NO3"], "#8c8b8b")]]
LINE_C = RULE

# report text styles (Vontron uses plain 9 pt Arial)
T = ParagraphStyle("t", parent=BODY, fontName="Helvetica", fontSize=7.5, leading=9, spaceBefore=0, spaceAfter=0,
                   textColor=INK)
TB = T.clone("tb", fontName="Helvetica-Bold")
TC = T.clone("tc", alignment=TA_CENTER)
TH = TB.clone("th", textColor=NAVY)
THC = TH.clone("thc", alignment=TA_CENTER)
WARN = TB.clone("warn", leftIndent=2)
WARN_ITEM = TB.clone("warnItem", leftIndent=10)
NOTE = T.clone("note", fontSize=6.5, leading=7.8, textColor=colors.HexColor("#575656"), spaceAfter=2)
GAP = 3 * mm
WIDTH = 180 * mm  # printable width of the A4 page


def _p(text, style=T):
    return Paragraph(escape(text), style)


def _fmt(v):  # appendix tables
    if v is None:
        return "—"
    if isinstance(v, float):
        return f"{v:,.2f}" if abs(v) < 1e6 else f"{v:.3e}"
    return str(v)


def _table(head, rows, col_widths=None, font=8):
    data = ([head] if head else []) + [[_fmt(c) for c in r] for r in rows]
    t = Table(data, colWidths=col_widths, repeatRows=1 if head else 0, hAlign="LEFT")
    style = [("FONTSIZE", (0, 0), (-1, -1), font), ("TEXTCOLOR", (0, 0), (-1, -1), INK),
             ("LINEBELOW", (0, 0), (-1, -1), 0.4, RULE), ("BOX", (0, 0), (-1, -1), 0.6, RULE),
             ("ROWBACKGROUNDS", (0, 1 if head else 0), (-1, -1), [colors.white, ZEBRA]),
             ("ALIGN", (1, 0), (-1, -1), "RIGHT"), ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
             ("LEADING", (0, 0), (-1, -1), font * 1.2),
             ("TOPPADDING", (0, 0), (-1, -1), 1.2), ("BOTTOMPADDING", (0, 0), (-1, -1), 1.8)]
    if head:
        style += [("BACKGROUND", (0, 0), (-1, 0), AQUA), ("TEXTCOLOR", (0, 0), (-1, 0), NAVY),
                  ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold")]
    t.setStyle(TableStyle(style))
    return t


def _lined(rows, widths_mm, head=None, style=T, head_style=None, bold_first=False, full_width=True):
    """Vontron's table look: no vertical lines, a thin rule under every row."""
    data = []
    if head:
        hs = head_style or (THC if style is TC else TH)
        data.append([_p(h, hs) for h in head])
    for r in rows:
        data.append([Paragraph(escape(cell_text(c)), TB if (bold_first and i == 0) else style) for i, c in enumerate(r)])
    scale = WIDTH / (sum(widths_mm) * mm) if full_width else 1  # the widths give the proportions of the columns
    t = Table(data, colWidths=[w * mm * scale for w in widths_mm], repeatRows=1 if head else 0, hAlign="LEFT")
    st = [("LINEBELOW", (0, 0), (-1, -1), 0.4, RULE), ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
          ("ROWBACKGROUNDS", (0, 1 if head else 0), (-1, -1), [colors.white, ZEBRA]),
          ("TOPPADDING", (0, 0), (-1, -1), 1), ("BOTTOMPADDING", (0, 0), (-1, -1), 1.6),
          ("LEFTPADDING", (0, 0), (-1, -1), 3), ("RIGHTPADDING", (0, 0), (-1, -1), 3)]
    if head:
        st += [("BACKGROUND", (0, 0), (-1, 0), AQUA), ("LINEBELOW", (0, 0), (-1, 0), 1, TEAL)]
    t.setStyle(TableStyle(st))
    return t


def _heading(text, unit_text=None):
    """Bold block title, with the unit line to its right like Vontron."""
    cells = [[_p(text, TH)] + ([_p(unit_text, TB)] if unit_text else [])]
    t = Table(cells, colWidths=[72 * mm, 108 * mm] if unit_text else [180 * mm], hAlign="LEFT")
    t.setStyle(TableStyle([("LEFTPADDING", (0, 0), (-1, -1), 6), ("BOTTOMPADDING", (0, 0), (-1, -1), 2.5),
                           ("TOPPADDING", (0, 0), (-1, -1), 1.5), ("BACKGROUND", (0, 0), (-1, -1), AQUA),
                           ("LINEBEFORE", (0, 0), (0, 0), 3, TEAL), ("VALIGN", (0, 0), (-1, -1), "MIDDLE")]))
    return t


def _unit_line(units):
    return f"Unit: Flow {units['flow']}, Pressure {units['pressure']}, TDS {units['tds']}"


def _project_block(proj):
    rows = [["Project Name:", proj["name"], "Date:", proj["date"]],
            ["Designed By:", proj["designedBy"], "Company:", proj["company"]]]
    return [_heading("Project Information"), _lined(rows, [30, 48, 28, 44], style=TB)]


def _summary_block(pass_no, items):
    rows = []
    for i in range(0, len(items), 2):
        pair = items[i:i + 2] + [{"label": "", "value": "", "unit": ""}] * (2 - len(items[i:i + 2]))
        rows.append([c for it in pair for c in (it["label"], it["value"], it["unit"])])
    return [_heading(f"System Summary -- Pass {pass_no}"), _lined(rows, [42, 15, 11, 40, 50, 22])]


def _array_block(array):
    n = len(array["rows"][0]) - 1
    return [_lined(array["rows"], [42] + [26] * n, full_width=False)]


def _titled(title, table, rows):
    """A block title and its table. A short table stays whole; a long one may continue on the next page (its column
    heads repeat), so that no large gap is left at the foot of a page."""
    if rows <= 10:
        return [Spacer(1, GAP), KeepTogether([title, table])]
    return [Spacer(1, GAP), CondPageBreak(30 * mm), title, table]


def _pass_page(model, block):
    n = block["pass"]
    story = _project_block(model["project"]) if block is model["passes"][0] else [Spacer(1, GAP), CondPageBreak(60 * mm)]
    story += [Spacer(1, GAP)] + _summary_block(n, block["summary"])
    if block["array"]:
        story += [Spacer(1, GAP)] + _array_block(block["array"])
    unit = _unit_line(model["units"])
    stages = block["stages"]
    story += _titled(_heading(f"Summary of All Stages -- Pass {n}", unit),
                     _lined(stages["rows"], [14, 28, 12, 14, 18.7, 18.7, 18.7, 18.7, 18.7, 18.7], head=stages["head"], style=TC),
                     len(stages["rows"]))
    ions = block["ions"]
    story += _titled(_heading(f"Ionic Summary -- Pass {n}", f"Unit: {model['units']['ions']}"),
                     _lined(ions["rows"], [28, 32, 38, 32, 38], head=ions["head"]), len(ions["rows"]))
    el = block["elements"]
    story += _titled(_heading(f"Array Details -- Pass {n}", unit),
                     _lined(el["rows"], [22] + [26] * 6, head=el["head"], style=TC), len(el["rows"]))
    if block is model["passes"][-1]:  # the client's flux note and disclaimer, once, under the last Array Details table
        story += [Spacer(1, 1.5 * mm)] + [Paragraph(escape(t), NOTE) for t in model.get("note", REPORT_NOTE)]
    return story


def _warnings_block(model):
    w = model["warnings"]
    n = w["passCount"]
    lines = [_heading(f"Pass {n} RO System Warnings")]
    if w["solubility"] is not None:
        lines.append(Paragraph(f"Pass {n} RO system Solubility Warnings", WARN))
        lines += [Paragraph(escape(t), WARN) for t in w["solubility"]] or [Paragraph("None", WARN_ITEM)]
        lines.append(Spacer(1, 2 * mm))
    lines.append(Paragraph(f"Pass {n} RO system Design Warnings", WARN))
    lines += [Paragraph(escape("Warning: " + t), WARN_ITEM) for t in w["design"]] or [Paragraph("None", WARN_ITEM)]
    return lines


def _scaling_block(scaling):
    return [HRFlowable(width="100%", thickness=0.5, color=LINE_C, spaceBefore=2 * mm, spaceAfter=1.5 * mm),
            _heading("Scaling Calculations"), _p(scaling["caption"], T), Spacer(1, 1.5 * mm),
            _lined(scaling["rows"], [42, 33, 33, 33], head=scaling["head"])]


MAX_DIAGRAM_BYTES = 8 * 1024 * 1024
PNG_MAGIC = bytes([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A])


def decode_diagram(data) -> bytes | None:
    """The system configuration picture sent by the browser (PNG, base64 or a data: URL). Anything that is not a
    reasonable PNG is ignored, so a bad picture never stops the report."""
    if not data:
        return None
    if isinstance(data, str):
        try:
            raw = base64.b64decode(data.split(",", 1)[1] if data.startswith("data:") else data, validate=False)
        except (binascii.Error, ValueError, IndexError):
            return None
    else:
        raw = bytes(data)
    if len(raw) > MAX_DIAGRAM_BYTES or not raw.startswith(PNG_MAGIC):
        return None
    try:
        ImageReader(io.BytesIO(raw)).getSize()
    except Exception:  # corrupt image
        return None
    return raw


def _diagram_block(png: bytes):
    """The System configuration drawing, as the program shows it, in a framed box."""
    iw, ih = ImageReader(io.BytesIO(png)).getSize()
    w = 176 * mm
    h = w * ih / iw
    if h > 130 * mm:  # very tall systems: fit the height instead
        h = 130 * mm
        w = h * iw / ih
    frame = Table([[Image(io.BytesIO(png), width=w, height=h)]], colWidths=[180 * mm], hAlign="LEFT")
    frame.setStyle(TableStyle([("BOX", (0, 0), (-1, -1), 0.8, RULE), ("BACKGROUND", (0, 0), (-1, -1), colors.white),
                               ("ALIGN", (0, 0), (-1, -1), "CENTER"), ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
                               ("TOPPADDING", (0, 0), (-1, -1), 4), ("BOTTOMPADDING", (0, 0), (-1, -1), 4)]))
    return [Spacer(1, GAP), KeepTogether([_heading("System Configuration"), Spacer(1, 2 * mm), frame])]


def _data_label(v) -> str:
    """Short text for a data label, written like on the Dashboard: the bigger the number, the fewer decimals."""
    if v == 0:
        return "0"
    a = abs(v)
    return f"{v:,.{0 if a >= 100 else 1 if a >= 10 else 2}f}"


def _nice_axis(values, from_zero=True, intervals=10, headroom=0.1, headroom_top=None):
    """(min, max, step, decimals) of a value axis, the same rule as frontend/src/utils/axis.ts: the range follows
    the data and the ticks are round numbers. Bars start at 0; a line chart fits its data."""
    nums = [v for v in values if v is not None and math.isfinite(v)]
    lo, hi = (min(nums), max(nums)) if nums else (0, 0)
    positive = lo >= 0
    if from_zero:
        lo, hi = min(lo, 0), max(hi, 0)
    else:  # never zoom in so far that rounding noise looks like a change
        least = max(abs(lo), abs(hi)) * 0.05
        if hi - lo < least:
            lo, hi = (lo + hi - least) / 2, (lo + hi + least) / 2
    span = (hi - lo) or 1
    bottom = 0 if from_zero and lo == 0 else lo - headroom * span
    if positive:
        bottom = max(bottom, 0)
    top = 0 if from_zero and hi == 0 and lo < 0 else hi + (headroom if headroom_top is None else headroom_top) * span
    rough = ((top - bottom) or 1) / intervals
    magnitude = 10 ** math.floor(math.log10(rough))
    step = next(m for m in (1, 2, 2.5, 5, 10) if m * magnitude >= rough * (1 - 1e-9)) * magnitude
    decimals = next((d for d in range(8) if abs(step * 10 ** d - round(step * 10 ** d)) <= 1e-6), 8)
    first = math.floor(bottom / step + 1e-9)
    last = max(math.ceil(top / step - 1e-9), first + 1)
    return round(first * step, decimals), round(last * step, decimals), step, decimals


def _set_axis(axis, fitted, suffix=""):
    """Apply a _nice_axis result to a reportlab value axis."""
    lo, hi, step, decimals = fitted
    axis.valueMin, axis.valueMax, axis.valueStep = lo, hi, step
    axis.labelTextFormat = lambda v: f"{v:,.{decimals}f}{suffix}"


def _chart_drawing(title, height, legend=None):
    """An empty drawing with the chart title and, below it, the legend."""
    d = Drawing(170 * mm, height)
    d.add(String(0, height - 3 * mm, title, fontName="Helvetica-Bold", fontSize=8, fillColor=INK))
    if legend:
        lg = Legend()
        lg.x, lg.y = 15 * mm, height - 6 * mm
        lg.alignment, lg.columnMaximum, lg.fontSize, lg.deltax = "right", 1, 7, 12
        lg.dx, lg.dy = 6, 6
        lg.colorNamePairs = legend
        d.add(lg)
    return d


def _bar_chart(title, names, feed, conc, limits=None):
    """Feed and concentrate side by side, every bar with its value. A missing value (None) has no bar.
    limits (one per name) are drawn as a dashed line over the bars."""
    legend = [(FEED_C, "Feed"), (CONC_C, "Concentrate")] + ([(colors.red, "Limit")] if limits else [])
    d = _chart_drawing(title, 58 * mm, legend)
    ch = VerticalBarChart()
    ch.x, ch.y, ch.width, ch.height = 15 * mm, 6 * mm, 140 * mm, 41 * mm
    ch.data = [feed, conc]
    ch.categoryAxis.categoryNames = names
    ch.categoryAxis.labelAxisMode = "low"  # names stay at the bottom when a value is negative
    ch.categoryAxis.labels.fontSize = ch.valueAxis.labels.fontSize = 7
    # the limits are part of the range, so that their line is always visible; headroom is for the bar labels
    _set_axis(ch.valueAxis, _nice_axis(feed + conc + (limits or []), headroom=0.12), "%" if limits else "")
    ch.bars[0].fillColor, ch.bars[1].fillColor = FEED_C, CONC_C
    ch.barLabelFormat = _data_label
    ch.barLabels.fontSize, ch.barLabels.fillColor, ch.barLabels.nudge = 6.5, INK, 5
    d.add(ch)
    if limits:
        step = ch.width / len(names)
        ys = [ch.y + ch.height * (v - ch.valueAxis.valueMin) / (ch.valueAxis.valueMax - ch.valueAxis.valueMin)
              for v in limits]
        for i, (y, v) in enumerate(zip(ys, limits)):
            x = ch.x + i * step
            d.add(Line(x, y, x + step, y, strokeColor=colors.red, strokeDashArray=[3, 2]))
            if i and ys[i - 1] != y:  # join the steps when the salts have different limits
                d.add(Line(x, ys[i - 1], x, y, strokeColor=colors.red, strokeDashArray=[3, 2]))
        d.add(String(ch.x + ch.width + 2, ys[-1] - 3, f"{limits[-1]:g}%", fontSize=7, fillColor=colors.red))
    return d


def _saturation_chart(res):
    cols = res["scaling"]["columns"]
    names = ["CaSO4", "BaSO4", "SrSO4", "CaF2", "SiO2"]
    return _bar_chart("Saturation %, Feed vs Concentrate", names, [cols["feed"][n] or 0 for n in names],
                      [cols["concentrate"][n] or 0 for n in names],
                      limits=[res["scaling"]["status"][n]["limit"] for n in names])


def _index_chart(res):
    cols = res["scaling"]["columns"]
    keys = ["LSI", "SDSI"]
    feed = [cols["feed"][k] for k in keys]
    if all(v is None for v in feed):
        return Paragraph("LSI and S&amp;DSI: N/A, no calcium or bicarbonate in the water (no CaCO3 scaling risk).", BODY)
    return _bar_chart("LSI and S&DSI, Feed vs Concentrate", ["LSI", "S&DSI"], feed, [cols["concentrate"][k] for k in keys])


def _ion_composition_chart(res):
    """Stacked ions per stream: a value in every segment tall enough to hold it, the total above each bar."""
    design = res["design"]
    ok = design["engineOk"]
    streams = [("Feed", res["water"]["ionsMgL"]),
               ("Concentrate", design["system"]["concentrateIons"] if ok else res["scaling"]["columns"]["concentrate"]["ions"]),
               ("Permeate", design["system"]["permeateIons"] if ok else None)]
    streams = [(name, ions) for name, ions in streams if ions]
    values = [[sum(ions.get(k, 0) for k in group) for _, ions in streams] for _, group, _ in ION_GROUPS]
    totals = [sum(col) for col in zip(*values)]
    axis = _nice_axis(totals)
    top = axis[1]
    d = _chart_drawing("Ion composition (mg/L)", 70 * mm, [(c, name) for name, _, c in ION_GROUPS])
    ch = VerticalBarChart()
    ch.x, ch.y, ch.width, ch.height = 15 * mm, 6 * mm, 155 * mm, 53 * mm
    ch.data = values
    ch.categoryAxis.style = "stacked"
    ch.categoryAxis.categoryNames = [name for name, _ in streams]
    ch.categoryAxis.labels.fontSize = ch.valueAxis.labels.fontSize = 7
    _set_axis(ch.valueAxis, axis)
    for i, (_, _, colour) in enumerate(ION_GROUPS):
        ch.bars[i].fillColor, ch.bars[i].strokeColor, ch.bars[i].strokeWidth = colour, colors.white, 0.5
    d.add(ch)
    slot = ch.width / len(streams)
    for j, total in enumerate(totals):
        x, base = ch.x + (j + 0.5) * slot, ch.y
        for row in values:
            h = ch.height * row[j] / top
            if row[j] and h >= 7.5:  # points: room for one line of text
                d.add(String(x, base + h / 2 - 2.2, _data_label(row[j]), textAnchor="middle", fontName="Helvetica-Bold",
                             fontSize=6.5, fillColor=colors.white))
            base += h
        d.add(String(x, base + 3, _data_label(total), textAnchor="middle", fontName="Helvetica-Bold", fontSize=7, fillColor=INK))
    return d


def _line_chart(title, names, values, colour):
    """One value per element, written above its point (upright when there are many elements)."""
    crowded = len(values) > 14
    d = _chart_drawing(title, 52 * mm)
    ch = HorizontalLineChart()
    ch.x, ch.width = 15 * mm, 155 * mm
    ch.y = 12 * mm if crowded else 6 * mm
    ch.height = 46 * mm - ch.y
    ch.data = [values]
    ch.categoryAxis.categoryNames = names
    ch.categoryAxis.labels.fontSize = ch.valueAxis.labels.fontSize = 6.5
    _set_axis(ch.valueAxis, _nice_axis(values, from_zero=False, intervals=8, headroom=0.15,
                                       headroom_top=0.45 if crowded else 0.25))
    ch.lines[0].strokeColor, ch.lines[0].strokeWidth = colour, 1.5
    ch.lines[0].symbol = makeMarker("FilledCircle", size=4, fillColor=colour, strokeColor=colour)
    ch.lineLabelFormat = _data_label
    ch.lineLabels.fontSize, ch.lineLabels.fillColor = 6.5, INK
    if crowded:
        ch.categoryAxis.labels.angle, ch.categoryAxis.labels.boxAnchor = 90, "e"
        ch.lineLabels.angle, ch.lineLabels.boxAnchor, ch.lineLabels.dy = 90, "w", 5
    else:
        ch.lineLabels.boxAnchor, ch.lineLabels.dy = "s", 4
    d.add(ch)
    return d


def _profile_charts(project, res):
    """Flux and feed pressure of every element, as two charts (the two have different units)."""
    pu = design_units(project)[1]
    passes = res["design"]["passes"]
    elements = [((f"P{ps['pass']}-" if len(passes) > 1 else "") + f"S{st['stage']}-E{e['position']}", e)
                for ps in passes for st in ps["stages"] for e in st.get("elements", [])]
    if not elements:
        return []
    names = [name for name, _ in elements]
    return [_line_chart("Flux per element (gfd)", names, [e["fluxGfd"] for _, e in elements], FEED_C),
            _line_chart(f"Feed pressure per element ({pu})", names,
                        [pressure_from_bar(e["feedPressure"], pu) for _, e in elements], CONC_C)]


# column widths of the 12 element detail columns (180 mm in total), wider where the column title is long
ELEMENT_DETAIL_MM = [9, 10, 12, 17, 21, 16, 13, 16, 18, 13, 19, 16]


class _FitDisclaimer(Flowable):
    """The disclaimer block. It is kept on the page where the report ends: when the room left there is short, the
    text is set a little smaller (down to MIN_SIZE) instead of being pushed onto a page of its own."""
    MAX_SIZE, MIN_SIZE = 9.0, 7.0

    def __init__(self):
        super().__init__()
        self._parts, self._heights = [], []

    def _build(self, size):
        text = DISCLAIMER.clone("disclaimerFit", fontSize=size, leading=round(size * 1.28, 2))
        return [Paragraph("Disclaimer", DISCLAIMER_TITLE),
                HRFlowable(width="100%", thickness=1.5, color=NAVY, spaceBefore=1 * mm, spaceAfter=1 * mm),  # its underline
                Paragraph(escape(PDF_DISCLAIMER), text)]

    def wrap(self, avail_width, avail_height):
        size = self.MAX_SIZE
        while True:
            parts = self._build(size)
            heights = [part.wrap(avail_width, avail_height)[1] for part in parts]
            # a fixed small allowance for the paragraph spacing that wrap() does not report
            total = sum(heights) + DISCLAIMER_TITLE.spaceBefore + 2
            if total <= avail_height or size <= self.MIN_SIZE:
                break
            size = max(self.MIN_SIZE, size - 0.25)
        if total > avail_height:  # does not fit even when small: go to the next page, where it is set at full size
            parts = self._build(self.MAX_SIZE)
            heights = [part.wrap(avail_width, avail_height)[1] for part in parts]
            total = sum(heights) + DISCLAIMER_TITLE.spaceBefore + 2
        self._parts, self._heights, self.width, self.height = parts, heights, avail_width, total
        return avail_width, total

    def draw(self):
        y = self.height - DISCLAIMER_TITLE.spaceBefore
        for part, height in zip(self._parts, self._heights):
            y -= height
            part.drawOn(self.canv, 0, y)


def _appendix(project, res):
    head, rows, totals = water_table(res)
    water = project["water"]
    conditions = [["pH", water["pH"]], ["Temperature (°C)", water["temperatureC"]]]
    side = [_table(None, conditions + totals, [38 * mm, 30 * mm], 7.5)]
    side += [Paragraph(escape(m["text"]), RED if m["level"] != "info" else BODY) for m in res["water"]["messages"]]
    both = Table([[_table(head, rows, [22 * mm, 28 * mm, 28 * mm, 24 * mm], 7), side]], colWidths=[108 * mm, 72 * mm], hAlign="LEFT")
    both.setStyle(TableStyle([("VALIGN", (0, 0), (-1, -1), "TOP"), ("LEFTPADDING", (0, 0), (-1, -1), 0),
                              ("RIGHTPADDING", (0, 0), (-1, -1), 0), ("TOPPADDING", (0, 0), (-1, -1), 0)]))
    s = [CondPageBreak(95 * mm), Paragraph("Appendix", H2), Paragraph("Water analysis", H3), both]
    s.append(KeepTogether([Paragraph("Scaling charts", H3), _saturation_chart(res)]))
    s.append(KeepTogether([Spacer(1, 3 * mm), _index_chart(res)]))
    s.append(KeepTogether([Spacer(1, 3 * mm), _ion_composition_chart(res)]))
    if res["design"]["engineOk"]:
        s += [KeepTogether([Spacer(1, 3 * mm), chart]) for chart in _profile_charts(project, res)]
        head, rows = element_detail_table(project, res)
        s += [CondPageBreak(30 * mm), Paragraph("Element detail", H3), _table(head, rows, [w * mm for w in ELEMENT_DETAIL_MM], 6)]
    s.append(_FitDisclaimer())
    return s


def _band(canvas):
    """Header band: deep-water gradient look (navy base, teal glow, two soft waves) like the program's header."""
    w, top, h = A4[0], A4[1], 21 * mm
    canvas.setFillColor(NAVY)
    canvas.rect(0, top - h, w, h, stroke=0, fill=1)
    canvas.setFillColor(OCEAN)
    p = canvas.beginPath()
    p.moveTo(w * 0.35, top - h)
    p.lineTo(w * 0.55, top)
    p.lineTo(w, top)
    p.lineTo(w, top - h)
    p.close()
    canvas.drawPath(p, stroke=0, fill=1)
    canvas.setFillColor(TEAL)
    canvas.setFillAlpha(0.55)
    p = canvas.beginPath()
    p.moveTo(w * 0.72, top - h)
    p.lineTo(w * 0.85, top)
    p.lineTo(w, top)
    p.lineTo(w, top - h)
    p.close()
    canvas.drawPath(p, stroke=0, fill=1)
    canvas.setFillColor(colors.white)
    for k, (alpha, amp, base) in enumerate([(0.10, 2.2 * mm, 5.5 * mm), (0.14, 1.6 * mm, 3 * mm)]):
        canvas.setFillAlpha(alpha)
        p = canvas.beginPath()
        y0 = top - h + base
        p.moveTo(0, top - h)
        p.lineTo(0, y0)
        x, seg = 0.0, w / 4
        for i in range(4):  # a repeating wave built from bezier arcs
            up = 1 if (i + k) % 2 == 0 else -1
            p.curveTo(x + seg * 0.35, y0 + up * amp * 1.4, x + seg * 0.65, y0 - up * amp * 1.4, x + seg, y0)
            x += seg
        p.lineTo(w, top - h)
        p.close()
        canvas.drawPath(p, stroke=0, fill=1)
    canvas.setFillAlpha(1)
    _logo(canvas)


_LOGO = None


def _logo_image():
    global _LOGO
    if _LOGO is None:
        _LOGO = ImageReader(io.BytesIO(base64.b64decode(LOGO_PNG_B64)))
    return _LOGO


def _logo(canvas):
    """The LEXCRU INDUSTRIAL logo on a white rounded plate (its dark letters need a light ground), centred in the band."""
    band = 21 * mm
    plate_h = 15 * mm
    pad = 2 * mm
    logo_h = plate_h - 2 * pad
    logo_w = logo_h * LOGO_ASPECT
    x, y = left_margin(), A4[1] - band + (band - plate_h) / 2
    canvas.setFillColor(colors.white)
    canvas.roundRect(x, y, logo_w + 2 * pad, plate_h, 2 * mm, stroke=0, fill=1)
    canvas.drawImage(_logo_image(), x + pad, y + pad, width=logo_w, height=logo_h, mask=None)


def left_margin():
    return 15 * mm


COMPANY = "LX-Lexcru"  # the faint watermark across every page; the header shows the logo
WATERMARK = COMPANY
FOOTER_NOTE = "Confidential report"


def download_stamp(value: str | None) -> str:
    """Date and time of the download for the footer: the user's own time as the browser sent it (ISO format), or this
    computer's time when it sent none."""
    try:
        when = datetime.fromisoformat(value)
    except (TypeError, ValueError):
        when = datetime.now()
    return when.strftime("%d-%m-%Y %H:%M:%S")


def _watermark(canvas):
    """Large faint text across the page."""
    canvas.saveState()
    canvas.translate(A4[0] / 2, A4[1] / 2)
    canvas.rotate(45)
    canvas.setFillColor(OCEAN)
    canvas.setFillAlpha(0.08)
    canvas.setFont("Helvetica-Bold", 100)
    canvas.drawCentredString(0, -35, WATERMARK)
    canvas.restoreState()


class _ReportDoc(SimpleDocTemplate):
    def afterPage(self):
        # drawn after the page content: underneath it, the filled table rows would hide the watermark
        _watermark(self.canv)


def build(project: dict, diagram_png=None, downloaded_at: str | None = None, protect: bool = False) -> bytes:
    """The report as PDF bytes. `protect=True` encrypts it: it then opens only with PDF_PASSWORD."""
    res = calculate_all(project)
    diagram = decode_diagram(diagram_png)
    model = report_model(project, res)
    info = project["project"]
    buf = io.BytesIO()
    left = 15 * mm
    stamp = download_stamp(downloaded_at)

    def header_footer(canvas, doc):
        canvas.saveState()
        _band(canvas)
        canvas.setFont("Helvetica-Bold", 15)
        canvas.setFillColor(colors.white)
        canvas.drawRightString(A4[0] - left, A4[1] - 12 * mm, "RO System Design Report")
        canvas.setStrokeColor(TEAL)
        canvas.setLineWidth(1.2)
        canvas.line(left, 14 * mm, A4[0] - left, 14 * mm)
        canvas.setFillColor(OCEAN)
        canvas.setFont("Helvetica", 7)
        canvas.drawString(left, 9 * mm, f"Downloaded: {stamp}")
        canvas.drawCentredString(A4[0] / 2, 9 * mm, FOOTER_NOTE)
        canvas.drawRightString(A4[0] - left, 9 * mm, f"Page {doc.page}")
        canvas.restoreState()

    encryption = StandardEncryption(PDF_PASSWORD, ownerPassword=PDF_OWNER_PASSWORD, canPrint=1, canModify=0, canCopy=1,
                                    canAnnotate=0, strength=128) if protect else None
    doc = _ReportDoc(buf, pagesize=A4, leftMargin=left, rightMargin=left, topMargin=29 * mm,
                     bottomMargin=18 * mm, title=f"RO Design Report - {info.get('name') or 'Project'}",
                     encrypt=encryption)
    story = []
    if model["passes"]:
        for block in model["passes"]:
            story += _pass_page(model, block)
    else:  # the engine could not run: say why instead of printing empty tables
        story += _project_block(model["project"]) + [Spacer(1, GAP), _heading("System Summary")]
        story += [Paragraph(escape(t), RED) for t in model["errors"]] or [Paragraph("The design was not calculated.", RED)]
    closing = _warnings_block(model) + (_scaling_block(model["scaling"]) if model["scaling"] else [])
    story += [Spacer(1, GAP), KeepTogether(closing)]  # short blocks: warnings and the scaling table stay on one page
    if diagram:
        story += _diagram_block(diagram)
    story += _appendix(project, res)
    doc.build(story, onFirstPage=header_footer, onLaterPages=header_footer)
    return buf.getvalue()
