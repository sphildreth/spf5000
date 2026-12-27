from __future__ import annotations

import structlog
from datetime import datetime, timezone

from PIL import Image

from app.core.config import settings
from app.db.connection import (
    exclusive_database_access,
    get_connection,
    is_null_connection,
    reset_connection_state,
)
from app.db.recovery import (
    existing_database_paths,
    is_recoverable_database_error,
    quarantine_unreadable_database,
)

LOGGER = structlog.get_logger(__name__)

DEFAULT_SOURCE_ID = "default-local-files"
DEFAULT_COLLECTION_ID = "default-collection"
DEFAULT_DISPLAY_PROFILE_ID = "default-display-profile"
DEFAULT_SETTINGS = {
    "frame_name": "SPF5000",
    "display_variant_width": str(settings.display_max_width),
    "display_variant_height": str(settings.display_max_height),
    "thumbnail_max_size": str(settings.thumbnail_max_size),
    "slideshow_interval_seconds": "30",
    "transition_mode": "slide",
    "transition_duration_ms": "700",
    "fit_mode": "contain",
    "shuffle_enabled": "1",
    "shuffle_bag_enabled": "1",
    "selected_collection_id": DEFAULT_COLLECTION_ID,
    "active_display_profile_id": DEFAULT_DISPLAY_PROFILE_ID,
    "background_fill_mode": "black",
    "theme_id": "default-dark",
    "home_city_accent_style": "default",
    # Sleep schedule defaults — display is off by default; 22:00 → 08:00 is a sensible preset.
    "sleep_schedule_enabled": "0",
    "sleep_start_local_time": "22:00",
    "sleep_end_local_time": "08:00",
    "display_timezone": "",
    "weather_enabled": "0",
    "weather_provider": "nws",
    "weather_location": '{"label":"","latitude":null,"longitude":null}',
    "weather_units": "f",
    "weather_position": "top-right",
    "weather_scale": "1.0",
    "weather_refresh_minutes": "15",
    "weather_show_precipitation": "1",
    "weather_show_humidity": "1",
    "weather_show_wind": "1",
    "weather_alerts_enabled": "1",
    "weather_alert_fullscreen_enabled": "1",
    "weather_alert_minimum_severity": "minor",
    "weather_alert_repeat_enabled": "1",
    "weather_alert_repeat_interval_minutes": "5",
    "weather_alert_repeat_display_seconds": "20",
    # Auto-scan defaults — disabled by default; cron schedule empty means no scheduled scans.
    "auto_scan_enabled": "0",
    "auto_scan_cron_schedule": "",
    "auto_watch_enabled": "0",
    "auto_watch_debounce_seconds": "5",
}

