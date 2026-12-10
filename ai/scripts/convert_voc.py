"""Convert Pascal VOC XML annotations (e.g., RDD2022) to unified Civiora YOLO format."""

from __future__ import annotations

import argparse
import json
import sys
import xml.etree.ElementTree as ET
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple
from PIL import Image

SCRIPT_DIR = Path(__file__).resolve().parent
sys.path.insert(0, str(SCRIPT_DIR))
from taxonomy import CivioraTaxonomy


def clamp(v: float, lo: float = 0.0, hi: float = 1.0) -> float:
    return max(lo, min(hi, v))


def resolve_voc_image(xml_path: Path, filename_text: Optional[str]) -> Optional[Path]:
    """Locate the corresponding image file for a VOC XML annotation."""
    candidates: List[Path] = []
    stem = xml_path.stem
    parent = xml_path.parent
    img_dirs = [
        parent.parent / "images",
        parent.parent.parent / "images",
        parent.parent / "JPEGImages",
        parent,
    ]
    names = []
    if filename_text:
        names.append(filename_text)
        names.append(Path(filename_text).name)
    for ext in [".jpg", ".jpeg", ".png", ".webp", ".bmp"]:
        names.append(f"{stem}{ext}")
        names.append(f"{stem}{ext.upper()}")

    for d in img_dirs:
        if not d.exists():
            continue
        for name in names:
            p = d / name
            if p.is_file():
                candidates.append(p)
    return candidates[0] if candidates else None


def parse_voc_xml(
    xml_path: Path,
    source_dataset: str,
    taxonomy: CivioraTaxonomy,
) -> Dict[str, Any]:
    tree = ET.parse(xml_path)
    root = tree.getroot()

    filename_el = root.find("filename")
    filename_text = filename_el.text.strip() if filename_el is not None and filename_el.text else None
    img_path = resolve_voc_image(xml_path, filename_text)
    if img_path is None:
        return {"status": "missing_image", "xml_path": str(xml_path), "annotations": []}

    # Always verify actual image readability and dimensions
    try:
        with Image.open(img_path) as im:
            img_w, img_h = im.size
    except Exception as exc:
        return {"status": "corrupt_image", "xml_path": str(xml_path), "image_path": str(img_path), "error": str(exc)}

    if img_w <= 0 or img_h <= 0:
        return {"status": "invalid_dimensions", "xml_path": str(xml_path), "image_path": str(img_path)}

    yolo_lines: List[str] = []
    original_labels: List[Dict[str, Any]] = []
    unmapped_labels: List[str] = []
    malformed_boxes = 0

    for obj in root.findall("object"):
        name_el = obj.find("name")
        if name_el is None or not name_el.text:
            malformed_boxes += 1
            continue
        raw_label = name_el.text.strip()
        mapped_name = taxonomy.map_source_label(source_dataset, raw_label)
        if mapped_name is None:
            unmapped_labels.append(raw_label)
            continue

        class_id = taxonomy.get_class_id(mapped_name)
        if class_id is None:
            unmapped_labels.append(raw_label)
            continue

        bndbox = obj.find("bndbox")
        if bndbox is None:
            malformed_boxes += 1
            continue

        try:
            xmin = float(bndbox.findtext("xmin", "0"))
            ymin = float(bndbox.findtext("ymin", "0"))
            xmax = float(bndbox.findtext("xmax", "0"))
            ymax = float(bndbox.findtext("ymax", "0"))
        except ValueError:
            malformed_boxes += 1
            continue

        xmin_c = clamp(xmin / img_w)
        ymin_c = clamp(ymin / img_h)
        xmax_c = clamp(xmax / img_w)
        ymax_c = clamp(ymax / img_h)

        w = xmax_c - xmin_c
        h = ymax_c - ymin_c
        if w <= 1e-4 or h <= 1e-4:
            malformed_boxes += 1
            continue

        cx = clamp((xmin_c + xmax_c) / 2.0)
        cy = clamp((ymin_c + ymax_c) / 2.0)
        yolo_lines.append(f"{class_id} {cx:.6f} {cy:.6f} {w:.6f} {h:.6f}")
        original_labels.append({
            "original_label": raw_label,
            "civiora_class": mapped_name,
            "civiora_class_id": class_id,
            "bbox_norm_xywh": [round(cx, 6), round(cy, 6), round(w, 6), round(h, 6)],
        })

    # Determine source sequence/country group to prevent cross-split leakage while allowing proportional country splits
    parts = [p for p in img_path.parts if p not in ("train", "images", "xmls", "annotations")]
    country_group = next((p for p in parts if p in {"India", "Japan", "Czech", "Norway", "United_States", "China_Drone", "China_MotorBike"}), source_dataset)
    last_tok = img_path.stem.rsplit("_", 1)[-1]
    if last_tok.isdigit():
        sequence_group = f"{source_dataset}:{country_group}:b{int(last_tok) // 10:05d}"
    else:
        stem_prefix = "_".join(img_path.stem.split("_")[:2]) if "_" in img_path.stem else img_path.stem
        sequence_group = f"{source_dataset}:{country_group}:{stem_prefix}"

    return {
        "status": "ok" if yolo_lines else "no_mapped_objects",
        "source_dataset": source_dataset,
        "image_path": str(img_path.resolve()),
        "xml_path": str(xml_path.resolve()),
        "width": img_w,
        "height": img_h,
        "sequence_group": sequence_group,
        "yolo_lines": yolo_lines,
        "original_labels": original_labels,
        "unmapped_labels": unmapped_labels,
        "malformed_boxes": malformed_boxes,
    }


