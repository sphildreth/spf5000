<p align="center">
  <img src="graphics/logo-1024x1024.png" alt="SPF5000 logo" width="180" />
</p>

<h1 align="center">Super Picture Frame 5000</h1>

<p align="center">
  <strong>Offline-first digital picture frame software for Raspberry Pi.</strong><br />
  FastAPI backend, React + TypeScript admin UI, DecentDB metadata, filesystem-backed images, and a polished fullscreen <code>/display</code> experience.
</p>

<p align="center">
  <a href="https://github.com/sphildreth/spf5000/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/sphildreth/spf5000/actions/workflows/ci.yml/badge.svg"></a>
  <a href="https://github.com/sphildreth/spf5000/releases"><img alt="Version 1.3.0" src="https://img.shields.io/badge/version-1.3.0-2563eb?style=flat-square"></a>
  <a href="backend/pyproject.toml"><img alt="Python 3.12+" src="https://img.shields.io/badge/python-3.12%2B-3776AB?style=flat-square&amp;logo=python&amp;logoColor=white"></a>
  <a href="frontend/package.json"><img alt="React 19 + Vite" src="https://img.shields.io/badge/react-19%20%2B%20vite-61DAFB?style=flat-square&amp;logo=react&amp;logoColor=111827"></a>
  <a href="docs/PI_SETUP_GUIDE.md"><img alt="Raspberry Pi kiosk runtime" src="https://img.shields.io/badge/raspberry%20pi-kiosk%20runtime-C51A4A?style=flat-square&amp;logo=raspberrypi&amp;logoColor=white"></a>
  <a href="LICENSE"><img alt="License Apache 2.0" src="https://img.shields.io/badge/license-Apache%202.0-4b5563?style=flat-square"></a>
</p>

<p align="center">
  <a href="#features">Features</a> ·
  <a href="#quick-start">Quick start</a> ·
  <a href="#screenshots">Screenshots</a> ·
  <a href="#configuration">Configuration</a> ·
  <a href="#development">Development</a> ·
  <a href="#documentation">Documentation</a>
</p>

<p align="center">
  <img src="docs/assets/readme/demo.gif" alt="Animated tour of SPF5000 showing the admin Library, Display settings, Backups, and fullscreen slideshow screens" width="1000" />
</p>

<p align="center"><em>Animated tour: upload photos in the admin Library, tune Display settings, inspect Backups, and watch the fullscreen /display surface.</em></p>

## Overview

SPF5000 is a self-hosted, LAN-manageable digital picture frame stack for Raspberry Pi-class hardware. It is built for households that want an appliance-like frame without subscriptions, vendor lock-in, fragile mobile apps, cloud dependency, or visible black flashes between slides.

The Pi boots into a dedicated fullscreen Chromium kiosk at `/display`. A local FastAPI backend owns playback state in DecentDB, keeps metadata and settings on-device, stores originals and generated derivatives on the filesystem, and exposes a browser-based admin console for setup, library management, display tuning, backups, weather, and diagnostics.

## Features

### Appliance display

- **Offline-first playback** — photos, metadata, weather cache, and playback state stay local; playback does not depend on live cloud responses.
- **No black-flash transitions** — the fullscreen `/display` route uses a dual-layer renderer that preloads and decodes the next photo before sliding it in.
- **Show all before repeating** — shuffle playback is a server-owned cycle persisted in DecentDB, so progress survives reloads, kiosk restarts, and library changes.
- **Read-only preview** — `/display?preview=1` lets administrators inspect the current pass without advancing the kiosk cursor.
- **Portrait and mixed-aspect presentation** — supports `black`, `dominant_color`, `gradient`, `soft_vignette`, `palette_wash`, `blurred_backdrop`, `mirrored_edges`, and `adaptive_auto` background treatments.
- **Quiet hours and sleep schedule** — app-managed sleep windows are evaluated in the configured display timezone and pause slideshow timers instead of advancing photos unseen.
- **Weather and alerts** — cached National Weather Service conditions render as a configurable widget, with badge, banner, fullscreen, and repeating-fullscreen alert behavior.
- **Theme support** — validated, repository-backed token themes style the admin and display surfaces.

### Library and administration

- **Browser setup and login** — first-run `/setup` creates the single local admin account; `/login` protects the admin shell while `/display` stays public.
- **Photo management** — batch upload images, scan a local import folder, deduplicate by SHA-256, browse generated thumbnails and display variants, and organize collections with optional per-collection storage paths.
- **Auto-scan and watching** — optionally watch the local import directory and ingest new images as they appear.
- **Backups and export** — download database backup ZIPs, restore validated database snapshots, and export original collection media separately.
- **Doctor and log viewer** — inspect application, database, storage, provider, weather, display, and backup health without dropping to SSH.
- **Themes and display tuning** — configure slideshow timing, transitions, fit mode, background fill, display timezone, sleep schedule, weather widget, and alert behavior from the UI.

## Requirements and supported platforms

