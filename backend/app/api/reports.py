"""Saved report retrieval endpoint."""

from fastapi import APIRouter, Depends, HTTPException, Request, status

from app.api.auth import require_session
from app.schemas import SavedReport
from app.storage.db import Database

router = APIRouter(tags=["reports"], dependencies=[Depends(require_session)])


@router.get("/reports/{report_id}", response_model=SavedReport)
async def get_report(report_id: str, request: Request) -> SavedReport:
    db: Database = request.app.state.db
    report = db.get_report(report_id)
    if report is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND)
    return report
