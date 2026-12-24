import io
import numpy as np
from fastapi.testclient import TestClient
from PIL import Image

from app.main import app
from app.services.resolution_verifier import resolution_verifier


def _make_textured_image(seed: int, size=(240, 240)) -> Image.Image:
    rng = np.random.default_rng(seed)
    arr = rng.integers(30, 220, size=(size[1], size[0], 3), dtype=np.uint8)
    return Image.fromarray(arr, mode="RGB")


def _to_png_bytes(img: Image.Image) -> bytes:
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()


def test_verifier_rejects_missing_or_blank_after_image():
    res_missing = resolution_verifier.verify(None, None, "pothole")
    assert res_missing["verification_status"] == "INSUFFICIENT_EVIDENCE"
    assert res_missing["auto_approved"] is False

    tiny = Image.new("RGB", (50, 50), color=(120, 120, 120))
    res_tiny = resolution_verifier.verify(None, tiny, "pothole")
    assert res_tiny["verification_status"] == "INSUFFICIENT_EVIDENCE"
    assert res_tiny["auto_approved"] is False


def test_verifier_detects_identical_images_as_likely_unresolved():
    before = _make_textured_image(seed=42)
    res = resolution_verifier.verify(before, before.copy(), "road_damage")
    assert res["verification_status"] == "LIKELY_UNRESOLVED"
    assert res["advisory_only"] is True
    assert res["auto_approved"] is False


def test_verify_resolution_endpoint_returns_advisory_status():
    client = TestClient(app)
    before = _to_png_bytes(_make_textured_image(seed=10))
    after = _to_png_bytes(_make_textured_image(seed=99))

    resp = client.post(
        "/api/v1/vision/verify-resolution",
        files={
            "before_file": ("before.png", before, "image/png"),
            "after_file": ("after.png", after, "image/png"),
        },
        data={"expected_category": "pothole"},
    )
    assert resp.status_code == 200
    payload = resp.json()["data"]
    assert payload["advisory_only"] is True
    assert payload["auto_approved"] is False
    assert payload["verification_status"] in {
        "LIKELY_RESOLVED",
        "LIKELY_UNRESOLVED",
        "INSUFFICIENT_EVIDENCE",
        "MANUAL_REVIEW_REQUIRED",
    }
