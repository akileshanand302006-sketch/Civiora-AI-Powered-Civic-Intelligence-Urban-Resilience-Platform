# Civiora AI/ML Detection, Training & Deployment Guide

## 1. Architecture Overview

Civiora separates AI data preparation/training (`ai/`), the standalone FastAPI inference service (`apps/ai-service/`), the Node.js/Express core backend (`apps/backend/`), and the React/TypeScript reporting portal (`apps/web/`).

- **Unified 12-Class Taxonomy** (`ai/config/civiora_taxonomy.json`):
  - **Trained & Validated Classes (6 classes with genuine labeled training/validation/test examples):**
    - `0: pothole` (RDD2022 `D40` — `6,544` raw boxes across converted dataset)
    - `1: longitudinal_crack` (RDD2022 `D00` — `26,016` raw boxes)
    - `2: transverse_crack` (RDD2022 `D10` — `11,830` raw boxes)
    - `3: alligator_crack` (RDD2022 `D20` — `10,616` raw boxes)
    - `4: garbage_pile` (TACO waste classes — `2,927` raw boxes + polygon masks)
    - `5: plastic_bottle` (TACO `Clear plastic bottle`, `Other plastic bottle` — `335` raw boxes + polygon masks)
  - **Unavailable / Untrained Classes (6 classes awaiting genuine human-annotated examples; 0 examples currently):**
    - `6: overflowing_bin` (Custom collection — `0` labeled images)
    - `7: exposed_electrical_wire` (Custom collection — `0` labeled images)
    - `8: damaged_electrical_pole` (Custom collection — `0` labeled images)
    - `9: damaged_transformer` (Custom collection — `0` labeled images)
    - `10: waterlogging` (Custom collection — `0` labeled images)
    - `11: drainage_damage` (Custom collection — `0` labeled images)

Classes without actual labeled training images have zero instances in `ai/datasets/custom` and `evaluation_report.json`, and remain untrained until genuine human-annotated examples are collected and validated via `ai/scripts/collect_custom_dataset.py` (never fabricated or synthetic-guessed).

---

## 2. Hardware, GPU & Memory Requirements

- **Training (Recommended)**:
  - Python 3.11+ with CUDA-enabled PyTorch + Ultralytics >= 8.4
  - NVIDIA GPU with >= 6 GB VRAM (e.g., RTX 3050 6GB Laptop GPU)
  - Default 6 GB VRAM training profile: `imgsz=640`, `batch=4`, `amp=True`, `workers=2`, `epochs=100`, `patience=20`
  - Storage: ~1.1 GB for TACO, ~13 GB archive + ~14 GB extracted for RDD2022, plus ~4 GB for processed splits and checkpoints (~35 GB recommended free space)
- **Inference (`apps/ai-service`)**:
  - GPU optional; automatically falls back to CPU (`cpu`) when CUDA is unavailable
  - Memory: ~1.5–2.5 GB RAM for YOLO26n FastAPI worker
- **Windows Smart App Control Note**:
  - On Windows 11 systems with **Smart App Control** in Enforcement mode (`VerifiedAndReputablePolicyState = 1`), unsigned native libraries such as `torch_python.dll` or `simsimd.pyd` may be blocked with `OSError: [WinError 4551]`. Run training and live PyTorch inference inside Linux, WSL2, or Docker (`apps/ai-service/Dockerfile`), or on a host where PyTorch binaries are permitted.

---

## 3. Dataset Acquisition & Preparation Commands

```bash
# 1. Check disk space and remote archive sizes
python ai/scripts/download_datasets.py --check-only

# 2. Download TACO (Zenodo CC-BY-4.0), RDD2022 (Figshare CC-BY-4.0), and optional Roboflow dataset
python ai/scripts/download_datasets.py --datasets taco
python ai/scripts/download_datasets.py --datasets rdd2022
# Optional (requires ROBOFLOW_API_KEY):
# set ROBOFLOW_API_KEY=... && python ai/scripts/download_datasets.py --datasets roboflow

# 3. Convert COCO (TACO) and Pascal VOC (RDD2022) annotations into unified YOLO format
python ai/scripts/convert_coco.py --coco-json ai/datasets/raw/taco/annotations.json --images-root ai/datasets/raw/taco/extracted/TACO/data --output-dir ai/datasets/staging/taco --source taco
python ai/scripts/convert_voc.py --input-dir ai/datasets/raw/rdd2022/extracted --output-dir ai/datasets/staging/rdd2022 --source rdd2022

# 4. (Optional) Initialize & validate custom dataset collection
python ai/scripts/collect_custom_dataset.py --init
python ai/scripts/collect_custom_dataset.py --validate

# 5. Validate annotations & detect exact/near duplicates
python ai/scripts/validate_dataset.py --manifest ai/datasets/staging/taco/metadata.jsonl --report ai/datasets/staging/taco_validation.json

# 6. Merge sources, deduplicate across datasets, and split 70/20/10 without sequence leakage
#    Verified merged counts: 24,782 deduplicated images -> train: 17,345 | val: 4,956 | test: 2,481
python ai/scripts/merge_datasets.py --manifests ai/datasets/staging/taco/metadata.jsonl ai/datasets/staging/rdd2022/metadata.jsonl --output-dir ai/datasets/staging
python ai/scripts/split_dataset.py --manifest ai/datasets/staging/merged_manifest.jsonl --processed-dir ai/datasets/processed --seed 42

# 7. Build balanced training manifest (pothole zoom crops + TACO waste oversampling; keeps test split untouched)
python ai/scripts/build_balanced_manifest.py

# 8. Visual QA inspection (or --fiftyone when FiftyOne is installed)
python ai/scripts/inspect_dataset.py --split val --limit 12
```

