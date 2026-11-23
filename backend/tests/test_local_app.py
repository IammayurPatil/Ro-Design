"""The local release: one program serves the page and the API, with the hardening that only matters outside development."""
import pytest
from fastapi.testclient import TestClient

from app.main import create_app


@pytest.fixture
def static(tmp_path):
    (tmp_path / "assets").mkdir()
    (tmp_path / "index.html").write_text("<html>the page</html>", encoding="utf-8")
    (tmp_path / "assets" / "app.js").write_text("console.log(1)", encoding="utf-8")
    (tmp_path.parent / "secret.txt").write_text("outside the static folder", encoding="utf-8")
    return tmp_path


def local(static, **kw):
    return TestClient(create_app(release=True, static_dir=str(static)), base_url="http://127.0.0.1:8010", **kw)


def test_serves_the_page_the_files_and_the_api(static):
    c = local(static)
    assert c.get("/").text == "<html>the page</html>"
    assert c.get("/report").text == "<html>the page</html>"          # a page route the browser may reload
    assert c.get("/assets/app.js").text == "console.log(1)"
    assert c.get("/api/health").status_code == 200


def test_unknown_api_address_is_a_404_not_the_page(static):
    c = local(static)
    assert c.get("/api/nothing-here").status_code == 404
    assert c.get("/api").status_code == 404


def test_cannot_read_files_outside_the_static_folder(static):
    c = local(static)
    for path in ("/../secret.txt", "/%2e%2e/secret.txt", "/assets/../../secret.txt", "/..%2fsecret.txt"):
        r = c.get(path)
        assert "outside the static folder" not in r.text, path


def test_release_hides_the_api_description(static):
    c = local(static)
    for path in ("/docs", "/redoc", "/openapi.json"):
        assert c.get(path).text == "<html>the page</html>"           # falls through to the page, not the Swagger UI
    dev = TestClient(create_app(release=False))
    assert dev.get("/openapi.json").status_code == 200


def test_release_only_answers_requests_addressed_to_this_computer(static):
    app = create_app(release=True, static_dir=str(static))
    assert TestClient(app, base_url="http://127.0.0.1:8010").get("/api/health").status_code == 200
    assert TestClient(app, base_url="http://localhost:8010").get("/api/health").status_code == 200
    assert TestClient(app, base_url="http://evil.example:8010").get("/api/health").status_code == 400  # DNS rebinding


def test_release_has_no_cross_origin_access(static):
    r = local(static).get("/api/health", headers={"Origin": "http://evil.example"})
    assert "access-control-allow-origin" not in r.headers


def test_without_a_static_folder_there_is_no_page(tmp_path):
    c = TestClient(create_app(release=False, static_dir=str(tmp_path)))   # empty folder: no index.html
    assert c.get("/").status_code == 404
