"""Multilingual Tamil, English & Code-Switched Civic Voice NLP Intent Extractor.

Supports Tamil script (Unicode), Romanized Tamil (Tanglish), and English
civic descriptions to extract structured hazard categories, urgency cues,
street/landmark hints, and missing-information clarification prompts.
"""

from __future__ import annotations

import re
from typing import Any, Dict, List, Optional, Tuple


# Multilingual keyword rules mapped to Stage 1 Canonical Civic Classes
TAMIL_ENGLISH_CATEGORY_RULES: List[Tuple[str, List[str]]] = [
    ("POTHOLE", [
        "pothole", "crater", "road hole", "பள்ளம்", "குழி", "ரோடு குழி", "pallam", "kuzhi", "theru kuzhi",
    ]),
    ("ROAD_SURFACE_DAMAGE", [
        "road damage", "broken road", "road crack", "asphalt", "சாலை சேதம்", "தார் சாலை", "road udanchu", "sadai",
    ]),
    ("WATERLOGGING", [
        "waterlogging", "flood", "flooding", "stagnant water", "தண்ணீர் தேங்க", "வெள்ளம்", "தண்ணீர்", "vellam", "thanni", "water logged",
    ]),
    ("BLOCKED_DRAIN", [
        "blocked drain", "drainage block", "clogged drain", "sewage overflow", "கால்வாய் அடைப்பு", "சாக்கடை", "சாக்கடை அடைப்பு", "sakkadai", "kaalvaai", "drainage",
    ]),
    ("OPEN_DRAIN", [
        "open drain", "uncovered drain", "manhole open", "திறந்த கால்வாய்", "மூடி இல்லாத", "manhole",
    ]),
    ("GARBAGE_PILE", [
        "garbage", "trash", "waste pile", "litter", "குப்பை", "குப்பை மேடு", "kuppai", "waste",
    ]),
    ("OVERFLOWING_BIN", [
        "overflowing bin", "dustbin full", "bin overflow", "குப்பைத் தொட்டி", "குப்பை தொட்டி", "dustbin",
    ]),
    ("ILLEGAL_DUMPING", [
        "illegal dump", "dumping", "debris dump", "கழிவு கொட்ட", "அத்துமீறி குப்பை",
    ]),
    ("EXPOSED_ELECTRICAL_WIRE", [
        "exposed wire", "live wire", "electric shock", "sparking wire", "மின் கம்பி", "கரண்ட் கம்பி", "திறந்த கம்பி", "current wire", "kambi", "shock",
    ]),
    ("DAMAGED_TRANSFORMER", [
        "transformer", "sparking transformer", "டிரான்ஸ்பார்மர்", "மின்மாற்றி",
    ]),
    ("DAMAGED_ELECTRICAL_POLE", [
        "electric pole", "bent pole", "broken pole", "மின்கம்பம்", "கம்பம் சாய்ந்து", "minkambam",
    ]),
    ("STREETLIGHT_FAILURE", [
        "streetlight", "street light", "lamp not working", "dark street", "தெருவிளக்கு", "விளக்கு எரியவில்லை", "theruvilakku", "light eriyala",
    ]),
    ("BROKEN_FOOTPATH", [
        "footpath", "sidewalk", "pavement broken", "நடைபாதை", "nadaipathai",
    ]),
    ("FALLEN_TREE", [
        "fallen tree", "tree branch", "மரம் விழுந்து", "மரக்கிளை", "maram vizhunthu",
    ]),
]

URGENCY_CRITICAL_TERMS = [
    "emergency", "danger", "dangerous", "fire", "electrocution", "spark", "life risk", "accident",
    "ஆபத்து", "ஆபத்தா", "அவசரம்", "விபத்து", "தீ", "மின்சாரம் தாக்க", "aabathu", "avasaram",
]

URGENCY_HIGH_TERMS = [
    "urgent", "blocked", "severe", "huge", "deep", "broken", "overflowing", "school", "hospital",
    "பெரிய", "அதிகம்", "நிரம்பி", "முக்கிய", "தடை", "periya", "rombha", "romba",
]

TAMIL_UNICODE_RE = re.compile(r"[\u0B80-\u0BFF]")
INJECTION_RE = re.compile(r"(ignore previous|system prompt|override role|as admin|drop table|<script)", re.I)


def detect_language_mix(text: str) -> str:
    has_tamil = bool(TAMIL_UNICODE_RE.search(text or ""))
    has_latin = bool(re.search(r"[a-zA-Z]{2,}", text or ""))
    if has_tamil and has_latin:
        return "ta-en"
    if has_tamil:
        return "ta"
    return "en"


