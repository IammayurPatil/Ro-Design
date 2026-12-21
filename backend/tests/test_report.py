"""The report follows Vontron's design report block by block (PDF, Excel and the data the Report page draws)."""
import copy
import io
import json

import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.reports import pdf as pdf_report
from app.reports import xlsx as xlsx_report
from app.reports.common import PDF_PASSWORD, cell_text, report_model
from vontron_compare_design import CASE_DIR

client = TestClient(app)
CASE = CASE_DIR / "design_01_default_1element.json"  # LP22-8040, one element, the case of Vontron's Design_scale_report.pdf

# the row labels of Vontron's report, in its order (Design_scale_report.pdf)
SUMMARY_LABELS_PASS_1 = ["Feed Flow to Stage 1", "Permeate Flow", "Raw Water Flow to System", "Recovery", "Feed Pressure",
                         "Feed Temp", "Feed TDS", "Number of Elements", "Total Active Area", "Average System Flux",
                         "Fouling Factor", "Water Type", "Power", "Specific Energy", "Chem.Dose", "Ion Exchange Softening", "Feed pH"]
ION_ROWS = ["Na", "Ca", "Mg", "K", "Ba", "Sr", "NH4", "Cl", "CO3", "HCO3", "F", "NO3", "SO4", "SiO2", "CO2", "Boron", "TDS", "pH"]
SCALING_ROWS = ["pH", "TDS", "HCO3", "CO3", "CO2", "LSI", "Stiff&Davis Index", "CaSO4 Saturation %",
                "BaSO4 Saturation %", "SrSO4 Saturation %", "CaF2 Saturation %", "SiO2 Saturation %"]


def project_from_case(path=CASE, passes=1):
    inp = json.loads(path.read_bytes().decode("utf-8"))["input"]
    design = copy.deepcopy(inp["design"])
    for _ in range(passes - 1):
        design["passes"].append(copy.deepcopy(design["passes"][0]))
    return {"project": {"name": "RO_1T_H", "date": "2026-11-16", "designedBy": "Untitled", "company": "Untitled"},
            "water": inp["water"], "scaling": inp.get("scaling") or {}, "design": design, "results": {}}


def texts(table):
    return [[cell_text(c) for c in row] for row in table["rows"]]


def test_one_pass_model_has_vontron_blocks_in_order():
    m = report_model(project_from_case())
    assert m["project"] == {"name": "RO_1T_H", "date": "16-11-2026", "designedBy": "Untitled", "company": "Untitled"}
    assert len(m["passes"]) == 1
    p = m["passes"][0]
    assert [i["label"] for i in p["summary"]] == SUMMARY_LABELS_PASS_1
    assert p["stages"]["head"] == ["Stage", "Model", "#PV", "#Elem", "FeedFlow", "FeedPress", "ConcFlow", "ConcPress",
                                   "PermFlow", "PermTDS"]
    assert texts(p["stages"])[0][:4] == ["1-1", "LP22-8040", "1", "1"]
    assert p["ions"]["head"] == ["Ions (mg/L)", "Raw Water", "Adjusted Water", "Concentrate", "Back-end Permeate"]
    assert [r[0] for r in p["ions"]["rows"]] == ION_ROWS
    assert p["elements"]["head"] == ["Element", "Recovery", "PermFlow", "PermTDS", "FeedFlow", "FeedTDS", "FeedPressure"]
    assert texts(p["elements"])[0][0] == "1-1"
    assert [r[0] for r in m["scaling"]["rows"]] == SCALING_ROWS
    assert m["warnings"]["passCount"] == 1
    assert m["warnings"]["solubility"] == [  # the three Vontron prints for this water at 70% recovery
        f"{x} Saturation limits  exceeded ,Antiscalants may be required or change your system design."
        for x in ("CaCO3/LSI", "BaSO4", "CaF2")]
    assert [r[0] for r in p["array"]["rows"]] == ["Array", "Elements Model", "No.of PV", "Elements per PV",
                                                  "Element total no.", "Boostpump pressure", "Permeate back pressure"]
    pv, per_pv, total = (p["array"]["rows"][i][1:] for i in (2, 3, 4))
    assert total == [int(a) * int(b) for a, b in zip(pv, per_pv)]


