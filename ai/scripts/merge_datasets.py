"""Merge converted datasets into a deduplicated, provenance-tracked staging manifest."""

from __future__ import annotations

import argparse
import json
import sys
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from typing import Any, Dict, List, Optional, Set, Tuple
from PIL import Image

SCRIPT_DIR = Path(__file__).resolve().parent
AI_ROOT = SCRIPT_DIR.parent
sys.path.insert(0, str(SCRIPT_DIR))
from taxonomy import CivioraTaxonomy
from validate_dataset import compute_dhash, compute_sha256, hamming_distance, validate_yolo_label_file


def _inspect_merge_record(args: Tuple[Dict[str, Any], int]) -> Tuple[Dict[str, Any], Optional[List[Tuple[int, float, float, float, float]]], Optional[str], Optional[int]]:
    rec, num_classes = args
    img_path = Path(rec["image_path"])
    lbl_path = Path(rec["label_path"])
    if not img_path.is_file() or not lbl_path.is_file():
        return rec, None, None, None
    lbl_check = validate_yolo_label_file(lbl_path, num_classes)
    if not lbl_check["valid"] or len(lbl_check["boxes"]) == 0:
        return rec, None, None, None
    try:
        with Image.open(img_path) as im:
            im.verify()
    except Exception:
        return rec, None, None, None
    return rec, lbl_check["boxes"], compute_sha256(img_path), compute_dhash(img_path)


def merge_manifests(
    manifest_paths: List[Path],
    output_dir: Path,
    dhash_threshold: int = 3,
    raw_provenance_path: Optional[Path] = None,
) -> Dict[str, Any]:
    taxonomy = CivioraTaxonomy()
    num_classes = len(taxonomy.classes)
    output_dir.mkdir(parents=True, exist_ok=True)
    merged_jsonl = output_dir / "merged_manifest.jsonl"

    seen_sha256: Set[str] = set()
    kept_dhashes: List[Tuple[str, int, str]] = []
    buckets: Dict[int, List[Tuple[str, int, str]]] = defaultdict(list)

    kept_records: List[Dict[str, Any]] = []
    dropped_exact_dups = 0
    dropped_near_dups = 0
    dropped_invalid = 0
    source_stats: Dict[str, Dict[str, int]] = defaultdict(lambda: {"kept_images": 0, "kept_boxes": 0})
    class_box_counts: Dict[str, int] = defaultdict(int)
    class_image_counts: Dict[str, int] = defaultdict(int)

    raw_records: List[Dict[str, Any]] = []
    for mp in manifest_paths:
        if not mp.exists():
            print(f"[SKIP] Manifest not found: {mp}")
            continue
        with open(mp, "r", encoding="utf-8") as f:
            for line in f:
                line = line.strip()
                if line:
                    raw_records.append(json.loads(line))

    with ThreadPoolExecutor(max_workers=8) as pool:
        inspected = list(pool.map(_inspect_merge_record, [(r, num_classes) for r in raw_records]))

    for rec, boxes, sha, dh in inspected:
        if boxes is None or sha is None:
            dropped_invalid += 1
            continue

        if sha in seen_sha256:
            dropped_exact_dups += 1
            continue

        is_near_dup = False
        if dh is not None:
            b1 = dh >> 48
            b2 = (dh >> 32) & 0xFFFF
            candidates = buckets.get(b1, []) + buckets.get(b2, [])
            for _, other_dh, _ in candidates:
                if hamming_distance(dh, other_dh) <= dhash_threshold:
                    is_near_dup = True
                    break
            if is_near_dup:
                dropped_near_dups += 1
                continue
            buckets[b1].append((rec["sample_id"], dh, rec["sequence_group"]))
            buckets[b2].append((rec["sample_id"], dh, rec["sequence_group"]))
            kept_dhashes.append((rec["sample_id"], dh, rec["sequence_group"]))

        seen_sha256.add(sha)
        rec["sha256"] = sha
        rec["dhash"] = f"{dh:016x}" if dh is not None else None
        kept_records.append(rec)

        src = rec["source_dataset"]
        source_stats[src]["kept_images"] += 1
        source_stats[src]["kept_boxes"] += len(boxes)
        seen_classes_in_img = set()
        for cls_id, *_ in boxes:
            cname = taxonomy.id_to_name[cls_id]
            class_box_counts[cname] += 1
            seen_classes_in_img.add(cname)
        for cname in seen_classes_in_img:
            class_image_counts[cname] += 1

    with open(merged_jsonl, "w", encoding="utf-8") as out:
        for rec in kept_records:
            out.write(json.dumps(rec) + "\n")

    unavailable = [c["name"] for c in taxonomy.classes if class_box_counts.get(c["name"], 0) == 0]
    raw_prov = {}
    if raw_provenance_path and raw_provenance_path.exists():
        raw_prov = json.loads(raw_provenance_path.read_text(encoding="utf-8"))

    provenance_report = {
        "taxonomy_version": taxonomy.data["taxonomy_version"],
        "total_kept_images": len(kept_records),
        "dropped_exact_duplicates": dropped_exact_dups,
        "dropped_near_duplicates": dropped_near_dups,
        "dropped_invalid": dropped_invalid,
        "source_breakdown": dict(source_stats),
        "class_box_counts": dict(class_box_counts),
        "class_image_counts": dict(class_image_counts),
        "unavailable_classes": unavailable,
        "datasets_metadata": taxonomy.data.get("datasets_metadata", {}),
        "raw_acquisition_provenance": raw_prov,
    }
    prov_file = output_dir / "provenance_and_licenses.json"
    prov_file.write_text(json.dumps(provenance_report, indent=2), encoding="utf-8")
    return provenance_report


def main() -> None:
    parser = argparse.ArgumentParser(description="Merge converted Civiora datasets and deduplicate")
    parser.add_argument("--manifests", nargs="+", type=Path, required=True)
    parser.add_argument("--output-dir", type=Path, default=AI_ROOT / "datasets" / "staging")
    parser.add_argument("--dhash-threshold", type=int, default=3)
    parser.add_argument("--raw-provenance", type=Path, default=AI_ROOT / "datasets" / "raw" / "provenance.json")
    args = parser.parse_args()

    rep = merge_manifests(
        manifest_paths=args.manifests,
        output_dir=args.output_dir,
        dhash_threshold=args.dhash_threshold,
        raw_provenance_path=args.raw_provenance,
    )
    print(json.dumps(rep, indent=2))


if __name__ == "__main__":
    main()
