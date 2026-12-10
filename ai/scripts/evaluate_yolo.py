"""Held-out test evaluation, threshold calibration, and JSON/HTML reporting for Civiora YOLO."""

from __future__ import annotations

import argparse
import csv
import html
import json
import statistics
import sys
import time
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple
import cv2
import numpy as np

SCRIPT_DIR = Path(__file__).resolve().parent
AI_ROOT = SCRIPT_DIR.parent
sys.path.insert(0, str(SCRIPT_DIR))
from taxonomy import CivioraTaxonomy


def compute_iou(box_a: List[float], box_b: List[float]) -> float:
    ax1, ay1, ax2, ay2 = box_a
    bx1, by1, bx2, by2 = box_b
    ix1 = max(ax1, bx1)
    iy1 = max(ay1, by1)
    ix2 = min(ax2, bx2)
    iy2 = min(ay2, by2)
    iw = max(0.0, ix2 - ix1)
    ih = max(0.0, iy2 - iy1)
    inter = iw * ih
    area_a = max(0.0, ax2 - ax1) * max(0.0, ay2 - ay1)
    area_b = max(0.0, bx2 - bx1) * max(0.0, by2 - by1)
    union = area_a + area_b - inter
    return inter / union if union > 0 else 0.0


def load_gt_boxes(label_file: Path, img_w: int, img_h: int) -> List[Tuple[int, List[float]]]:
    boxes: List[Tuple[int, List[float]]] = []
    if not label_file.exists():
        return boxes
    for line in label_file.read_text(encoding="utf-8").splitlines():
        parts = line.strip().split()
        if len(parts) < 5:
            continue
        cid = int(parts[0])
        cx, cy, w, h = [float(x) for x in parts[1:5]]
        x1 = (cx - w / 2) * img_w
        y1 = (cy - h / 2) * img_h
        x2 = (cx + w / 2) * img_w
        y2 = (cy + h / 2) * img_h
        boxes.append((cid, [x1, y1, x2, y2]))
    return boxes


def generate_loss_svg(results_csv: Path, out_svg: Path) -> Optional[str]:
    if not results_csv.exists():
        return None
    rows = []
    with open(results_csv, "r", encoding="utf-8") as f:
        reader = csv.DictReader(f)
        for r in reader:
            rows.append({k.strip(): v.strip() for k, v in r.items()})
    if not rows:
        return None

    epochs = list(range(1, len(rows) + 1))
    train_loss = [float(r.get("train/box_loss", 0)) + float(r.get("train/cls_loss", 0)) for r in rows]
    val_loss = [float(r.get("val/box_loss", 0)) + float(r.get("val/cls_loss", 0)) for r in rows]

    w, h, pad = 640, 260, 40
    max_y = max(max(train_loss, default=1.0), max(val_loss, default=1.0), 0.1)

    def polyline(vals: List[float], color: str) -> str:
        pts = []
        n = max(1, len(vals) - 1)
        for i, v in enumerate(vals):
            x = pad + (i / n) * (w - 2 * pad)
            y = h - pad - (v / max_y) * (h - 2 * pad)
            pts.append(f"{x:.1f},{y:.1f}")
        return f'<polyline fill="none" stroke="{color}" stroke-width="2.5" points="{" ".join(pts)}" />'

    svg = (
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{w}" height="{h}" style="background:#0b1324;border-radius:10px">'
        f'<text x="20" y="22" fill="#e2e8f0" font-size="13" font-family="sans-serif">Training vs Validation Loss ({len(epochs)} epochs)</text>'
        f'{polyline(train_loss, "#38bdf8")}{polyline(val_loss, "#f59e0b")}'
        f'<text x="{w-170}" y="22" fill="#38bdf8" font-size="11" font-family="sans-serif">Train</text>'
        f'<text x="{w-110}" y="22" fill="#f59e0b" font-size="11" font-family="sans-serif">Val</text>'
        f"</svg>"
    )
    out_svg.write_text(svg, encoding="utf-8")
    return str(out_svg)


