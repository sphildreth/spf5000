from typing import Annotated

from fastapi import (
    APIRouter,
    Depends,
    File,
    Form,
    HTTPException,
    Query,
    Request,
    Response,
    UploadFile,
    status,
)
from fastapi.responses import FileResponse

from app.api.deps import require_admin
from app.schemas.asset import (
    AssetDeleteResponse,
    AssetListItemResponse,
    AssetResponse,
    AssetUploadResponse,
    BulkRemoveFailure,
    BulkRemoveRequest,
    BulkRemoveResponse,
)
from app.services.asset_service import AssetService

router = APIRouter()
_admin_dep = [Depends(require_admin)]


def get_asset_service() -> AssetService:
    return AssetService()


@router.get("", response_model=list[AssetListItemResponse], dependencies=_admin_dep)
def list_assets(
    collection_id: str | None = None,
    svc: AssetService = Depends(get_asset_service),
) -> list[AssetListItemResponse]:
    return [
        AssetListItemResponse.from_domain(asset)
        for asset in svc.list_asset_summaries(collection_id=collection_id)
    ]


@router.get("/{asset_id}", response_model=AssetResponse, dependencies=_admin_dep)
def get_asset(
    asset_id: str, svc: AssetService = Depends(get_asset_service)
) -> AssetResponse:
    asset = svc.get_asset(asset_id)
    if asset is None:
        raise HTTPException(status_code=404, detail="Asset not found")
    return AssetResponse.from_domain(asset)


@router.post(
    "/upload",
    response_model=AssetUploadResponse,
    status_code=201,
    dependencies=_admin_dep,
)
def upload_assets(
    files: Annotated[
        list[UploadFile], File(description="One or more image files to import")
    ],
    collection_id: Annotated[str | None, Form()] = None,
    svc: AssetService = Depends(get_asset_service),
) -> AssetUploadResponse:
    try:
        summary = svc.upload_files(files=files, collection_id=collection_id)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except RuntimeError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    return AssetUploadResponse.from_domain(summary)


@router.post("/bulk-remove", response_model=BulkRemoveResponse, dependencies=_admin_dep)
def bulk_remove_assets(
    body: BulkRemoveRequest,
    svc: AssetService = Depends(get_asset_service),
) -> BulkRemoveResponse:
    try:
        summary = svc.bulk_remove_from_collection(
            collection_id=body.collection_id,
            asset_ids=body.asset_ids,
        )
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return BulkRemoveResponse(
        removed_count=summary.removed_count,
        deactivated_count=summary.deactivated_count,
        errors=[BulkRemoveFailure(**e) for e in summary.errors],
    )


@router.delete(
    "/{asset_id}/delete",
    response_model=AssetDeleteResponse,
    dependencies=_admin_dep,
)
def delete_asset_fully(
    asset_id: str,
    svc: AssetService = Depends(get_asset_service),
) -> AssetDeleteResponse:
    try:
        summary = svc.delete_asset(asset_id=asset_id)
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    return AssetDeleteResponse(
        deleted_files=summary["deleted_files"],
        collections_removed=summary["collections_removed"],
    )


@router.delete(
    "/{asset_id}", status_code=status.HTTP_204_NO_CONTENT, dependencies=_admin_dep
)
def remove_asset_from_collection(
    asset_id: str,
    collection_id: Annotated[str, Query(description="Collection membership to remove")],
    svc: AssetService = Depends(get_asset_service),
) -> Response:
    try:
        svc.remove_from_collection(asset_id=asset_id, collection_id=collection_id)
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get(
    "/{asset_id}/variants/{kind}"
)  # display/thumbnail are intentionally public — served to the display client
def get_asset_variant(
    asset_id: str,
    kind: str,
    request: Request,
    svc: AssetService = Depends(get_asset_service),
) -> FileResponse:
    # `display` and `thumbnail` are public because `/display` is public (ADR 0009). Full-resolution
    # originals are not part of the display contract: asset ids appear in the public playlist, so a
    # public `original` route would let any LAN client download every source photo. Keep them admin
    # only (ADR 0026).
    if kind == "original":
        require_admin(request)

    variant = svc.get_variant_path(asset_id, kind)
    if variant is None:
        raise HTTPException(status_code=404, detail="Asset variant not found")
    path, media_type = variant
    # The URL is keyed by the source checksum, not a fingerprint of the generated bytes, so a
    # derivative regenerated at the same URL would change underneath an `immutable` entry. Cache
    # for an hour and revalidate after that. Originals are private: a shared proxy must not reuse an
    # authenticated response for an unauthenticated caller.
    cache_control = (
        "private, max-age=3600"
        if kind == "original"
        else "public, max-age=3600"
    )
    return FileResponse(
        path=path,
        media_type=media_type,
        headers={"Cache-Control": cache_control},
        content_disposition_type="inline",
    )
