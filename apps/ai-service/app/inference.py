"""Modular YOLO26n / YOLO11n Civic Issue Inference Engine.

Never returns simulated or hardcoded predictions.
Lazily imports PyTorch/Ultralytics so the API reports honest readiness even if runtime is unavailable.
"""

from __future__ import annotations

import json
import logging
import time
import uuid
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

from app.config import settings
from app.preprocessing import ValidatedImage
from app.schemas.prediction import (
    DetectionPrediction,
    PredictResponse,
    SegmentationMaskPrediction,
)

logger = logging.getLogger("civiora.ai.inference")

CIVIORA_CLASSES: List[Dict[str, Any]] = [
    {"id": 0, "name": "pothole", "backend_category": "pothole"},
    {"id": 1, "name": "longitudinal_crack", "backend_category": "road_damage"},
    {"id": 2, "name": "transverse_crack", "backend_category": "road_damage"},
    {"id": 3, "name": "alligator_crack", "backend_category": "road_damage"},
    {"id": 4, "name": "garbage_pile", "backend_category": "garbage_accumulation"},
    {"id": 5, "name": "plastic_bottle", "backend_category": "garbage_accumulation"},
    {"id": 6, "name": "overflowing_bin", "backend_category": "garbage_accumulation"},
    {"id": 7, "name": "exposed_electrical_wire", "backend_category": "exposed_electrical_hazard"},
    {"id": 8, "name": "damaged_electrical_pole", "backend_category": "exposed_electrical_hazard"},
    {"id": 9, "name": "damaged_transformer", "backend_category": "transformer_hazard"},
    {"id": 10, "name": "waterlogging", "backend_category": "flooding"},
    {"id": 11, "name": "drainage_damage", "backend_category": "drainage_blockage"},
]

CLASS_TO_BACKEND: Dict[str, str] = {c["name"]: c["backend_category"] for c in CIVIORA_CLASSES}
CLASS_TO_BACKEND.update({
    "road_crack": "road_damage",
    "garbage": "garbage_accumulation",
    "drainage_obstruction": "drainage_blockage",
    "damaged_streetlight": "broken_streetlight",
    "damaged_traffic_sign": "damaged_traffic_signal",
    "water_leak": "water_leakage",
    "unknown": "other",
    "other": "other",
})


class ModelUnavailableError(RuntimeError):
    """Raised when a trained model checkpoint or ML runtime is not available."""


def evaluate_confidence_policy(
    top_confidence: float,
    suggested_category: str,
    high_threshold: float = settings.HIGH_CONFIDENCE_THRESHOLD,
    medium_threshold: float = settings.MEDIUM_CONFIDENCE_THRESHOLD,
) -> Tuple[str, bool, str]:
    """Classify confidence into High (>=0.65), Medium (0.25-0.64), or Low (<0.25 / unknown) by default (overridden by settings)."""
    if suggested_category in ("unknown", "other") or top_confidence < medium_threshold:
        return "low", True, "manual_review_required"
    if top_confidence >= high_threshold:
        return "high", False, "confirm_suggestion"
    return "medium", True, "request_confirmation"


