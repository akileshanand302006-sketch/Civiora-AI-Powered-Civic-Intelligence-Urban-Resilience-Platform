"""Multilingual Tamil-English Voice Transcription & Intent Extraction Routes."""

from __future__ import annotations

from typing import Optional
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, ConfigDict, Field

from app.services.voice_nlp import extract_structured_report_intent

router = APIRouter(prefix="/voice", tags=["Voice Assistant"])


class VoiceIntentRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    transcript: str = Field(..., min_length=1, max_length=4000)
    language: Optional[str] = Field(default="auto")
    has_gps: bool = Field(default=False)
    has_image: bool = Field(default=False)


@router.post("/extract-intent")
async def extract_voice_intent(req: VoiceIntentRequest):
    """
    Extracts structured Tamil/English/Code-switched civic issue draft,
    urgency level, landmark hints, and clarification prompts.
    """
    try:
        data = extract_structured_report_intent(
            raw_transcript=req.transcript,
            language_hint=req.language,
            has_gps=req.has_gps,
            has_image=req.has_image,
        )
        return {"success": True, "data": data}
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Voice intent extraction failed: {exc}")
