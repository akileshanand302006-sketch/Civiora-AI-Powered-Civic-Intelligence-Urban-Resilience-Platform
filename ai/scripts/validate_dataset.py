"""Validate images, YOLO annotations, class IDs, and detect exact & near-duplicate images."""

from __future__ import annotations

import argparse
import hashlib
import json
import sys
from collections import defaultdict
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple
import cv2
import numpy as np
from PIL import Image

SCRIPT_DIR = Path(__file__).resolve().parent
sys.path.insert(0, str(SCRIPT_DIR))
from taxonomy import CivioraTaxonomy

IMAGE_EXTENSIONS = {".jpg", ".jpeg", ".png", ".webp", ".bmp"}


def compute_sha256(path: Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        while chunk := f.read(65536):
            h.update(chunk)
    return h.hexdigest()


def compute_dhash(image_path: Path, hash_size: int = 8) -> Optional[int]:
    """Compute 64-bit difference hash (dHash) via OpenCV for near-duplicate detection."""
    img = cv2.imread(str(image_path), cv2.IMREAD_GRAYSCALE)
    if img is None:
        return None
    resized = cv2.resize(img, (hash_size + 1, hash_size), interpolation=cv2.INTER_AREA)
    diff = resized[:, 1:] > resized[:, :-1]
    bits = 0
    for val in diff.flatten():
        bits = (bits << 1) | int(bool(val))
    return bits


def hamming_distance(h1: int, h2: int) -> int:
    return (h1 ^ h2).bit_count()


def validate_yolo_label_file(label_path: Path, num_classes: int) -> Dict[str, Any]:
    errors: List[str] = []
    boxes: List[Tuple[int, float, float, float, float]] = []
    if not label_path.exists():
        return {"valid": False, "errors": ["missing_label_file"], "boxes": boxes}

    text = label_path.read_text(encoding="utf-8", errors="replace").strip()
    if not text:
        return {"valid": True, "errors": [], "boxes": boxes, "empty": True}

    for lineno, line in enumerate(text.splitlines(), start=1):
        parts = line.strip().split()
        if len(parts) < 5:
            errors.append(f"line_{lineno}:expected_at_least_5_tokens")
            continue
        try:
            cls_id = int(parts[0])
            cx, cy, w, h = [float(x) for x in parts[1:5]]
        except ValueError:
            errors.append(f"line_{lineno}:non_numeric_values")
            continue

        if cls_id < 0 or cls_id >= num_classes:
            errors.append(f"line_{lineno}:invalid_class_id_{cls_id}")
            continue
        if not (0.0 <= cx <= 1.0 and 0.0 <= cy <= 1.0 and 0.0 < w <= 1.0 and 0.0 < h <= 1.0):
            errors.append(f"line_{lineno}:out_of_bounds_box")
            continue
        boxes.append((cls_id, cx, cy, w, h))

    return {"valid": len(errors) == 0, "errors": errors, "boxes": boxes, "empty": len(boxes) == 0}


def validate_manifest(
    manifest_jsonl: Path,
    dhash_threshold: int = 4,
    output_report: Optional[Path] = None,
) -> Dict[str, Any]:
    taxonomy = CivioraTaxonomy()
    num_classes = len(taxonomy.classes)

    records: List[Dict[str, Any]] = []
    with open(manifest_jsonl, "r", encoding="utf-8") as f:
        for line in f:
            line = line.strip()
            if line:
                records.append(json.loads(line))

    exact_groups: Dict[str, List[str]] = defaultdict(list)
    dhashes: List[Tuple[str, int]] = []
    malformed_entries: List[Dict[str, Any]] = []
    missing_images: List[str] = []
    missing_labels: List[str] = []
    corrupt_images: List[str] = []
    class_box_counts: Dict[str, int] = defaultdict(int)
    valid_count = 0

    for rec in records:
        sample_id = rec["sample_id"]
        img_path = Path(rec["image_path"])
        lbl_path = Path(rec["label_path"])

        if not img_path.is_file():
            missing_images.append(sample_id)
            continue

        try:
            with Image.open(img_path) as im:
                im.verify()
            cv_img = cv2.imread(str(img_path))
            if cv_img is None or cv_img.size == 0:
                corrupt_images.append(sample_id)
                continue
        except Exception:
            corrupt_images.append(sample_id)
            continue

        lbl_check = validate_yolo_label_file(lbl_path, num_classes=num_classes)
        if not lbl_check["valid"]:
            if "missing_label_file" in lbl_check["errors"]:
                missing_labels.append(sample_id)
            else:
                malformed_entries.append({"sample_id": sample_id, "errors": lbl_check["errors"]})
            continue

        sha = compute_sha256(img_path)
        exact_groups[sha].append(sample_id)
        dh = compute_dhash(img_path)
        if dh is not None:
            dhashes.append((sample_id, dh))

        for cls_id, *_ in lbl_check["boxes"]:
            cname = taxonomy.id_to_name.get(cls_id, str(cls_id))
            class_box_counts[cname] += 1

        valid_count += 1

    # Detect near-duplicates using bucketed prefix / pairwise check (fast for thousands of images)
    near_duplicates: List[Dict[str, Any]] = []
    buckets: Dict[int, List[Tuple[str, int]]] = defaultdict(list)
    for sid, dh in dhashes:
        # 16-bit prefix bucketing speeds up near-duplicate matching while checking nearby Hamming distances
        buckets[dh >> 48].append((sid, dh))
        buckets[(dh >> 32) & 0xFFFF].append((sid, dh))

    seen_pairs = set()
    for bucket_items in buckets.values():
        n = len(bucket_items)
        for i in range(n):
            sid_a, ha = bucket_items[i]
            for j in range(i + 1, n):
                sid_b, hb = bucket_items[j]
                if sid_a == sid_b:
                    continue
                pair = tuple(sorted((sid_a, sid_b)))
                if pair in seen_pairs:
                    continue
                dist = hamming_distance(ha, hb)
                if dist <= dhash_threshold:
                    seen_pairs.add(pair)
                    near_duplicates.append({
                        "sample_a": pair[0],
                        "sample_b": pair[1],
                        "hamming_distance": dist,
                    })

    exact_dups = [ids for ids in exact_groups.values() if len(ids) > 1]
    report = {
        "total_records": len(records),
        "valid_records": valid_count,
        "missing_images_count": len(missing_images),
        "missing_labels_count": len(missing_labels),
        "corrupt_images_count": len(corrupt_images),
        "malformed_labels_count": len(malformed_entries),
        "exact_duplicate_groups_count": len(exact_dups),
        "near_duplicate_pairs_count": len(near_duplicates),
        "class_box_counts": dict(class_box_counts),
        "unavailable_classes": [
            c["name"] for c in taxonomy.classes if class_box_counts.get(c["name"], 0) == 0
        ],
        "missing_images": missing_images[:50],
        "missing_labels": missing_labels[:50],
        "corrupt_images": corrupt_images[:50],
        "malformed_labels": malformed_entries[:50],
        "exact_duplicate_groups": exact_dups[:50],
        "near_duplicate_pairs": near_duplicates[:50],
    }

    if output_report is not None:
        output_report.parent.mkdir(parents=True, exist_ok=True)
        output_report.write_text(json.dumps(report, indent=2), encoding="utf-8")

    return report


def validate_yolo_directory(images_dir: Path, labels_dir: Path, output_report: Optional[Path] = None) -> Dict[str, Any]:
    """Validate an existing YOLO directory (images/ + labels/) directly."""
    taxonomy = CivioraTaxonomy()
    num_classes = len(taxonomy.classes)
    images = [p for p in sorted(images_dir.rglob("*")) if p.suffix.lower() in IMAGE_EXTENSIONS]
    missing_labels = []
    malformed = []
    corrupt = []
    class_counts: Dict[str, int] = defaultdict(int)
    valid = 0

    for img_path in images:
        rel = img_path.relative_to(images_dir)
        lbl_path = (labels_dir / rel).with_suffix(".txt")
        if not lbl_path.exists():
            missing_labels.append(str(rel))
            continue
        try:
            with Image.open(img_path) as im:
                im.verify()
        except Exception:
            corrupt.append(str(rel))
            continue
        res = validate_yolo_label_file(lbl_path, num_classes)
        if not res["valid"]:
            malformed.append({"file": str(rel), "errors": res["errors"]})
            continue
        for cls_id, *_ in res["boxes"]:
            class_counts[taxonomy.id_to_name[cls_id]] += 1
        valid += 1

    report = {
        "images_scanned": len(images),
        "valid_pairs": valid,
        "missing_labels": len(missing_labels),
        "corrupt_images": len(corrupt),
        "malformed_labels": len(malformed),
        "class_box_counts": dict(class_counts),
        "details": {"missing_labels": missing_labels[:50], "corrupt": corrupt[:50], "malformed": malformed[:50]},
    }
    if output_report is not None:
        output_report.parent.mkdir(parents=True, exist_ok=True)
        output_report.write_text(json.dumps(report, indent=2), encoding="utf-8")
    return report


def main() -> None:
    parser = argparse.ArgumentParser(description="Validate Civiora dataset images, labels, and duplicates")
    parser.add_argument("--manifest", type=Path, help="Path to metadata.jsonl or merged_manifest.jsonl")
    parser.add_argument("--images-dir", type=Path, help="YOLO images directory (if not using manifest)")
    parser.add_argument("--labels-dir", type=Path, help="YOLO labels directory (if not using manifest)")
    parser.add_argument("--dhash-threshold", type=int, default=4)
    parser.add_argument("--report", type=Path, default=None)
    args = parser.parse_args()

    if args.manifest:
        rep = validate_manifest(args.manifest, dhash_threshold=args.dhash_threshold, output_report=args.report)
    elif args.images_dir and args.labels_dir:
        rep = validate_yolo_directory(args.images_dir, args.labels_dir, output_report=args.report)
    else:
        parser.error("Provide --manifest OR both --images-dir and --labels-dir")
        return

    print(json.dumps(rep, indent=2))


if __name__ == "__main__":
    main()
