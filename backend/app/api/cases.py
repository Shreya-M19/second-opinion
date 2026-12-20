"""Cases and study image endpoints (all session-protected)."""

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

from app.api.auth import SessionUser, require_csrf_header, require_session
from app.imaging.ingest import UploadValidationError, build_uploaded_case_bundle
from app.schemas import Case, CaseSummary, FailureMessageKey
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


@router.post(
    "/cases/upload",
    response_model=Case,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(require_csrf_header)],
    tags=["cases"],
)
async def upload_case(
    request: Request,
    prior_files: list[UploadFile] = File(...),  # noqa: B008
    current_files: list[UploadFile] = File(...),  # noqa: B008
    title: str = Form(default=""),
    patient_display_id: str = Form(default=""),
    patient_label: str = Form(default=""),
    patient_age_sex: str = Form(default=""),
    reason_for_exam: str = Form(default="Follow-up chest scan for interval comparison."),
    prior_modality: str = Form(default="CT"),
    current_modality: str = Form(default="CT"),
    prior_date: str = Form(default=""),
    current_date: str = Form(default=""),
    prior_description: str = Form(default=""),
    current_description: str = Form(default=""),
    prior_report_text: str = Form(default=""),
    pixel_spacing_mm: float = Form(default=0.70),
    slice_thickness_mm: float = Form(default=2.5),
    user: SessionUser = Depends(require_session),  # noqa: B008
) -> Case:
    store: CaseStore = request.app.state.case_store
    prior_blobs = [(f.filename or "prior", await f.read()) for f in prior_files]
    current_blobs = [(f.filename or "current", await f.read()) for f in current_files]

    try:
        case_id, manifest, assets = build_uploaded_case_bundle(
            title=title,
            patient_display_id=patient_display_id,
            patient_label=patient_label or None,
            patient_age_sex=patient_age_sex or None,
            reason_for_exam=reason_for_exam,
            prior_modality=prior_modality,
            current_modality=current_modality,
            prior_date=prior_date or None,
            current_date=current_date or None,
            prior_description=prior_description or None,
            current_description=current_description or None,
            prior_report_text=prior_report_text or None,
            pixel_spacing_mm=pixel_spacing_mm,
            slice_thickness_mm=slice_thickness_mm,
            prior_files=prior_blobs,
            current_files=current_blobs,
        )
        created = store.save_uploaded_case(case_id, manifest, assets)
    except (UploadValidationError, ValueError) as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={
                "message_key": FailureMessageKey.NOT_COMPARABLE.value,
                "reason": str(exc),
            },
        ) from exc

    request.app.state.db.append_audit(
        "case_uploaded",
        user.uid,
        {
            "case_id": case_id,
            "prior_modality": prior_modality.upper(),
            "current_modality": current_modality.upper(),
        },
    )
    return created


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