def convert_voc_tree(
    input_dir: Path,
    output_dir: Path,
    source_dataset: str = "rdd2022",
    include_empty: bool = False,
) -> Dict[str, Any]:
    taxonomy = CivioraTaxonomy()
    labels_out = output_dir / "labels"
    labels_out.mkdir(parents=True, exist_ok=True)
    meta_path = output_dir / "metadata.jsonl"

    xml_files = sorted(input_dir.rglob("*.xml"))
    stats: Dict[str, Any] = {
        "source_dataset": source_dataset,
        "total_xml_files": len(xml_files),
        "converted_images": 0,
        "total_annotations": 0,
        "missing_images": 0,
        "corrupt_images": 0,
        "no_mapped_objects": 0,
        "malformed_boxes": 0,
        "class_counts": {},
        "unmapped_label_counts": {},
    }

    with open(meta_path, "w", encoding="utf-8") as mf:
        for idx, xml_path in enumerate(xml_files):
            try:
                rec = parse_voc_xml(xml_path, source_dataset, taxonomy)
            except Exception as exc:
                stats["corrupt_images"] += 1
                continue

            status = rec["status"]
            stats["malformed_boxes"] += rec.get("malformed_boxes", 0)
            for ul in rec.get("unmapped_labels", []):
                stats["unmapped_label_counts"][ul] = stats["unmapped_label_counts"].get(ul, 0) + 1

            if status == "missing_image":
                stats["missing_images"] += 1
                continue
            if status in ("corrupt_image", "invalid_dimensions"):
                stats["corrupt_images"] += 1
                continue
            if status == "no_mapped_objects" and not include_empty:
                stats["no_mapped_objects"] += 1
                continue

            img_path = Path(rec["image_path"])
            unique_stem = f"{source_dataset}_{idx:06d}_{img_path.stem}"
            label_file = labels_out / f"{unique_stem}.txt"
            label_file.write_text("\n".join(rec["yolo_lines"]) + ("\n" if rec["yolo_lines"] else ""), encoding="utf-8")

            stats["converted_images"] += 1
            stats["total_annotations"] += len(rec["yolo_lines"])
            for item in rec["original_labels"]:
                cname = item["civiora_class"]
                stats["class_counts"][cname] = stats["class_counts"].get(cname, 0) + 1

            meta_entry = {
                "sample_id": unique_stem,
                "source_dataset": source_dataset,
                "image_path": rec["image_path"],
                "label_path": str(label_file.resolve()),
                "width": rec["width"],
                "height": rec["height"],
                "sequence_group": rec["sequence_group"],
                "annotations": rec["original_labels"],
                "has_segmentation": False,
                "license": taxonomy.data["datasets_metadata"].get(source_dataset, {}).get("license", "unknown"),
            }
            mf.write(json.dumps(meta_entry) + "\n")

    summary_path = output_dir / "conversion_summary.json"
    summary_path.write_text(json.dumps(stats, indent=2), encoding="utf-8")
    return stats


def main() -> None:
    parser = argparse.ArgumentParser(description="Convert Pascal VOC XML annotations to Civiora YOLO format")
    parser.add_argument("--input-dir", type=Path, required=True)
    parser.add_argument("--output-dir", type=Path, required=True)
    parser.add_argument("--source", default="rdd2022")
    parser.add_argument("--include-empty", action="store_true")
    args = parser.parse_args()

    stats = convert_voc_tree(args.input_dir, args.output_dir, args.source, args.include_empty)
    print(json.dumps(stats, indent=2))


if __name__ == "__main__":
    main()
