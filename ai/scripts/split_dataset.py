"""Leakage-free sequence-aware 70/20/10 dataset splitter and YOLO YAML generator."""

from __future__ import annotations

import argparse
import json
import os
import random
import shutil
import sys
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple
from PIL import Image, ImageOps

SCRIPT_DIR = Path(__file__).resolve().parent
AI_ROOT = SCRIPT_DIR.parent
sys.path.insert(0, str(SCRIPT_DIR))
from taxonomy import CivioraTaxonomy


def copy_or_normalize_image(src: Path, dst: Path, max_dim: int = 1280) -> None:
    """Copy image to processed split, baking EXIF orientation and capping huge 4K frames cleanly without altering normalized boxes."""
    dst.parent.mkdir(parents=True, exist_ok=True)
    try:
        with Image.open(src) as im:
            exif = im.getexif()
            orientation = int(exif.get(274, 1)) if exif else 1
            needs_resize = max(im.size) > max_dim
            if orientation != 1 or needs_resize:
                fixed = ImageOps.exif_transpose(im).convert("RGB")
                if max(fixed.size) > max_dim:
                    fixed.thumbnail((max_dim, max_dim), Image.Resampling.LANCZOS)
                fixed.save(dst, format="JPEG", quality=92)
                return
    except Exception:
        pass
    shutil.copy2(src, dst)


