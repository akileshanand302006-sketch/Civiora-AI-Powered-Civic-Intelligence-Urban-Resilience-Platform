# ============================================================
# CivicPulse / Civiora AI Service Entry Point (FastAPI)
# ============================================================

import logging
import os
from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from app.config import settings
from app.api.routes import (
    health,
    predict,
    ai_analysis,
    detector,
    ocr,
    vision_language,
    duplicates,
    segmentation,
    voice,
    vision,
    nlp,
    risk,
)

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s %(levelname)s %(name)s %(message)s",
)

_is_production = os.getenv("ENVIRONMENT", os.getenv("NODE_ENV", "development")).lower() == "production"

app = FastAPI(
    title="Civiora AI Intelligence Engine",
    description="Modular YOLO26n / YOLO11n Civic Issue Detection, Validation & Inference API",
    version="2.0.0",
    docs_url=None if _is_production else "/docs",
    redoc_url=None if _is_production else "/redoc",
    openapi_url=None if _is_production else "/openapi.json",
)


@app.middleware("http")
async def add_security_headers(request: Request, call_next):
    response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
    return response

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins_list or ["http://localhost:5173", "http://localhost:4000"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Core health & production detection endpoints (/health, /model/info, /predict, /predict/batch, /feedback)
app.include_router(health.router)
app.include_router(predict.router)
app.include_router(predict.router, prefix="/api/v1")

# Mount Civiora Unified Multimodal AI API (/api/v1)
app.include_router(ai_analysis.router, prefix="/api/v1")
app.include_router(detector.router, prefix="/api/v1")
app.include_router(ocr.router, prefix="/api/v1")
app.include_router(vision_language.router, prefix="/api/v1")
app.include_router(duplicates.router, prefix="/api/v1")
app.include_router(segmentation.router, prefix="/api/v1")
app.include_router(voice.router, prefix="/api/v1")

# Mount root-level aliases for direct convenience (/ai/...)
app.include_router(ai_analysis.router)
app.include_router(detector.router)
app.include_router(ocr.router)
app.include_router(vision_language.router)
app.include_router(segmentation.router)

# Backwards compatibility legacy routes
app.include_router(vision.router, prefix="/api/v1")
app.include_router(nlp.router, prefix="/api/v1")
app.include_router(risk.router, prefix="/api/v1")


@app.get("/")
def root():
    return {
        "service": "Civiora AI Service",
        "version": "2.0.0",
        "docs": "/docs",
    }


if __name__ == "__main__":
    import uvicorn
    uvicorn.run("app.main:app", host=settings.AI_SERVICE_HOST, port=settings.AI_SERVICE_PORT, reload=True)
