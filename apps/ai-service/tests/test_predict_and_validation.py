"""Unit and integration tests for Civiora FastAPI /health, /model/info, /predict, /predict/batch, and /feedback."""

from __future__ import annotations

import io
import json
from pathlib import Path
from types import SimpleNamespace

import numpy as np
import pytest
from fastapi.testclient import TestClient
from PIL import Image

from app.config import settings
from app.inference import CivicInferenceEngine, evaluate_confidence_policy
from app.main import app
from app.preprocessing import ImageValidationError, detect_magic_format, validate_and_preprocess_image

client = TestClient(app)


def make_jpeg_bytes(w: int = 128, h: int = 128, color=(120, 80, 60)) -> bytes:
    im = Image.new("RGB", (w, h), color=color)
    buf = io.BytesIO()
    im.save(buf, format="JPEG")
    return buf.getvalue()


def make_png_bytes(w: int = 128, h: int = 128) -> bytes:
    im = Image.new("RGB", (w, h), color=(40, 140, 200))
    buf = io.BytesIO()
    im.save(buf, format="PNG")
    return buf.getvalue()


def test_confidence_policy_thresholds():
    assert evaluate_confidence_policy(0.91, "pothole") == ("high", False, "confirm_suggestion")
    assert evaluate_confidence_policy(0.65, "garbage_pile") == ("high", False, "confirm_suggestion")
    assert evaluate_confidence_policy(0.58, "longitudinal_crack") == ("medium", True, "request_confirmation")
    assert evaluate_confidence_policy(0.25, "plastic_bottle") == ("medium", True, "request_confirmation")
    assert evaluate_confidence_policy(0.24, "pothole") == ("low", True, "manual_review_required")
    assert evaluate_confidence_policy(0.95, "unknown") == ("low", True, "manual_review_required")


def test_image_validation_and_magic_bytes():
    jpg = make_jpeg_bytes()
    png = make_png_bytes()
    assert detect_magic_format(jpg) == "jpeg"
    assert detect_magic_format(png) == "png"
    assert detect_magic_format(b"not an image payload at all") is None

    validated = validate_and_preprocess_image(jpg, content_type="image/jpeg")
    assert validated.detected_format == "jpeg"
    assert validated.original_width == 128
    assert validated.original_height == 128

    with pytest.raises(ImageValidationError):
        validate_and_preprocess_image(b"#!/bin/sh\necho fake", content_type="image/jpeg")

    with pytest.raises(ImageValidationError):
        validate_and_preprocess_image(make_jpeg_bytes(16, 16), content_type="image/jpeg")

    with pytest.raises(ImageValidationError):
        validate_and_preprocess_image(jpg, content_type="application/pdf")


def test_health_and_model_info_honest_reporting():
    r_health = client.get("/health")
    assert r_health.status_code == 200
    h = r_health.json()
    assert h["status"] == "healthy"
    assert "model_trained" in h
    assert "runtime_available" in h

    r_info = client.get("/model/info")
    assert r_info.status_code == 200
    info = r_info.json()
    assert info["model_version"] == settings.MODEL_VERSION
    assert len(info["classes"]) == 12
    assert info["confidence_policy"]["high_min"] == 0.65
    assert info["confidence_policy"]["medium_min"] == 0.25


def test_predict_rejects_invalid_upload_and_never_fakes_predictions():
    bad = client.post(
        "/predict",
        files={"file": ("spoof.jpg", b"plain text pretending to be jpeg", "image/jpeg")},
    )
    assert bad.status_code == 400

    # With no trained checkpoint on disk (or runtime blocked), /predict MUST return 503, never simulated data
    valid = client.post(
        "/predict",
        files={"file": ("road.jpg", make_jpeg_bytes(), "image/jpeg")},
    )
    if not (Path(settings.MODEL_PATH).exists() and client.get("/model/info").json()["runtime_available"]):
        assert valid.status_code == 503
        assert valid.json()["detail"]["code"] == "MODEL_UNAVAILABLE"


def test_predict_with_injected_detector_returns_exact_schema(tmp_path):
    fake_weights = tmp_path / "best.pt"
    fake_weights.write_bytes(b"placeholder")

    class FakeTensor:
        def __init__(self, vals):
            self._vals = np.array(vals, dtype=float)

        def item(self):
            return float(self._vals[0])

        def tolist(self):
            return self._vals.tolist()

    class FakeBox:
        def __init__(self, cls_id, conf, xyxy):
            self.cls = [FakeTensor([cls_id])]
            self.conf = [FakeTensor([conf])]
            self.xyxy = [FakeTensor(xyxy)]

    class FakeYOLO:
        def predict(self, img, **kwargs):
            return [
                SimpleNamespace(
                    names={0: "pothole", 4: "garbage_pile"},
                    boxes=[FakeBox(0, 0.91, [20, 30, 100, 110])],
                )
            ]

    engine = CivicInferenceEngine(model_path=str(fake_weights), model_version="civiora-yolo26n-v1")
    engine._runtime_checked = True
    engine._runtime_available = True
    engine._model = FakeYOLO()

    validated = validate_and_preprocess_image(make_jpeg_bytes(200, 200), content_type="image/jpeg")
    resp = engine.predict(validated)

    assert resp.success is True
    assert resp.model_version == "civiora-yolo26n-v1"
    assert resp.suggested_category == "pothole"
    assert resp.backend_category == "pothole"
    assert resp.confidence == 0.91
    assert resp.confidence_tier == "high"
    assert resp.review_required is False
    assert resp.predictions[0].bbox == [20, 30, 100, 110]

    # Test 0 detections -> unknown + manual review required
    class EmptyYOLO:
        def predict(self, img, **kwargs):
            return [SimpleNamespace(names={0: "pothole"}, boxes=[])]

    engine._model = EmptyYOLO()
    empty_resp = engine.predict(validated)
    assert empty_resp.suggested_category == "unknown"
    assert empty_resp.backend_category == "other"
    assert empty_resp.confidence == 0.0
    assert empty_resp.confidence_tier == "low"
    assert empty_resp.review_required is True
    assert empty_resp.predictions == []


def test_feedback_endpoint_and_internal_auth(monkeypatch, tmp_path):
    monkeypatch.setattr(settings, "FEEDBACK_DIR", tmp_path)
    monkeypatch.setattr(settings, "AI_REQUIRE_AUTH", True)
    monkeypatch.setattr(settings, "AI_SERVICE_SECRET", "unit-test-secret")

    unauth = client.post(
        "/feedback",
        json={
            "report_id": "REP-1",
            "model_version": "civiora-yolo26n-v1",
            "original_predictions": [],
            "suggested_category": "pothole",
            "corrected_category": "garbage_pile",
            "correction_source": "citizen",
        },
    )
    assert unauth.status_code == 401

    auth = client.post(
        "/feedback",
        headers={"X-AI-Service-Key": "unit-test-secret"},
        json={
            "report_id": "REP-1",
            "model_version": "civiora-yolo26n-v1",
            "original_predictions": [{"class_name": "pothole", "confidence": 0.62}],
            "suggested_category": "pothole",
            "corrected_category": "garbage_pile",
            "correction_source": "citizen",
        },
    )
    assert auth.status_code == 200
    body = auth.json()
    assert body["success"] is True
    assert body["queued_for_review"] is True
    assert body["auto_trained"] is False
    queue_file = tmp_path / "feedback_queue.jsonl"
    assert queue_file.exists()
    stored = json.loads(queue_file.read_text(encoding="utf-8").splitlines()[0])
    assert stored["suggested_category"] == "pothole"
    assert stored["corrected_category"] == "garbage_pile"