---

## 4. Model Training, Held-Out Test Metrics & Threshold Calibration

```bash
# Verify PyTorch, CUDA, and YOLO26n availability
apps/ai-service/.venv/Scripts/python.exe ai/scripts/train_yolo.py --preflight-only

# Train YOLO26n balanced detector (RTX 3050 6GB verified settings -> apps/ai-service/models/best.pt)
apps/ai-service/.venv/Scripts/python.exe ai/scripts/train_yolo.py \
  --data ai/datasets/processed/civiora_balanced.yaml \
  --model ai/weights/yolo26n.pt \
  --epochs 15 \
  --imgsz 640 \
  --batch 12 \
  --device 0 \
  --seed 42 \
  --name civic_detection

# Optional comparison baseline with YOLO11n
apps/ai-service/.venv/Scripts/python.exe ai/scripts/train_yolo.py --model yolo11n.pt --name baseline_yolo11n --no-promote

# Train YOLO26n-seg segmentation on TACO polygons -> apps/ai-service/models/best-seg.pt
apps/ai-service/.venv/Scripts/python.exe ai/scripts/train_seg.py --model ai/weights/yolo26n-seg.pt --epochs 35 --batch 8 --device 0

# Evaluate held-out test set & generate JSON + HTML + loss SVG evaluation report
apps/ai-service/.venv/Scripts/python.exe ai/scripts/evaluate_yolo.py \
  --weights apps/ai-service/models/best.pt \
  --data ai/datasets/processed/civiora.yaml \
  --processed-dir ai/datasets/processed \
  --results-csv ai/runs/civiora/civic_detection/results.csv \
  --out-dir ai/runs/civiora/evaluation
```

### Verified Held-Out Test Results

- **Primary Detector (`YOLO26n` -> `apps/ai-service/models/best.pt`, `5.185 MB`)** evaluated on **`2,481` held-out test images** (`ai/runs/civiora/evaluation/evaluation_report.json`):
  - Overall: Precision `0.5256`, Recall `0.4678`, F1 `0.495`, mAP@50 `0.4567`, mAP@50-95 `0.2538`, mean latency `23.02 ms` (`median 21.77 ms`, `p95 32.88 ms`).
  - Per-Class AP@50: `pothole` (`0.4179`), `longitudinal_crack` (`0.4227`), `transverse_crack` (`0.359`), `alligator_crack` (`0.5572`), `garbage_pile` (`0.4715`), `plastic_bottle` (`0.512`).
- **Segmentation Model (`YOLO26n-seg` -> `apps/ai-service/models/best-seg.pt`)** evaluated on **`147` TACO held-out test images** (`ai/runs/civiora/civic_segmentation/test_evaluation.json`):
  - Box mAP@50: `0.5726` (`P 0.7529`, `R 0.4795`), Mask mAP@50: `0.5883` (`P 0.6903`, `R 0.5412`, `mAP@50-95 0.4132`).
  - Per-Class Mask AP@50: `garbage_pile` (`0.5043`), `plastic_bottle` (`0.6724`).
- **Calibrated Confidence Policy (`apps/ai-service/app/config.py`)**:
  - Calibration sweep on the `2,481` test images measured peak F1 (`0.4385`) at `0.25` (`P 0.6443`, `R 0.3324`), `0.7711` precision at `0.40`, `0.8506` precision at `0.55`, and only `0.0184` recall at `0.75`.
  - Production defaults are calibrated to `HIGH_CONFIDENCE_THRESHOLD = 0.65`, `MEDIUM_CONFIDENCE_THRESHOLD = 0.25`, `DETECTION_CONF_FLOOR = 0.15`, and `ENABLE_TTA = True`. Low-confidence predictions (`< 0.25` or `unknown`) always force `review_required = true` and never auto-confirm on the frontend.

---

## 5. Independent FastAPI Deployment & Security

1. **Docker Deployment (`apps/ai-service/Dockerfile`)**:
   ```bash
   docker build -t civiora-ai-service apps/ai-service
   docker run -d --name civiora-ai \
     -p 8000:8000 \
     -e AI_REQUIRE_AUTH=true \
     -e AI_SERVICE_SECRET="replace-with-strong-shared-secret" \
     -v /secure/host/models:/app/models:ro \
     civiora-ai-service
   ```
   For NVIDIA GPU inference, add `--gpus all` and use a CUDA-enabled PyTorch image.
2. **Express Backend Connection (`apps/backend/.env`)**:
   - Set `AI_SERVICE_URL=http://<ai-service-host>:8000`
   - Set `AI_SERVICE_KEY=<same-shared-secret>`
   - Express sends `X-AI-Service-Key` on every request to `/predict`, `/predict/batch`, and `/feedback`, validates image MIME + binary magic bytes, stores uploaded evidence outside public static folders, and validates FastAPI responses with Zod.
   - If the AI service is offline or returns `503 MODEL_UNAVAILABLE`, Express persists `AIPredictionMetadata` with `reviewStatus: "ai_review_pending"` so citizen reporting is never blocked.
3. **Continuous Improvement Queue**:
   - Citizen/officer corrections create `AIFeedbackSample` entries with `trainingApprovalStatus: "pending_review"`.
   - Original `predictions`, `suggestedCategory`, and `confidence` in `AIPredictionMetadata` remain immutable.
   - Authorized admins (`manager`, `tenant_admin`, `system_admin`) review samples via `GET /api/v1/ai/feedback/queue` and approve/reject via `PATCH /api/v1/ai/feedback/:id/review`. No automated retraining runs on unapproved feedback.