TABLE_STATEMENTS = {
    "settings": """
        create table settings (
            key text primary key,
            value text not null,
            updated_at text not null
        )
    """,
    "admin_users": """
        create table admin_users (
            id text primary key,
            username text not null unique,
            password_hash text not null,
            enabled integer not null default 1,
            created_at text not null,
            updated_at text not null,
            last_login_at text
        )
    """,
    "system_state": """
        create table system_state (
            key text primary key,
            value text not null,
            updated_at text not null
        )
    """,
    "sources": """
        create table sources (
            id text primary key,
            name text not null,
            provider_type text not null,
            import_path text not null,
            enabled integer not null default 1,
            created_at text not null,
            updated_at text not null,
            last_scan_at text,
            last_import_at text
        )
    """,
    "collections": """
        create table collections (
            id text primary key,
            name text not null,
            description text not null,
            source_id text,
            is_default integer not null default 0,
            is_active integer not null default 1,
            storage_path text,
            created_at text not null,
            updated_at text not null
        )
    """,
    "assets": """
        create table assets (
            id text primary key,
            source_id text not null,
            checksum_sha256 text not null unique,
            filename text not null,
            original_filename text not null,
            original_extension text not null,
            mime_type text not null,
            width integer not null,
            height integer not null,
            size_bytes integer not null,
            imported_from_path text not null,
            local_original_path text not null,
            metadata_json text not null default '{}',
            created_at text not null,
            updated_at text not null,
            imported_at text not null,
            is_active integer not null default 1
        )
    """,
    "asset_variants": """
        create table asset_variants (
            id text primary key,
            asset_id text not null,
            kind text not null,
            local_path text not null,
            mime_type text not null,
            width integer not null,
            height integer not null,
            size_bytes integer not null,
            created_at text not null,
            unique(asset_id, kind)
        )
    """,
    "collection_assets": """
        create table collection_assets (
            collection_id text not null,
            asset_id text not null,
            sort_order integer not null default 0,
            added_at text not null,
            primary key (collection_id, asset_id)
        )
    """,
    "import_jobs": """
        create table import_jobs (
            id text primary key,
            job_type text not null,
            status text not null,
            source_id text,
            collection_id text,
            import_path text not null,
            discovered_count integer not null default 0,
            imported_count integer not null default 0,
            duplicate_count integer not null default 0,
            skipped_count integer not null default 0,
            error_count integer not null default 0,
            sample_filenames text not null default '[]',
            message text not null default '',
            started_at text not null,
            completed_at text
        )
    """,
    "display_profiles": """
        create table display_profiles (
            id text primary key,
            name text not null,
            selected_collection_id text,
            slideshow_interval_seconds integer not null,
            transition_mode text not null,
            transition_duration_ms integer not null,
            fit_mode text not null,
            shuffle_enabled integer not null,
            idle_message text not null default '',
            refresh_interval_seconds integer not null default 60,
            is_default integer not null default 0,
            created_at text not null,
            updated_at text not null
        )
    """,
    # Server-owned slideshow playback cycle (ADR 0024). One row per playable scope; order_json holds
    # the permutation of eligible asset ids for the current show-all-before-repeat cycle.
    "display_playback_state": """
        create table display_playback_state (
            collection_key text primary key,
            mode text not null,
            cycle_id text not null,
            order_json text not null,
            position integer not null default 0,
            updated_at text not null
        )
    """,
    "provider_auth_flows": """
        create table provider_auth_flows (
            id text primary key,
            provider_name text not null,
            status text not null,
            request_id text not null,
            device_display_name text not null,
            device_code text not null,
            user_code text not null,
            verification_uri text not null,
            verification_uri_complete text,
            interval_seconds integer not null,
            expires_at text not null,
            last_polled_at text,
            next_poll_at text,
            error_message text not null default '',
            created_at text not null,
            updated_at text not null,
            completed_at text
        )
    """,
    "provider_accounts": """
        create table provider_accounts (
            id text primary key,
            provider_name text not null unique,
            connection_state text not null,
            account_subject text,
            account_email text,
            account_display_name text,
            account_picture_url text,
            access_token text,
            refresh_token text,
            scope text not null default '',
            access_token_expires_at text,
            request_id text,
            device_id text,
            device_display_name text,
            settings_uri text,
            media_sources_set integer not null default 0,
            device_poll_interval_seconds integer not null default 30,
            device_created_at text,
            last_device_poll_at text,
            connected_at text,
            disconnected_at text,
            last_sync_requested_at text,
            last_completed_sync_at text,
            current_error text not null default '',
            created_at text not null,
            updated_at text not null
        )
    """,
    "weather_provider_state": """
        create table weather_provider_state (
            provider_name text primary key,
            provider_display_name text not null,
            status text not null,
            available integer not null default 1,
            configured integer not null default 0,
            location_label text not null default '',
            last_weather_refresh_at text,
            last_alert_refresh_at text,
            last_successful_weather_refresh_at text,
            last_successful_alert_refresh_at text,
            current_error text not null default '',
            updated_at text not null
        )
    """,
    "weather_current_conditions": """
        create table weather_current_conditions (
            provider_name text not null,
            provider_display_name text not null,
            location_key text not null,
            location_label text not null,
            condition text not null,
            icon_token text not null,
            temperature_c real,
            humidity_percent integer,
            wind_speed_mph real,
            wind_direction text,
            precipitation_probability_percent integer,
            observed_at text,
            fetched_at text not null,
            attribution text not null default 'National Weather Service',
            is_stale integer not null default 0,
            primary key (provider_name, location_key)
        )
    """,
    "weather_alerts": """
        create table weather_alerts (
            id text primary key,
            provider_name text not null,
            provider_display_name text not null,
            location_key text not null,
            source_alert_id text not null,
            event text not null,
            severity text not null,
            certainty text not null,
            urgency text not null,
            headline text not null,
            description text not null,
            instruction text not null,
            area text not null,
            status text not null,
            issued_at text,
            effective_at text,
            expires_at text,
            ends_at text,
            attribution text not null,
            escalation_mode text not null,
            display_priority integer not null,
            event_priority integer not null,
            updated_at text not null,
            fetched_at text not null,
            is_active integer not null default 1
        )
    """,
    "weather_refresh_runs": """
        create table weather_refresh_runs (
            id text primary key,
            provider_name text not null,
            refresh_kind text not null,
            trigger text not null,
            status text not null,
            message text not null default '',
            error_message text not null default '',
            started_at text not null,
            completed_at text
        )
    """,
}