- **Appliance:** Raspberry Pi 3, 4, or 5 running Raspberry Pi OS Desktop (64-bit recommended) with Chromium for the kiosk.
- **Backend:** Python `3.12+`; `backend/requirements.txt` installs the pinned `decentdb==3.2.0` PyPI wheel, whose published wheels bundle the native engine for CPython 3.12-3.15 on 64-bit Linux (`manylinux_2_28`, x86_64 and aarch64), macOS, and Windows.
- **Frontend tooling:** Node.js and npm (CI uses Node 22).
- **Supported image formats:** `.jpg`, `.jpeg`, `.png`, `.webp`, `.bmp`, `.gif`, `.tif`, `.tiff`.

No separate DecentDB checkout, Rust build, or `DECENTDB_NATIVE_LIB` configuration is required. The Raspberry Pi installer also checks existing databases and migrates legacy DecentDB on-disk formats after taking its pre-install backup.

## Quick start

### Raspberry Pi appliance

```bash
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

After reboot, open `http://<pi-hostname-or-ip>:8000/setup` from another device on the LAN. The installer creates `backend/.venv`, installs the pinned backend requirements from PyPI (including DecentDB), builds `frontend/dist`, migrates legacy databases when needed, installs the `systemd` service, and wires up the Chromium kiosk autostart.

To upgrade an installed appliance, update the checkout and re-run `sudo ./scripts/install-pi.sh --user pi`; the installer stops the service, backs up the database, refreshes pinned dependencies, rewrites the service unit, and validates the backend health endpoint.

### Local development

The backend reads `spf5000.toml` from the repository root by default; override the path with `SPF5000_CONFIG=/path/to/spf5000.toml`.

```bash
cd backend
python -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements.txt
python -m app
```

In a second terminal, start the frontend dev server:

```bash
cd frontend
npm install
npm run dev
```

Open `http://127.0.0.1:5173` for the dev UI, `http://127.0.0.1:8000/api/docs` for the backend API docs, or `http://127.0.0.1:8000` after building `frontend/dist`.

On a fresh install, the root flow sends you through `/setup` first so you can create the local admin account.

## Screenshots

### Admin console

![SPF5000 admin Library page showing photo upload controls, collection overview, and the local asset browser](docs/assets/readme/admin-library.webp)

### Display settings

![SPF5000 Display settings page with slideshow behavior controls, behavior summary, and playlist cache controls](docs/assets/readme/display-settings.webp)

### Fullscreen slideshow

![SPF5000 fullscreen /display surface showing a synthetic landscape photo](docs/assets/readme/display.webp)

## Configuration

