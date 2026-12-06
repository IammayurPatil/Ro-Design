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
from reportlab.platypus import (HRFlowable, Image, KeepTogether, PageBreak, Paragraph, SimpleDocTemplate, Spacer,
                                Table, TableStyle)

from app.reports.common import (DISCLAIMER, REPORT_NOTE, calculate_all, cell_text, element_detail_table, report_model,
                                water_table)

# water theme (same family as the program's header and cards)
NAVY, OCEAN, TEAL = colors.HexColor("#052a40"), colors.HexColor("#0a4f6e"), colors.HexColor("#0e7c8f")
AQUA, ZEBRA, RULE = colors.HexColor("#dff0f7"), colors.HexColor("#f1f8fb"), colors.HexColor("#c5dbe6")
INK = colors.HexColor("#0a1f2c")

STYLES = getSampleStyleSheet()
BODY = STYLES["BodyText"]
H2 = STYLES["Heading2"].clone("h2w", textColor=NAVY, fontName="Helvetica-Bold")
H3 = STYLES["Heading3"].clone("h3w", textColor=OCEAN, fontName="Helvetica-Bold")
SMALL = BODY.clone("small", fontSize=8, leading=10)
RED = BODY.clone("red", textColor=colors.HexColor("#b91c1c"))
FEED_C, CONC_C = colors.HexColor("#1479c9"), colors.HexColor("#ea580c")
LINE_C = RULE

# report text styles (Vontron uses plain 9 pt Arial)
T = ParagraphStyle("t", parent=BODY, fontName="Helvetica", fontSize=8.5, leading=10.5, spaceBefore=0, spaceAfter=0,
                   textColor=INK)