def split_dataset(
    manifest_jsonl: Path,
    processed_dir: Path,
    train_ratio: float = 0.70,
    val_ratio: float = 0.20,
    test_ratio: float = 0.10,
    seed: int = 42,
    provenance_path: Optional[Path] = None,
) -> Dict[str, Any]:
    if abs((train_ratio + val_ratio + test_ratio) - 1.0) > 1e-6:
        raise ValueError("Split ratios must sum to 1.0")

    taxonomy = CivioraTaxonomy()
    records: List[Dict[str, Any]] = []
    with open(manifest_jsonl, "r", encoding="utf-8") as f:
        for line in f:
            line = line.strip()
            if line:
                records.append(json.loads(line))

    if not records:
        raise RuntimeError(f"No valid records found in {manifest_jsonl}")

    # Group by sequence_group so frames from the same source sequence / batch stay together
    groups: Dict[str, List[Dict[str, Any]]] = defaultdict(list)
    for rec in records:
        grp = rec.get("sequence_group") or rec["sample_id"]
        groups[grp].append(rec)

    group_keys = sorted(groups.keys())
    rng = random.Random(seed)
    rng.shuffle(group_keys)

    total_imgs = len(records)
    targets = {
        "train": max(1.0, total_imgs * train_ratio),
        "val": max(1.0, total_imgs * val_ratio),
        "test": max(1.0, total_imgs * test_ratio),
    }

    split_group_keys: Dict[str, List[str]] = {"train": [], "val": [], "test": []}
    split_counts: Dict[str, int] = {"train": 0, "val": 0, "test": 0}
    # Assign whole sequence groups by largest relative deficit so proportions match 70/20/10
    # without ever splitting a sequence_group across different splits.
    for gk in group_keys:
        best_split = max(
            ("train", "val", "test"),
            key=lambda s: (targets[s] - split_counts[s]) / targets[s],
        )
        split_group_keys[best_split].append(gk)
        split_counts[best_split] += len(groups[gk])

    # Ensure val and test receive at least one whole sequence_group when >= 3 groups exist
    if len(group_keys) >= 3:
        for needed_split in ("val", "test", "train"):
            if len(split_group_keys[needed_split]) == 0:
                donor = max(("train", "val", "test"), key=lambda s: len(split_group_keys[s]))
                if len(split_group_keys[donor]) > 1:
                    moved_gk = split_group_keys[donor].pop()
                    split_group_keys[needed_split].append(moved_gk)

    split_records: Dict[str, List[Dict[str, Any]]] = {
        sp: [item for gk in gks for item in groups[gk]]
        for sp, gks in split_group_keys.items()
    }

    # Clean old processed image/label directories cleanly before writing
    for sub in ("images", "labels", "labels_seg"):
        for sp in ("train", "val", "test"):
            target = processed_dir / sub / sp
            if target.exists():
                shutil.rmtree(target)
            target.mkdir(parents=True, exist_ok=True)

    split_stats: Dict[str, Any] = {}
    has_any_seg = False
    overall_class_counts: Dict[str, int] = defaultdict(int)

    for split_name, items in split_records.items():
        cls_counts: Dict[str, int] = defaultdict(int)
        src_counts: Dict[str, int] = defaultdict(int)
        box_total = 0
        seg_images = 0

        copy_jobs: List[Tuple[Path, Path]] = []
        for rec in items:
            src_img = Path(rec["image_path"])
            src_lbl = Path(rec["label_path"])
            ext = src_img.suffix.lower() if src_img.suffix else ".jpg"
            dst_img = processed_dir / "images" / split_name / f"{rec['sample_id']}{ext}"
            dst_lbl = processed_dir / "labels" / split_name / f"{rec['sample_id']}.txt"

            copy_jobs.append((src_img, dst_img))
            shutil.copy2(src_lbl, dst_lbl)

            if rec.get("seg_label_path") and Path(rec["seg_label_path"]).is_file():
                dst_seg = processed_dir / "labels_seg" / split_name / f"{rec['sample_id']}.txt"
                shutil.copy2(Path(rec["seg_label_path"]), dst_seg)
                seg_images += 1
                has_any_seg = True

            src_counts[rec["source_dataset"]] += 1
            for line in dst_lbl.read_text(encoding="utf-8").splitlines():
                parts = line.strip().split()
                if len(parts) >= 5:
                    cid = int(parts[0])
                    cname = taxonomy.id_to_name.get(cid, str(cid))
                    cls_counts[cname] += 1
                    overall_class_counts[cname] += 1
                    box_total += 1

        with ThreadPoolExecutor(max_workers=8) as pool:
            list(pool.map(lambda pair: copy_or_normalize_image(pair[0], pair[1]), copy_jobs))

        split_stats[split_name] = {
            "images": len(items),
            "annotations": box_total,
            "segmentation_images": seg_images,
            "sources": dict(src_counts),
            "class_distribution": dict(cls_counts),
        }

    # Verify zero data leakage across splits
    train_ids = {r["sample_id"] for r in split_records["train"]}
    val_ids = {r["sample_id"] for r in split_records["val"]}
    test_ids = {r["sample_id"] for r in split_records["test"]}
    train_grps = {r["sequence_group"] for r in split_records["train"]}
    val_grps = {r["sequence_group"] for r in split_records["val"]}
    test_grps = {r["sequence_group"] for r in split_records["test"]}
    leakage = {
        "overlapping_sample_ids": len((train_ids & val_ids) | (train_ids & test_ids) | (val_ids & test_ids)),
        "overlapping_sequence_groups": len((train_grps & val_grps) | (train_grps & test_grps) | (val_grps & test_grps)),
    }

    # Write civiora.yaml
    names_lines = "\n".join([f"  {c['id']}: {c['name']}" for c in taxonomy.classes])
    yaml_text = (
        f"# Civiora Unified Civic Hazard Detection Dataset\n"
        f"# Seed: {seed} | Split: {train_ratio:.0%}/{val_ratio:.0%}/{test_ratio:.0%}\n"
        f"path: {processed_dir.resolve().as_posix()}\n"
        f"train: images/train\n"
        f"val: images/val\n"
        f"test: images/test\n\n"
        f"names:\n{names_lines}\n"
    )
    yaml_path = processed_dir / "civiora.yaml"
    yaml_path.write_text(yaml_text, encoding="utf-8")

    # Write optional segmentation dataset yaml when polygon masks exist
    seg_yaml_path = None
    if has_any_seg:
        # Ultralytics expects labels/ alongside images/; create a dedicated segmentation view only if requested
        seg_yaml_path = processed_dir / "civiora_seg_info.json"
        seg_yaml_path.write_text(
            json.dumps(
                {
                    "note": "Segmentation polygons exported to labels_seg/. Copy labels_seg to labels in a dedicated seg workspace before running yolo26n-seg.",
                    "segmentation_images_per_split": {
                        k: v["segmentation_images"] for k, v in split_stats.items()
                    },
                },
                indent=2,
            ),
            encoding="utf-8",
        )

    unavailable = [c["name"] for c in taxonomy.classes if overall_class_counts.get(c["name"], 0) == 0]
    provenance = {}
    if provenance_path and provenance_path.exists():
        provenance = json.loads(provenance_path.read_text(encoding="utf-8"))

    summary = {
        "seed": seed,
        "split_ratios": {"train": train_ratio, "val": val_ratio, "test": test_ratio},
        "total_images": len(records),
        "total_annotations": sum(v["annotations"] for v in split_stats.values()),
        "splits": split_stats,
        "overall_class_distribution": dict(overall_class_counts),
        "unavailable_classes": unavailable,
        "leakage_check": leakage,
        "yaml_path": str(yaml_path.resolve()),
        "provenance_and_licenses": provenance.get("datasets_metadata", taxonomy.data.get("datasets_metadata", {})),
    }

    summary_json = processed_dir / "dataset_summary.json"
    summary_json.write_text(json.dumps(summary, indent=2), encoding="utf-8")

    # Human-readable Markdown summary
    md_lines = [
        "# Civiora Dataset Summary & Class Distribution Report",
        "",
        f"- **Seed**: `{seed}`",
        f"- **Total Images**: `{summary['total_images']}`",
        f"- **Total Bounding Boxes**: `{summary['total_annotations']}`",
        f"- **Leakage Check**: overlapping samples=`{leakage['overlapping_sample_ids']}`, overlapping sequence groups=`{leakage['overlapping_sequence_groups']}`",
        "",
        "## Split Breakdown",
        "| Split | Images | Annotations | Segmentation Images |",
        "|---|---:|---:|---:|",
    ]
    for sp in ("train", "val", "test"):
        st = split_stats[sp]
        md_lines.append(f"| {sp} | {st['images']} | {st['annotations']} | {st['segmentation_images']} |")

    md_lines.extend(["", "## Class Distribution", "| Class ID | Class Name | Total Boxes | Status |", "|---:|---|---:|---|"])
    for c in taxonomy.classes:
        cnt = overall_class_counts.get(c["name"], 0)
        status = "available" if cnt > 0 else "unavailable (awaiting labeled examples)"
        md_lines.append(f"| {c['id']} | `{c['name']}` | {cnt} | {status} |")

    (processed_dir / "dataset_summary.md").write_text("\n".join(md_lines) + "\n", encoding="utf-8")
    return summary


def main() -> None:
    parser = argparse.ArgumentParser(description="Split merged Civiora dataset 70/20/10 without leakage")
    parser.add_argument("--manifest", type=Path, default=AI_ROOT / "datasets" / "staging" / "merged_manifest.jsonl")
    parser.add_argument("--processed-dir", type=Path, default=AI_ROOT / "datasets" / "processed")
    parser.add_argument("--seed", type=int, default=42)
    parser.add_argument("--train", type=float, default=0.70)
    parser.add_argument("--val", type=float, default=0.20)
    parser.add_argument("--test", type=float, default=0.10)
    parser.add_argument("--provenance", type=Path, default=AI_ROOT / "datasets" / "staging" / "provenance_and_licenses.json")
    args = parser.parse_args()

    res = split_dataset(
        manifest_jsonl=args.manifest,
        processed_dir=args.processed_dir,
        train_ratio=args.train,
        val_ratio=args.val,
        test_ratio=args.test,
        seed=args.seed,
        provenance_path=args.provenance,
    )
    print(json.dumps(res, indent=2))


if __name__ == "__main__":
    main()
