# ============================================================
# Vision Analysis Service (Backed by Real Inference Engine)
# ============================================================

from datetime import datetime, timezone
from fastapi import HTTPException
from app.config import settings
from app.inference import ModelUnavailableError, inference_engine
from app.preprocessing import ImageValidationError, validate_and_preprocess_image
from app.schemas.vision import BoundingBox, VisionAnalysisResponse


class VisionService:
    async def analyze_image(self, image_bytes: bytes, filename: str = "") -> VisionAnalysisResponse:
        """
        Validates image bytes and executes real object detection via CivicInferenceEngine.
        Never uses filename heuristics or fabricated predictions.
        """
        try:
            validated = validate_and_preprocess_image(image_bytes)
        except ImageValidationError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

        try:
            result = inference_engine.predict(validated, include_segmentation=False)
        except ModelUnavailableError as exc:
            raise HTTPException(
                status_code=503,
                detail={"code": "MODEL_UNAVAILABLE", "message": str(exc)},
            ) from exc

        boxes = [
            BoundingBox(
                x=p.bbox_normalized[0],
                y=p.bbox_normalized[1],
                w=round(p.bbox_normalized[2] - p.bbox_normalized[0], 4),
                h=round(p.bbox_normalized[3] - p.bbox_normalized[1], 4),
                label=p.class_name,
                confidence=p.confidence,
            )
            for p in result.predictions
        ]

        return VisionAnalysisResponse(
            category=result.backend_category,
            confidence=result.confidence,
            severity="high" if result.confidence >= settings.HIGH_CONFIDENCE_THRESHOLD else "medium" if result.confidence >= settings.MEDIUM_CONFIDENCE_THRESHOLD else "low",
            detected_objects=[p.class_name for p in result.predictions],
            bounding_boxes=boxes,
            surface_damage_percentage=None,
            processed_at=datetime.now(timezone.utc).isoformat(),
            model_version=result.model_version,
        )


vision_service = VisionService()
