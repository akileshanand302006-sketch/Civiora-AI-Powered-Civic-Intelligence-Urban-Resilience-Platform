"""Build a stratified, class-balanced training & fast-validation manifest for Civiora.

Never touches or alters val/ or the held-out test/ split (evaluated separately via civiora.yaml).
Retains 100% of pothole and waste images, derives optional close-up pothole crops strictly
from existing train/ ground-truth annotations so smartphone-scale potholes are well-represented,
and downsamples redundant crack-only dashcam images.
"""

from __future__ import annotations

import argparse
import json
import random
import sys
from collections import Counter
from pathlib import Path

import cv2

SCRIPT_DIR = Path(__file__).resolve().parent
AI_ROOT = SCRIPT_DIR.parent
sys.path.insert(0, str(SCRIPT_DIR))
from taxonomy import CivioraTaxonomy


def find_image_for_label(img_dir: Path, stem: str) -> Path | None:
    for ext in (".jpg", ".jpeg", ".png", ".webp"):
        cand = img_dir / f"{stem}{ext}"
        if cand.exists():
            return cand
    matches = list(img_dir.glob(f"{stem}.*"))
    return matches[0] if matches else None


def inspect_split_classes(lbl_dir: Path) -> tuple[list[tuple[Path, set[int]]], Counter]:
    entries: list[tuple[Path, set[int]]] = []
    box_counts: Counter = Counter()
    for lbl in sorted(lbl_dir.glob("*.txt")):
        cids: set[int] = set()
        for line in lbl.read_text(encoding="utf-8").splitlines():
            parts = line.strip().split()
            if not parts:
                continue
            cid = int(parts[0])
            cids.add(cid)
            box_counts[cid] += 1
        entries.append((lbl, cids))
    return entries, box_counts


def generate_closeup_pothole_crops(
    pothole_pairs: list[tuple[Path, Path]],
    out_img_dir: Path,
    out_lbl_dir: Path,
    target_crops: int,
    rng: random.Random,
) -> list[Path]:
    """Create zoomed-in training views around real train/ pothole boxes (zero synthetic labels)."""
    out_img_dir.mkdir(parents=True, exist_ok=True)
    out_lbl_dir.mkdir(parents=True, exist_ok=True)
    for old in out_img_dir.glob("*"):
        old.unlink()
    for old in out_lbl_dir.glob("*"):
        old.unlink()

    if target_crops <= 0:
        return []

    candidates = list(pothole_pairs)
    rng.shuffle(candidates)
    created: list[Path] = []

    for img_path, lbl_path in candidates:
        if len(created) >= target_crops:
            break
        lines = [ln.strip().split() for ln in lbl_path.read_text(encoding="utf-8").splitlines() if ln.strip()]
        boxes = []
        pothole_boxes = []
        for parts in lines:
            if len(parts) < 5:
                continue
            cid = int(parts[0])
            cx, cy, w, h = [float(x) for x in parts[1:5]]
            item = (cid, cx, cy, w, h)
            boxes.append(item)
            if cid == 0:
                pothole_boxes.append(item)
        if not pothole_boxes:
            continue

        im = cv2.imread(str(img_path))
        if im is None:
            continue
        ih, iw = im.shape[:2]
        if iw < 160 or ih < 160:
            continue

        _, pcx, pcy, pw, ph = rng.choice(pothole_boxes)
        bw = pw * iw
        bh = ph * ih
        # Frame the crop around the pothole so it spans ~30-65% of the crop
        scale_factor = rng.uniform(1.8, 3.2)
        crop_side = int(max(192, min(min(iw, ih), max(bw, bh) * scale_factor)))
        cx_px = pcx * iw
        cy_px = pcy * ih
        jitter_x = rng.uniform(-0.15, 0.15) * crop_side
        jitter_y = rng.uniform(-0.15, 0.15) * crop_side

        x1 = int(round(max(0.0, min(iw - crop_side, cx_px - crop_side / 2.0 + jitter_x))))
        y1 = int(round(max(0.0, min(ih - crop_side, cy_px - crop_side / 2.0 + jitter_y))))
        x2 = min(iw, x1 + crop_side)
        y2 = min(ih, y1 + crop_side)
        cw = x2 - x1
        ch = y2 - y1
        if cw < 128 or ch < 128:
            continue

        new_labels: list[str] = []
        for cid, cx, cy, w, h in boxes:
            bx1 = (cx - w / 2.0) * iw
            by1 = (cy - h / 2.0) * ih
            bx2 = (cx + w / 2.0) * iw
            by2 = (cy + h / 2.0) * ih
            ix1 = max(float(x1), bx1)
            iy1 = max(float(y1), by1)
            ix2 = min(float(x2), bx2)
            iy2 = min(float(y2), by2)
            iw_box = ix2 - ix1
            ih_box = iy2 - iy1
            if iw_box < 12 or ih_box < 12:
                continue
            orig_area = max(1.0, (bx2 - bx1) * (by2 - by1))
            if (iw_box * ih_box) / orig_area < 0.35:
                continue
            ncx = ((ix1 + ix2) / 2.0 - x1) / cw
            ncy = ((iy1 + iy2) / 2.0 - y1) / ch
            nw = iw_box / cw
            nh = ih_box / ch
            new_labels.append(f"{cid} {ncx:.6f} {ncy:.6f} {nw:.6f} {nh:.6f}")

        if not new_labels:
            continue

        crop_im = im[y1:y2, x1:x2]
        out_name = f"zoom_{len(created):05d}_{img_path.stem}"
        out_img = out_img_dir / f"{out_name}.jpg"
        out_lbl = out_lbl_dir / f"{out_name}.txt"
        if cv2.imwrite(str(out_img), crop_im, [int(cv2.IMWRITE_JPEG_QUALITY), 95]):
            out_lbl.write_text("\n".join(new_labels) + "\n", encoding="utf-8")
            created.append(out_img.resolve())

    return created


