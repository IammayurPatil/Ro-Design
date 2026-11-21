"""PDF report (ReportLab, A4). The first pages follow Vontron RO Design Software's design report block by block;
the water analysis, charts and the disclaimer come after them in an appendix."""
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
from reportlab.platypus import (HRFlowable, KeepTogether, PageBreak, Paragraph, SimpleDocTemplate, Spacer, Table,
                                TableStyle)

from app.reports.common import (DISCLAIMER, calculate_all, cell_text, element_detail_table, report_model,
                                water_table)

STYLES = getSampleStyleSheet()
H2, H3, BODY = STYLES["Heading2"], STYLES["Heading3"], STYLES["BodyText"]
SMALL = BODY.clone("small", fontSize=8, leading=10)
RED = BODY.clone("red", textColor=colors.HexColor("#b91c1c"))
FEED_C, CONC_C = colors.HexColor("#2563eb"), colors.HexColor("#ea580c")
TITLE_C = colors.HexColor("#1d4ed8")
LINE_C = colors.HexColor("#444444")

# report text styles (Vontron uses plain 9 pt Arial)
T = ParagraphStyle("t", parent=BODY, fontName="Helvetica", fontSize=8.5, leading=10.5, spaceBefore=0, spaceAfter=0)
TB = T.clone("tb", fontName="Helvetica-Bold")
TC = T.clone("tc", alignment=TA_CENTER)
WARN = T.clone("warn", leftIndent=2)
WARN_ITEM = T.clone("warnItem", leftIndent=10)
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
    style = [("FONTSIZE", (0, 0), (-1, -1), font), ("GRID", (0, 0), (-1, -1), 0.25, colors.grey),
             ("ALIGN", (1, 0), (-1, -1), "RIGHT"), ("VALIGN", (0, 0), (-1, -1), "MIDDLE")]
    if head:
        style += [("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#e5e7eb")),
                  ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold")]
    t.setStyle(TableStyle(style))
    return t


def _lined(rows, widths_mm, head=None, style=T, head_style=None, bold_first=False):
    """Vontron's table look: no vertical lines, a thin rule under every row."""
    data = []
    if head:
        data.append([_p(h, head_style or style) for h in head])
    for r in rows:
        data.append([Paragraph(escape(cell_text(c)), TB if (bold_first and i == 0) else style) for i, c in enumerate(r)])
    t = Table(data, colWidths=[w * mm for w in widths_mm], repeatRows=1 if head else 0, hAlign="LEFT")
    t.setStyle(TableStyle([("LINEBELOW", (0, 0), (-1, -1), 0.5, LINE_C), ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
                           ("TOPPADDING", (0, 0), (-1, -1), 2.2), ("BOTTOMPADDING", (0, 0), (-1, -1), 2.2),
                           ("LEFTPADDING", (0, 0), (-1, -1), 2), ("RIGHTPADDING", (0, 0), (-1, -1), 2)]))
    return t


def _heading(text, unit_text=None):
    """Bold block title, with the unit line to its right like Vontron."""
    cells = [[_p(text, TB)] + ([_p(unit_text, TB)] if unit_text else [])]
    t = Table(cells, colWidths=[72 * mm, 108 * mm] if unit_text else [180 * mm], hAlign="LEFT")
    t.setStyle(TableStyle([("LEFTPADDING", (0, 0), (-1, -1), 2), ("BOTTOMPADDING", (0, 0), (-1, -1), 3),
                           ("TOPPADDING", (0, 0), (-1, -1), 0)]))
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


def build(project: dict) -> bytes:
    res = calculate_all(project)
    model = report_model(project, res)
    info = project["project"]
    buf = io.BytesIO()
    left = 15 * mm

    def header_footer(canvas, doc):
        canvas.saveState()
        canvas.setFont("Helvetica-Bold", 15)
        canvas.setFillColor(TITLE_C)
        canvas.drawRightString(A4[0] - left, A4[1] - 17 * mm, "RO System Design Report")
        canvas.setStrokeColor(LINE_C)
        canvas.setLineWidth(0.5)
        canvas.line(left, A4[1] - 22 * mm, A4[0] - left, A4[1] - 22 * mm)
        canvas.line(left, 14 * mm, A4[0] - left, 14 * mm)
        canvas.setFillColor(colors.grey)
        canvas.setFont("Helvetica", 7)
        canvas.drawCentredString(A4[0] / 2, 9 * mm, f"Page {doc.page}")
        canvas.restoreState()

    doc = SimpleDocTemplate(buf, pagesize=A4, leftMargin=left, rightMargin=left, topMargin=27 * mm,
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
    story += _appendix(project, res)
    doc.build(story, onFirstPage=header_footer, onLaterPages=header_footer)
    return buf.getvalue()