INDEX_STATEMENTS = {
    "idx_assets_source_id": "create index idx_assets_source_id on assets (source_id)",
    "idx_assets_imported_at": "create index idx_assets_imported_at on assets (imported_at)",
    "idx_collection_assets_asset_id": "create index idx_collection_assets_asset_id on collection_assets (asset_id)",
    "idx_asset_variants_asset_kind": "create index idx_asset_variants_asset_kind on asset_variants (asset_id, kind)",
    "idx_import_jobs_source_id": "create index idx_import_jobs_source_id on import_jobs (source_id)",
    "idx_provider_auth_flows_provider_status": "create index idx_provider_auth_flows_provider_status on provider_auth_flows (provider_name, status)",
    "idx_weather_alerts_provider_location": "create index idx_weather_alerts_provider_location on weather_alerts (provider_name, location_key)",
    "idx_weather_refresh_runs_provider_started": "create index idx_weather_refresh_runs_provider_started on weather_refresh_runs (provider_name, started_at)",
    "idx_import_jobs_started_at": "create index idx_import_jobs_started_at on import_jobs (started_at desc, id desc)",
    "idx_assets_active_imported_at": "create index idx_assets_active_imported_at on assets (is_active, imported_at desc)",
    "idx_display_profiles_default": "create index idx_display_profiles_default on display_profiles (is_default)",
}


def utc_now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _existing_columns(conn, table_name: str) -> set[str]:
    columns = conn.get_table_columns(table_name)
    return {str(column["name"]) for column in columns}


def _ensure_column(conn, table_name: str, column_name: str, definition: str) -> None:
    if column_name in _existing_columns(conn, table_name):
        return
    conn.execute(f"alter table {table_name} add column {column_name} {definition}")


def initialize_storage() -> None:
    directories = [
        settings.data_dir,
        settings.cache_dir,
        settings.log_dir,
        settings.database_path.parent,
        settings.storage_dir,
        settings.originals_dir,
        settings.display_variants_dir,
        settings.thumbnails_dir,
        settings.staging_dir,
        settings.import_staging_dir,
        settings.sources_root_dir,
        settings.local_import_dir,
        settings.fallback_assets_dir,
    ]
    for directory in directories:
        directory.mkdir(parents=True, exist_ok=True)

    fallback_file = settings.fallback_assets_dir / "empty-display.jpg"
    if not fallback_file.exists():
        image = Image.new(
            "RGB",
            (settings.display_max_width, settings.display_max_height),
            color=(0, 0, 0),
        )
        image.save(fallback_file, format="JPEG", quality=settings.jpeg_quality)


