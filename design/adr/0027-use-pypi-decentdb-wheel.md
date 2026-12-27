# ADR 0027: Use the Published PyPI DecentDB Wheel

- Status: Accepted
- Date: 2026-12-27

## Context

ADR `0003` selects DecentDB for metadata and settings, but the repository has not pinned a single DecentDB distribution source. Local development instructions require a separate DecentDB source checkout with the Python binding installed editable and `DECENTDB_NATIVE_LIB` pointed at a locally built native library. CI depends on a private `DECENTDB_ARTIFACT_URL` archive and skips backend and Playwright jobs until it is configured. The Pi installer defaults to an unpinned GitHub `latest` release and stages the native library under `vendor/decentdb/` with a generated `DECENTDB_NATIVE_LIB` entry in the systemd unit.

That split makes the tested database version ambiguous: the repo only documents a `v2.0.1+` baseline, different environments can load different engines, and backend tests do not run in CI by default.

DecentDB `3.2.0` is now published on PyPI. Its wheels are self-contained, bundling both the Python binding and the native engine (`libdecentdb.so`) for CPython 3.12-3.15 on Linux x86_64/aarch64 (`manylinux_2_28`), macOS, and Windows.

## Decision

Use the published PyPI `decentdb` package as the single distribution path for SPF5000.

- Pin `decentdb==3.2.0` in `backend/requirements.txt` alongside the other backend dependencies.
- Require Python 3.12+ because the prebuilt PyPI wheels target CPython 3.12-3.15.
- Remove the separate source-checkout, editable-binding, release-archive, and native-library staging steps from local development instructions, CI, and the Pi installer.
- Remove `DECENTDB_NATIVE_LIB` from the managed systemd unit and document that no native-library path override is normally required.
- Keep the installer's explicit in-memory DecentDB connection validation and preserve the backend's `NullConnection` fallback path when the Python package or native engine cannot load.
- Handle field upgrades explicitly in the installer while the service is stopped and after the pre-install backup: probe the existing database with the installed engine, and if it uses a legacy on-disk format, download the matching `decentdb-migrate` executable from the pinned DecentDB GitHub release, migrate to a new database file, validate the migrated database, and atomically replace the active file. Fresh installs and already-current databases do not download the migration tool.

## Consequences

### Positive

- One pinned database version is used across developer machines, CI, and installed appliances.
- CI can always install backend dependencies and run backend pytest, Ruff, and Playwright without a private artifact variable.
- Local and Pi installs no longer need a DecentDB checkout, Rust toolchain, or manually staged native library.
- A `pip install -r backend/requirements.txt` is sufficient to make the backend persistence layer available.
- Field upgrades fail safely when the installed engine cannot open a legacy database format: the installer migrates only after creating a backup and validating the replacement database, and normal app startup fails closed instead of quarantining a legacy-format file as corruption.

### Negative

- Python 3.11 is no longer supported for a standard SPF5000 install because DecentDB does not publish CPython 3.11 wheels. Raspberry Pi OS images must provide Python 3.12+.
- Supported prebuilt wheels are limited to the platforms published upstream; unsupported architectures fall back to manual source installation rather than the appliance installer.
- SPF5000 depends on PyPI availability when building a fresh environment instead of vendoring a release archive.
- Upgrading a database from an older DecentDB format still requires the upstream `decentdb-migrate` tool on the installer path; it is downloaded from the pinned GitHub release only when the existing database needs migration. The pre-migration backup remains in the old format and must be restored with a matching older engine or migrated before use with the new engine.

### Neutral

- The DecentDB Python API, database file format, repository boundary, and `NullConnection` graceful-degradation behavior do not change.
- Existing Pi installs are moved off `DECENTDB_NATIVE_LIB` when the installer rewrites the systemd unit; stale `vendor/decentdb/` contents are not required by the runtime.

## Related decisions

- ADR `0003` — DecentDB remains the metadata and settings store.
- ADR `0010` — the Pi-specific appliance installer remains the deployment automation path, now installing DecentDB through the pinned backend requirements.
