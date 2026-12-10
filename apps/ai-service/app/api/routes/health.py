# ============================================================
# Civiora AI Health Check Routes
# Liveness Probe (/health) & Readiness Probe (/health/ready)
# ============================================================

from datetime import datetime, timezone
from fastapi import APIRouter
from app.core.model_registry import model_registry
from app.inference import inference_engine

router = APIRouter(tags=["Health"])


@router.get("/health")
def liveness_probe():
    """Liveness probe: FastAPI process is up; reports honest model and runtime readiness separately."""
    info = inference_engine.get_model_info()
    model_ready = bool(info["model_trained"] and info["runtime_available"])
    return {
        "status": "healthy",
        "model_status": "ready" if model_ready else "degraded",
        "service": "civiora-ai-intelligence-engine",
        "model_version": info["model_version"],
        "model_trained": info["model_trained"],
        "model_loaded": info["model_loaded"],
        "runtime_available": info["runtime_available"],
        "runtime_error": info["runtime_error"],
        "device": info["device"],
        "timestamp": datetime.now(timezone.utc).isoformat(),
    }


@router.get("/health/ready")
def readiness_probe():
    """Readiness probe: reports actual model readiness, versions, and storage budget."""
    info = inference_engine.get_model_info()
    models_status = model_registry.get_models_status()
    return {
        "ready": bool(info["model_trained"] and info["runtime_available"]),
        "service": "civiora-ai-intelligence-engine",
        "timestamp": datetime.now(timezone.utc).isoformat(),
        "primary_detector": info,
        "storage": models_status["storage_budget"],
        "models": models_status["models"],
    }
