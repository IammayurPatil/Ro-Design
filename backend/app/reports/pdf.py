"""PDF report (ReportLab, A4). The first pages follow Vontron RO Design Software's design report block by block;
the system configuration picture, water analysis, charts and the disclaimer come after them. The look follows the
program's water theme (ocean header band, aqua table heads, zebra rows)."""
import base64
import binascii
import io
from xml.sax.saxutils import escape

from reportlab.graphics.charts.barcharts import VerticalBarChart
from reportlab.graphics.charts.legends import Legend
from reportlab.graphics.charts.lineplots import LinePlot
from reportlab.graphics.shapes import Drawing, Line, String
from reportlab.lib import colors
from reportlab.lib.enums import TA_CENTER
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.lib.utils import ImageReader
from reportlab.platypus import (CondPageBreak, HRFlowable, Image, KeepTogether, Paragraph, SimpleDocTemplate,
                                Spacer, Table, TableStyle)

from app.reports.common import (REPORT_NOTE, REPORT_NOTES, calculate_all, cell_text, element_detail_table, report_model,
                                water_table)

# water theme (same family as the program's header and cards)
NAVY, OCEAN, TEAL = colors.HexColor("#052a40"), colors.HexColor("#0a4f6e"), colors.HexColor("#0e7c8f")
AQUA, ZEBRA, RULE = colors.HexColor("#dff0f7"), colors.HexColor("#f1f8fb"), colors.HexColor("#c5dbe6")
INK = colors.HexColor("#0a1f2c")

STYLES = getSampleStyleSheet()
BODY = STYLES["BodyText"].clone("bodyw", fontSize=8, leading=10, spaceBefore=3)
H2 = STYLES["Heading2"].clone("h2w", textColor=NAVY, fontName="Helvetica-Bold",
                              fontSize=11, leading=13, spaceBefore=6, spaceAfter=2)
H3 = STYLES["Heading3"].clone("h3w", textColor=OCEAN, fontName="Helvetica-Bold",
                              fontSize=9, leading=11, spaceBefore=5, spaceAfter=3)
SMALL = BODY.clone("small", fontSize=7, leading=8.6)
RED = BODY.clone("red", textColor=colors.HexColor("#b91c1c"))
FEED_C, CONC_C = colors.HexColor("#1479c9"), colors.HexColor("#ea580c")
LINE_C = RULE

# report text styles (Vontron uses plain 9 pt Arial)
T = ParagraphStyle("t", parent=BODY, fontName="Helvetica", fontSize=7.5, leading=9, spaceBefore=0, spaceAfter=0,
                   textColor=INK)
