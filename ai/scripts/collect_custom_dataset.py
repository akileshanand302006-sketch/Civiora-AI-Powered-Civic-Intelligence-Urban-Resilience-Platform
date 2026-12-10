"""Custom dataset collection and validation workflow for missing Civiora classes.

Supports:
- overflowing_bin
- garbage_pile
- damaged_electrical_pole
- exposed_electrical_wire
- damaged_transformer
- waterlogging
- drainage_damage

Strict rule: Never invent annotations. Images without verified labels are rejected.
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path
from typing import Any, Dict, List
from PIL import Image

SCRIPT_DIR = Path(__file__).resolve().parent
AI_ROOT = SCRIPT_DIR.parent
CUSTOM_DIR = AI_ROOT / "datasets" / "custom"
sys.path.insert(0, str(SCRIPT_DIR))
from taxonomy import CivioraTaxonomy
from validate_dataset import validate_yolo_label_file
from convert_coco import convert_coco_json

CUSTOM_CLASSES = [
    "overflowing_bin",
    "garbage_pile",
    "damaged_electrical_pole",
    "exposed_electrical_wire",
    "damaged_transformer",
    "waterlogging",
    "drainage_damage",
]


def init_custom_workspace(custom_dir: Path = CUSTOM_DIR) -> Dict[str, Any]:
    (custom_dir / "images").mkdir(parents=True, exist_ok=True)
    (custom_dir / "labels").mkdir(parents=True, exist_ok=True)
    (custom_dir / "coco_imports").mkdir(parents=True, exist_ok=True)
    (custom_dir / "review_queue_exports").mkdir(parents=True, exist_ok=True)

    guide = (
        "# Civiora Custom Civic Dataset Collection Workflow\n\n"
        "Target classes requiring actual human-labeled photographs:\n"
        + "\n".join(f"- `{c}`" for c in CUSTOM_CLASSES)
        + "\n\n## Rules\n"
        "1. Do NOT invent, auto-synthesize, or assume bounding boxes without human verification.\n"
        "2. Place verified YOLO-annotated images under `images/` and matching `.txt` files under `labels/`,\n"
        "   OR place COCO JSON exports (from CVAT, Label Studio, or Roboflow) under `coco_imports/`.\n"
        "3. Run `python ai/scripts/collect_custom_dataset.py --validate` before merging into training splits.\n"
    )
    (custom_dir / "README.md").write_text(guide, encoding="utf-8")
    return {"custom_dir": str(custom_dir), "target_classes": CUSTOM_CLASSES}


def import_custom_yolo(custom_dir: Path = CUSTOM_DIR, min_samples_per_class: int = 1) -> Dict[str, Any]:
    taxonomy = CivioraTaxonomy()
    num_classes = len(taxonomy.classes)
    images_dir = custom_dir / "images"
    labels_dir = custom_dir / "labels"
    meta_out = custom_dir / "metadata.jsonl"

    counts: Dict[str, int] = {c: 0 for c in CUSTOM_CLASSES}
    rejected_unlabeled: List[str] = []
    rejected_malformed: List[Dict[str, Any]] = []
    accepted = 0

    with open(meta_out, "w", encoding="utf-8") as mf:
        for img_path in sorted(images_dir.glob("*")):
            if img_path.suffix.lower() not in {".jpg", ".jpeg", ".png", ".webp"}:
                continue
            lbl_path = labels_dir / f"{img_path.stem}.txt"
            if not lbl_path.exists():
                rejected_unlabeled.append(img_path.name)
                continue

            check = validate_yolo_label_file(lbl_path, num_classes)
            if not check["valid"] or len(check["boxes"]) == 0:
                rejected_malformed.append({"file": img_path.name, "errors": check["errors"] or ["empty_labels"]})
                continue

            try:
                with Image.open(img_path) as im:
                    w, h = im.size
            except Exception:
                rejected_malformed.append({"file": img_path.name, "errors": ["corrupt_image"]})
                continue

            anns = []
            for cls_id, cx, cy, bw, bh in check["boxes"]:
                cname = taxonomy.id_to_name[cls_id]
                if cname in counts:
                    counts[cname] += 1
                anns.append({"original_label": cname, "civiora_class": cname, "civiora_class_id": cls_id, "bbox_norm_xywh": [cx, cy, bw, bh]})

            mf.write(
                json.dumps(
                    {
                        "sample_id": f"custom_{img_path.stem}",
                        "source_dataset": "custom",
                        "image_path": str(img_path.resolve()),
                        "label_path": str(lbl_path.resolve()),
                        "width": w,
                        "height": h,
                        "sequence_group": f"custom:{img_path.stem.split('_')[0]}",
                        "annotations": anns,
                        "has_segmentation": False,
                        "license": "Internal Civiora Dataset",
                    }
                )
                + "\n"
            )
            accepted += 1

    ready_classes = [c for c, n in counts.items() if n >= min_samples_per_class]
    unavailable_classes = [c for c, n in counts.items() if n < min_samples_per_class]
    report = {
        "accepted_images": accepted,
        "rejected_unlabeled_count": len(rejected_unlabeled),
        "rejected_malformed_count": len(rejected_malformed),
        "class_annotation_counts": counts,
        "ready_classes": ready_classes,
        "unavailable_classes": unavailable_classes,
    }
    (custom_dir / "custom_validation_report.json").write_text(json.dumps(report, indent=2), encoding="utf-8")
    return report


def main() -> None:
    parser = argparse.ArgumentParser(description="Civiora custom dataset collection workflow")
    parser.add_argument("--init", action="store_true", help="Initialize custom collection workspace")
    parser.add_argument("--validate", action="store_true", help="Validate custom YOLO annotations")
    parser.add_argument("--coco-json", type=Path, help="Import COCO JSON custom batch")
    parser.add_argument("--coco-images", type=Path, help="Images root for COCO import")
    parser.add_argument("--min-samples", type=int, default=1)
    args = parser.parse_args()

    if args.init:
        print(json.dumps(init_custom_workspace(), indent=2))
    if args.coco_json and args.coco_images:
        res = convert_coco_json(args.coco_json, args.coco_images, CUSTOM_DIR / "converted_coco", source_dataset="custom")
        print(json.dumps(res, indent=2))
    if args.validate or (not args.init and not args.coco_json):
        init_custom_workspace()
        print(json.dumps(import_custom_yolo(min_samples_per_class=args.min_samples), indent=2))


if __name__ == "__main__":
    main()
