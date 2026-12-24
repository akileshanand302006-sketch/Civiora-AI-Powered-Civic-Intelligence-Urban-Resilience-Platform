"""Pydantic schemas for Civiora object detection, batch inference, model info, and feedback."""

from __future__ import annotations

from typing import Any, Dict, List, Literal, Optional
from pydantic import BaseModel, ConfigDict, Field


class DetectionPrediction(BaseModel):
    model_config = ConfigDict(extra="forbid")

    class_id: int
    class_name: str
    backend_category: str
    confidence: float = Field(..., ge=0.0, le=1.0)
    bbox: List[int] = Field(..., min_length=4, max_length=4, description="[x1, y1, x2, y2] pixels")
    bbox_normalized: List[float] = Field(..., min_length=4, max_length=4, description="[x1, y1, x2, y2] in 0..1")


class SegmentationMaskPrediction(BaseModel):
    model_config = ConfigDict(extra="forbid")

    class_id: int
    class_name: str
    confidence: float = Field(..., ge=0.0, le=1.0)
    polygon: List[List[float]] = Field(default_factory=list)
    coverage_pct: float = Field(0.0, ge=0.0, le=100.0)


class PredictResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    success: bool = True
    model_version: str
    predictions: List[DetectionPrediction] = Field(default_factory=list)
    suggested_category: str
    backend_category: str
    confidence: float = Field(..., ge=0.0, le=1.0)
    confidence_tier: Literal["high", "medium", "low"]
    review_required: bool
    review_action: Literal["confirm_suggestion", "request_confirmation", "manual_review_required"]
    inference_time_ms: float
    image_dimensions: Dict[str, int]
    image_sha256: str
    segmentation_masks: List[SegmentationMaskPrediction] = Field(default_factory=list)


class BatchPredictItemResult(BaseModel):
    model_config = ConfigDict(extra="forbid")

    filename: str
    success: bool
    prediction: Optional[PredictResponse] = None
    error: Optional[str] = None


class BatchPredictResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    success: bool = True
    total: int
    succeeded: int
    failed: int
    results: List[BatchPredictItemResult]


class ModelInfoResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    model_version: str
    model_trained: bool
    model_loaded: bool
    weights_path: str
    weights_exists: bool
    weights_size_mb: Optional[float] = None
    segmentation_weights_exists: bool = False
    runtime_available: bool
    runtime_error: Optional[str] = None
    device: str
    classes: List[Dict[str, Any]]
    confidence_policy: Dict[str, float]


class FeedbackRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    report_id: str = Field(..., min_length=1, max_length=128)
    image_sha256: Optional[str] = Field(None, max_length=128)
    source_image_ref: Optional[str] = Field(None, max_length=512)
    model_version: str = Field(..., min_length=1, max_length=128)
    original_predictions: List[Dict[str, Any]] = Field(default_factory=list)
    suggested_category: str = Field(..., min_length=1, max_length=100)
    corrected_category: str = Field(..., min_length=1, max_length=100)
    correction_source: Literal["citizen", "moderator", "officer", "admin"] = "citizen"
    notes: Optional[str] = Field(None, max_length=1000)


class FeedbackResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    success: bool = True
    feedback_id: str
    queued_for_review: bool = True
    auto_trained: bool = False
    message: str