def build_manifests(
    processed_dir: Path = AI_ROOT / "datasets" / "processed",
    crack_only_train_cap: int = 1800,
    crack_only_val_cap: int = 500,
    waste_oversample: int = 1,
    pothole_zoom_crops: int = 1200,
    seed: int = 42,
) -> dict:
    rng = random.Random(seed)
    taxonomy = CivioraTaxonomy()

    # ── Train balanced manifest ──
    train_lbl_dir = processed_dir / "labels" / "train"
    train_img_dir = processed_dir / "images" / "train"
    train_entries, _ = inspect_split_classes(train_lbl_dir)

    pothole_imgs: list[Path] = []
    pothole_pairs: list[tuple[Path, Path]] = []
    waste_imgs: list[Path] = []
    crack_only_imgs: list[Path] = []

    for lbl, cids in train_entries:
        img = find_image_for_label(train_img_dir, lbl.stem)
        if not img:
            continue
        if 0 in cids:
            pothole_imgs.append(img.resolve())
            pothole_pairs.append((img.resolve(), lbl.resolve()))
        elif 4 in cids or 5 in cids:
            waste_imgs.append(img.resolve())
        elif cids.issubset({1, 2, 3}):
            crack_only_imgs.append(img.resolve())

    zoom_crops = generate_closeup_pothole_crops(
        pothole_pairs=pothole_pairs,
        out_img_dir=processed_dir / "images" / "train_zoom",
        out_lbl_dir=processed_dir / "labels" / "train_zoom",
        target_crops=pothole_zoom_crops,
        rng=rng,
    )

    rng.shuffle(crack_only_imgs)
    sampled_cracks = crack_only_imgs[: min(crack_only_train_cap, len(crack_only_imgs))]

    balanced_train: list[Path] = []
    balanced_train.extend(pothole_imgs)
    balanced_train.extend(zoom_crops)
    for _ in range(max(1, waste_oversample)):
        balanced_train.extend(waste_imgs)
    balanced_train.extend(sampled_cracks)
    rng.shuffle(balanced_train)

    train_txt = processed_dir / "train_balanced.txt"
    train_txt.write_text("\n".join(p.as_posix() for p in balanced_train) + "\n", encoding="utf-8")

    # ── Val balanced manifest (all pothole + all waste + 500 crack-only) ──
    val_lbl_dir = processed_dir / "labels" / "val"
    val_img_dir = processed_dir / "images" / "val"
    val_entries, _ = inspect_split_classes(val_lbl_dir)

    val_pothole: list[Path] = []
    val_waste: list[Path] = []
    val_crack_only: list[Path] = []
    for lbl, cids in val_entries:
        img = find_image_for_label(val_img_dir, lbl.stem)
        if not img:
            continue
        if 0 in cids:
            val_pothole.append(img.resolve())
        elif 4 in cids or 5 in cids:
            val_waste.append(img.resolve())
        elif cids.issubset({1, 2, 3}):
            val_crack_only.append(img.resolve())

    rng.shuffle(val_crack_only)
    balanced_val = val_pothole + val_waste + val_crack_only[: min(crack_only_val_cap, len(val_crack_only))]
    val_txt = processed_dir / "val_balanced.txt"
    val_txt.write_text("\n".join(p.as_posix() for p in balanced_val) + "\n", encoding="utf-8")

    names_lines = "\n".join(f"  {c['id']}: {c['name']}" for c in taxonomy.classes)
    yaml_path = processed_dir / "civiora_balanced.yaml"
    yaml_path.write_text(
        f"# Civiora Class-Balanced Real-Dataset Training Manifest (Seed {seed})\n"
        f"# Held-out test/ remains untouched and is evaluated via civiora.yaml\n"
        f"path: {processed_dir.resolve().as_posix()}\n"
        f"train: {train_txt.name}\n"
        f"val: {val_txt.name}\n"
        f"test: images/test\n\n"
        f"names:\n{names_lines}\n",
        encoding="utf-8",
    )

    return {
        "seed": seed,
        "yaml_path": str(yaml_path.resolve()),
        "train_manifest_entries": len(balanced_train),
        "train_pothole_images": len(pothole_imgs),
        "train_pothole_closeup_crops": len(zoom_crops),
        "train_waste_images_unique": len(waste_imgs),
        "train_waste_oversample": waste_oversample,
        "train_crack_only_sampled": len(sampled_cracks),
        "val_manifest_entries": len(balanced_val),
        "val_pothole_images": len(val_pothole),
        "val_waste_images": len(val_waste),
        "val_crack_only_sampled": min(crack_only_val_cap, len(val_crack_only)),
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--processed-dir", type=Path, default=AI_ROOT / "datasets" / "processed")
    parser.add_argument("--crack-cap", type=int, default=1800)
    parser.add_argument("--val-crack-cap", type=int, default=500)
    parser.add_argument("--waste-oversample", type=int, default=1)
    parser.add_argument("--pothole-zoom-crops", type=int, default=1200)
    parser.add_argument("--seed", type=int, default=42)
    args = parser.parse_args()
    res = build_manifests(
        processed_dir=args.processed_dir,
        crack_only_train_cap=args.crack_cap,
        crack_only_val_cap=args.val_crack_cap,
        waste_oversample=args.waste_oversample,
        pothole_zoom_crops=args.pothole_zoom_crops,
        seed=args.seed,
    )
    print(json.dumps(res, indent=2))