def test_numbers_print_like_vontron():
    p = report_model(project_from_case())["passes"][0]
    s = {i["label"]: cell_text(i["value"]) for i in p["summary"]}
    assert s["Feed TDS"] == "813.0"  # 813.05 prints as 813.0 (printf rounding of the binary value), as in Vontron
    assert s["Feed Temp"] == "25.0" and s["Fouling Factor"] == "0.85" and s["Number of Elements"] == "1"
    assert s["Total Active Area"] == "400.0" and s["Chem.Dose"] == "0.00" and s["Ion Exchange Softening"] == "No"
    assert [i["unit"] for i in p["summary"]][:7] == ["gpm", "gpm", "gpm", "%", "psi", "C", "ppm"]
    assert [i["unit"] for i in p["summary"]][13:15] == ["KWh/kgal", "ppm"]
    assert texts(p["elements"])[0][1] == "0.15"  # element recovery is a fraction with two decimals
    raw = {r[0]: cell_text(r[1]) for r in p["ions"]["rows"]}
    assert raw["Na"] == "129.2" and raw["Boron"] == "0.0" and raw["CO2"] == "13.0" and raw["TDS"] == "813.0"


def test_raw_water_column_equals_vontrons_on_every_captured_case():
    """The feed-side ion columns are plain input data, so they must equal Vontron's printed values exactly."""
    checked = 0
    for path in sorted(CASE_DIR.glob("design_*.json")):
        cap = json.loads(path.read_bytes().decode("utf-8"))
        if not (cap.get("vontron") or {}).get("passes"):
            continue
        m = report_model(project_from_case(path))
        for blk, vp in zip(m["passes"], cap["vontron"]["passes"]):
            rows = {r[0]: r for r in blk["ions"]["rows"]}
            for name, cols in vp["ions"].items():
                for col in ("Raw Water", "Adjusted Water"):
                    if col in cols and name in rows:
                        checked += 1
                        assert cell_text(rows[name][blk["ions"]["head"].index(col)]) == f"{cols[col]:.1f}", (path.stem, name, col)
    assert checked > 100


def test_second_pass_block_is_shorter_like_vontrons():
    m = report_model(project_from_case(passes=2))
    first, second = m["passes"]
    assert len(first["summary"]) == 17 and len(second["summary"]) == 12  # no Power / Specific Energy / Chem.Dose / Softening
    assert second["array"] is None
    assert second["ions"]["head"][-1] == "Permeate"
    assert texts(second["stages"])[0][0] == "2-1"
    assert m["warnings"]["passCount"] == 2
    assert m["warnings"]["solubility"] is None and m["scaling"] is None  # one-pass systems only, as in Vontron


def test_engine_error_gives_a_report_without_tables():
    p = project_from_case()
    p["design"]["passes"][0]["stages"][0]["elementModel"] = "XLP12-8040"  # datasheet test conditions still missing
    m = report_model(p)
    assert m["passes"] == [] and m["errors"]
    assert pdf_report.build(p)[:5] == b"%PDF-"  # the PDF says why instead of printing empty tables


def test_report_data_endpoint_matches_the_model():
    p = project_from_case()
    r = client.post("/api/report/data", json=p)
    assert r.status_code == 200
    body = r.json()
    assert body["passes"][0]["summary"][0]["label"] == "Feed Flow to Stage 1"
    assert body["project"]["date"] == "16-11-2026"