def bootstrap_database() -> None:
    with get_connection() as conn:
        if is_null_connection(conn):
            LOGGER.warning("decentdb_unavailable_null_fallback")
            return

        existing_tables = set(conn.list_tables())
        for table_name, statement in TABLE_STATEMENTS.items():
            if table_name not in existing_tables:
                conn.execute(statement)

        existing_indexes = {
            str(index["name"]): index for index in conn.list_indexes()
        }
        for index_name, statement in INDEX_STATEMENTS.items():
            if index_name not in existing_indexes:
                conn.execute(statement)

        weather_alerts_index = existing_indexes.get("idx_weather_alerts_provider_location")
        if weather_alerts_index is not None:
            columns = [str(column) for column in weather_alerts_index.get("columns") or []]
            if columns != ["provider_name", "location_key"]:
                conn.execute("drop index if exists idx_weather_alerts_provider_location")
                conn.execute(INDEX_STATEMENTS["idx_weather_alerts_provider_location"])

        _ensure_column(
            conn,
            "display_profiles",
            "idle_message",
            "text not null default 'Add photos from the admin UI to begin playback.'",
        )
        _ensure_column(
            conn,
            "display_profiles",
            "refresh_interval_seconds",
            "integer not null default 60",
        )
        _ensure_column(conn, "admin_users", "last_login_at", "text")
        _ensure_column(conn, "provider_auth_flows", "verification_uri_complete", "text")
        _ensure_column(conn, "provider_auth_flows", "last_polled_at", "text")
        _ensure_column(conn, "provider_auth_flows", "next_poll_at", "text")
        _ensure_column(conn, "provider_accounts", "last_sync_requested_at", "text")
        _ensure_column(conn, "provider_accounts", "last_completed_sync_at", "text")
        _ensure_column(conn, "collections", "storage_path", "text")

        now = utc_now()
        for key, value in DEFAULT_SETTINGS.items():
            cursor = conn.execute("select value from settings where key = ?", (key,))
            if cursor.fetchone() is None:
                conn.execute(
                    "insert into settings (key, value, updated_at) values (?, ?, ?)",
                    (key, value, now),
                )

        if (
            conn.execute(
                "select id from sources where id = ?", (DEFAULT_SOURCE_ID,)
            ).fetchone()
            is None
        ):
            conn.execute(
                """
                insert into sources (
                    id, name, provider_type, import_path, enabled, created_at, updated_at, last_scan_at, last_import_at
                ) values (?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    DEFAULT_SOURCE_ID,
                    "Local Files",
                    "local_files",
                    str(settings.local_import_dir),
                    1,
                    now,
                    now,
                    None,
                    None,
                ),
            )

        if (
            conn.execute(
                "select id from collections where id = ?", (DEFAULT_COLLECTION_ID,)
            ).fetchone()
            is None
        ):
            conn.execute(
                """
                insert into collections (
                    id, name, description, source_id, is_default, is_active, created_at, updated_at
                ) values (?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    DEFAULT_COLLECTION_ID,
                    "All Photos",
                    "Default collection for locally managed photos.",
                    DEFAULT_SOURCE_ID,
                    1,
                    1,
                    now,
                    now,
                ),
            )

        if (
            conn.execute(
                "select id from display_profiles where id = ?",
                (DEFAULT_DISPLAY_PROFILE_ID,),
            ).fetchone()
            is None
        ):
            conn.execute(
                """
                insert into display_profiles (
                    id, name, selected_collection_id, slideshow_interval_seconds, transition_mode,
                    transition_duration_ms, fit_mode, shuffle_enabled, idle_message, refresh_interval_seconds,
                    is_default, created_at, updated_at
                ) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    DEFAULT_DISPLAY_PROFILE_ID,
                    "Default Display",
                    DEFAULT_COLLECTION_ID,
                    int(DEFAULT_SETTINGS["slideshow_interval_seconds"]),
                    DEFAULT_SETTINGS["transition_mode"],
                    int(DEFAULT_SETTINGS["transition_duration_ms"]),
                    DEFAULT_SETTINGS["fit_mode"],
                    int(DEFAULT_SETTINGS["shuffle_enabled"]),
                    "Add photos from the admin UI to begin playback.",
                    60,
                    1,
                    now,
                    now,
                ),
            )



def initialize_runtime() -> None:
    initialize_storage()
    try:
        bootstrap_database()
    except Exception as exc:
        if not is_recoverable_database_error(exc):
            raise

        existing_paths = existing_database_paths()
        if not existing_paths:
            raise

        recovery_dir, moved_paths = quarantine_unreadable_database(
            reset_connection_state=reset_connection_state,
            exclusive_database_access=exclusive_database_access,
        )
        LOGGER.error(
            "decentdb_bootstrap_failed_corrupt",
            database_path=str(settings.database_path),
            moved_files=[path.name for path in moved_paths],
            recovery_dir=str(recovery_dir),
            exc_info=exc,
        )
        bootstrap_database()
        LOGGER.warning(
            "decentdb_recovered_from_quarantine",
            recovery_dir=str(recovery_dir),
        )
