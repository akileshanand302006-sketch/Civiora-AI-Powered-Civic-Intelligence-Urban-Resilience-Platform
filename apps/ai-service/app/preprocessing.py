"""Image upload validation, magic-byte verification, EXIF normalization, and safe temp handling."""

from __future__ import annotations

import hashlib
import io
import os
import tempfile
from contextlib import contextmanager
from dataclasses import dataclass
from pathlib import Path
from typing import Iterator, Optional, Tuple

from PIL import Image, ImageOps

from app.config import settings

# Prevent decompression bomb attacks
Image.MAX_IMAGE_PIXELS = 40_000_000

ALLOWED_MIME_TYPES = {
    "image/jpeg",
    "image/jpg",
    "image/png",
    "image/webp",
}


class ImageValidationError(ValueError):
    """Raised when an uploaded image fails security, format, or dimension checks."""


@dataclass
class ValidatedImage:
    image: Image.Image
    original_width: int
    original_height: int
    processed_width: int
    processed_height: int
    detected_format: str
    sha256: str
    size_bytes: int


def detect_magic_format(data: bytes) -> Optional[str]:
    """Verify binary image header magic bytes rather than trusting file extension or MIME header alone."""
    if len(data) < 12:
        return None
    if data[:3] == b"\xff\xd8\xff":
        return "jpeg"
    if data[:8] == b"\x89PNG\r\n\x1a\n":
        return "png"
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "webp"
    return None


def validate_and_preprocess_image(
    data: bytes,
    content_type: Optional[str] = None,
    max_size_bytes: int = settings.MAX_UPLOAD_SIZE_BYTES,
    min_dim: int = settings.MIN_IMAGE_DIM_PX,
    max_dim: int = settings.MAX_IMAGE_DIM_PX,
    max_resize_px: int = settings.MAX_IMAGE_SIZE_PX,
) -> ValidatedImage:
    if not data:
        raise ImageValidationError("Uploaded image payload is empty.")

    if len(data) > max_size_bytes:
        raise ImageValidationError(
            f"Image exceeds maximum allowed size of {max_size_bytes // (1024 * 1024)} MB."
        )

    if content_type:
        ct_clean = content_type.split(";")[0].strip().lower()
        if ct_clean and ct_clean not in ALLOWED_MIME_TYPES and ct_clean != "application/octet-stream":
            raise ImageValidationError(
                f"Unsupported MIME type '{ct_clean}'. Allowed: JPEG, PNG, WebP."
            )

    magic_fmt = detect_magic_format(data)
    if magic_fmt is None:
        raise ImageValidationError(
            "Invalid image binary signature. Only valid JPEG, PNG, and WebP images are accepted."
        )

    try:
        with Image.open(io.BytesIO(data)) as verify_im:
            verify_im.verify()
    except Exception as exc:
        raise ImageValidationError(f"Corrupted or malformed image payload: {exc}") from exc

    try:
        with Image.open(io.BytesIO(data)) as raw_im:
            normalized = ImageOps.exif_transpose(raw_im).convert("RGB")
    except Exception as exc:
        raise ImageValidationError(f"Failed to decode image pixels: {exc}") from exc

    orig_w, orig_h = normalized.size
    if orig_w < min_dim or orig_h < min_dim:
        raise ImageValidationError(
            f"Image resolution {orig_w}x{orig_h} is below minimum {min_dim}x{min_dim}."
        )
    if orig_w > max_dim or orig_h > max_dim:
        raise ImageValidationError(
            f"Image resolution {orig_w}x{orig_h} exceeds maximum {max_dim}x{max_dim}."
        )

    # Downscale oversized photos proportionally to bound inference memory
    processed = normalized
    if max(orig_w, orig_h) > max_resize_px:
        scale = max_resize_px / float(max(orig_w, orig_h))
        new_size = (max(1, int(round(orig_w * scale))), max(1, int(round(orig_h * scale))))
        processed = normalized.resize(new_size, Image.Resampling.LANCZOS)

    proc_w, proc_h = processed.size
    digest = hashlib.sha256(data).hexdigest()

    return ValidatedImage(
        image=processed,
        original_width=orig_w,
        original_height=orig_h,
        processed_width=proc_w,
        processed_height=proc_h,
        detected_format=magic_fmt,
        sha256=digest,
        size_bytes=len(data),
    )


@contextmanager
def safe_temp_image_file(image: Image.Image, suffix: str = ".jpg") -> Iterator[Path]:
    """Write image safely to an isolated temporary directory and remove it immediately after use."""
    with tempfile.TemporaryDirectory(prefix="civiora_infer_") as tmpdir:
        out_path = Path(tmpdir) / f"input{suffix}"
        image.save(out_path, format="JPEG", quality=95)
        try:
            yield out_path
        finally:
            if out_path.exists():
                os.unlink(out_path)
