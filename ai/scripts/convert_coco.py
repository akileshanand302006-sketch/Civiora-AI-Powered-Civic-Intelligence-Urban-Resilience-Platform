"""Convert COCO JSON annotations (e.g., TACO, CVAT exports) to unified Civiora YOLO format."""

from __future__ import annotations

import argparse
import json
import sys
from collections import defaultdict
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple
from PIL import Image, ImageOps

SCRIPT_DIR = Path(__file__).resolve().parent
sys.path.insert(0, str(SCRIPT_DIR))
from taxonomy import CivioraTaxonomy


def clamp(v: float, lo: float = 0.0, hi: float = 1.0) -> float:
    return max(lo, min(hi, v))


def transform_bbox_exif(
    x: float, y: float, w: float, h: float, raw_w: int, raw_h: int, orientation: int
) -> Tuple[float, float, float, float, int, int]:
    """Adjust COCO bbox if image has EXIF orientation tag (common in TACO)."""
    # Note: TACO annotations were created in displayed orientation when EXIF was stripped/applied by browser,
    # OR matching PIL raw size if unrotated. We check against displayed size vs raw size safely.
    if orientation == 3:
        return raw_w - (x + w), raw_h - (y + h), w, h, raw_w, raw_h
    if orientation == 6:
        # 90 deg CW -> displayed width=raw_h, height=raw_w
        return raw_h - (y + h), x, h, w, raw_h, raw_w
    if orientation == 8:
        # 270 deg CW -> displayed width=raw_h, height=raw_w
        return y, raw_w - (x + w), h, w, raw_h, raw_w
    return x, y, w, h, raw_w, raw_h


def resolve_coco_image(images_root: Path, file_name: str) -> Optional[Path]:
    rel = Path(file_name)
    rel_posix = rel.as_posix()
    candidates = [
        images_root / rel,
        images_root / "data" / rel,
        images_root / "images" / rel,
    ]
    if len(rel.parts) == 1:
        candidates.append(images_root / rel.name)
    for c in candidates:
        if c.is_file():
            return c
    # Only match path-preserving suffixes when subdirectories exist (prevents batch_1/000000.jpg colliding with batch_10/000000.jpg)
    matches = list(images_root.rglob(rel.name))
    for m in matches:
        if m.as_posix().endswith(rel_posix):
            return m
    if len(rel.parts) == 1 and len(matches) == 1:
        return matches[0]
    return None


