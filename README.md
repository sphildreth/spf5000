<p align="center">
  <img src="graphics/logo-1024x1024.png" alt="SPF5000 logo" width="220" />
</p>

<h1 align="center">Super Picture Frame 5000</h1>

<p align="center">
  <strong>Offline-first digital picture frame software for Raspberry Pi.</strong><br />
  FastAPI backend, React + TypeScript admin UI, DecentDB metadata, filesystem-backed images, and a polished fullscreen <code>/display</code> experience.
</p>

<p align="center">
  <a href="#quick-start">Quick start</a>
  ·
  <a href="#raspberry-pi-appliance-deployment">Pi deployment</a>
  ·
  <a href="#development">Development</a>
  ·
  <a href="#documentation">Documentation</a>
</p>

<p align="center">
  <img alt="Version 1.2.0" src="https://img.shields.io/badge/version-1.2.0-2563eb?style=flat-square" />
  <img alt="Python 3.11+" src="https://img.shields.io/badge/python-3.11%2B-3776AB?style=flat-square&logo=python&logoColor=white" />
  <img alt="React 19 + Vite" src="https://img.shields.io/badge/react-19%20%2B%20vite-61DAFB?style=flat-square&logo=react&logoColor=111827" />
  <img alt="Raspberry Pi kiosk runtime" src="https://img.shields.io/badge/raspberry%20pi-kiosk%20runtime-C51A4A?style=flat-square&logo=raspberrypi&logoColor=white" />
  <img alt="License Apache 2.0" src="https://img.shields.io/badge/license-Apache%202.0-4b5563?style=flat-square" />
</p>

SPF5000 is a self-hosted, LAN-manageable digital picture frame stack for Raspberry Pi-class hardware. It is built for households that want an appliance-like frame without subscriptions, vendor lock-in, fragile mobile apps, cloud dependency, or visible black flashes between slides.
<details>
<summary>Table of contents</summary>

