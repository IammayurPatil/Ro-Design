"""Regression tests over the captured Vontron Design reports (vontron_cases/design) and the report parser."""
import json
from pathlib import Path

import pytest

from vontron_compare_design import CASE_DIR, compare_case, load_cases


@pytest.mark.parametrize("path", load_cases(), ids=lambda p: p.stem)
def test_vontron_design_case(path):
    checked, diffs, note = compare_case(path)
    if checked == 0:
        pytest.skip("Vontron values not captured yet")
    cap = json.loads(path.read_bytes().decode("utf-8"))
    if diffs and cap.get("knownIssue"):
        pytest.xfail("known issue: " + cap["knownIssue"])
    assert not diffs, "\n".join(f"{l}: Vontron={v} ours={o}" for l, v, o, _ in diffs)


def _report_pairs():
    reports = CASE_DIR / "reports"
    return [(pdf, CASE_DIR / f"{pdf.stem}.json") for pdf in sorted(reports.glob("*.pdf"))]


@pytest.mark.parametrize("pdf,case", _report_pairs(), ids=lambda p: Path(p).stem)
def test_report_parser_matches_saved_case(pdf, case):
    """The saved case file must equal what the parser reads from its PDF (guards the parser and the file)."""
    pytest.importorskip("fitz")
    from vontron_parse_design_report import parse_report

    assert case.exists(), f"{case.name} was not generated from {pdf.name}"
    saved = json.loads(case.read_bytes().decode("utf-8"))["vontron"]
    assert parse_report(pdf) == saved