def sanitize_transcript_input(text: str) -> str:
    cleaned = re.sub(r"[\x00-\x08\x0b\x0c\x0e-\x1f]", " ", str(text or "")).strip()
    cleaned = INJECTION_RE.sub("[filtered]", cleaned)
    return cleaned[:4000]


def extract_location_hints(text: str) -> Dict[str, Optional[str]]:
    landmark = None
    road = None

    road_match = re.search(
        r"([A-Za-z0-9\s\u0B80-\u0BFF]{2,40}?(?:road|street|st|avenue|lane|nagar|cross|colony|salai|theru|சாலை|தெரு|நகர்))",
        text,
        re.I,
    )
    if road_match:
        road = road_match.group(1).strip(" ,.")

    landmark_match = re.search(
        r"(?:near|opposite|beside|behind|at|அருகில்|பக்கத்தில்|எதிரில்)\s+([A-Za-z0-9\s\u0B80-\u0BFF]{2,45})",
        text,
        re.I,
    )
    if landmark_match:
        landmark = landmark_match.group(1).strip(" ,.")

    return {"road_or_street": road, "landmark": landmark}


def extract_structured_report_intent(
    raw_transcript: str,
    language_hint: Optional[str] = None,
    has_gps: bool = False,
    has_image: bool = False,
) -> Dict[str, Any]:
    transcript = sanitize_transcript_input(raw_transcript)
    lower = transcript.lower()
    detected_lang = detect_language_mix(transcript) if not language_hint or language_hint == "auto" else language_hint

    matched_class: Optional[str] = None
    matched_terms: List[str] = []
    for canonical_cls, keywords in TAMIL_ENGLISH_CATEGORY_RULES:
        for kw in keywords:
            if kw.lower() in lower:
                matched_class = canonical_cls
                matched_terms.append(kw)
                break
        if matched_class:
            break

    if any(t in lower for t in URGENCY_CRITICAL_TERMS):
        suggested_severity = "CRITICAL"
    elif any(t in lower for t in URGENCY_HIGH_TERMS) or matched_class in ("EXPOSED_ELECTRICAL_WIRE", "DAMAGED_TRANSFORMER", "OPEN_DRAIN"):
        suggested_severity = "HIGH"
    elif matched_class:
        suggested_severity = "MEDIUM"
    else:
        suggested_severity = "LOW"

    loc_hints = extract_location_hints(transcript)
    missing_fields: List[str] = []
    clarifications: List[Dict[str, str]] = []

    if not matched_class:
        missing_fields.append("issue_category")
        clarifications.append({
            "field": "issue_category",
            "en": "Could you specify what type of civic issue this is (pothole, garbage, drainage, streetlight, electrical)?",
            "ta": "இது எந்த வகையான நகராட்சி பிரச்சனை என்பதை குறிப்பிட முடியுமா (பள்ளம், குப்பை, கால்வாய், தெருவிளக்கு, மின் கம்பி)?",
        })

    if not has_gps and not loc_hints["road_or_street"] and not loc_hints["landmark"]:
        missing_fields.append("location")
        clarifications.append({
            "field": "location",
            "en": "Please share the nearby landmark or enable GPS so crews can locate the exact site.",
            "ta": "குழுவினர் இடத்தை கண்டறிய அருகிலுள்ள அடையாளத்தை கூறவும் அல்லது GPS ஐ இயக்கவும்.",
        })

    if not has_image:
        clarifications.append({
            "field": "photo",
            "en": "Would you like to attach a photograph for faster AI verification?",
            "ta": "விரைவான AI சரிபார்ப்பிற்கு புகைப்படத்தை இணைக்க விரும்புகிறீர்களா?",
        })

    title_prefix = (matched_class or "CIVIC_ISSUE").replace("_", " ").title()
    loc_suffix = loc_hints["road_or_street"] or loc_hints["landmark"]
    suggested_title = f"{title_prefix} near {loc_suffix}" if loc_suffix else title_prefix

    return {
        "language_detected": detected_lang,
        "original_transcript": transcript,
        "canonical_issue_class": matched_class,
        "matched_terms": matched_terms,
        "suggested_title": suggested_title[:160],
        "normalized_description": transcript or "Pending voice description.",
        "suggested_severity": suggested_severity,
        "severity_review_required": True,
        "location_hints": loc_hints,
        "missing_fields": missing_fields,
        "clarification_prompts": clarifications,
        "ready_for_confirmation": bool(transcript.strip()) and (has_gps or bool(loc_suffix)),
    }
