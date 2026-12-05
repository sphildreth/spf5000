from fastapi import APIRouter, Depends

from app.api.deps import require_admin
from app.api.rate_limit import rate_limited
from app.schemas.display import (
    DisplayConfigUpdateRequest,
    DisplayProfileResponse,
    DisplayRefreshResponse,
    PlaybackProgressRequest,
    PlaybackProgressResponse,
    PublicDisplayPlaylistResponse,
)
from app.schemas.weather import DisplayAlertsResponse, DisplayWeatherResponse
from app.services.display_service import DisplayService
from app.services.weather_service import WeatherService

router = APIRouter()
_admin_dep = [Depends(require_admin)]


def get_display_service() -> DisplayService:
    return DisplayService()


def get_weather_service() -> WeatherService:
    return WeatherService()


@router.get("/config", response_model=DisplayProfileResponse, dependencies=_admin_dep)
def get_display_config(
    svc: DisplayService = Depends(get_display_service),
) -> DisplayProfileResponse:
    return DisplayProfileResponse.from_domain(svc.get_config())


@router.put("/config", response_model=DisplayProfileResponse, dependencies=_admin_dep)
def update_display_config(
    request: DisplayConfigUpdateRequest,
    svc: DisplayService = Depends(get_display_service),
) -> DisplayProfileResponse:
    updated = svc.update_config(request.model_dump(exclude_unset=True))
    return DisplayProfileResponse.from_domain(updated)


@router.post("/refresh", response_model=DisplayRefreshResponse, dependencies=_admin_dep)
def refresh_display_cache(
    svc: DisplayService = Depends(get_display_service),
) -> DisplayRefreshResponse:
    invalidated_at = svc.refresh_playlist_cache()
    return DisplayRefreshResponse(refreshed=True, invalidated_at=invalidated_at)


@router.get(
    "/playlist",
    response_model=PublicDisplayPlaylistResponse,
    dependencies=[rate_limited("120/minute")],
)  # intentionally public
def get_display_playlist(
    collection_id: str | None = None,
    preview: bool = False,
    svc: DisplayService = Depends(get_display_service),
) -> PublicDisplayPlaylistResponse:
    """Serve the playback order.

    ``?preview=1`` serves the administrator's read-only view of the current pass: it never deals,
    reconciles, or persists playback state, so opening a preview cannot perturb the kiosk's cycle
    (ADR 0026).
    """
    return PublicDisplayPlaylistResponse.from_domain(
        svc.get_playlist(collection_id=collection_id, preview=preview)
    )


@router.post(
    "/playlist/progress",
    response_model=PlaybackProgressResponse,
    dependencies=[rate_limited("240/minute")],
)  # intentionally public, matches the public playlist
def report_display_playlist_progress(
    request: PlaybackProgressRequest,
    svc: DisplayService = Depends(get_display_service),
) -> PlaybackProgressResponse:
    """Advance the server-owned playback cursor past a photograph the display just showed.

    The endpoint is public, so it only accepts reports that sit at the cursor: identifiers
    that are unknown, already reported, ahead of the cursor, or from a stale cycle are
    ignored. A caller therefore cannot skip ahead through a pass, and state cannot grow.
    Rejections echo the server's current position so a lagging client can resynchronize.
    """
    cycle = svc.report_playback_position(
        asset_id=request.asset_id,
        collection_id=request.collection_id,
        cycle_id=request.playback_cycle_id,
    )
    if cycle is None:
        current = svc.current_playback_cycle(collection_id=request.collection_id)
        return PlaybackProgressResponse(
            accepted=False,
            playback_position=current.position if current else 0,
            playback_cycle_id=current.cycle_id if current else "",
        )
    return PlaybackProgressResponse(
        accepted=True,
        playback_position=cycle.position,
        playback_cycle_id=cycle.cycle_id,
    )


@router.get("/new-assets/count", dependencies=[rate_limited("120/minute")])
def get_new_assets_count(
    since: str,
    collection_id: str | None = None,
    svc: DisplayService = Depends(get_display_service),
) -> dict:
    """Check if there are new assets imported since the given timestamp."""
    count = svc.count_new_assets_since(since, collection_id)
    return {"new_assets_count": count, "since": since}


@router.get(
    "/weather",
    response_model=DisplayWeatherResponse,
    dependencies=[rate_limited("60/minute")],
)  # intentionally public
def get_display_weather(
    svc: WeatherService = Depends(get_weather_service),
) -> DisplayWeatherResponse:
    return DisplayWeatherResponse.model_validate(svc.get_display_weather_payload())


@router.get(
    "/alerts",
    response_model=DisplayAlertsResponse,
    dependencies=[rate_limited("60/minute")],
)  # intentionally public
def get_display_alerts(
    svc: WeatherService = Depends(get_weather_service),
) -> DisplayAlertsResponse:
    return DisplayAlertsResponse.model_validate(svc.get_display_alerts_payload())
