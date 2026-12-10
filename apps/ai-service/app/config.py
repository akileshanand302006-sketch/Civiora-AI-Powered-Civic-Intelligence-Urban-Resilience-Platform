"""Civiora AI Service Configuration."""

from __future__ import annotations

from pathlib import Path
from typing import List
from pydantic_settings import BaseSettings, SettingsConfigDict

BASE_DIR = Path(__file__).resolve().parent.parent


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    APP_NAME: str = "Civiora AI Intelligence Engine"
    AI_SERVICE_PORT: int = 8000
    AI_SERVICE_HOST: str = "0.0.0.0"
    AI_SERVICE_SECRET: str = "civicpulse-ai-internal-key-2026"
    AI_REQUIRE_AUTH: bool = False

    AI_STORAGE_BUDGET_GB: float = 40.0
    AI_TARGET_STORAGE_GB: float = 25.0
    AI_SAFETY_MARGIN_GB: float = 5.0
    BASE_DIR: Path = BASE_DIR
    ARTIFACTS_DIR: Path = BASE_DIR / "artifacts"
    MODELS_DIR: Path = BASE_DIR / "models"
    LEGACY_MODELS_DIR: Path = BASE_DIR / "artifacts" / "models"
    DATASETS_DIR: Path = BASE_DIR / "datasets"
    FEEDBACK_DIR: Path = BASE_DIR / "artifacts" / "feedback"

    # Device & Concurrency Settings
    DEVICE: str = "auto"  # 'auto', 'cuda', 'cpu'
    ENABLE_MIXED_PRECISION: bool = True
    MAX_IMAGE_SIZE_PX: int = 1920
    MIN_IMAGE_DIM_PX: int = 32
    MAX_IMAGE_DIM_PX: int = 8192
    MAX_UPLOAD_SIZE_BYTES: int = 15 * 1024 * 1024  # 15 MB
    MAX_BATCH_FILES: int = 10
    INFERENCE_TIMEOUT_SEC: int = 25

    # Primary Trained Detection Model (YOLO26n -> models/best.pt)
    MODEL_VERSION: str = "civiora-yolo26n-v1"
    MODEL_PATH: str = str(BASE_DIR / "models" / "best.pt")
    SEG_MODEL_PATH: str = str(BASE_DIR / "models" / "best-seg.pt")

    # Confidence policy thresholds (calibrated against 2,481 held-out test images: max F1 at 0.25, >85% precision >= 0.65)
    HIGH_CONFIDENCE_THRESHOLD: float = 0.65
    MEDIUM_CONFIDENCE_THRESHOLD: float = 0.25
    DETECTION_CONF_FLOOR: float = 0.15
    DETECTION_IOU_THRESHOLD: float = 0.45
    ENABLE_TTA: bool = True

    # Legacy adapter settings preserved for backwards compatibility
    YOLO11_MODEL_PATH: str = str(
        (BASE_DIR / "models" / "best.pt")
        if (BASE_DIR / "models" / "best.pt").exists()
        else (BASE_DIR / "artifacts" / "models" / "yolo11_finetuned.pt")
        if (BASE_DIR / "artifacts" / "models" / "yolo11_finetuned.pt").exists()
        else (BASE_DIR / "artifacts" / "models" / "yolo11n.pt")
    )
    YOLO11_CONF_THRESHOLD: float = 0.25
    YOLO11_IOU_THRESHOLD: float = 0.45

    OCR_LANG: str = "en"
    OCR_USE_ANGLE_CLS: bool = True
    OCR_MIN_CONFIDENCE: float = 0.40

    QWEN_VL_MODEL_ID: str = "Qwen/Qwen2.5-VL-3B-Instruct"
    QWEN_MAX_NEW_TOKENS: int = 512
    QWEN_TEMPERATURE: float = 0.2

    CLIP_MODEL_ID: str = "openai/clip-vit-base-patch32"
    CLIP_SIMILARITY_THRESHOLD: float = 0.72
    GEO_CLUSTER_RADIUS_METERS: float = 300.0

    SEGMENTATION_MODEL_PATH: str = str(
        (BASE_DIR / "models" / "best-seg.pt")
        if (BASE_DIR / "models" / "best-seg.pt").exists()
        else (BASE_DIR / "artifacts" / "models" / "yolo11n-seg.pt")
    )
    SEGMENTATION_CONF_THRESHOLD: float = 0.35

    CORS_ORIGINS: str = "http://localhost:5173,http://localhost:5174,http://localhost:4000"

    @property
    def cors_origins_list(self) -> List[str]:
        return [o.strip() for o in self.CORS_ORIGINS.split(",") if o.strip()]


settings = Settings()

settings.MODELS_DIR.mkdir(parents=True, exist_ok=True)
settings.LEGACY_MODELS_DIR.mkdir(parents=True, exist_ok=True)
settings.DATASETS_DIR.mkdir(parents=True, exist_ok=True)
settings.FEEDBACK_DIR.mkdir(parents=True, exist_ok=True)
(settings.ARTIFACTS_DIR / "cache").mkdir(parents=True, exist_ok=True)
(settings.ARTIFACTS_DIR / "checkpoints").mkdir(parents=True, exist_ok=True)