class CivicInferenceEngine:
    """Modular inference service wrapping Ultralytics YOLO26n (and optional YOLO26n-seg)."""

    def __init__(
        self,
        model_path: str = settings.MODEL_PATH,
        seg_model_path: str = settings.SEG_MODEL_PATH,
        model_version: str = settings.MODEL_VERSION,
    ):
        self.model_path = Path(model_path)
        self.seg_model_path = Path(seg_model_path)
        self.model_version = model_version
        self._model: Any = None
        self._seg_model: Any = None
        self._runtime_checked = False
        self._runtime_available = False
        self._runtime_error: Optional[str] = None
        self._resolved_device: str = "cpu"

    def check_runtime(self) -> Tuple[bool, Optional[str], str]:
        if self._runtime_checked:
            return self._runtime_available, self._runtime_error, self._resolved_device

        self._runtime_checked = True
        try:
            import torch  # type: ignore
            from ultralytics import YOLO  # type: ignore # noqa: F401

            if settings.DEVICE == "cpu":
                self._resolved_device = "cpu"
            elif torch.cuda.is_available():
                self._resolved_device = "0"
            else:
                self._resolved_device = "cpu"

            self._runtime_available = True
            self._runtime_error = None
        except Exception as exc:
            self._runtime_available = False
            self._runtime_error = f"{type(exc).__name__}: {exc}"
            self._resolved_device = "cpu"
        return self._runtime_available, self._runtime_error, self._resolved_device

    @property
    def weights_exists(self) -> bool:
        return self.model_path.is_file() and self.model_path.stat().st_size > 0

    @property
    def seg_weights_exists(self) -> bool:
        return self.seg_model_path.is_file() and self.seg_model_path.stat().st_size > 0

    @property
    def is_trained(self) -> bool:
        # Trained model requires an actual Civiora weights checkpoint at models/best.pt
        return self.weights_exists

    def _ensure_loaded(self) -> None:
        if not self.weights_exists:
            raise ModelUnavailableError(
                f"Trained model weights not found at {self.model_path}. Complete model training before running /predict."
            )
        ok, err, _ = self.check_runtime()
        if not ok:
            raise ModelUnavailableError(f"PyTorch/Ultralytics runtime unavailable: {err}")

        if self._model is None:
            from ultralytics import YOLO  # type: ignore

            logger.info(json.dumps({"event": "loading_model", "weights_path": str(self.model_path), "device": self._resolved_device}))
            self._model = YOLO(str(self.model_path))

        if self._seg_model is None and self.seg_weights_exists:
            from ultralytics import YOLO  # type: ignore

            self._seg_model = YOLO(str(self.seg_model_path))

    def get_model_info(self) -> Dict[str, Any]:
        ok, err, device = self.check_runtime()
        size_mb = round(self.model_path.stat().st_size / (1024 * 1024), 3) if self.weights_exists else None
        return {
            "model_version": self.model_version,
            "model_trained": self.is_trained,
            "model_loaded": self._model is not None,
            "weights_path": str(self.model_path),
            "weights_exists": self.weights_exists,
            "weights_size_mb": size_mb,
            "segmentation_weights_exists": self.seg_weights_exists,
            "runtime_available": ok,
            "runtime_error": err,
            "device": "cuda:0" if device == "0" else device,
            "classes": CIVIORA_CLASSES,
            "confidence_policy": {
                "high_min": settings.HIGH_CONFIDENCE_THRESHOLD,
                "medium_min": settings.MEDIUM_CONFIDENCE_THRESHOLD,
                "detection_floor": settings.DETECTION_CONF_FLOOR,
            },
        }

    def predict(self, validated: ValidatedImage, include_segmentation: bool = False) -> PredictResponse:
        self._ensure_loaded()

        t0 = time.perf_counter()
        results = self._model.predict(
            validated.image,
            conf=settings.DETECTION_CONF_FLOOR,
            iou=settings.DETECTION_IOU_THRESHOLD,
            imgsz=640,
            augment=settings.ENABLE_TTA,
            device=self._resolved_device,
            verbose=False,
        )

        img_w, img_h = validated.processed_width, validated.processed_height
        predictions: List[DetectionPrediction] = []

        if results and len(results) > 0:
            res = results[0]
            if res.boxes is not None:
                for box in res.boxes:
                    cls_id = int(box.cls[0].item())
                    cls_name = str(res.names.get(cls_id, f"class_{cls_id}"))
                    conf = float(box.conf[0].item())
                    x1, y1, x2, y2 = [float(v) for v in box.xyxy[0].tolist()]
                    bx1 = max(0, min(img_w, int(round(x1))))
                    by1 = max(0, min(img_h, int(round(y1))))
                    bx2 = max(0, min(img_w, int(round(x2))))
                    by2 = max(0, min(img_h, int(round(y2))))
                    predictions.append(
                        DetectionPrediction(
                            class_id=cls_id,
                            class_name=cls_name,
                            backend_category=CLASS_TO_BACKEND.get(cls_name, "other"),
                            confidence=round(conf, 4),
                            bbox=[bx1, by1, bx2, by2],
                            bbox_normalized=[
                                round(bx1 / img_w, 4),
                                round(by1 / img_h, 4),
                                round(bx2 / img_w, 4),
                                round(by2 / img_h, 4),
                            ],
                        )
                    )

        predictions.sort(key=lambda p: p.confidence, reverse=True)

        seg_masks: List[SegmentationMaskPrediction] = []
        if include_segmentation and self._seg_model is not None:
            seg_res = self._seg_model.predict(
                validated.image,
                conf=settings.SEGMENTATION_CONF_THRESHOLD,
                device=self._resolved_device,
                verbose=False,
            )
            if seg_res and len(seg_res) > 0 and seg_res[0].masks is not None and seg_res[0].boxes is not None:
                total_px = float(img_w * img_h)
                for idx, mask in enumerate(seg_res[0].masks):
                    cid = int(seg_res[0].boxes.cls[idx].item())
                    cname = str(seg_res[0].names.get(cid, f"class_{cid}"))
                    sconf = float(seg_res[0].boxes.conf[idx].item())
                    poly = mask.xyn[0].tolist() if len(mask.xyn) > 0 else []
                    area = 0.0
                    if len(poly) >= 3:
                        pts = [(p[0] * img_w, p[1] * img_h) for p in poly]
                        area = 0.5 * abs(
                            sum(pts[i][0] * pts[(i + 1) % len(pts)][1] - pts[(i + 1) % len(pts)][0] * pts[i][1] for i in range(len(pts)))
                        )
                    seg_masks.append(
                        SegmentationMaskPrediction(
                            class_id=cid,
                            class_name=cname,
                            confidence=round(sconf, 4),
                            polygon=[[round(p[0], 4), round(p[1], 4)] for p in poly[:40]],
                            coverage_pct=round(min(100.0, (area / total_px) * 100.0), 2),
                        )
                    )

        elapsed_ms = round((time.perf_counter() - t0) * 1000.0, 2)

        if predictions:
            top = predictions[0]
            suggested_category = top.class_name
            backend_category = top.backend_category
            top_conf = top.confidence
        else:
            suggested_category = "unknown"
            backend_category = "other"
            top_conf = 0.0

        tier, review_req, review_act = evaluate_confidence_policy(top_conf, suggested_category)

        logger.info(
            json.dumps({
                "event": "inference_completed",
                "model_version": self.model_version,
                "predictions_count": len(predictions),
                "suggested_category": suggested_category,
                "confidence": top_conf,
                "confidence_tier": tier,
                "review_required": review_req,
                "latency_ms": elapsed_ms,
                "image_sha256": validated.sha256,
            })
        )

        return PredictResponse(
            success=True,
            model_version=self.model_version,
            predictions=predictions,
            suggested_category=suggested_category,
            backend_category=backend_category,
            confidence=round(top_conf, 4),
            confidence_tier=tier,
            review_required=review_req,
            review_action=review_act,
            inference_time_ms=elapsed_ms,
            image_dimensions={"width": img_w, "height": img_h},
            image_sha256=validated.sha256,
            segmentation_masks=seg_masks,
        )

    def record_feedback(self, payload: Dict[str, Any]) -> str:
        feedback_id = f"fb_{uuid.uuid4().hex[:12]}"
        record = {
            "feedback_id": feedback_id,
            "recorded_at_utc": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
            "review_status": "queued_for_admin_approval",
            "auto_trained": False,
            **payload,
        }
        settings.FEEDBACK_DIR.mkdir(parents=True, exist_ok=True)
        queue_file = settings.FEEDBACK_DIR / "feedback_queue.jsonl"
        with open(queue_file, "a", encoding="utf-8") as f:
            f.write(json.dumps(record) + "\n")
        return feedback_id


inference_engine = CivicInferenceEngine()
