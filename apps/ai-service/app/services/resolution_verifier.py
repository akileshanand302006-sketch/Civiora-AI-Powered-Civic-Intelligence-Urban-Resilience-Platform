"""AI-Assisted Before/After Resolution Verification Service.

Provides advisory post-repair evidence verification by comparing before-repair
and after-repair images using:
  1. Model readiness & YOLO defect persistence check (if YOLO weights are loaded)
  2. CLIP semantic similarity & structural visual change delta
  3. Perceptual brightness/edge change check for low-quality / blank / identical uploads

NEVER auto-approves resolutions. Human supervisor/manager approval remains mandatory.
"""

from __future__ import annotations

import logging
import math
import time
from typing import Any, Dict, List, Optional

import numpy as np
from PIL import Image, ImageStat

from app.core.model_registry import model_registry

logger = logging.getLogger("civiora.ai.resolution_verifier")


CANONICAL_STAGE1_CLASSES: Dict[str, str] = {
    "pothole": "POTHOLE",
    "longitudinal_crack": "LONGITUDINAL_CRACK",
    "transverse_crack": "TRANSVERSE_CRACK",
    "alligator_crack": "ALLIGATOR_CRACK",
    "road_damage": "ROAD_SURFACE_DAMAGE",
    "road_crack": "ROAD_SURFACE_DAMAGE",
    "garbage_pile": "GARBAGE_PILE",
    "garbage_accumulation": "GARBAGE_PILE",
    "plastic_bottle": "PLASTIC_WASTE",
    "overflowing_bin": "OVERFLOWING_BIN",
    "illegal_dumping": "ILLEGAL_DUMPING",
    "waterlogging": "WATERLOGGING",
    "flooding": "WATERLOGGING",
    "drainage_damage": "DRAINAGE_DAMAGE",
    "drainage_blockage": "BLOCKED_DRAIN",
    "drainage_obstruction": "BLOCKED_DRAIN",
    "exposed_electrical_wire": "EXPOSED_ELECTRICAL_WIRE",
    "exposed_electrical_hazard": "EXPOSED_ELECTRICAL_WIRE",
    "damaged_electrical_pole": "DAMAGED_ELECTRICAL_POLE",
    "damaged_transformer": "DAMAGED_TRANSFORMER",
    "transformer_hazard": "DAMAGED_TRANSFORMER",
    "broken_streetlight": "STREETLIGHT_FAILURE",
    "damaged_streetlight": "STREETLIGHT_FAILURE",
    "damaged_sidewalk": "BROKEN_FOOTPATH",
    "public_infrastructure_damage": "DAMAGED_PUBLIC_PROPERTY",
    "fallen_tree": "FALLEN_TREE",
}


def to_canonical_stage1_class(raw: Optional[str]) -> Optional[str]:
    if not raw:
        return None
    norm = str(raw).strip().lower().replace("-", "_").replace(" ", "_")
    return CANONICAL_STAGE1_CLASSES.get(norm, norm.upper())


def _is_low_quality_image(img: Image.Image) -> Optional[str]:
    w, h = img.size
    if w < 120 or h < 120:
        return f"Image resolution too low ({w}x{h}) for reliable verification."
    stat = ImageStat.Stat(img.convert("L"))
    stddev = float(stat.stddev[0]) if stat.stddev else 0.0
    if stddev < 5.0:
        return "Uploaded image appears nearly blank, solid-colored, or heavily occluded."
    return None


def _compute_normalized_l1_difference(before: Image.Image, after: Image.Image) -> float:
    b_arr = np.asarray(before.convert("RGB").resize((128, 128)), dtype=np.float32) / 255.0
    a_arr = np.asarray(after.convert("RGB").resize((128, 128)), dtype=np.float32) / 255.0
    return float(np.mean(np.abs(b_arr - a_arr)))


def _cosine_sim(a: List[float], b: List[float]) -> float:
    va = np.asarray(a, dtype=np.float32)
    vb = np.asarray(b, dtype=np.float32)
    na = float(np.linalg.norm(va))
    nb = float(np.linalg.norm(vb))
    if na <= 1e-8 or nb <= 1e-8:
        return 0.0
    return float(np.clip(np.dot(va, vb) / (na * nb), -1.0, 1.0))


