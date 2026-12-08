"""API smoke tests: every endpoint answers, reports are valid files."""
import io
import zipfile

from fastapi.testclient import TestClient

from conftest import GOLDEN

from app.main import app

client = TestClient(app)


def project(**water):
    g = GOLDEN["water"]["tcWaterA"]
    return {
        "project": {"name": "Plant A", "date": "2026-11-08"},
        "water": {"ions": g["ions"], "pH": g["pH"], "temperatureC": 25, **water},
        "scaling": {"recoveryPct": 75},
        "design": {"permeateFlow": 1.1355, "recoveryPct": 15},
    }


def test_water_analyze_and_balance():
    r = client.post("/api/water/analyze", json=project()["water"])
    assert r.status_code == 200 and round(r.json()["tds"], 2) == 945.42
    r = client.post("/api/water/auto-balance", json=project()["water"])
    assert r.json()["water"]["ions"]["Na"] == 184.5


def test_scaling_and_design():
    p = project()
    r = client.post("/api/scaling/calculate", json={"water": p["water"], "scaling": p["scaling"]})
    assert r.status_code == 200 and "concentrate" in r.json()["columns"]
    r = client.post("/api/design/calculate", json=p)
    assert r.status_code == 200 and round(r.json()["system"]["fluxGfd"], 1) == 18.0
    r = client.post("/api/calculate-all", json=p)
    assert set(r.json()) >= {"water", "scaling", "design", "messages"}


def test_reference_endpoints():
    models = [e["model"] for e in client.get("/api/elements").json()]
    assert len(models) == 44 and models[0] == "XLP12-8040" and models[-1] == "LX-8040-SW-HR PLUS"  # Vontron's 37-element list in its order, then the 7 LX elements
    assert "LP22-8040" in models
    assert len(client.get("/api/water-types").json()) == 9
    assert client.get("/api/config/ions").json()["ions"]["Na"]["eqWt"] == 23.0


def test_pdf_report():
    r = client.post("/api/report/pdf", json=project())
    assert r.status_code == 200
    assert r.content[:5] == b"%PDF-"
    assert 'filename="Plant_A_20261108.pdf"' in r.headers["content-disposition"]


def test_xlsx_report():
    r = client.post("/api/report/xlsx", json=project())
    assert r.status_code == 200
    assert zipfile.is_zipfile(io.BytesIO(r.content))
    from openpyxl import load_workbook
    wb = load_workbook(io.BytesIO(r.content))
    assert {"Report", "Water Analysis", "Element Detail", "Notes"} <= set(wb.sheetnames)
    ws = wb["Water Analysis"]
    assert isinstance(ws["B2"].value, (int, float))  # numbers stored as numbers


def test_project_details_never_carry_the_reference_name():
    """Name / designed by / company: the reference name becomes "LX" in every report; numbers are untouched."""
    from app.models.project import Project
    p = Project.model_validate({"project": {"name": "VONTRON test", "designedBy": "Vontron check", "company": "x vontron y"}})
    assert (p.project.name, p.project.designedBy, p.project.company) == ("LX test", "LX check", "x LX y")