TB = T.clone("tb", fontName="Helvetica-Bold")
TC = T.clone("tc", alignment=TA_CENTER)
TH = TB.clone("th", textColor=NAVY)
THC = TH.clone("thc", alignment=TA_CENTER)
WARN = T.clone("warn", leftIndent=2)
WARN_ITEM = T.clone("warnItem", leftIndent=10)
NOTE = T.clone("note", fontSize=6.5, leading=7.8, textColor=colors.HexColor("#4a6272"), spaceAfter=2)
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
    story += _titled(_heading(f"Ionic Summary -- Pass {n}(ppm)"),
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
    lines = [_heading(f"{n} Pass RO System Warnings")]
    if w["solubility"] is not None:
        lines.append(Paragraph(f"{n} pass RO system Solubility Warnings", WARN))
        lines += [Paragraph(escape(t), WARN) for t in w["solubility"]] or [Paragraph("None", WARN_ITEM)]
        lines.append(Spacer(1, 2 * mm))
    lines.append(Paragraph(f"{n} pass RO system Design Warnings", WARN))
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


def _saturation_chart(res):
    cols = res["scaling"]["columns"]
    names = ["CaSO4", "BaSO4", "SrSO4", "CaF2", "SiO2"]
    feed = [cols["feed"][n] or 0 for n in names]
    conc = [cols["concentrate"][n] or 0 for n in names]
    d = Drawing(170 * mm, 56 * mm)
    ch = VerticalBarChart()
    ch.x, ch.y, ch.width, ch.height = 15 * mm, 7 * mm, 140 * mm, 40 * mm
    ch.data = [feed, conc]
    ch.categoryAxis.categoryNames = names
    top = max(feed + conc + [100]) * 1.1
    ch.valueAxis.valueMin, ch.valueAxis.valueMax = 0, top
    ch.bars[0].fillColor, ch.bars[1].fillColor = FEED_C, CONC_C
    d.add(ch)
    y100 = ch.y + ch.height * 100 / top
    d.add(Line(ch.x, y100, ch.x + ch.width, y100, strokeColor=colors.red, strokeDashArray=[3, 2]))
    d.add(String(ch.x + ch.width + 2, y100 - 3, "100%", fontSize=7, fillColor=colors.red))
    lg = Legend()
    lg.x, lg.y = 40 * mm, 54 * mm
    lg.alignment, lg.columnMaximum, lg.fontSize = "right", 1, 7
    lg.colorNamePairs = [(FEED_C, "Feed"), (CONC_C, "Concentrate")]
    d.add(lg)
    d.add(String(0, 52 * mm, "Saturation %", fontSize=8))
    return d


def _profile_chart(res):
    pts_flux, pts_p = [], []
    i = 0
    for ps in res["design"]["passes"]:
        for st in ps["stages"]:
            for e in st.get("elements", []):
                i += 1
                pts_flux.append((i, e["fluxGfd"]))
                pts_p.append((i, e["feedPressure"]))
    if len(pts_flux) < 2:
        return None
    d = Drawing(170 * mm, 52 * mm)
    lp = LinePlot()
    lp.x, lp.y, lp.width, lp.height = 15 * mm, 7 * mm, 140 * mm, 36 * mm
    lp.data = [pts_flux, pts_p]
    lp.lines[0].strokeColor, lp.lines[1].strokeColor = FEED_C, CONC_C
    d.add(lp)
    lg = Legend()
    lg.x, lg.y = 40 * mm, 50 * mm
    lg.alignment, lg.columnMaximum, lg.fontSize = "right", 1, 7
    lg.colorNamePairs = [(FEED_C, "Flux (gfd)"), (CONC_C, "Feed pressure (bar)")]
    d.add(lg)
    d.add(String(0, 48 * mm, "Per-element profile", fontSize=8))
    return d


# column widths of the 12 element detail columns (180 mm in total), wider where the column title is long
ELEMENT_DETAIL_MM = [9, 10, 12, 17, 21, 16, 13, 16, 18, 13, 19, 16]


def _appendix(project, res):
    head, rows, totals = water_table(res)
    side = [_table(None, totals, [38 * mm, 30 * mm], 7.5),
            Paragraph(f"Temperature {project['water']['temperatureC']} °C, pH {project['water']['pH']}", BODY)]
    side += [Paragraph(escape(m["text"]), RED if m["level"] != "info" else BODY) for m in res["water"]["messages"]]
    both = Table([[_table(head, rows, [22 * mm, 28 * mm, 28 * mm, 24 * mm], 7), side]], colWidths=[108 * mm, 72 * mm], hAlign="LEFT")
    both.setStyle(TableStyle([("VALIGN", (0, 0), (-1, -1), "TOP"), ("LEFTPADDING", (0, 0), (-1, -1), 0),
                              ("RIGHTPADDING", (0, 0), (-1, -1), 0), ("TOPPADDING", (0, 0), (-1, -1), 0)]))
    s = [CondPageBreak(95 * mm), Paragraph("Appendix", H2), Paragraph("Water analysis", H3), both]
    s.append(KeepTogether([Paragraph("Scaling charts", H3), _saturation_chart(res)]))
    if res["design"]["engineOk"]:
        head, rows = element_detail_table(project, res)
        s += [CondPageBreak(30 * mm), Paragraph("Element detail", H3), _table(head, rows, [w * mm for w in ELEMENT_DETAIL_MM], 6)]
        chart = _profile_chart(res)
        if chart:
            s.append(KeepTogether([Spacer(1, 2 * mm), chart]))
    s.append(Paragraph("Notes", H3))
    for line in REPORT_NOTES + [m["text"] for m in res["messages"] if m["level"] == "info"]:
        s.append(Paragraph(escape(line), SMALL))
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
    # water drop mark
    cx, cy = left_margin() + 4 * mm, top - 10.5 * mm
    canvas.setFillColor(colors.HexColor("#7dd3fc"))
    p = canvas.beginPath()
    p.moveTo(cx, cy + 4.2 * mm)
    p.curveTo(cx + 3.6 * mm, cy - 0.4 * mm, cx + 3.2 * mm, cy - 3.8 * mm, cx, cy - 3.8 * mm)
    p.curveTo(cx - 3.2 * mm, cy - 3.8 * mm, cx - 3.6 * mm, cy - 0.4 * mm, cx, cy + 4.2 * mm)
    canvas.drawPath(p, stroke=0, fill=1)


def left_margin():
    return 15 * mm


def build(project: dict, diagram_png=None) -> bytes:
    res = calculate_all(project)
    diagram = decode_diagram(diagram_png)
    model = report_model(project, res)
    info = project["project"]
    buf = io.BytesIO()
    left = 15 * mm

    def header_footer(canvas, doc):
        canvas.saveState()
        _band(canvas)
        canvas.setFont("Helvetica-Bold", 15)
        canvas.setFillColor(colors.white)
        canvas.drawString(left + 11 * mm, A4[1] - 12 * mm, "RO System Design Report")
        canvas.setStrokeColor(TEAL)
        canvas.setLineWidth(1.2)
        canvas.line(left, 14 * mm, A4[0] - left, 14 * mm)
        canvas.setFillColor(OCEAN)
        canvas.setFont("Helvetica", 7)
        canvas.drawCentredString(A4[0] / 2, 9 * mm, f"Page {doc.page}")
        canvas.restoreState()

    doc = SimpleDocTemplate(buf, pagesize=A4, leftMargin=left, rightMargin=left, topMargin=29 * mm,
                            bottomMargin=18 * mm, title=f"RO Design Report - {info.get('name') or 'Project'}")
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
