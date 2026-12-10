"""Inspect processed YOLO dataset via visual bounding-box renders and optional FiftyOne."""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path
from typing import List
import cv2

SCRIPT_DIR = Path(__file__).resolve().parent
AI_ROOT = SCRIPT_DIR.parent
sys.path.insert(0, str(SCRIPT_DIR))
from taxonomy import CivioraTaxonomy


def render_inspection_samples(
    processed_dir: Path,
    split: str = "val",
    limit: int = 12,
    out_dir: Path | None = None,
) -> List[str]:
    taxonomy = CivioraTaxonomy()
    img_dir = processed_dir / "images" / split
    lbl_dir = processed_dir / "labels" / split
    target_dir = out_dir or (processed_dir / "inspection" / split)
    target_dir.mkdir(parents=True, exist_ok=True)

    images = sorted([p for p in img_dir.glob("*") if p.suffix.lower() in {".jpg", ".jpeg", ".png", ".webp"}])[:limit]
    saved: List[str] = []

    for img_path in images:
        im = cv2.imread(str(img_path))
        if im is None:
            continue
        h, w = im.shape[:2]
        lbl_path = lbl_dir / f"{img_path.stem}.txt"
        if lbl_path.exists():
            for line in lbl_path.read_text(encoding="utf-8").splitlines():
                parts = line.strip().split()
                if len(parts) < 5:
                    continue
                cid = int(parts[0])
                cx, cy, bw, bh = [float(x) for x in parts[1:5]]
                x1 = max(0, int((cx - bw / 2) * w))
                y1 = max(0, int((cy - bh / 2) * h))
                x2 = min(w - 1, int((cx + bw / 2) * w))
                y2 = min(h - 1, int((cy + bh / 2) * h))
                cname = taxonomy.id_to_name.get(cid, str(cid))
                cv2.rectangle(im, (x1, y1), (x2, y2), (56, 209, 48), 2)
                cv2.putText(im, cname, (x1, max(18, y1 - 6)), cv2.FONT_HERSHEY_SIMPLEX, 0.55, (56, 209, 48), 2)

        out_file = target_dir / f"inspect_{img_path.name}"
        cv2.imwrite(str(out_file), im)
        saved.append(str(out_file))

    return saved


def launch_fiftyone(processed_dir: Path, split: str = "val", dataset_name: str = "civiora-inspect") -> None:
    try:
        import fiftyone as fo  # type: ignore
    except ImportError as exc:
        raise RuntimeError(
            "FiftyOne is not installed in this environment. Install `fiftyone` in a Linux/Docker/compatible Python environment to launch interactive error analysis."
        ) from exc

    dataset = fo.Dataset.from_dir(
        dataset_type=fo.types.YOLOv5Dataset,
        yaml_path=str(processed_dir / "civiora.yaml"),
        split=split,
        name=dataset_name,
        overwrite=True,
    )
    print(f"Loaded FiftyOne dataset '{dataset_name}' ({len(dataset)} samples)")
    session = fo.launch_app(dataset)
    session.wait()


def main() -> None:
    parser = argparse.ArgumentParser(description="Inspect Civiora processed dataset")
    parser.add_argument("--processed-dir", type=Path, default=AI_ROOT / "datasets" / "processed")
    parser.add_argument("--split", default="val", choices=["train", "val", "test"])
    parser.add_argument("--limit", type=int, default=12)
    parser.add_argument("--fiftyone", action="store_true")
    args = parser.parse_args()

    if args.fiftyone:
        launch_fiftyone(args.processed_dir, split=args.split)
    else:
        files = render_inspection_samples(args.processed_dir, split=args.split, limit=args.limit)
        print(json.dumps({"rendered_count": len(files), "files": files}, indent=2))


if __name__ == "__main__":
    main()