def evaluate_model(
    weights_path: Path,
    data_yaml: Path,
    processed_dir: Path,
    out_dir: Path,
    imgsz: int = 640,
    device: str = "0",
    conf: float = 0.25,
    iou: float = 0.50,
    max_examples: int = 6,
    results_csv: Optional[Path] = None,
) -> Dict[str, Any]:
    if not weights_path.exists():
        raise FileNotFoundError(f"Model checkpoint not found at {weights_path}")
    if not data_yaml.exists():
        raise FileNotFoundError(f"Dataset YAML not found at {data_yaml}")

    try:
        import torch  # type: ignore
        from ultralytics import YOLO  # type: ignore
    except Exception as exc:
        raise RuntimeError(f"PyTorch/Ultralytics runtime unavailable: {exc}") from exc

    taxonomy = CivioraTaxonomy()
    out_dir.mkdir(parents=True, exist_ok=True)
    examples_dir = out_dir / "examples"
    examples_dir.mkdir(parents=True, exist_ok=True)

    resolved_device = "cpu" if (device != "cpu" and not torch.cuda.is_available()) else device
    model = YOLO(str(weights_path))

    # 1. Official Ultralytics held-out test metrics
    val_metrics = model.val(
        data=str(data_yaml.resolve()),
        split="test",
        imgsz=imgsz,
        device=resolved_device,
        conf=0.001,
        iou=0.60,
        project=str(out_dir.resolve()),
        name="ultralytics_test_eval",
        exist_ok=True,
        plots=True,
        workers=0 if sys.platform == "win32" else 2,
    )

    mp = float(getattr(val_metrics.box, "mp", 0.0))
    mr = float(getattr(val_metrics.box, "mr", 0.0))
    f1_overall = (2 * mp * mr / (mp + mr)) if (mp + mr) > 0 else 0.0
    map50 = float(getattr(val_metrics.box, "map50", 0.0))
    map50_95 = float(getattr(val_metrics.box, "map", 0.0))

    per_class = []
    class_names = getattr(val_metrics, "names", taxonomy.id_to_name)
    ap_class_idx = list(getattr(val_metrics.box, "ap_class_index", []))
    p_arr = list(getattr(val_metrics.box, "p", []))
    r_arr = list(getattr(val_metrics.box, "r", []))
    ap50_arr = list(getattr(val_metrics.box, "ap50", []))
    ap_arr = list(getattr(val_metrics.box, "ap", []))

    for i, cls_idx in enumerate(ap_class_idx):
        p_val = float(p_arr[i]) if i < len(p_arr) else 0.0
        r_val = float(r_arr[i]) if i < len(r_arr) else 0.0
        f1_val = (2 * p_val * r_val / (p_val + r_val)) if (p_val + r_val) > 0 else 0.0
        per_class.append({
            "class_id": int(cls_idx),
            "class_name": class_names.get(int(cls_idx), str(cls_idx)),
            "precision": round(p_val, 4),
            "recall": round(r_val, 4),
            "f1": round(f1_val, 4),
            "ap50": round(float(ap50_arr[i]) if i < len(ap50_arr) else 0.0, 4),
            "ap50_95": round(float(ap_arr[i]) if i < len(ap_arr) else 0.0, 4),
        })

    cm_matrix = []
    if hasattr(val_metrics, "confusion_matrix") and getattr(val_metrics.confusion_matrix, "matrix", None) is not None:
        cm_matrix = val_metrics.confusion_matrix.matrix.tolist()

    # 2. Inference speed + TP / FP / FN example diagnostics + threshold calibration
    test_img_dir = processed_dir / "images" / "test"
    test_lbl_dir = processed_dir / "labels" / "test"
    test_images = sorted([p for p in test_img_dir.glob("*") if p.suffix.lower() in {".jpg", ".jpeg", ".png", ".webp"}])

    latencies_ms: List[float] = []
    tp_examples: List[str] = []
    fp_examples: List[str] = []
    fn_examples: List[str] = []
    all_eval_dets: List[Tuple[float, bool]] = []
    total_gt_boxes = 0

    for img_path in test_images:
        im = cv2.imread(str(img_path))
        if im is None:
            continue
        h, w = im.shape[:2]
        gt = load_gt_boxes(test_lbl_dir / f"{img_path.stem}.txt", w, h)
        total_gt_boxes += len(gt)

        t0 = time.perf_counter()
        preds = model.predict(im, imgsz=imgsz, conf=0.15, iou=iou, device=resolved_device, verbose=False)
        lat_ms = (time.perf_counter() - t0) * 1000.0
        latencies_ms.append(lat_ms)

        pred_boxes = []
        if preds and len(preds[0].boxes) > 0:
            for b in preds[0].boxes:
                pred_boxes.append((int(b.cls[0].item()), float(b.conf[0].item()), b.xyxy[0].tolist()))

        matched_gt = set()
        img_has_tp = False
        img_has_fp = False

        for p_cls, p_conf, p_xyxy in sorted(pred_boxes, key=lambda x: x[1], reverse=True):
            best_iou, best_idx = 0.0, -1
            for gi, (g_cls, g_xyxy) in enumerate(gt):
                if gi in matched_gt or g_cls != p_cls:
                    continue
                ov = compute_iou(p_xyxy, g_xyxy)
                if ov > best_iou:
                    best_iou, best_idx = ov, gi
            is_tp = best_iou >= 0.50 and best_idx >= 0
            if is_tp:
                matched_gt.add(best_idx)
            all_eval_dets.append((p_conf, is_tp))
            if p_conf >= conf:
                if is_tp:
                    img_has_tp = True
                else:
                    img_has_fp = True

        img_has_fn = len(matched_gt) < len(gt)

        def save_vis(tag: str, dest_list: List[str]) -> None:
            if len(dest_list) >= max_examples:
                return
            vis = im.copy()
            for g_cls, gx in gt:
                cv2.rectangle(vis, (int(gx[0]), int(gx[1])), (int(gx[2]), int(gx[3])), (255, 200, 0), 2)
            for p_cls, p_conf, px in pred_boxes:
                if p_conf >= conf:
                    cv2.rectangle(vis, (int(px[0]), int(px[1])), (int(px[2]), int(px[3])), (48, 209, 88), 2)
                    cv2.putText(vis, f"{taxonomy.id_to_name.get(p_cls, p_cls)} {p_conf:.2f}", (int(px[0]), max(18, int(px[1]) - 5)), cv2.FONT_HERSHEY_SIMPLEX, 0.5, (48, 209, 88), 2)
            out_file = examples_dir / f"{tag}_{img_path.name}"
            cv2.imwrite(str(out_file), vis)
            dest_list.append(out_file.name)

        if img_has_tp and not img_has_fp and not img_has_fn:
            save_vis("tp", tp_examples)
        if img_has_fp:
            save_vis("fp", fp_examples)
        if img_has_fn:
            save_vis("fn", fn_examples)

    # Calibration sweep across thresholds
    calibration_sweep = []
    for thr in [0.25, 0.40, 0.55, 0.75]:
        tp_t = sum(1 for c, ok in all_eval_dets if c >= thr and ok)
        fp_t = sum(1 for c, ok in all_eval_dets if c >= thr and not ok)
        fn_t = max(0, total_gt_boxes - tp_t)
        p_t = tp_t / (tp_t + fp_t) if (tp_t + fp_t) > 0 else 0.0
        r_t = tp_t / (tp_t + fn_t) if (tp_t + fn_t) > 0 else 0.0
        f1_t = (2 * p_t * r_t / (p_t + r_t)) if (p_t + r_t) > 0 else 0.0
        calibration_sweep.append({
            "threshold": thr,
            "precision": round(p_t, 4),
            "recall": round(r_t, 4),
            "f1": round(f1_t, 4),
            "tp": tp_t,
            "fp": fp_t,
            "fn": fn_t,
        })

    # Optional training loss graph from run directory or explicit --results-csv
    run_csv = results_csv if results_csv is not None else weights_path.parent.parent / "results.csv"
    if not run_csv.exists():
        default_csv = AI_ROOT / "runs" / "civiora" / "civic_detection" / "results.csv"
        if default_csv.exists():
            run_csv = default_csv
    loss_svg = generate_loss_svg(run_csv, out_dir / "loss_curve.svg")

    model_size_mb = round(weights_path.stat().st_size / (1024 * 1024), 3)
    report = {
        "evaluated_at_utc": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "weights_path": str(weights_path.resolve()),
        "model_size_mb": model_size_mb,
        "device": resolved_device,
        "test_images_count": len(test_images),
        "metrics": {
            "precision": round(mp, 4),
            "recall": round(mr, 4),
            "f1_score": round(f1_overall, 4),
            "mAP50": round(map50, 4),
            "mAP50_95": round(map50_95, 4),
        },
        "per_class_metrics": per_class,
        "confusion_matrix": cm_matrix,
        "inference_latency_ms": {
            "mean": round(statistics.mean(latencies_ms), 2) if latencies_ms else None,
            "median": round(statistics.median(latencies_ms), 2) if latencies_ms else None,
            "p95": round(float(np.percentile(latencies_ms, 95)), 2) if latencies_ms else None,
        },
        "confidence_calibration": calibration_sweep,
        "artifacts": {
            "loss_curve_svg": loss_svg,
            "ultralytics_eval_dir": str((out_dir / "ultralytics_test_eval").resolve()),
            "example_tp": tp_examples,
            "example_fp": fp_examples,
            "example_fn": fn_examples,
        },
    }

    json_path = out_dir / "evaluation_report.json"
    json_path.write_text(json.dumps(report, indent=2), encoding="utf-8")

    # Build human-readable HTML report
    rows_html = "".join(
        f"<tr><td>{c['class_id']}</td><td>{html.escape(c['class_name'])}</td>"
        f"<td>{c['precision']:.3f}</td><td>{c['recall']:.3f}</td><td>{c['f1']:.3f}</td>"
        f"<td>{c['ap50']:.3f}</td><td>{c['ap50_95']:.3f}</td></tr>"
        for c in per_class
    )
    cal_html = "".join(
        f"<tr><td>{c['threshold']:.2f}</td><td>{c['precision']:.3f}</td><td>{c['recall']:.3f}</td>"
        f"<td>{c['f1']:.3f}</td><td>{c['tp']}</td><td>{c['fp']}</td><td>{c['fn']}</td></tr>"
        for c in calibration_sweep
    )
    svg_embed = Path(loss_svg).read_text(encoding="utf-8") if loss_svg and Path(loss_svg).exists() else "<p>No training results.csv available.</p>"
    html_report = f"""<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Civiora AI Evaluation Report</title>
<style>
body{{font-family:system-ui,sans-serif;background:#070d1a;color:#e2e8f0;margin:2rem;line-height:1.5}}
table{{border-collapse:collapse;width:100%;margin:1rem 0;background:#0f172a}}
th,td{{border:1px solid #1e293b;padding:.5rem .75rem;text-align:left}}
th{{background:#1e293b;color:#38bdf8}}
.kpi{{display:inline-block;padding:1rem 1.5rem;margin:.5rem .5rem 1rem 0;background:#0f172a;border:1px solid #334155;border-radius:10px}}
</style></head><body>
<h1>Civiora AI Model Evaluation Report</h1>
<p><strong>Weights:</strong> {html.escape(str(weights_path))} ({model_size_mb} MB) | <strong>Test Images:</strong> {len(test_images)}</p>
<div>
  <div class="kpi"><div>Precision</div><strong>{report['metrics']['precision']}</strong></div>
  <div class="kpi"><div>Recall</div><strong>{report['metrics']['recall']}</strong></div>
  <div class="kpi"><div>F1 Score</div><strong>{report['metrics']['f1_score']}</strong></div>
  <div class="kpi"><div>mAP@50</div><strong>{report['metrics']['mAP50']}</strong></div>
  <div class="kpi"><div>mAP@50-95</div><strong>{report['metrics']['mAP50_95']}</strong></div>
  <div class="kpi"><div>Mean Latency</div><strong>{report['inference_latency_ms']['mean']} ms</strong></div>
</div>
<h2>Training & Validation Loss</h2>{svg_embed}
<h2>Per-Class Test Metrics</h2>
<table><tr><th>ID</th><th>Class</th><th>Precision</th><th>Recall</th><th>F1</th><th>AP@50</th><th>AP@50-95</th></tr>{rows_html}</table>
<h2>Confidence Threshold Calibration</h2>
<table><tr><th>Threshold</th><th>Precision</th><th>Recall</th><th>F1</th><th>TP</th><th>FP</th><th>FN</th></tr>{cal_html}</table>
</body></html>"""
    (out_dir / "evaluation_report.html").write_text(html_report, encoding="utf-8")
    return report


def main() -> None:
    parser = argparse.ArgumentParser(description="Evaluate trained Civiora YOLO model on test split")
    parser.add_argument("--weights", type=Path, required=True)
    parser.add_argument("--data", type=Path, default=AI_ROOT / "datasets" / "processed" / "civiora.yaml")
    parser.add_argument("--processed-dir", type=Path, default=AI_ROOT / "datasets" / "processed")
    parser.add_argument("--out-dir", type=Path, default=AI_ROOT / "runs" / "civiora" / "evaluation")
    parser.add_argument("--imgsz", type=int, default=640)
    parser.add_argument("--device", default="0")
    parser.add_argument("--results-csv", type=Path, default=None)
    args = parser.parse_args()

    rep = evaluate_model(
        weights_path=args.weights,
        data_yaml=args.data,
        processed_dir=args.processed_dir,
        out_dir=args.out_dir,
        imgsz=args.imgsz,
        device=args.device,
        results_csv=args.results_csv,
    )
    print(json.dumps(rep, indent=2))


if __name__ == "__main__":
    main()