def test_pdf_reads_back_with_the_vontron_parser(tmp_path):
    """Our PDF must parse with the parser written for Vontron's PDF into the same structure as the saved capture."""
    pytest.importorskip("fitz")
    from vontron_parse_design_report import parse_report

    pdf = tmp_path / "ours.pdf"
    pdf.write_bytes(pdf_report.build(project_from_case()))
    ours = parse_report(pdf)
    saved = json.loads(CASE.read_bytes().decode("utf-8"))["vontron"]
    a, b = ours["passes"][0], saved["passes"][0]
    assert sorted(a["summary"]) == sorted(b["summary"])
    assert [s["id"] for s in a["stages"]] == [s["id"] for s in b["stages"]]
    a["ions"].pop("pH")  # our extra row, not in the saved capture
    assert list(a["ions"]) == list(b["ions"])
    assert [e["id"] for e in a["elements"]] == [e["id"] for e in b["elements"]]
    for s in a["stageConfig"]:  # our extra row, not in the saved capture
        assert s.pop("elementTotal") == s["pv"] * s["elementsPerPV"]
    assert a["stageConfig"] == b["stageConfig"]
    assert ours["warnings"] == saved["warnings"]
    assert list(ours["scaling"]) == list(saved["scaling"])
    assert ours["units"] == saved["units"]
    for key in ("feedFlowStage1", "rawWaterFlow", "feedTempC", "foulingFactor", "totalActiveArea", "numberOfElements"):
        assert a["summary"][key] == b["summary"][key], key  # values that do not depend on the fitted engine


def test_xlsx_report_sheet_keeps_numbers_as_numbers():
    from openpyxl import load_workbook

    wb = load_workbook(io.BytesIO(xlsx_report.build(project_from_case())))
    assert wb.sheetnames == ["Report", "Water Analysis", "Element Detail", "Notes"]
    ws = wb["Report"]
    cells = {c.value: c for row in ws.iter_rows() for c in row if c.value is not None}
    assert "System Summary -- Pass 1" in cells and "Scaling Calculations" in cells
    label = cells["Feed Temp"]
    value = ws.cell(label.row, label.column + 1)
    assert value.value == 25.0 and value.number_format == "0.0"
    tds = ws.cell(cells["Feed TDS"].row, cells["Feed TDS"].column + 1)
    assert isinstance(tds.value, float) and abs(tds.value - 813.05) < 1e-6  # stored exactly, shown as 813.0


def _png(w=600, h=300):
    from PIL import Image
    buf = io.BytesIO()
    Image.new("RGB", (w, h), (20, 130, 190)).save(buf, "PNG")
    return buf.getvalue()


def test_pdf_includes_the_system_configuration_picture():
    import base64
    p = project_from_case()
    plain = pdf_report.build(p)
    with_img = pdf_report.build(p, "data:image/png;base64," + base64.b64encode(_png()).decode())
    assert with_img[:5] == b"%PDF-" and len(with_img) > len(plain)
    import fitz
    assert sum(len(pg.get_images()) for pg in fitz.open(stream=with_img)) == 1
    assert sum(len(pg.get_images()) for pg in fitz.open(stream=plain)) == 0


@pytest.mark.parametrize("bad", ["", "not base64 at all!!", "data:image/png;base64,AAAA", None])
def test_pdf_ignores_a_bad_picture(bad):
    p = project_from_case()
    assert pdf_report.decode_diagram(bad) is None
    assert pdf_report.build(p, bad)[:5] == b"%PDF-"


def test_pdf_route_accepts_the_picture():
    import base64
    body = {**project_from_case(), "diagramPng": base64.b64encode(_png()).decode()}
    r = TestClient(app).post("/api/report/pdf", json=body)
    assert r.status_code == 200 and r.content[:5] == b"%PDF-"


def test_client_note_sits_under_the_last_array_details_table():
    from app.reports.common import REPORT_NOTE
    m = report_model(project_from_case())
    assert m["note"] == REPORT_NOTE and REPORT_NOTE[0].startswith("Permeate Flux reported by LX")
    import fitz
    text = "".join(pg.get_text() for pg in fitz.open(stream=pdf_report.build(project_from_case())))
    assert "ACTIVE membrane area" in text and text.index("Array Details") < text.index("ACTIVE membrane area") < text.index("Pass RO System Warnings")