- [✨ Key Features](#-key-features)
- [Architecture at a glance](#architecture-at-a-glance)
- [Quick start](#quick-start)
- [Configuration](#configuration)
- [Raspberry Pi appliance deployment](#raspberry-pi-appliance-deployment)
- [Development](#development)
- [API and UX surface](#api-and-ux-surface)
- [Project structure](#project-structure)
- [Documentation](#documentation)
- [Current limits](#current-limits)
- [Contributing](#contributing)
- [License](#license)

</details>

## ✨ Key Features

SPF5000 exists to make a digital picture frame feel like a dependable home appliance instead of a subscription service. Here are the highlights of what's inside:

- 🔌 **Offline-First by Design** — Playback stays local and cached instead of depending on live cloud responses.
- 🖼️ **Appliance-Oriented UX** — The Pi boots directly into a dedicated, gorgeous fullscreen slideshow at `/display`.
- 🚀 **Smooth Transitions** — Say goodbye to jarring black flashes! The display route uses a dual-layer renderer that preloads the next image before animating.
- 🔀 **Show All Before Repeating** — Shuffle playback is a server-owned cycle persisted in **DecentDB**, so every photo in a collection appears once before any repeat, surviving browser reloads, kiosk restarts, and library changes.
- 🎨 **Expanded Background Presentation** — Portrait and mixed-aspect slides support `black`, `dominant_color`, `gradient`, `soft_vignette`, `palette_wash`, `blurred_backdrop`, `mirrored_edges`, and `adaptive_auto`; cached display-variant metadata drives color-based modes while image-based treatments can reuse the display variant at render time.
- 📱 **LAN-Managed Admin** — Setup, login, settings, import, and diagnostics are seamlessly available from a browser on your local network.
- 🧳 **Backup & Export Ready** — Download ZIP backups of the DecentDB state, restore validated database backups, and export original collection media without dropping to SSH.
- 🌦️ **Weather & Alerts** — Built-in National Weather Service integration for real-time widget overlays and fullscreen alerts.
- 🛠️ **Modern Stack** — Built with a snappy **FastAPI backend** and a polished **React 19 + TypeScript + Vite frontend**.
- 🔒 **Secure & Private** — Single-admin session auth, clear storage boundaries with **DecentDB**, and locally managed files with SHA-256 duplicate detection.
- 🌙 **Smart Scheduling** — App-managed sleep schedule stored in DecentDB, evaluated in a configurable display timezone with Pi-local fallback, and surfaced in the admin UI with both Pi-local and display-time clocks.
- 🍓 **Pi-Ready** — Includes appliance scripts for install, uninstall, and health checks on Raspberry Pi OS Desktop.
- 🔍 **Doctor Page** — Built-in health diagnostics page that aggregates subsystem status, identifies problems, and provides actionable remediation guidance.
- 📜 **Admin Log Viewer** — Inspect recent SPF5000 log files and rotated backups from the admin UI without dropping to SSH.
- 🎨 **Token-Based Theme System** — Customizable admin and display appearance through validated, repository-backed theme definitions (see `docs/THEME_DEFINITION_GUIDE.md`).
- 📁 **Auto-Scan Import** — Optionally watch the local import directory and automatically ingest new images as they appear.

## Architecture at a glance

### Core stack

- **Backend:** FastAPI
- **Frontend:** React 19 + TypeScript + Vite
- **Structured state:** DecentDB
- **Binary storage:** local filesystem
- **Display runtime:** Chromium kiosk mode on Raspberry Pi

### Runtime flow

```text
Local import folder  ────►  LocalFilesProvider  ────►  import service
                                                                     │
                     ┌───────────────────────────────────────────────┴────────────────┐
                     ▼                                                                ▼
              DecentDB metadata/settings/bootstrap                           Filesystem originals +
                        state                                                  display/thumbnail variants
                                                                                              │
                                                                                              ▼
                                                                                    /api/display/playlist
                                                                                              │
                                                                                              ▼
                                                                                Chromium kiosk at /display
```

### Display behavior

The fullscreen `/display` route is intentionally separate from the admin shell. It stays public, runs without admin chrome, uses a hidden cursor, preloads the next slide before transitioning, supports configurable `black`, `dominant_color`, `gradient`, `soft_vignette`, `palette_wash`, `blurred_backdrop`, `mirrored_edges`, and `adaptive_auto` background presentation, keeps cached display-variant metadata as the source for color-based modes, may reuse the display variant directly for image-based modes, and can render an intentional black fullscreen sleep state during configured quiet hours evaluated in the configured display timezone or the Pi-local timezone when none is set. Quiet hours and fullscreen alerts pause the slideshow timers instead of advancing photographs behind the overlay. The `/display` route also applies the active token-based theme to its chrome when a theme is selected.

The kiosk is the single writer of the persisted playback cycle. The admin **Preview display** link opens `/display?preview=1`, a read-only view that never deals a cycle or advances the cursor, so previewing from a laptop cannot move the frame's place in the slideshow (see ADR `0026`).

Weather and alert overlays are also display concerns, but they still follow the same appliance rules: weather and alerts are fetched and cached by the backend, `/display` consumes only cached data, and sleep mode remains the highest-precedence fullscreen state.

## Quick start

### Prerequisites

- Python `3.11+`
- Node.js and npm
- for source-based local development, a local **DecentDB checkout** so you can install the Python binding and build the native library

SPF5000 does **not** install DecentDB from `backend/requirements.txt`. You must make both the editable Python binding and the native library available separately.
For local development in this repo, the expected DecentDB path is still a source checkout. The Raspberry Pi appliance installer uses a different path: it downloads the latest matching release bundle for the native library and the matching source archive for the Python binding.

### 1. Start the backend

Build the DecentDB native library first:

```bash
cd /path/to/decentdb
cargo build -p decentdb
```

```bash
cd backend
python -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements.txt
python -m pip install -e /path/to/decentdb/bindings/python
export DECENTDB_NATIVE_LIB=/path/to/decentdb/target/debug/libdecentdb.so
python -m app
```

If you cloned `decentdb` next to this repository, a typical install looks like this:

```bash
cd backend
source .venv/bin/activate
python -m pip install -e ../../decentdb/bindings/python
export DECENTDB_NATIVE_LIB=$PWD/../../decentdb/target/debug/libdecentdb.so
python -m app
```

When running from a DecentDB source checkout, `target/debug/libdecentdb.so` is the normal Linux development output and `target/release/libdecentdb.so` is the optimized output. Release bundles ship `libdecentdb.so`; older local builds may expose `libc_api.so`. The Python binding accepts either filename, and `DECENTDB_NATIVE_LIB` can point to either one.

The backend reads `spf5000.toml` from the repo root by default. Override the config path with `SPF5000_CONFIG=/path/to/spf5000.toml`.

### 2. Start the frontend dev server

```bash
cd frontend
npm install
npm run dev
```

The Vite dev server runs on `http://127.0.0.1:5173` and proxies `/api` to the backend on port `8000`.

### 3. Open the app

- **Dev UI:** `http://127.0.0.1:5173`
- **Backend API docs:** `http://127.0.0.1:8000/api/docs`
- **Production-style UI after a frontend build:** `http://127.0.0.1:8000`

On a fresh install, the root app flow sends you through `/setup` first so you can create the single local admin account.

### 4. Validate your environment

```bash
cd backend
.venv/bin/python -m pytest

cd ../frontend
npm run build
```

## Configuration

SPF5000 keeps startup and runtime wiring in `spf5000.toml`. Application settings such as slideshow timing, selected collection, bootstrap completion, admin credentials, the display sleep schedule, and the optional display timezone live in DecentDB.

Example config:

```toml
[server]
host = "0.0.0.0"
port = 8000
debug = false

[logging]
level = "INFO"

[security]
# session_secret = "replace-with-a-long-random-string"

[paths]
data_dir = "./backend/data"
cache_dir = "./backend/cache"
database_path = "./backend/data/spf5000.ddb"

[database]
stmt_cache_size = 32
checkpoint_interval_seconds = 300
checkpoint_initial_delay_seconds = 60
checkpoint_wal_threshold_bytes = 67108864
```

Important notes:

- Set `SPF5000_CONFIG` to use a different runtime config path.
- Rate limiting is on by default; see *API and UX surface &#8594; Rate limiting* for `SPF5000_RATE_LIMIT` and `SPF5000_TRUST_PROXY`.
- Set `security.session_secret` if you want admin sessions to survive backend restarts.
- If `security.session_secret` is omitted, SPF5000 generates an ephemeral secret and admin sessions are invalidated on restart.
- SPF5000 manages DecentDB WAL checkpointing from the backend. By default it checks logical WAL usage every 5 minutes, starts checking 60 seconds after startup, and checkpoints once usage reaches 64 MiB. DecentDB may still allocate a 64 MiB `.ddb.wal` file after small writes; Doctor reports this separately from logical usage.
- Sleep scheduling and the optional display timezone are managed in-app and stored in DecentDB, not in `cron`, `systemd`, Chromium flags, or `spf5000.toml`.
- Weather settings, cached conditions, active alerts, and refresh history live in DecentDB-backed application state rather than the runtime config file.

### Default managed storage layout

By default, the backend manages these paths:

- `backend/data/spf5000.ddb`
- DecentDB sidecars beside the database, such as `backend/data/spf5000.ddb.wal`
- `backend/data/fallback/empty-display.jpg`
- `backend/data/sources/local-files/import/`
- `backend/data/staging/imports/`
- `backend/data/storage/originals/`
- `backend/data/storage/variants/display/`
- `backend/data/storage/variants/thumbnails/`

### Supported image formats

The backend currently recognizes:

- `.jpg`
- `.jpeg`
- `.png`
- `.webp`
- `.bmp`
- `.gif`
- `.tif`
- `.tiff`

## Raspberry Pi appliance deployment

SPF5000 is designed around a browser-kiosk runtime on **Raspberry Pi OS Desktop**.

Recommended hardware and OS:

- Raspberry Pi 3 or Raspberry Pi 4
- Raspberry Pi OS with Desktop

The supported appliance flow is:

1. the Pi boots into the desktop automatically
2. the backend starts as a `systemd` service
3. Chromium launches in kiosk mode against local `/display`
4. administrators manage the frame from another device on the LAN

### Quick Pi install path

```bash
sudo raspi-config
sudo raspi-config nonint do_blanking 1

sudo mkdir -p /opt
cd /opt
sudo git clone https://github.com/sphildreth/spf5000.git
sudo chown -R pi:pi /opt/spf5000

cd /opt/spf5000
sudo ./scripts/install-pi.sh --user pi
sudo ./scripts/doctor.sh --user pi

sudo reboot
```

Then from another device on the LAN:

```text
http://<pi-hostname-or-ip>:8000/setup
```

### What the installer manages

`scripts/install-pi.sh` automates:

- apt package installation for the supported Pi runtime
- `backend/.venv` creation and backend dependency installation
- DecentDB binding installation from the matching source archive plus native-library download from the matching release bundle
- `frontend/dist` creation
- runtime `spf5000.toml` generation
- pre-install DecentDB backup archive creation, including `.ddb.wal` / `.ddb.shm` sidecars when present
- `systemd` service installation and startup
- Chromium autostart kiosk wiring

Useful companion scripts:

- `scripts/doctor.sh` — validates service state, local health checks, display playlist/sleep state, Chromium availability, and kiosk wiring
- `scripts/uninstall-pi.sh` — removes appliance wiring while preserving data by default

For full appliance details, read:

- [`docs/PI_SETUP_GUIDE.md`](docs/PI_SETUP_GUIDE.md)
- [`docs/INSTALLER.md`](docs/INSTALLER.md)

## Development

Backend commands assume `backend/.venv` exists; activate it or use `.venv/bin/python` explicitly. Frontend commands assume `cd frontend && npm install` has already been run.

### Common commands

| Task | Command |
| --- | --- |
| Start backend | `make backend` |
| Start frontend dev server | `make frontend` |
| Run the default quality gates before a commit or PR | `./scripts/do-prechecks.py` |
| Run all quality gates (Ruff and Playwright) | `./scripts/do-prechecks.py --include-lint --include-e2e` |
| Run prechecks for one side of the stack | `./scripts/do-prechecks.py --frontend-only` |
| Run backend tests | `make test` |
| Run one backend test | `cd backend && .venv/bin/python -m pytest tests/test_health.py::test_health` |
| Build the frontend | `cd frontend && npm run build` |
| Preview the frontend build | `cd frontend && npm run preview` |
| Start backend via helper script | `./scripts/dev-backend.sh` |
| Start frontend via helper script | `./scripts/dev-frontend.sh` |
| Build frontend via helper script | `./scripts/build-frontend.sh` |

### Pre-commit quality gates

`./scripts/do-prechecks.py` runs the repository gates in fail-fast order and prints a
per-check timing summary:

1. `git diff --check HEAD` for trailing whitespace and leftover conflict markers
2. `tsc -b --force` — forced so a stale `frontend/tsconfig.app.tsbuildinfo` cannot hide type errors
3. Vitest
4. `npm run build`, rejecting warning output
5. the backend pytest suite
6. `ruff check backend` when `--include-lint` is passed

The script is read-only apart from normal build output; it never commits or pushes. Use
`--list` to preview the plan and `--frontend-only` / `--backend-only` to narrow scope. It also
checks up front that the backend virtualenv can load the DecentDB native library, because every
backend test otherwise dies inside `ctypes` with an opaque error.

`--include-e2e` adds Playwright last. It needs installed browsers
(`cd frontend && npm run playwright:install`); the Playwright config then builds the frontend,
starts its own backend on `127.0.0.1:8000` against a throwaway state directory, and shuts it
down — so nothing has to be listening on that port and no run ever touches `backend/data`.
Ruff is configured in `backend/pyproject.toml` and installed with the backend requirements;
pass `--include-lint` to add the lint gate, which the CI backend job runs.

Tests must pass on the first attempt; Vitest therefore runs without retries. Pass
`--retries 1` only while debugging a timing-sensitive test. For coverage, run
`cd frontend && npm run test:coverage`.

`.github/workflows/ci.yml` runs the same gates: whitespace/parse checks and the frontend suite
always, with the backend and Playwright jobs activating once the repository defines
`DECENTDB_ARTIFACT_URL` (DecentDB is not published to PyPI — see *Prerequisites*).

### Versioning

`VERSION` is the single source of truth. The backend loads and validates it at import time and
reports it through `/api/health`, `/api/status`, and the Doctor page. When bumping, keep
`backend/pyproject.toml`, `frontend/package.json` plus `frontend/package-lock.json`, the README
badge, and the checked-in `backend/spf5000_backend.egg-info/PKG-INFO` in sync;
`backend/tests/test_version.py` enforces those sources. Use Semantic Versioning and record
user-visible changes in `CHANGELOG.md` under Keep a Changelog. Release tagging (`vX.Y.Z`) and
GitHub releases remain a maintainer step. Theme `version` fields are theme-schema versions and
must not be bumped with the application.

### Production frontend serving

When `frontend/dist` exists, FastAPI serves the built frontend directly. That lets a single backend process expose:

- the admin UI
- the setup/login flow
- the public `/display` route
- the API under `/api`

## API and UX surface

### User-facing routes

- `/setup` — first-run bootstrap flow
- `/login` — returning admin sign-in
- `/admin` — protected admin shell
- `/display` — public fullscreen slideshow route

### Main API groups

- health and system status
- setup and auth/session
- doctor diagnostics, support snapshots, and admin log viewing
- settings, display timezone, and sleep schedule
- weather settings, cached conditions, and alert status
- themes and appearance
- admin logs and rotated backup inspection
- auto-scan configuration for local import
- collections and assets
- backup, restore, and collection export workflows
- sources and local import
- display config, public playlist with server-owned playback order, playback progress reporting, and public weather/alert overlays

Browse the generated OpenAPI docs at:

```text
http://127.0.0.1:8000/api/docs
```

### Rate limiting

Endpoints a frame or browser calls without an admin session are rate limited per client IP:

| Endpoint | Limit |
| --- | --- |
| `POST /api/display/playlist/progress` | 240/minute |
| `GET /api/display/playlist`, `GET /api/display/new-assets/count` | 120/minute |
| `GET /api/display/weather`, `GET /api/display/alerts` | 60/minute |
| `POST /api/auth/login` | 10/minute |
| `POST /api/setup` | 5/minute |

A misconfigured device therefore cannot flood the Pi. Slideshow playback ignores a rejected
progress report, so the only visible effect would be losing the resumed position.

Limits are enabled by default. Set `SPF5000_RATE_LIMIT=false` to disable them (the backend test
suite does this), and `SPF5000_TRUST_PROXY=true` only when a reverse proxy terminates
connections in front of the app, so `X-Forwarded-For` is trusted instead of the peer address.

## Project structure

```text
backend/    FastAPI app, services, repositories, providers, tests
frontend/   React + TypeScript + Vite admin and display UI
design/     PRD, SPEC, ADR index, accepted architecture decisions
docs/       Raspberry Pi setup, backup/export, and installer guides
deploy/     systemd, autostart, and config templates
graphics/   project artwork and logos
scripts/    development and Pi appliance helper scripts
```

## Documentation

Design and operational docs live in-repo:

- [`design/PRD.md`](design/PRD.md) — product goals and scope
- [`design/SPEC.md`](design/SPEC.md) — technical specification
- [`design/ADR.md`](design/ADR.md) — architecture decision record index
- [`design/adr/`](design/adr/) — accepted and proposed ADRs
- [`CHANGELOG.md`](CHANGELOG.md) — release notes following Keep a Changelog
- [`docs/PI_SETUP_GUIDE.md`](docs/PI_SETUP_GUIDE.md) — end-to-end Pi setup
- [`docs/BACKUP_AND_EXPORT_GUIDE.md`](docs/BACKUP_AND_EXPORT_GUIDE.md) — database backup/restore and collection media export workflows
- [`docs/INSTALLER.md`](docs/INSTALLER.md) — installer, doctor, and uninstall details
- [`docs/THEME_DEFINITION_GUIDE.md`](docs/THEME_DEFINITION_GUIDE.md) — token-based theme system for admin and display surfaces
- [`docs/SP5000_CONFIG.md`](docs/SP5000_CONFIG.md) — runtime configuration reference for `spf5000.toml`
- [`docs/PHOTOSYNC_RP4_GUIDE.md`](docs/PHOTOSYNC_RP4_GUIDE.md) — PhotoSync companion guide for Raspberry Pi 4 transfers

## Current limits

SPF5000 is intentionally focused:

- weather currently supports one configured location and the U.S. National Weather Service provider
- browser uploads support batch image ingestion into local collections
- database backup and restore cover DecentDB state only; original media still requires collection export or other filesystem migration
- destructive library management remains intentionally limited
- authentication is single-admin and local-account only
- one display writer is supported per playable scope; administrators should use the read-only `/display?preview=1` view rather than opening a second plain `/display` tab
- generated display derivatives follow the fit mode configured at import time; changing the fit mode applies to future imports
- the product is image-focused; video-first playback is not a goal for this version

## Contributing

Issues and pull requests are welcome.

Before making large changes:

1. read [`design/PRD.md`](design/PRD.md), [`design/SPEC.md`](design/SPEC.md), and [`design/ADR.md`](design/ADR.md)
2. preserve the existing backend layering of routes, services, repositories, and providers
3. keep frontend API access under `frontend/src/api/`
4. do not silently diverge from accepted ADRs

If your change affects runtime behavior, storage boundaries, provider behavior, display rendering, or other accepted architectural decisions, add a new ADR under `design/adr/` instead of rewriting history away.

## License

SPF5000 is licensed under the [Apache License 2.0](LICENSE).
