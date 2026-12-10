"""Civiora YOLO26n (and baseline YOLO11n) Training Pipeline.

Trains an object detector on ai/datasets/processed/civiora.yaml.
Never fabricates weights or metrics; aborts cleanly if PyTorch/Ultralytics or dataset is unavailable.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import shutil
import sys
import time
from pathlib import Path
from typing import Any, Dict, Optional

SCRIPT_DIR = Path(__file__).resolve().parent
AI_ROOT = SCRIPT_DIR.parent
REPO_ROOT = AI_ROOT.parent
DEFAULT_DATA_YAML = AI_ROOT / "datasets" / "processed" / "civiora.yaml"
DEFAULT_RUNS_DIR = AI_ROOT / "runs" / "civiora"
AI_SERVICE_MODELS_DIR = REPO_ROOT / "apps" / "ai-service" / "models"


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        while chunk := f.read(1024 * 1024):
            h.update(chunk)
    return h.hexdigest()


def build_albumentations_transforms() -> Optional[list]:
    """Build lightweight civic-camera Albumentations transforms for CPU/GPU efficiency."""
    try:
        import albumentations as A  # type: ignore

        return [
            A.RandomBrightnessContrast(brightness_limit=0.18, contrast_limit=0.18, p=0.35),
            A.MotionBlur(blur_limit=3, p=0.10),
            A.CLAHE(clip_limit=2.0, p=0.10),
        ]
    except Exception:
        return None


def verify_training_environment(requested_model: str, requested_device: str) -> Dict[str, Any]:
    """Verify PyTorch, CUDA/CPU fallback, and Ultralytics model architecture support."""
    try:
        import torch  # type: ignore
    except Exception as exc:
        raise RuntimeError(
            f"PyTorch runtime cannot be loaded in this environment: {type(exc).__name__}: {exc}"
        ) from exc

    try:
        import ultralytics  # type: ignore
        from ultralytics import YOLO  # type: ignore
    except Exception as exc:
        raise RuntimeError(
            f"Ultralytics cannot be loaded in this environment: {type(exc).__name__}: {exc}"
        ) from exc

    cuda_ok = torch.cuda.is_available()
    resolved_device = requested_device
    if requested_device != "cpu" and not cuda_ok:
        print("[WARN] CUDA GPU unavailable in PyTorch; falling back to CPU training.")
        resolved_device = "cpu"

    use_amp = bool(cuda_ok and resolved_device != "cpu")

    # Verify whether requested model (e.g., yolo26n.pt) is supported by installed Ultralytics
    selected_model = requested_model
    cached_weight = AI_ROOT / "weights" / Path(requested_model).name
    if not Path(selected_model).exists() and cached_weight.exists():
        selected_model = str(cached_weight.resolve())

    fallback_reason = None
    try:
        _ = YOLO(selected_model)
    except Exception as exc:
        if "yolo26" in requested_model.lower():
            fallback_reason = f"{requested_model} unavailable in ultralytics {ultralytics.__version__}: {exc}"
            print(f"[WARN] {fallback_reason}. Falling back to yolo11n.pt")
            selected_model = "yolo11n.pt"
            _ = YOLO(selected_model)
        else:
            raise

    return {
        "torch_version": torch.__version__,
        "ultralytics_version": ultralytics.__version__,
        "cuda_available": cuda_ok,
        "device_name": torch.cuda.get_device_name(0) if cuda_ok else "cpu",
        "resolved_device": resolved_device,
        "amp_enabled": use_amp,
        "selected_model": selected_model,
        "fallback_reason": fallback_reason,
    }


def train_detector(
    data_yaml: Path = DEFAULT_DATA_YAML,
    model_weights: str = "yolo26n.pt",
    epochs: int = 100,
    imgsz: int = 640,
    batch: int = 4,
    device: str = "0",
    patience: int = 20,
    workers: int = 2,
    seed: int = 42,
    project: Path = DEFAULT_RUNS_DIR,
    name: str = "civic_detection",
    promote_checkpoint: bool = True,
    resume: bool = False,
) -> Dict[str, Any]:
    if not data_yaml.exists():
        raise FileNotFoundError(
            f"Processed dataset YAML not found at {data_yaml}. Run dataset preparation scripts first."
        )

    env_info = verify_training_environment(model_weights, device)
    from ultralytics import YOLO  # type: ignore

    augmentations = build_albumentations_transforms()
    model = YOLO(env_info["selected_model"])

    train_kwargs: Dict[str, Any] = {
        "data": str(data_yaml.resolve()),
        "epochs": epochs,
        "imgsz": imgsz,
        "batch": batch,
        "device": env_info["resolved_device"],
        "patience": patience,
        "workers": workers,
        "amp": env_info["amp_enabled"],
        "seed": seed,
        "project": str(project.resolve()),
        "name": name,
        "exist_ok": True,
        "save": True,
        "save_period": 1,
        "val": True,
        "plots": True,
        "cos_lr": True,
        "close_mosaic": 6,
        "scale": 0.75,
        "mixup": 0.05,
        "copy_paste": 0.1,
    }
    if resume:
        train_kwargs["resume"] = True
    if augmentations is not None:
        train_kwargs["augmentations"] = augmentations

    start = time.time()
    results = model.train(**train_kwargs)
    elapsed_sec = round(time.time() - start, 2)

    save_dir = Path(results.save_dir) if hasattr(results, "save_dir") else (project / name)
    best_pt = save_dir / "weights" / "best.pt"
    last_pt = save_dir / "weights" / "last.pt"

    if not best_pt.exists():
        raise RuntimeError(f"Training completed without producing best.pt at {best_pt}")

    checkpoint_sha = sha256_file(best_pt)
    
    checkpoint_mb = round(best_pt.stat().st_size / (1024 * 1024), 3)

    promoted_path = None
    if promote_checkpoint:
        AI_SERVICE_MODELS_DIR.mkdir(parents=True, exist_ok=True)
        dest = AI_SERVICE_MODELS_DIR / "best.pt"
        shutil.copy2(best_pt, dest)
        promoted_path = str(dest.resolve())

    manifest = {
        "trained": True,
        "timestamp_utc": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "model_version": f"civiora-{Path(env_info['selected_model']).stem}-v1",
        "base_weights": env_info["selected_model"],
        "fallback_reason": env_info["fallback_reason"],
        "environment": env_info,
        "hyperparameters": {
            "data_yaml": str(data_yaml.resolve()),
            "epochs": epochs,
            "imgsz": imgsz,
            "batch": batch,
            "patience": patience,
            "seed": seed,
            "amp": env_info["amp_enabled"],
            "albumentations_active": augmentations is not None,
        },
        "training_duration_seconds": elapsed_sec,
        "best_checkpoint": str(best_pt.resolve()),
        "last_checkpoint": str(last_pt.resolve()) if last_pt.exists() else None,
        "promoted_serving_checkpoint": promoted_path,
        "checkpoint_size_mb": checkpoint_mb,
        "checkpoint_sha256": checkpoint_sha,
    }

    manifest_path = save_dir / "training_manifest.json"
    manifest_path.write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    if promote_checkpoint:
        (AI_SERVICE_MODELS_DIR / "model_manifest.json").write_text(json.dumps(manifest, indent=2), encoding="utf-8")

    return manifest


def main() -> None:
    parser = argparse.ArgumentParser(description="Train Civiora YOLO26n civic issue detector")
    parser.add_argument("--data", type=Path, default=DEFAULT_DATA_YAML)
    parser.add_argument("--model", default="yolo26n.pt", help="yolo26n.pt or baseline yolo11n.pt")
    parser.add_argument("--epochs", type=int, default=100)
    parser.add_argument("--imgsz", type=int, default=640)
    parser.add_argument("--batch", type=int, default=4)
    parser.add_argument("--device", default="0")
    parser.add_argument("--patience", type=int, default=20)
    parser.add_argument("--workers", type=int, default=2)
    parser.add_argument("--seed", type=int, default=42)
    parser.add_argument("--project", type=Path, default=DEFAULT_RUNS_DIR)
    parser.add_argument("--name", default="civic_detection")
    parser.add_argument("--no-promote", action="store_true")
    parser.add_argument("--resume", action="store_true", help="Resume an interrupted training run from last.pt")
    parser.add_argument("--preflight-only", action="store_true", help="Check PyTorch/Ultralytics compatibility and exit")
    args = parser.parse_args()

    if args.preflight_only:
        info = verify_training_environment(args.model, args.device)
        print(json.dumps(info, indent=2))
        return

    res = train_detector(
        data_yaml=args.data,
        model_weights=args.model,
        epochs=args.epochs,
        imgsz=args.imgsz,
        batch=args.batch,
        device=args.device,
        patience=args.patience,
        workers=args.workers,
        seed=args.seed,
        project=args.project,
        name=args.name,
        promote_checkpoint=not args.no_promote,
        resume=args.resume,
    )
    print(json.dumps(res, indent=2))


if __name__ == "__main__":
    main()
