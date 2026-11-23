"""FastAPI entry point. Run: uvicorn app.main:app --reload (from the backend folder).

Local release (see release/): run_local.py sets RO_STATIC_DIR to the built frontend, so this one program serves both the
page and the API, and RO_RELEASE=1, which turns on the hardening in create_app().
"""
import os
from pathlib import Path

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from starlette.middleware.trustedhost import TrustedHostMiddleware

from app.api.routes import router


def create_app(release: bool = False, static_dir: str | None = None) -> FastAPI:
    # the release has no use for the interactive API pages: they would list every endpoint and field
    app = FastAPI(title="RO Design API", version="1.0",
                  docs_url=None if release else "/docs", redoc_url=None if release else "/redoc",
                  openapi_url=None if release else "/openapi.json")
    if release:
        # the page and the API share one address, so no other web page may call the API from a browser (CORS), and only
        # requests addressed to this computer are answered (a malicious site cannot reach the API through DNS rebinding)
        app.add_middleware(TrustedHostMiddleware, allowed_hosts=["127.0.0.1", "localhost"])
    else:
        origins = os.environ.get("CORS_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173,http://localhost:5174,http://127.0.0.1:5174").split(",")
        app.add_middleware(CORSMiddleware, allow_origins=origins, allow_methods=["*"], allow_headers=["*"])
    app.include_router(router)

    if static_dir and (Path(static_dir) / "index.html").is_file():
        root = Path(static_dir).resolve()

        @app.get("/{path:path}", include_in_schema=False)
        def frontend(path: str):
            """The built page. Every path that is not a file gets index.html (the page does its own routing)."""
            if path == "api" or path.startswith("api/"):
                raise HTTPException(status_code=404)  # an unknown API address is a real 404, not the page
            target = (root / path).resolve()
            if path and target.is_file() and root in target.parents:  # never serve anything outside the static folder
                return FileResponse(target)
            return FileResponse(root / "index.html")

    return app


app = create_app(release=os.environ.get("RO_RELEASE") == "1", static_dir=os.environ.get("RO_STATIC_DIR"))