def convert_coco_json(
    coco_json: Path,
    images_root: Path,
    output_dir: Path,
    source_dataset: str = "taco",
    include_empty: bool = False,
    export_seg: bool = True,
) -> Dict[str, Any]:
    taxonomy = CivioraTaxonomy()
    data = json.loads(coco_json.read_text(encoding="utf-8"))

    categories_by_id = {int(c["id"]): c for c in data.get("categories", [])}
    anns_by_image: Dict[int, List[Dict[str, Any]]] = defaultdict(list)
    for ann in data.get("annotations", []):
        anns_by_image[int(ann["image_id"])].append(ann)

    labels_out = output_dir / "labels"
    seg_labels_out = output_dir / "labels_seg"
    labels_out.mkdir(parents=True, exist_ok=True)
    if export_seg:
        seg_labels_out.mkdir(parents=True, exist_ok=True)
    meta_path = output_dir / "metadata.jsonl"

    stats: Dict[str, Any] = {
        "source_dataset": source_dataset,
        "total_coco_images": len(data.get("images", [])),
        "converted_images": 0,
        "total_annotations": 0,
        "total_seg_annotations": 0,
        "missing_images": 0,
        "corrupt_images": 0,
        "no_mapped_objects": 0,
        "malformed_boxes": 0,
        "class_counts": {},
        "unmapped_label_counts": {},
        "excluded_label_counts": {},
    }

    with open(meta_path, "w", encoding="utf-8") as mf:
        for idx, img_info in enumerate(data.get("images", [])):
            file_name = img_info.get("file_name", "")
            img_path = resolve_coco_image(images_root, file_name)
            if img_path is None:
                stats["missing_images"] += 1
                continue

            try:
                with Image.open(img_path) as im:
                    raw_w, raw_h = im.size
                    exif = im.getexif()
                    orientation = int(exif.get(274, 1)) if exif else 1
                    transposed = ImageOps.exif_transpose(im)
                    disp_w, disp_h = transposed.size
            except Exception:
                stats["corrupt_images"] += 1
                continue

            if disp_w <= 0 or disp_h <= 0:
                stats["corrupt_images"] += 1
                continue

            # Determine whether COCO metadata dimensions match raw or EXIF-transposed dimensions
            coco_w = int(img_info.get("width") or disp_w)
            coco_h = int(img_info.get("height") or disp_h)
            use_w, use_h = (coco_w, coco_h) if coco_w > 0 and coco_h > 0 else (disp_w, disp_h)

            yolo_lines: List[str] = []
            seg_lines: List[str] = []
            original_labels: List[Dict[str, Any]] = []

            for ann in anns_by_image.get(int(img_info["id"]), []):
                cat_info = categories_by_id.get(int(ann["category_id"]), {})
                raw_label = str(cat_info.get("name", "")).strip()
                if raw_label in taxonomy.taco_excluded:
                    stats["excluded_label_counts"][raw_label] = stats["excluded_label_counts"].get(raw_label, 0) + 1
                    continue

                mapped_name = taxonomy.map_source_label(source_dataset, raw_label)
                if mapped_name is None:
                    stats["unmapped_label_counts"][raw_label] = stats["unmapped_label_counts"].get(raw_label, 0) + 1
                    continue

                class_id = taxonomy.get_class_id(mapped_name)
                if class_id is None:
                    continue

                bbox = ann.get("bbox")
                if not isinstance(bbox, list) or len(bbox) != 4:
                    stats["malformed_boxes"] += 1
                    continue

                bx, by, bw, bh = [float(v) for v in bbox]
                if bw <= 1.0 or bh <= 1.0:
                    stats["malformed_boxes"] += 1
                    continue

                # If COCO dimensions matched raw pre-EXIF dimensions and image is rotated, transform bbox
                if (use_w, use_h) == (raw_w, raw_h) and (raw_w, raw_h) != (disp_w, disp_h) and orientation in (6, 8):
                    bx, by, bw, bh, use_w, use_h = transform_bbox_exif(bx, by, bw, bh, raw_w, raw_h, orientation)

                x1 = clamp(bx / use_w)
                y1 = clamp(by / use_h)
                x2 = clamp((bx + bw) / use_w)
                y2 = clamp((by + bh) / use_h)
                nw = x2 - x1
                nh = y2 - y1
                if nw <= 1e-4 or nh <= 1e-4:
                    stats["malformed_boxes"] += 1
                    continue

                cx = clamp((x1 + x2) / 2.0)
                cy = clamp((y1 + y2) / 2.0)
                yolo_lines.append(f"{class_id} {cx:.6f} {cy:.6f} {nw:.6f} {nh:.6f}")

                # Optional polygon segmentation
                seg = ann.get("segmentation")
                has_poly = False
                if export_seg and isinstance(seg, list) and len(seg) > 0:
                    poly = max(seg, key=lambda p: len(p) if isinstance(p, list) else 0)
                    if isinstance(poly, list) and len(poly) >= 6 and len(poly) % 2 == 0:
                        coords = []
                        for i in range(0, len(poly), 2):
                            px = clamp(float(poly[i]) / use_w)
                            py = clamp(float(poly[i + 1]) / use_h)
                            coords.append(f"{px:.6f} {py:.6f}")
                        seg_lines.append(f"{class_id} " + " ".join(coords))
                        has_poly = True
                        stats["total_seg_annotations"] += 1

                original_labels.append({
                    "original_label": raw_label,
                    "original_category_id": int(ann["category_id"]),
                    "supercategory": cat_info.get("supercategory"),
                    "civiora_class": mapped_name,
                    "civiora_class_id": class_id,
                    "bbox_norm_xywh": [round(cx, 6), round(cy, 6), round(nw, 6), round(nh, 6)],
                    "has_polygon": has_poly,
                })

            if not yolo_lines and not include_empty:
                stats["no_mapped_objects"] += 1
                continue

            batch_part = Path(file_name).parent.name or "root"
            unique_stem = f"{source_dataset}_{idx:06d}_{img_path.stem}"
            scene_id = img_info.get("scene_id") or img_info.get("sequence_id")
            if scene_id is not None:
                sequence_group = f"{source_dataset}:scene_{scene_id}"
            elif batch_part.lower() in {"root", "images", "train", "val", "test"} or batch_part.lower().startswith("batch_"):
                # Archive batch folders group independent crowd-contributed images, not camera burst frames.
                sequence_group = f"{source_dataset}:{unique_stem}"
            else:
                sequence_group = f"{source_dataset}:{batch_part}"

            label_file = labels_out / f"{unique_stem}.txt"
            label_file.write_text("\n".join(yolo_lines) + ("\n" if yolo_lines else ""), encoding="utf-8")

            seg_file_path = None
            if export_seg and seg_lines:
                seg_file = seg_labels_out / f"{unique_stem}.txt"
                seg_file.write_text("\n".join(seg_lines) + "\n", encoding="utf-8")
                seg_file_path = str(seg_file.resolve())

            stats["converted_images"] += 1
            stats["total_annotations"] += len(yolo_lines)
            for item in original_labels:
                cname = item["civiora_class"]
                stats["class_counts"][cname] = stats["class_counts"].get(cname, 0) + 1

            meta_entry = {
                "sample_id": unique_stem,
                "source_dataset": source_dataset,
                "source_file_name": file_name,
                "image_path": str(img_path.resolve()),
                "label_path": str(label_file.resolve()),
                "seg_label_path": seg_file_path,
                "width": disp_w,
                "height": disp_h,
                "sequence_group": sequence_group,
                "annotations": original_labels,
                "has_segmentation": bool(seg_lines),
                "license": taxonomy.data["datasets_metadata"].get(source_dataset, {}).get("license", "unknown"),
            }
            mf.write(json.dumps(meta_entry) + "\n")

    summary_path = output_dir / "conversion_summary.json"
    summary_path.write_text(json.dumps(stats, indent=2), encoding="utf-8")
    return stats


def main() -> None:
    parser = argparse.ArgumentParser(description="Convert COCO JSON annotations to Civiora YOLO format")
    parser.add_argument("--coco-json", type=Path, required=True)
    parser.add_argument("--images-root", type=Path, required=True)
    parser.add_argument("--output-dir", type=Path, required=True)
    parser.add_argument("--source", default="taco")
    parser.add_argument("--include-empty", action="store_true")
    parser.add_argument("--no-seg", action="store_true")
    args = parser.parse_args()

    stats = convert_coco_json(
        args.coco_json,
        args.images_root,
        args.output_dir,
        source_dataset=args.source,
        include_empty=args.include_empty,
        export_seg=not args.no_seg,
    )
    print(json.dumps(stats, indent=2))


if __name__ == "__main__":
    main()
