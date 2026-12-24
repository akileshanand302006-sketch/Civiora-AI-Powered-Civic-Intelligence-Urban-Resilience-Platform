"""Production prediction, batch prediction, model info, and feedback endpoints."""

from __future__ import annotations

import hmac
import json
import logging
import os
from typing import List, Optional

from fastapi import APIRouter, Depends, File, Header, HTTPException, Query, UploadFile

from app.config import settings
from app.inference import ModelUnavailableError, inference_engine
from app.preprocessing import ImageValidationError, validate_and_preprocess_image
from app.schemas.prediction import (
    BatchPredictItemResult,
    BatchPredictResponse,
    FeedbackRequest,
    FeedbackResponse,
    ModelInfoResponse,
    PredictResponse,
)

logger = logging.getLogger("civiora.ai.routes.predict")
router = APIRouter(tags=["Civiora Inference"])


def verify_internal_service_key(
    x_ai_service_key: Optional[str] = Header(default=None, alias="X-AI-Service-Key"),
) -> None:
    """Restrict inference & feedback endpoints to trusted backend when AI_REQUIRE_AUTH is enabled."""
    if not settings.AI_REQUIRE_AUTH:
        return
    expected = settings.AI_SERVICE_SECRET
    if not x_ai_service_key or not hmac.compare_digest(x_ai_service_key, expected):
        raise HTTPException(status_code=401, detail="Unauthorized AI service request.")


async def _read_upload_bounded(uf: UploadFile, max_bytes: int = settings.MAX_UPLOAD_SIZE_BYTES) -> bytes:
    """Stream upload in 1 MB chunks and abort cleanly with HTTP 413 if limit is exceeded."""
    chunks: List[bytes] = []
    total = 0
    chunk_size = 1024 * 1024  # 1 MB
    while True:
        chunk = await uf.read(chunk_size)
        if not chunk:
            break
        total += len(chunk)
        if total > max_bytes:
            raise HTTPException(
                status_code=413,
                detail=f"Uploaded image exceeds maximum allowed limit ({max_bytes // (1024 * 1024)} MB).",
            )
        chunks.append(chunk)
    return b"".join(chunks)


@router.get("/model/info", response_model=ModelInfoResponse)
def get_model_info() -> ModelInfoResponse:
    """Return actual model readiness, trained status, weights metadata, classes, and thresholds."""
    return ModelInfoResponse(**inference_engine.get_model_info())


@router.post("/predict", response_model=PredictResponse, dependencies=[Depends(verify_internal_service_key)])
async def predict_image(
    file: UploadFile = File(...),
    include_segmentation: bool = Query(default=False),
) -> PredictResponse:
    content = await _read_upload_bounded(file)
    try:
        validated = validate_and_preprocess_image(content, content_type=file.content_type)
    except ImageValidationError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    try:
        return inference_engine.predict(validated, include_segmentation=include_segmentation)
    except ModelUnavailableError as exc:
        logger.error(json.dumps({"event": "predict_unavailable", "error": str(exc)}))
        raise HTTPException(
            status_code=503,
            detail={"code": "MODEL_UNAVAILABLE", "message": str(exc)},
        ) from exc
    except Exception as exc:
        logger.exception(json.dumps({"event": "predict_error", "error": str(exc)}))
        raise HTTPException(status_code=500, detail=f"Inference failed: {exc}") from exc


@router.post("/predict/batch", response_model=BatchPredictResponse, dependencies=[Depends(verify_internal_service_key)])
async def predict_batch(
    files: List[UploadFile] = File(...),
    include_segmentation: bool = Query(default=False),
) -> BatchPredictResponse:
    if not files:
        raise HTTPException(status_code=400, detail="At least one image file is required.")
    if len(files) > settings.MAX_BATCH_FILES:
        raise HTTPException(
            status_code=400,
            detail=f"Batch size {len(files)} exceeds maximum allowed ({settings.MAX_BATCH_FILES}).",
        )

    results: List[BatchPredictItemResult] = []
    succeeded = 0
    failed = 0

    for uf in files:
        fname = os.path.basename(uf.filename or "unnamed.jpg") or "unnamed.jpg"
        try:
            content = await _read_upload_bounded(uf)
            validated = validate_and_preprocess_image(content, content_type=uf.content_type)
            pred = inference_engine.predict(validated, include_segmentation=include_segmentation)
            results.append(BatchPredictItemResult(filename=fname, success=True, prediction=pred))
            succeeded += 1
        except ModelUnavailableError as exc:
            raise HTTPException(
                status_code=503,
                detail={"code": "MODEL_UNAVAILABLE", "message": str(exc)},
            ) from exc
        except ImageValidationError as exc:
            results.append(BatchPredictItemResult(filename=fname, success=False, error=str(exc)))
            failed += 1
        except Exception as exc:
            results.append(BatchPredictItemResult(filename=fname, success=False, error=str(exc)))
            failed += 1

    return BatchPredictResponse(
        success=failed == 0,
        total=len(files),
        succeeded=succeeded,
        failed=failed,
        results=results,
    )


@router.post("/feedback", response_model=FeedbackResponse, dependencies=[Depends(verify_internal_service_key)])
def submit_feedback(payload: FeedbackRequest) -> FeedbackResponse:
    """Persist correction feedback for admin review without modifying original predictions or auto-training."""
    fb_id = inference_engine.record_feedback(payload.model_dump())
    return FeedbackResponse(
        success=True,
        feedback_id=fb_id,
        queued_for_review=True,
        auto_trained=False,
        message="Correction queued for authorized administrator review before future dataset inclusion.",
    )