class ResolutionVerificationEngine:
    """Evaluates before-repair and after-repair images for advisory review."""

    def verify(
        self,
        before_image: Optional[Image.Image],
        after_image: Optional[Image.Image],
        expected_category: Optional[str] = None,
    ) -> Dict[str, Any]:
        started = time.time()
        notes: List[str] = []

        if after_image is None:
            return {
                "verification_status": "INSUFFICIENT_EVIDENCE",
                "confidence": 0.0,
                "advisory_only": True,
                "auto_approved": False,
                "explanation": "After-repair completion image is missing; cannot assess resolution visually.",
                "notes": ["Missing after-repair image"],
                "metrics": {},
                "latency_ms": round((time.time() - started) * 1000, 2),
            }

        after_quality_err = _is_low_quality_image(after_image)
        if after_quality_err:
            return {
                "verification_status": "INSUFFICIENT_EVIDENCE",
                "confidence": 0.15,
                "advisory_only": True,
                "auto_approved": False,
                "explanation": after_quality_err,
                "notes": [after_quality_err],
                "metrics": {},
                "latency_ms": round((time.time() - started) * 1000, 2),
            }

        # Run YOLO re-check on after-image when trained weights are present
        after_detections: List[Dict[str, Any]] = []
        yolo_checked = False
        matching_residual_defects: List[Dict[str, Any]] = []
        expected_norm = (expected_category or "").strip().lower()

        try:
            det_res = model_registry.detector.detect(after_image)
            yolo_checked = True
            after_detections = det_res.get("detections", []) or []
            for d in after_detections:
                cat = str(d.get("canonical_category", "")).lower()
                raw = str(d.get("raw_label", "")).lower()
                conf = float(d.get("confidence", 0.0))
                if conf >= 0.40 and (
                    not expected_norm
                    or expected_norm in cat
                    or cat in expected_norm
                    or expected_norm in raw
                ):
                    matching_residual_defects.append(d)
        except Exception as exc:
            notes.append(f"Object re-detection unavailable ({type(exc).__name__}); falling back to visual comparison.")

        # If before image is missing, only YOLO check can signal residual defect; otherwise require manual review
        if before_image is None:
            if matching_residual_defects:
                top_conf = max(float(d.get("confidence", 0.0)) for d in matching_residual_defects)
                return {
                    "verification_status": "LIKELY_UNRESOLVED",
                    "confidence": round(min(0.95, top_conf), 3),
                    "advisory_only": True,
                    "auto_approved": False,
                    "explanation": "Residual hazard defects matching the original category remain visible in the after-repair image.",
                    "notes": notes + [f"Detected {len(matching_residual_defects)} residual hazard(s) in completion photo."],
                    "metrics": {
                        "yolo_checked": yolo_checked,
                        "residual_defect_count": len(matching_residual_defects),
                    },
                    "latency_ms": round((time.time() - started) * 1000, 2),
                }
            return {
                "verification_status": "MANUAL_REVIEW_REQUIRED",
                "confidence": 0.45,
                "advisory_only": True,
                "auto_approved": False,
                "explanation": "Before-repair baseline photo was not provided for comparison; supervisor review is required.",
                "notes": notes + ["Before-repair image missing for direct comparison."],
                "metrics": {
                    "yolo_checked": yolo_checked,
                    "residual_defect_count": len(matching_residual_defects),
                },
                "latency_ms": round((time.time() - started) * 1000, 2),
            }

        before_quality_err = _is_low_quality_image(before_image)
        if before_quality_err:
            notes.append(f"Baseline quality note: {before_quality_err}")

        pixel_delta = _compute_normalized_l1_difference(before_image, after_image)
        clip_similarity: Optional[float] = None
        try:
            b_emb = model_registry.clip.embed_image(before_image).get("embedding") or []
            a_emb = model_registry.clip.embed_image(after_image).get("embedding") or []
            if b_emb and a_emb and len(b_emb) == len(a_emb):
                clip_similarity = _cosine_sim(b_emb, a_emb)
        except Exception as exc:
            notes.append(f"Visual embedding comparison deferred ({type(exc).__name__}).")

        # Near-identical image check (potential duplicate re-upload without actual work)
        if pixel_delta < 0.03 and (clip_similarity is None or clip_similarity > 0.985):
            return {
                "verification_status": "LIKELY_UNRESOLVED",
                "confidence": 0.82,
                "advisory_only": True,
                "auto_approved": False,
                "explanation": "Completion photo is visually nearly identical to the before-repair image; hazard change is not evident.",
                "notes": notes + [f"Minimal visual change detected (pixel_delta={pixel_delta:.4f})."],
                "metrics": {
                    "pixel_delta": round(pixel_delta, 4),
                    "clip_similarity": round(clip_similarity, 4) if clip_similarity is not None else None,
                    "yolo_checked": yolo_checked,
                    "residual_defect_count": len(matching_residual_defects),
                },
                "latency_ms": round((time.time() - started) * 1000, 2),
            }

        if matching_residual_defects:
            top_conf = max(float(d.get("confidence", 0.0)) for d in matching_residual_defects)
            return {
                "verification_status": "LIKELY_UNRESOLVED",
                "confidence": round(min(0.95, max(0.55, top_conf)), 3),
                "advisory_only": True,
                "auto_approved": False,
                "explanation": "AI detected remaining defects matching the reported hazard class in the completion evidence.",
                "notes": notes + [f"{len(matching_residual_defects)} residual detection(s) present."],
                "metrics": {
                    "pixel_delta": round(pixel_delta, 4),
                    "clip_similarity": round(clip_similarity, 4) if clip_similarity is not None else None,
                    "yolo_checked": yolo_checked,
                    "residual_defect_count": len(matching_residual_defects),
                },
                "latency_ms": round((time.time() - started) * 1000, 2),
            }

        # Meaningful visual change + zero residual defects detected by YOLO
        if yolo_checked and pixel_delta >= 0.08:
            conf_score = 0.72 if (clip_similarity is None or clip_similarity >= 0.45) else 0.60
            return {
                "verification_status": "LIKELY_RESOLVED",
                "confidence": round(conf_score, 3),
                "advisory_only": True,
                "auto_approved": False,
                "explanation": "Completion photo shows measurable surface/scene remediation with no residual matching hazards detected. Human supervisor confirmation required.",
                "notes": notes + ["No residual matching hazard detected by object detector."],
                "metrics": {
                    "pixel_delta": round(pixel_delta, 4),
                    "clip_similarity": round(clip_similarity, 4) if clip_similarity is not None else None,
                    "yolo_checked": yolo_checked,
                    "residual_defect_count": 0,
                },
                "latency_ms": round((time.time() - started) * 1000, 2),
            }

        # Unrelated scene check (completely different scene/angle)
        if clip_similarity is not None and clip_similarity < 0.35:
            return {
                "verification_status": "MANUAL_REVIEW_REQUIRED",
                "confidence": 0.40,
                "advisory_only": True,
                "auto_approved": False,
                "explanation": "After-repair photo differs substantially in framing or scene context from the original photo; manual verification needed.",
                "notes": notes + ["Low scene continuity between before and after photos."],
                "metrics": {
                    "pixel_delta": round(pixel_delta, 4),
                    "clip_similarity": round(clip_similarity, 4),
                    "yolo_checked": yolo_checked,
                    "residual_defect_count": len(matching_residual_defects),
                },
                "latency_ms": round((time.time() - started) * 1000, 2),
            }

        return {
            "verification_status": "MANUAL_REVIEW_REQUIRED",
            "confidence": 0.50,
            "advisory_only": True,
            "auto_approved": False,
            "explanation": "Visual changes detected, but automated verification confidence is insufficient to confirm remediation without supervisor inspection.",
            "notes": notes,
            "metrics": {
                "pixel_delta": round(pixel_delta, 4),
                "clip_similarity": round(clip_similarity, 4) if clip_similarity is not None else None,
                "yolo_checked": yolo_checked,
                "residual_defect_count": len(matching_residual_defects),
            },
            "latency_ms": round((time.time() - started) * 1000, 2),
        }


resolution_verifier = ResolutionVerificationEngine()
