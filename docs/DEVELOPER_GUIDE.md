# RO Design - developer guide

For the person who builds and maintains the project. The client has a separate, shorter guide
(`docs/CLIENT_GUIDE.md`, shipped inside the release as `README - how to run.txt`).

## 1. What you need

| Tool | Version | Used for |
|---|---|---|
| Python | 3.11 or newer (tested with 3.13) | backend, tests, release build |
| Node.js | 20 or newer | frontend, release build |
| Git | any | version label of a release |

Windows, macOS and Linux work for development. A **release** must be built on the operating system the client uses.

## 2. Set up and run from the source

```bash
# once: backend packages
cd backend
python -m venv .venv
.venv\Scripts\activate            # macOS / Linux: source .venv/bin/activate
pip install -r requirements.txt

# once: frontend packages
cd ../frontend
npm ci
```

Development (two terminals, the page reloads when you edit a file):

```bash
cd backend  && uvicorn app.main:app --reload --port 8010     # API:  http://127.0.0.1:8010/docs
cd frontend && npm run dev                                   # page: http://localhost:5174
```

Run it the way the client will (one program, one address), without compiling:

```bash
cd frontend && npm run build
cd ../backend && python run_local.py        # opens http://127.0.0.1:8010
```

## 3. Tests

```bash
cd backend  && python -m pytest             # calculations, API, reports, local mode, Vontron cases
cd frontend && npm test                     # Vitest + React Testing Library
cd frontend && npm run typecheck
```

`backend/tests/vontron_cases/README.md` explains how to add a captured Vontron report and what is still open.

## 4. Build the protected release for a client

```bash
python release/build_release.py             # from the repository root
```

The first run needs internet (Python packages, and on Windows Nuitka offers to download a C compiler, which the
script accepts) and takes a long time. It produces:

```
dist/RO-Design/                  the program: RO-Design.exe, static/ (the page), Start RO Design.bat, guide, licences
dist/RO-Design-<version>-windows.zip
```

What the script does, in order: builds the frontend; stages a copy of `backend/app` **without tests**, with the
calculation constants (`app/config/*.json`, notes removed) turned into a Python module; creates a clean virtual
environment with only `release/requirements-release.txt` and Nuitka; compiles to machine code; assembles the folder
and zip; checks that no project source or config file is inside; starts the finished program and tests the page, the
API, a design calculation, and the PDF and Excel reports.

Useful options: `--skip-frontend` (reuse `frontend/dist`), `--stage-only` (prepare and check the sources only),
`--version 1.2.0` (label for the zip name).

### What this protects, and what it does not

Protected:
- No `.py` or `.pyc` of the program is shipped: it is compiled to native code (Nuitka). Python decompilers do not work on it.
- The fitted constants and their explanatory notes are not shipped as readable files.
- The tests, the captured Vontron reports (`backend/tests/vontron_cases`), the docs and the git history stay with you.
- The release listens on 127.0.0.1 only, hides the API description pages, answers only requests addressed to
  127.0.0.1 / localhost (DNS-rebinding protection), and allows no cross-origin browser access.

Not protected (be honest with yourself about this):
- Anyone with enough skill and time can still disassemble native code, or find the constants and text strings inside
  the program file. Compilation raises the effort a lot; it does not make copying impossible.
- The page (JavaScript) is readable. It contains the screens only: all calculations run in the compiled backend.
- Nothing stops the client from giving the program to someone else. For that you need a contract / NDA, or a licence
  mechanism (a licence key bound to a computer, or an expiry date), which this project does not have yet.
- The only fully secure option is not to hand the program over at all: run it on your own server and give the client
  a web address.

### Checklist before you send something

- Send only `dist/RO-Design-<version>-windows.zip`.
- Never send: the repository, `.git`, `backend/tests`, `vontron_cases` (these are Vontron's report outputs),
  `build/`, a Docker image built from `backend/Dockerfile` (it contains the source and the tests), or `design.json`.
- Fill in the support line at the end of `docs/CLIENT_GUIDE.md` first.
- Test the zip once on a computer that has no Python and no Node.

### Build problems

| Problem | What to do |
|---|---|
| `npm was not found` | Install Node.js 20+, or build the page elsewhere and use `--skip-frontend`. |
| Nuitka cannot find a C compiler | Let it download MinGW (answer yes), or install "Build Tools for Visual Studio" with the C++ workload. |
| The antivirus removes files during the build | Exclude the `build/` and `dist/` folders. |
| The smoke test fails | Read the message: it names the step (page, elements, calculation, PDF, Excel). Run `dist\RO-Design\RO-Design.exe` by hand to see the error. |
| Path too long (Windows) | Build from a short path such as `C:\ro`. |

## 5. Docker (optional, for your own server)

`docker compose up --build` serves the page on http://localhost:8080 (nginx) with the API behind it. The backend image
copies `tests/`, so use it on your own server only, not as something to hand to a client.

## 6. Where things live

```
backend/app/calc        calculations (water, scaling, design)      backend/app/config   JSON constants (fitted values)
backend/app/reports     PDF / Excel / report model                 backend/run_local.py launcher of the local program
backend/tests           tests and the captured Vontron reports     release/             build script and client templates
frontend/src            React pages                                docs/                these guides
```
