"""Cases and study image endpoints (all session-protected)."""

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response, status

from app.api.auth import require_session
from app.schemas import Case, CaseSummary
from app.storage.case_store import (
    CaseNotFoundError,
    CaseStore,
    ImageNotFoundError,
    StudyNotFoundError,
)

IMAGE_CACHE_CONTROL = "private, max-age=3600"

router = APIRouter(dependencies=[Depends(require_session)])


@router.get("/cases", response_model=list[CaseSummary], tags=["cases"])
async def list_cases(request: Request) -> list[CaseSummary]:
    store: CaseStore = request.app.state.case_store
    return store.list_cases()


@router.get("/cases/{case_id}", response_model=Case, tags=["cases"])
async def get_case(case_id: str, request: Request) -> Case:
    store: CaseStore = request.app.state.case_store
    try:
        return store.get_case(case_id)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST) from exc
    except CaseNotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND) from exc


@router.get(
    "/studies/{study_id}/slices/{index}",
    responses={200: {"content": {"image/jpeg": {}}}},
    tags=["studies"],
)
async def get_slice(
    study_id: str,
    index: int,
    request: Request,
    window: str = Query(default="lung", pattern="^(lung|soft)$"),
) -> Response:
    store: CaseStore = request.app.state.case_store
    try:
        jpeg = store.get_slice_jpeg(study_id, index, window=window)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST) from exc
    except (StudyNotFoundError, ImageNotFoundError) as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND) from exc
    return Response(
        content=jpeg,
        media_type="image/jpeg",
        headers={"Cache-Control": IMAGE_CACHE_CONTROL},
    )


@router.get(
    "/studies/{study_id}/image",
    responses={200: {"content": {"image/jpeg": {}}}},
    tags=["studies"],
)
async def get_xray_image(study_id: str, request: Request) -> Response:
    store: CaseStore = request.app.state.case_store
    try:
        jpeg = store.get_xray_jpeg(study_id)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST) from exc
    except (StudyNotFoundError, ImageNotFoundError) as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND) from exc
    return Response(
        content=jpeg,
        media_type="image/jpeg",
        headers={"Cache-Control": IMAGE_CACHE_CONTROL},
    )