def test_reports_carry_the_closing_notes_and_never_name_the_reference_software():
    """The Report page and the PDF end with the disclaimer (no notes); the Excel file keeps the neutral notes; no
    report output names the reference software."""
    import fitz
    import openpyxl
    from app.reports.common import PDF_DISCLAIMER, REPORT_NOTES
    project = project_from_case()
    model = report_model(project)
    assert "notes" not in model and model["disclaimer"] == PDF_DISCLAIMER  # the page ends with the disclaimer only
    pdf_text = " ".join(p.get_text() for p in fitz.open(stream=pdf_report.build(project), filetype="pdf"))
    words = " ".join(pdf_text.split())
    assert "Disclaimer Information provided is offered in good faith" in words
    assert PDF_DISCLAIMER[-60:].split()[-1] in words and REPORT_NOTES[0][:60] not in words
    wb = openpyxl.load_workbook(io.BytesIO(xlsx_report.build(project)))
    xlsx_text = " ".join(str(v) for ws in wb for row in ws.iter_rows(values_only=True) for v in row if v)
    assert REPORT_NOTES[0] in xlsx_text
    for text in (json.dumps(model), pdf_text, xlsx_text):
        assert "vontron" not in text.lower()


def test_every_page_has_the_footer_and_the_watermark():
    fitz = pytest.importorskip("fitz")
    body = {**project_from_case(), "downloadedAt": "2026-03-09T14:05:07"}
    r = client.post("/api/report/pdf", json=body)
    assert r.status_code == 200
    doc = fitz.open(stream=r.content, filetype="pdf")
    assert doc.authenticate(PDF_PASSWORD)  # the downloaded file is locked
    pages = list(doc)
    for number, page in enumerate(pages, 1):
        text = page.get_text()
        for part in ("Downloaded: 09-03-2026 14:05:07", "Confidential report", f"Page {number}", "LX-Lexcru"):
            assert part in text, (number, part)
        assert "RODESIGN" not in text, number


@pytest.mark.parametrize("bad", [None, "", "yesterday"])
def test_download_time_falls_back_to_the_server_clock(bad):
    from datetime import datetime
    stamp = datetime.strptime(pdf_report.download_stamp(bad), "%d-%m-%Y %H:%M:%S")
    assert abs((datetime.now() - stamp).total_seconds()) < 5


def test_chart_axes_follow_the_data_with_round_steps():
    """Same cases as frontend/src/test/axis.test.ts."""
    assert pdf_report._nice_axis([0.15, 34.5, 85], intervals=10) == (0, 100, 10, 0)
    assert pdf_report._nice_axis([1477.8, 7309.3])[:3] == (0, 9000, 1000)
    assert pdf_report._nice_axis([1.65, 1.85]) == (0, 2.25, 0.25, 2)
    assert pdf_report._nice_axis([101, 118.2], from_zero=False, intervals=8)[:2] == (95, 120)
    lo, hi, _, _ = pdf_report._nice_axis([-0.52, 1.2])
    assert lo < -0.52 and hi > 1.2
    for flat in ([0, 0], [None], [12, 12]):
        lo, hi, step, _ = pdf_report._nice_axis(flat, from_zero=False)
        assert hi > lo and step > 0


def test_disclaimer_stays_on_the_last_page_when_little_room_is_left():
    """With ~45 mm free the disclaimer is set a little smaller on that page instead of starting a new page."""
    import io
    from reportlab.lib.pagesizes import A4
    from reportlab.lib.units import mm
    from reportlab.platypus import SimpleDocTemplate, Spacer
    fitz = pytest.importorskip("fitz")

    def pages(free_mm):
        buf = io.BytesIO()
        frame_h = A4[1] - 29 * mm - 18 * mm - 12  # minus the frame's own 6 pt padding top and bottom
        story = [Spacer(1, frame_h - free_mm * mm), pdf_report._FitDisclaimer()]
        SimpleDocTemplate(buf, pagesize=A4, leftMargin=15 * mm, rightMargin=15 * mm, topMargin=29 * mm,
                          bottomMargin=18 * mm).build(story)
        return list(fitz.open(stream=buf.getvalue(), filetype="pdf"))

    assert len(pages(45)) == 1  # fits, set smaller
    assert len(pages(30)) == 2  # too little room even when small: the whole block moves, at full size
    assert "Disclaimer" in pages(30)[1].get_text()