TB = T.clone("tb", fontName="Helvetica-Bold")
TC = T.clone("tc", alignment=TA_CENTER)
TH = TB.clone("th", textColor=NAVY)
THC = TH.clone("thc", alignment=TA_CENTER)
WARN = T.clone("warn", leftIndent=2)
WARN_ITEM = T.clone("warnItem", leftIndent=10)
NOTE = T.clone("note", fontSize=7, leading=8.6, textColor=colors.HexColor("#4a6272"), spaceAfter=2)
GAP = 7 * mm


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
             ("ALIGN", (1, 0), (-1, -1), "RIGHT"), ("VALIGN", (0, 0), (-1, -1), "MIDDLE")]
    if head:
        style += [("BACKGROUND", (0, 0), (-1, 0), AQUA), ("TEXTCOLOR", (0, 0), (-1, 0), NAVY),
                  ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold")]
    t.setStyle(TableStyle(style))
    return t


def _lined(rows, widths_mm, head=None, style=T, head_style=None, bold_first=False):
    """Vontron's table look: no vertical lines, a thin rule under every row."""
    data = []
    if head:
        hs = head_style or (THC if style is TC else TH)
        data.append([_p(h, hs) for h in head])
    for r in rows:
        data.append([Paragraph(escape(cell_text(c)), TB if (bold_first and i == 0) else style) for i, c in enumerate(r)])
    t = Table(data, colWidths=[w * mm for w in widths_mm], repeatRows=1 if head else 0, hAlign="LEFT")
    st = [("LINEBELOW", (0, 0), (-1, -1), 0.4, RULE), ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
          ("ROWBACKGROUNDS", (0, 1 if head else 0), (-1, -1), [colors.white, ZEBRA]),
          ("TOPPADDING", (0, 0), (-1, -1), 2.2), ("BOTTOMPADDING", (0, 0), (-1, -1), 2.2),
          ("LEFTPADDING", (0, 0), (-1, -1), 3), ("RIGHTPADDING", (0, 0), (-1, -1), 3)]
    if head:
        st += [("BACKGROUND", (0, 0), (-1, 0), AQUA), ("LINEBELOW", (0, 0), (-1, 0), 1, TEAL)]
    t.setStyle(TableStyle(st))
    return t


def _heading(text, unit_text=None):
    """Bold block title, with the unit line to its right like Vontron."""
    cells = [[_p(text, TH)] + ([_p(unit_text, TB)] if unit_text else [])]
    t = Table(cells, colWidths=[72 * mm, 108 * mm] if unit_text else [180 * mm], hAlign="LEFT")
    t.setStyle(TableStyle([("LEFTPADDING", (0, 0), (-1, -1), 6), ("BOTTOMPADDING", (0, 0), (-1, -1), 3),
                           ("TOPPADDING", (0, 0), (-1, -1), 3), ("BACKGROUND", (0, 0), (-1, -1), AQUA),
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
    return [_lined(array["rows"], [42] + [26] * n)]


def _pass_page(model, block):
    n = block["pass"]
    story = _project_block(model["project"])
    story += [Spacer(1, GAP)] + _summary_block(n, block["summary"])
    if block["array"]:
        story += [Spacer(1, GAP)] + _array_block(block["array"])
    unit = _unit_line(model["units"])
    story += [Spacer(1, GAP), KeepTogether([
        _heading(f"Summary of All Stages -- Pass {n}", unit),
        _lined(block["stages"]["rows"], [14, 28, 12, 14, 18.7, 18.7, 18.7, 18.7, 18.7, 18.7],
               head=block["stages"]["head"], style=TC)])]
    ions = block["ions"]
    story += [Spacer(1, GAP), KeepTogether([_heading(f"Ionic Summary -- Pass {n}(ppm)"),
                                            _lined(ions["rows"], [28, 32, 38, 32, 38], head=ions["head"])])]
    el = block["elements"]
    story += [Spacer(1, GAP), KeepTogether([
        _heading(f"Array Details -- Pass {n}", unit),
        _lined(el["rows"], [22] + [26] * 6, head=el["head"], style=TC)])]
    if block is model["passes"][-1]:  # the client's flux note and disclaimer, once, under the last Array Details table
        story += [Spacer(1, 2.5 * mm)] + [Paragraph(escape(t), NOTE) for t in model.get("note", REPORT_NOTE)]
    return story


def _warnings_block(model):
    w = model["warnings"]
    n = w["passCount"]
    lines = [_heading(f"{n} Pass RO System Warnings")]
    if w["solubility"] is not None:
        lines.append(Paragraph(f"{n} pass RO system Solubility Warnings", WARN))
        lines += [Paragraph(escape(t), WARN) for t in w["solubility"]] or [Paragraph("None", WARN_ITEM)]
        lines.append(Spacer(1, 4 * mm))
    lines.append(Paragraph(f"{n} pass RO system Design Warnings", WARN))
    lines += [Paragraph(escape("Warning: " + t), WARN_ITEM) for t in w["design"]] or [Paragraph("None", WARN_ITEM)]
    return lines


def _scaling_block(scaling):
    return [HRFlowable(width="100%", thickness=0.5, color=LINE_C, spaceBefore=4 * mm, spaceAfter=1.5 * mm),
            KeepTogether([_heading("Scaling Calculations"), _p(scaling["caption"], T), Spacer(1, 1.5 * mm),
                          _lined(scaling["rows"], [42, 33, 33, 33], head=scaling["head"])])]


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
    """Own page: the System configuration drawing, as the program shows it, in a framed box."""
    iw, ih = ImageReader(io.BytesIO(png)).getSize()
    w = 176 * mm
    h = w * ih / iw
    if h > 205 * mm:  # very tall systems: fit the height instead
        h = 205 * mm
        w = h * iw / ih
    frame = Table([[Image(io.BytesIO(png), width=w, height=h)]], colWidths=[180 * mm], hAlign="LEFT")
    frame.setStyle(TableStyle([("BOX", (0, 0), (-1, -1), 0.8, RULE), ("BACKGROUND", (0, 0), (-1, -1), colors.white),
                               ("ALIGN", (0, 0), (-1, -1), "CENTER"), ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
                               ("TOPPADDING", (0, 0), (-1, -1), 4), ("BOTTOMPADDING", (0, 0), (-1, -1), 4)]))
    return [PageBreak(), _heading("System Configuration"), Spacer(1, 3 * mm), frame]


def _saturation_chart(res):
    cols = res["scaling"]["columns"]
    names = ["CaSO4", "BaSO4", "SrSO4", "CaF2", "SiO2"]
    feed = [cols["feed"][n] or 0 for n in names]
    conc = [cols["concentrate"][n] or 0 for n in names]
    d = Drawing(170 * mm, 70 * mm)
    ch = VerticalBarChart()
    ch.x, ch.y, ch.width, ch.height = 15 * mm, 10 * mm, 140 * mm, 50 * mm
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
    lg.x, lg.y = 20 * mm, 67 * mm
    lg.alignment, lg.columnMaximum, lg.fontSize = "right", 1, 7
    lg.colorNamePairs = [(FEED_C, "Feed"), (CONC_C, "Concentrate")]
    d.add(lg)
    d.add(String(0, 67 * mm, "Saturation %", fontSize=8))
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
    d = Drawing(170 * mm, 65 * mm)
    lp = LinePlot()
    lp.x, lp.y, lp.width, lp.height = 15 * mm, 10 * mm, 140 * mm, 45 * mm
    lp.data = [pts_flux, pts_p]
    lp.lines[0].strokeColor, lp.lines[1].strokeColor = FEED_C, CONC_C
    d.add(lp)
    lg = Legend()
    lg.x, lg.y = 20 * mm, 62 * mm
    lg.alignment, lg.columnMaximum, lg.fontSize = "right", 1, 7
    lg.colorNamePairs = [(FEED_C, "Flux (gfd)"), (CONC_C, "Feed pressure (bar)")]
    d.add(lg)
    d.add(String(0, 62 * mm, "Per-element profile", fontSize=8))
    return d


def _appendix(project, res):
    s = [PageBreak(), Paragraph("Appendix", H2), Paragraph("Water analysis", H3)]
    head, rows, totals = water_table(res)
    s.append(_table(head, rows, [30 * mm, 35 * mm, 35 * mm, 35 * mm]))
    s.append(Spacer(1, 3 * mm))
    s.append(_table(None, totals, [45 * mm, 35 * mm], 9))
    s.append(Paragraph(f"Temperature {project['water']['temperatureC']} °C, pH {project['water']['pH']}", BODY))
    for m in res["water"]["messages"]:
        s.append(Paragraph(escape(m["text"]), RED if m["level"] != "info" else BODY))
    s.append(Spacer(1, 4 * mm))
    s.append(KeepTogether([Paragraph("Scaling charts", H3), _saturation_chart(res)]))
    if res["design"]["engineOk"]:
        head, rows = element_detail_table(project, res)
        s += [Paragraph("Element detail", H3), _table(head, rows, font=6.5)]
        chart = _profile_chart(res)
        if chart:
            s.append(KeepTogether([Spacer(1, 4 * mm), chart]))
    s.append(Paragraph("Notes and disclaimer", H3))
    for line in DISCLAIMER + [m["text"] for m in res["messages"] if m["level"] == "info"]:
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
        for i, block in enumerate(model["passes"]):
            if i:
                story.append(PageBreak())
            story += _pass_page(model, block)
    else:  # the engine could not run: say why instead of printing empty tables
        story += _project_block(model["project"]) + [Spacer(1, GAP), _heading("System Summary")]
        story += [Paragraph(escape(t), RED) for t in model["errors"]] or [Paragraph("The design was not calculated.", RED)]
    story += [Spacer(1, GAP)] + _warnings_block(model)
    if model["scaling"]:
        story += _scaling_block(model["scaling"])
    if diagram:
        story += _diagram_block(diagram)
    story += _appendix(project, res)
    doc.build(story, onFirstPage=header_footer, onLaterPages=header_footer)
    return buf.getvalue()
