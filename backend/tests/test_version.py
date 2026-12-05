"""Version consistency checks for the single-source-of-truth `VERSION` file."""

from __future__ import annotations

import json
import tomllib

from app.core.version import APP_VERSION, REPO_ROOT


def test_version_metadata_matches_version_file() -> None:
    """Every checked-in version carrier must agree with `VERSION`.

    The backend reads `VERSION` at import time, so a mismatch in package metadata or the README
    badge would ship a build whose reported version is not the one users see on the repository.
    """
    assert (REPO_ROOT / "VERSION").read_text(encoding="utf-8").strip() == APP_VERSION

    backend_project = tomllib.loads(
        (REPO_ROOT / "backend" / "pyproject.toml").read_text(encoding="utf-8")
    )
    assert backend_project["project"]["version"] == APP_VERSION

    frontend_package = json.loads(
        (REPO_ROOT / "frontend" / "package.json").read_text(encoding="utf-8")
    )
    assert frontend_package["version"] == APP_VERSION

    lockfile = json.loads(
        (REPO_ROOT / "frontend" / "package-lock.json").read_text(encoding="utf-8")
    )
    assert lockfile["version"] == APP_VERSION
    assert lockfile["packages"][""]["version"] == APP_VERSION

    readme = (REPO_ROOT / "README.md").read_text(encoding="utf-8")
    assert f"Version {APP_VERSION}" in readme
    assert f"badge/version-{APP_VERSION}-" in readme

    egg_info = REPO_ROOT / "backend" / "spf5000_backend.egg-info" / "PKG-INFO"
    if egg_info.exists():
        version_line = next(
            line
            for line in egg_info.read_text(encoding="utf-8").splitlines()
            if line.startswith("Version:")
        )
        assert version_line.split(":", 1)[1].strip() == APP_VERSION
