"""Router + Case Q&A endpoint (`POST /api/ask`)."""

import json
import re

from fastapi import APIRouter, Depends, HTTPException, Request, status

from app.agents.llm_client import LlmGateway, ProviderUnavailableError
from app.agents.schemas import CaseQaOutput, RouterOutput
from app.api.auth import SessionUser, require_csrf_header, require_session
from app.api.limits import RateLimitExceeded, SlidingWindowLimiter
from app.prompts.loader import get_prompt
from app.runs.engine import RunEngine
from app.schemas import AskRequest, AskResponse
from app.schemas.guard import SchemaError
from app.storage.case_store import CaseNotFoundError, CaseStore
from app.storage.db import Database

CLINICAL_JUDGEMENT_REFUSAL = (
    "That's a clinical judgement for you to make. I can show what changed between the scans."
)
UNANSWERABLE_FALLBACK = "I can't answer that from these studies."
REPHRASE_FALLBACK = 'Try asking "What changed since the last scan?"'

_CLINICAL_ADVICE_RE = re.compile(
    r"\b(?:treat(?:ment)?|prescribe|antibiotics?|chemo(?:therapy)?|biopsy|surgery|"
    r"prognosis|cancer|malignant|benign|diagnos(?:e|is)|stage|staging)\b",
    re.IGNORECASE,
)
_DIAG_OUTPUT_RE = re.compile(
    r"\b(?:malignant|cancer|benign|metastas\w*|tumou?r|carcinoma)\b",
    re.IGNORECASE,
)

router = APIRouter(
    tags=["ask"],
    dependencies=[Depends(require_session), Depends(require_csrf_header)],
)


@router.post("/ask", response_model=AskResponse)
async def ask_endpoint(
    payload: AskRequest,
    request: Request,
    user: SessionUser = Depends(require_session),  # noqa: B008
) -> AskResponse:
    limiter: SlidingWindowLimiter = request.app.state.asks_limiter
    try:
        limiter.check_and_record(user.uid)
    except RateLimitExceeded as exc:
        raise HTTPException(status_code=status.HTTP_429_TOO_MANY_REQUESTS) from exc

    q = payload.question.strip()
    if _CLINICAL_ADVICE_RE.search(q):
        return AskResponse(
            kind="answer",
            answer=CLINICAL_JUDGEMENT_REFUSAL,
            refs=[],
        )

    db: Database = request.app.state.db
    store: CaseStore = request.app.state.case_store
    engine: RunEngine = request.app.state.run_engine
    llm: LlmGateway | None = getattr(request.app.state, "llm_gateway", None)

    try:
        case_obj = store.get_case(payload.case_id)
    except CaseNotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND) from exc

    verified_result = db.get_result(payload.run_id) if payload.run_id else None
    has_result = verified_result is not None

    if llm is None:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE)

    router_prompt = get_prompt("router")
    router_input = f"<question>{q}</question>\nhas_result: {str(has_result).lower()}"
    try:
        routed = await llm.generate_structured(
            prompt=router_prompt,
            user_content=router_input,
            schema_cls=RouterOutput,
            agent_name="router",
            run_id=payload.run_id,
        )
    except (ProviderUnavailableError, SchemaError) as exc:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE) from exc

    if routed.intent in {"compare", "choose_prior"}:
        if not engine.has_pipeline():
            raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE)
        prior_id: str | None = None
        if routed.prior_hint.modality:
            matching = [
                s.study_id
                for s in case_obj.studies
                if s.role.value == "prior" and s.modality.value == routed.prior_hint.modality
            ]
            if len(matching) == 1:
                prior_id = matching[0]
        run_id = await engine.start(payload.case_id, prior_id, user_id=user.uid)
        return AskResponse(kind="run_started", run_id=run_id)

    if routed.intent == "question" and verified_result is not None:
        qa_prompt = get_prompt("case_qa")
        qa_context = {
            "findings": [f.model_dump(mode="json") for f in verified_result.findings],
            "held_back": [h.model_dump(mode="json") for h in verified_result.held_back],
            "prior_report": case_obj.prior_report.model_dump(mode="json")
            if case_obj.prior_report
            else None,
            "studies": [s.model_dump(mode="json") for s in case_obj.studies],
        }
        qa_input = f"<question>{q}</question>\nContext:\n{json.dumps(qa_context)}"
        try:
            qa_out = await llm.generate_structured(
                prompt=qa_prompt,
                user_content=qa_input,
                schema_cls=CaseQaOutput,
                agent_name="case_qa",
                run_id=payload.run_id,
            )
        except (ProviderUnavailableError, SchemaError) as exc:
            raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE) from exc

        answer_text = qa_out.answer.strip() or UNANSWERABLE_FALLBACK
        if _DIAG_OUTPUT_RE.search(answer_text):
            answer_text = CLINICAL_JUDGEMENT_REFUSAL
            return AskResponse(kind="answer", answer=answer_text, refs=[])

        return AskResponse(
            kind="answer",
            answer=answer_text,
            refs=qa_out.refs if qa_out.answerable else [],
        )

    return AskResponse(kind="rephrase", message=REPHRASE_FALLBACK)