SPF5000 keeps startup and runtime wiring in `spf5000.toml`. Application settings such as slideshow timing, selected collection, bootstrap state, admin credentials, display timezone, sleep schedule, themes, and optional weather state live in DecentDB.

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
- Set `security.session_secret` if you want admin sessions to survive backend restarts; otherwise an ephemeral secret is generated on each startup.
- SPF5000 manages DecentDB WAL checkpointing from the backend; Doctor reports logical WAL usage and allocated WAL size separately.
- Sleep scheduling, display timezone, weather, themes, and application settings are managed in-app and stored in DecentDB, not in `cron`, `systemd`, Chromium flags, or `spf5000.toml`.
- Sessionless display endpoints are rate limited per client IP by default. See [`design/SPEC.md`](design/SPEC.md#implemented-api-surface) for the limits and the `SPF5000_RATE_LIMIT` / `SPF5000_TRUST_PROXY` controls.

Full configuration reference: [`docs/SP5000_CONFIG.md`](docs/SP5000_CONFIG.md).

### Default managed storage layout

```text
backend/data/
  spf5000.ddb
  fallback/
    empty-display.jpg
  sources/
    local-files/
      import/
  staging/
    imports/
  storage/
    originals/
    variants/
      display/
      thumbnails/
```

## Architecture

- **Backend:** FastAPI on Python 3.12+
- **Frontend:** React 19 + TypeScript + Vite
- **Structured state:** DecentDB 3.2.0 from PyPI, whose wheels bundle the native engine
- **Binary storage:** local filesystem for originals, display derivatives, and thumbnails
- **Display runtime:** Chromium kiosk mode on Raspberry Pi OS Desktop

```text
Local import folder  --->  LocalFilesProvider  --->  import service
                                                        |
                     +----------------------------------+----------------------------------+
                     |                                                                     |
                     v                                                                     v
              DecentDB metadata/settings/bootstrap                           Filesystem originals +
              state (PyPI package, bundled engine)                           display/thumbnail variants
                                                                                       |
                                                                                       v
                                                                             /api/display/playlist
                                                                                       |
                                                                                       v
                                                                         Chromium kiosk at /display
```

The fullscreen `/display` route is intentionally separate from the admin shell. It stays public, runs without admin chrome, uses a hidden cursor, preloads the next slide before transitioning, supports configurable background presentation, and renders an intentional black fullscreen sleep state during configured quiet hours. Quiet hours and fullscreen alerts pause the slideshow timers instead of advancing photographs behind the overlay.

The kiosk is the single writer of the persisted playback cycle. Administrative previews use the read-only `/display?preview=1` route so inspecting the frame cannot move its playback cursor (ADR `0026`).

## Documentation

User and operator guides:

- [`docs/PI_SETUP_GUIDE.md`](docs/PI_SETUP_GUIDE.md) — end-to-end Raspberry Pi setup
- [`docs/INSTALLER.md`](docs/INSTALLER.md) — installer, upgrade, doctor, and uninstall details
- [`docs/BACKUP_AND_EXPORT_GUIDE.md`](docs/BACKUP_AND_EXPORT_GUIDE.md) — database backup/restore, upgrades, and collection media export
- [`docs/SP5000_CONFIG.md`](docs/SP5000_CONFIG.md) — runtime configuration reference for `spf5000.toml`
- [`docs/THEME_DEFINITION_GUIDE.md`](docs/THEME_DEFINITION_GUIDE.md) — token-based theme system
- [`docs/PHOTOSYNC_RP4_GUIDE.md`](docs/PHOTOSYNC_RP4_GUIDE.md) — PhotoSync companion guide for Raspberry Pi 4 transfers

Architecture and product docs:

- [`design/PRD.md`](design/PRD.md) — product goals and scope
- [`design/SPEC.md`](design/SPEC.md) — technical specification and API surface
- [`design/ADR.md`](design/ADR.md) — architecture decision record index
- [`design/adr/`](design/adr/) — accepted and proposed ADRs, including `0027` for the PyPI DecentDB wheel and upgrade migration path
- [`CHANGELOG.md`](CHANGELOG.md) — release notes following Keep a Changelog

## Development

### Common commands

| Task | Command |
| --- | --- |
| Start backend | `make backend` |
| Start frontend dev server | `make frontend` |
| Run backend tests | `make test` |
| Run default quality gates | `./scripts/do-prechecks.py` |
| Run all quality gates (Ruff and Playwright) | `./scripts/do-prechecks.py --include-lint --include-e2e` |
| Run one side of the stack | `./scripts/do-prechecks.py --frontend-only` / `--backend-only` |
| Build frontend | `cd frontend && npm run build` |
| Preview frontend build | `cd frontend && npm run preview` |
| Start frontend coverage | `cd frontend && npm run test:coverage` |

`./scripts/do-prechecks.py` runs the repository gates in fail-fast order:

1. `git diff --check HEAD` for trailing whitespace and conflict markers
2. `tsc -b --force`
3. Vitest
4. `npm run build`, rejecting warning output
5. the backend pytest suite
6. `ruff check backend` with `--include-lint`
7. Playwright with `--include-e2e`

The script is read-only apart from normal build output and never commits or pushes. Backend and Playwright jobs in `.github/workflows/ci.yml` run the same gates now that the DecentDB wheel installs from PyPI with the backend requirements. `--include-e2e` needs Playwright browsers (`cd frontend && npm run playwright:install`), installs its own throwaway backend state on `127.0.0.1:8000`, and never touches `backend/data`.

### Versioning

`VERSION` is the single source of truth. The backend loads and validates it at import time and reports it through `/api/health`, `/api/status`, and the Doctor page. When bumping, keep `backend/pyproject.toml`, `frontend/package.json` plus `frontend/package-lock.json`, the README badge, and `backend/spf5000_backend.egg-info/PKG-INFO` in sync; `backend/tests/test_version.py` enforces those sources. Use Semantic Versioning and record user-visible changes in [`CHANGELOG.md`](CHANGELOG.md). Theme `version` fields are theme-schema versions and must not be bumped with the application. Release tagging (`vX.Y.Z`) and GitHub releases remain a maintainer step.

## Current limits

- Weather currently supports one configured location and the U.S. National Weather Service provider.
- Browser uploads support batch image ingestion into local collections.
- Database backup and restore cover DecentDB state only; original media still requires collection export or another filesystem-aware migration step.
- Destructive library management remains intentionally limited.
- Authentication is single-admin and local-account only.
- One display writer is supported per playable scope; use the read-only `/display?preview=1` view for administration rather than opening a second plain `/display` tab.
- Generated display derivatives follow the fit mode configured at import time; changing the fit mode applies to future imports.
- The product is image-focused; video-first playback is not a goal for this version.
- The standard installation path requires Python 3.12+ for the published DecentDB wheels.

## Contributing

Issues and pull requests are welcome.

Before making large changes:

1. read [`design/PRD.md`](design/PRD.md), [`design/SPEC.md`](design/SPEC.md), and [`design/ADR.md`](design/ADR.md)
2. preserve the backend layering of routes, services, repositories, and providers
3. keep frontend API access under `frontend/src/api/`
4. do not silently diverge from accepted ADRs

If your change affects runtime behavior, storage boundaries, provider behavior, display rendering, deployment, or other accepted architectural decisions, add a new ADR under `design/adr/` instead of rewriting history away.

## License

SPF5000 is licensed under the [Apache License 2.0](LICENSE).
