# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [1.3.0] - 2026-12-27

### Changed

- Refreshed backend dependencies: FastAPI 0.169.0, Uvicorn 0.58.0, python-multipart 0.0.37, croniter 8.0.1, and Ruff 0.17.8. Pinned Ruff's selected rules in `backend/pyproject.toml` to preserve the existing lint gate.
- Refreshed frontend tooling via the merged dependency update: React Router 7.18.8, Vite 8.4.6, TypeScript 7.1.2, Playwright 1.66.1, jsdom 31.3.0, `@vitejs/plugin-react` 6.4.0, and related packages.
- Switched DecentDB to the published PyPI `decentdb==3.2.0` wheel, removing the manual checkout/build, GitHub release download, `vendor/decentdb/` staging, and `DECENTDB_NATIVE_LIB` wiring from local development, CI, and the Pi installer. The published wheels require Python 3.12+.
- The Pi installer now checks existing DecentDB database compatibility during upgrades and migrates legacy on-disk formats with the matching `decentdb-migrate` release tool after taking its pre-install backup.

### Fixed

- Updated the `weather_alerts` index to `(provider_name, location_key)` and replaced legacy three-column indexes on startup so cached alert queries return rows correctly under DecentDB 3.x fast paths.

## [1.2.0] - 2026-12-05

### Added

- Added a read-only `/display?preview=1` mode and changed the admin "Preview display" link to it, so previewing cannot move the kiosk's playback cursor (ADR 0026).

### Fixed

- Quiet hours and fullscreen weather alerts now genuinely pause the slideshow. The display engine receives the paused state and the periodic playlist refresh no longer restarts the advance timer behind the overlay, so photographs are not consumed unseen.
- A playlist refresh that deals a new pass while the previous pass's last photo is on screen no longer skips the beginning of the new pass. The client now detects a changed `playback_cycle_id` and re-anchors on the server's `playback_position`.
- `shuffle_random` playback no longer stalls on the tail when a cycle contains duplicate asset ids: progress reports resolve the next occurrence at or after the cursor instead of the first occurrence. Its with-replacement order is also no longer rewritten by the new-asset reconciler.
- A newly dealt pass no longer opens with the photograph that just closed the previous pass.
- Rejected or failed progress reports now trigger a re-anchor on the server position after two consecutive failures instead of drifting until the pass ends and replaying the gap.
- An unreadable or missing display derivative is retried a bounded number of times and then skipped, so one bad file cannot block the rest of the collection. Image preloads now time out and decode failures are treated as failures.
- The next photograph is prefetched during the dwell so transitions start on time.
- Display derivatives now follow the configured `fit_mode` (`contain` fits the derivative box instead of always sizing for a cover crop), preserve the source ICC profile, and are served with a bounded long-lived cache policy and an inline disposition.
- Full-resolution `original` variants now require an admin session; display and thumbnail variants remain public for the display runtime.

### Changed

- Refreshed the runtime and tool dependencies: FastAPI 0.165.2, Uvicorn 0.55.0, Pydantic 2.14.4, Pydantic Settings 2.16.4, Pillow 13.0.0, httpx 0.29.0, pytest 9.2.0, structlog 26.1.0, watchdog 7.1.1, croniter 7.0.0, and python-multipart 0.0.34. Rich and Ruff are now installed with the backend requirements for the precheck tooling.
- Refreshed the frontend toolchain: React/React DOM 19.3, React Router 7.18.7, Vite 8.4, TypeScript 7.0.2, Vitest 5.1.2, Playwright 1.65.2, jsdom 31.0.1, Testing Library packages to their current releases, and `@testing-library/jest-dom` 8.0. The React Router update resolves the reported prototype-pollution, ReDoS, XSS, open-redirect, and CSRF advisories; `npm audit` is clean.
- TypeScript 7 required removing the removed `baseUrl` and `ignoreDeprecations` options and using `@testing-library/jest-dom/vitest` for matcher types.
- CI now uses the current GitHub Action majors (`checkout@v7`, `setup-node@v7`, `setup-python@v7`), installs the Rich precheck helper in the frontend job, and runs the Ruff lint gate in the backend job.
- `scripts/do-prechecks.py` now strips `NO_COLOR` from child processes before forcing colour, and the Playwright config does the same, so Node no longer emits a warning that the build gate treated as a failure.

## [1.1.0] - 2026-11-13

### Added

- Per-collection storage paths allowing each collection to have its own storage subdirectory under `storage/originals/`. Collections can use a custom path or default to `originals/{collection_id}/`. The admin UI now displays and allows editing of storage paths per collection.

### Changed

- Updated SPF5000's documented DecentDB baseline to `v2.0.1+` for the latest features and improvements, while keeping the Pi installer on the default `DECENTDB_RELEASE_TAG=latest` behavior.
- Added size-aware DecentDB WAL maintenance so the backend checks logical WAL growth every few minutes and checkpoints once it reaches the configured threshold.
- Added Doctor visibility for oversized DecentDB WAL usage so support snapshots flag checkpoint drift without warning on normal 64 MiB WAL preallocation.
- Fixed DecentDB sidecar handling across recovery, restore cleanup, Doctor snapshots, and Pi installer backups to include `.ddb.wal` / `.ddb.shm` files while preserving legacy `-wal` / `-shm` compatibility.
- Hardened the Pi installer so it refuses to touch database files if the SPF5000 backend service remains active after `systemctl stop`.
- Reduced backend RSS spikes on Linux/Pi deployments by trimming retained glibc heap after image-heavy ingest and background-color derivation work.
- Lowered DecentDB Python driver cache pressure on constrained devices by making the statement-cache size explicit and configurable in SPF5000.
- Reworked local-files scanning and import to stream directory traversal instead of materializing the full tree in memory, while keeping bounded sample results for the UI.
- Slimmed `/api/assets` list responses and the display playlist path so admin and display polling avoid hydrating heavyweight asset metadata and variant structures on every request.
- Reworked sync to process remote items incrementally and merge per-source membership without holding the full selected library in memory.

## [1.0.0] - 2026-03-16

### Added

- FastAPI backend APIs for setup, authentication, health, status, settings, collections, assets, sources, import, and display playback.
- React + TypeScript + Vite frontend flows for `/setup`, `/login`, `/admin`, and the dedicated fullscreen `/display` route.
- Local-files provider support with recursive scanning, SHA-256 duplicate detection, managed originals, and generated display and thumbnail variants.
- Raspberry Pi appliance tooling via `scripts/install-pi.sh`, `scripts/doctor.sh`, and `scripts/uninstall-pi.sh`.
- App-managed quiet-hours behavior stored in DecentDB and enforced by the display client.

### Changed

- Established a repo-level semantic version source via the root `VERSION` file.
- Standardized backend and frontend project metadata on version `1.0.0`.

### Security

- Added single-admin bootstrap and session-cookie authentication for admin routes while keeping `/display` publicly accessible.

[Unreleased]: https://github.com/sphildreth/spf5000/compare/v1.3.0...HEAD
[1.3.0]: https://github.com/sphildreth/spf5000/releases/tag/v1.3.0
[1.2.0]: https://github.com/sphildreth/spf5000/releases/tag/v1.2.0
[1.1.0]: https://github.com/sphildreth/spf5000/releases/tag/v1.1.0
[1.0.0]: https://github.com/sphildreth/spf5000/releases/tag/v1.0.0
