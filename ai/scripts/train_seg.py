"""Civiora YOLO26n-seg Training Pipeline (only runs when genuine segmentation annotations exist)."""

from __future__ import annotations

import argparse
import json
import shutil
import sys
import time
from pathlib import Path
from typing import Any, Dict

SCRIPT_DIR = Path(__file__).resolve().parent
AI_ROOT = SCRIPT_DIR.parent
REPO_ROOT = AI_ROOT.parent
sys.path.insert(0, str(SCRIPT_DIR))
from taxonomy import CivioraTaxonomy
from train_yolo import sha256_file, verify_training_environment


def prepare_segmentation_workspace(processed_dir: Path, seg_workspace: Path) -> Path:
    """Create a clean YOLO segmentation dataset directory using real polygon labels_seg."""
    seg_labels_root = processed_dir / "labels_seg"
    if not seg_labels_root.exists():
        raise RuntimeError("No segmentation labels found at ai/datasets/processed/labels_seg.")

    taxonomy = CivioraTaxonomy()
    seg_counts = {}
    for split in ("train", "val", "test"):
        src_lbl_dir = seg_labels_root / split
        src_img_dir = processed_dir / "images" / split
        dst_img_dir = seg_workspace / "images" / split
        dst_lbl_dir = seg_workspace / "labels" / split
        dst_img_dir.mkdir(parents=True, exist_ok=True)
        dst_lbl_dir.mkdir(parents=True, exist_ok=True)

        count = 0
        for lbl_file in sorted(src_lbl_dir.glob("*.txt")):
            if not lbl_file.read_text(encoding="utf-8").strip():
                continue
            matches = list(src_img_dir.glob(f"{lbl_file.stem}.*"))
            if not matches:
                continue
            shutil.copy2(matches[0], dst_img_dir / matches[0].name)
            shutil.copy2(lbl_file, dst_lbl_dir / lbl_file.name)
            count += 1
        seg_counts[split] = count

    if seg_counts.get("train", 0) == 0 or seg_counts.get("val", 0) == 0:
        raise RuntimeError(f"Insufficient segmentation polygon annotations: {seg_counts}")

    names_lines = "\n".join([f"  {c['id']}: {c['name']}" for c in taxonomy.classes])
    yaml_path = seg_workspace / "civiora_seg.yaml"
    yaml_path.write_text(
        f"path: {seg_workspace.resolve().as_posix()}\n"
        f"train: images/train\nval: images/val\ntest: images/test\n\nnames:\n{names_lines}\n",
        encoding="utf-8",
    )
    return yaml_path


def train_segmentation(
    processed_dir: Path = AI_ROOT / "datasets" / "processed",
    model_weights: str = "yolo26n-seg.pt",
    epochs: int = 80,
    imgsz: int = 640,
    batch: int = 4,
    workers: int = 2,
    device: str = "0",
    patience: int = 20,
    seed: int = 42,
) -> Dict[str, Any]:
    seg_workspace = AI_ROOT / "datasets" / "processed_seg"
    data_yaml = prepare_segmentation_workspace(processed_dir, seg_workspace)
    env_info = verify_training_environment(model_weights, device)
    from ultralytics import YOLO  # type: ignore

    model = YOLO(env_info["selected_model"])
    start = time.time()
    results = model.train(
        data=str(data_yaml.resolve()),
        epochs=epochs,
        imgsz=imgsz,
        batch=batch,
        device=env_info["resolved_device"],
        patience=patience,
        workers=workers,
        amp=env_info["amp_enabled"],
        seed=seed,
        cos_lr=True,
        project=str((AI_ROOT / "runs" / "civiora").resolve()),
        name="civic_segmentation",
        exist_ok=True,
        plots=True,
    )
    elapsed = round(time.time() - start, 2)
    save_dir = Path(results.save_dir)
    best_pt = save_dir / "weights" / "best.pt"
    if not best_pt.exists():
        raise RuntimeError("Segmentation training did not produce best.pt")

    dest_dir = REPO_ROOT / "apps" / "ai-service" / "models"
    dest_dir.mkdir(parents=True, exist_ok=True)
    shutil.copy2(best_pt, dest_dir / "best-seg.pt")

    return {
        "trained": True,
        "model_version": f"civiora-{Path(env_info['selected_model']).stem}-v1",
        "training_duration_seconds": elapsed,
        "best_checkpoint": str(best_pt.resolve()),
        "promoted_serving_checkpoint": str((dest_dir / "best-seg.pt").resolve()),
        "checkpoint_sha256": sha256_file(best_pt),
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="Train Civiora YOLO26n-seg segmentation model")
    parser.add_argument("--processed-dir", type=Path, default=AI_ROOT / "datasets" / "processed")
    parser.add_argument("--model", default="yolo26n-seg.pt")
    parser.add_argument("--epochs", type=int, default=80)
    parser.add_argument("--imgsz", type=int, default=640)
    parser.add_argument("--batch", type=int, default=4)
    parser.add_argument("--workers", type=int, default=2)
    parser.add_argument("--patience", type=int, default=20)
    parser.add_argument("--device", default="0")
    args = parser.parse_args()

    res = train_segmentation(
        processed_dir=args.processed_dir,
        model_weights=args.model,
        epochs=args.epochs,
        imgsz=args.imgsz,
        batch=args.batch,
        workers=args.workers,
        patience=args.patience,
        device=args.device,
    )
    print(json.dumps(res, indent=2))


if __name__ == "__main__":
    main()
