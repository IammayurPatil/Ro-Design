"""Starts RO Design on this computer and opens it in the browser.

    python run_local.py                 (from the source, after `npm run build` in frontend/)
    RO-Design.exe                       (the compiled release, see release/)

Options:  --port 8010   --no-browser
The server listens on 127.0.0.1 only, so nobody else on the network can reach it. Close the window to stop it.
"""
import os
import socket
import sys
import threading
import webbrowser
from pathlib import Path

DEFAULT_PORT = 8010
COMPILED = "__compiled__" in globals()  # defined by Nuitka in the compiled program


def app_dir() -> Path:
    """The folder of the program: where the page (static/) lives next to RO-Design.exe."""
    return Path(sys.argv[0]).resolve().parent if COMPILED else Path(__file__).resolve().parent


def find_static() -> Path | None:
    here = app_dir()
    for candidate in (here / "static", here.parent / "frontend" / "dist"):  # release folder, or the source tree after a build
        if (candidate / "index.html").is_file():
            return candidate
    return None


def port_is_free(port: int) -> bool:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        return s.connect_ex(("127.0.0.1", port)) != 0


def choose_port(wanted: int) -> int:
    for port in [wanted] + list(range(wanted + 1, wanted + 20)):
        if port_is_free(port):
            return port
    raise SystemExit(f"No free port found between {wanted} and {wanted + 19}. Close other programs and try again.")


def main(argv: list[str]) -> None:
    port = int(os.environ.get("RO_PORT", DEFAULT_PORT))
    if "--port" in argv:
        port = int(argv[argv.index("--port") + 1])
    static = find_static()
    if static is None:
        raise SystemExit("The page (static folder) was not found next to the program. Run `npm run build` in frontend/ first.")
    os.environ["RO_STATIC_DIR"] = str(static)
    os.environ["RO_RELEASE"] = "1"

    import uvicorn
    from app.main import app

    port = choose_port(port)
    url = f"http://127.0.0.1:{port}"
    print(f"RO Design is running at {url}", flush=True)
    print("Leave this window open while you work. Close it (or press Ctrl+C) to stop the program.", flush=True)
    if "--no-browser" not in argv:
        threading.Timer(1.5, lambda: webbrowser.open(url)).start()
    uvicorn.run(app, host="127.0.0.1", port=port, log_level="warning", loop="asyncio", http="h11", ws="none", lifespan="off")


if __name__ == "__main__":
    try:
        main(sys.argv[1:])
    except KeyboardInterrupt:
        pass
    except SystemExit as e:
        if e.code not in (None, 0):
            print(e.code if isinstance(e.code, str) else f"Stopped with code {e.code}")
            input("Press Enter to close this window...")
            raise SystemExit(1)
        raise
    except Exception as e:  # a double-clicked program must say what went wrong before its window closes
        print(f"RO Design could not start: {e!r}")
        input("Press Enter to close this window...")
        raise SystemExit(1)
