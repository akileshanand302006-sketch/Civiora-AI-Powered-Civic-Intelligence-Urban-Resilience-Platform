# Civiora AI Pipeline & Training Workspace

This directory contains the reproducible dataset preparation, GPU training, held-out test evaluation, and feedback export pipeline for Civiora's FastAPI inference service (`../apps/ai-service`).

## Key Artifacts

- **Canonical Taxonomy**: `config/civiora_taxonomy.json` (`scripts/taxonomy.py`)
- **Dataset Splits & Manifests**: `datasets/processed/civiora.yaml` (full 70/20/10 zero-leakage split: `17,345` train / `4,956` val / `2,481` test) and `datasets/processed/civiora_balanced.yaml` (`6,466` balanced train / `1,432` val)
- **Production Weights** (promoted from GPU runs):
  - Detector (`YOLO26n`): `../apps/ai-service/models/best.pt`
  - Segmentation (`YOLO26n-seg`): `../apps/ai-service/models/best-seg.pt`
  - Manifest & Training Metadata: `../apps/ai-service/models/model_manifest.json`
- **Held-Out Evaluation Reports**:
  - Detection (`2,481` test images): `runs/civiora/evaluation/evaluation_report.json`, `runs/civiora/evaluation/evaluation_report.html`, `runs/civiora/evaluation/loss_curve.svg`
  - Segmentation (`147` TACO test images): `runs/civiora/civic_segmentation/test_evaluation.json`

## Trained vs. Unavailable Classes

- **Trained & Validated (6)**: `pothole`, `longitudinal_crack`, `transverse_crack`, `alligator_crack`, `garbage_pile`, `plastic_bottle`
- **Unavailable / Untrained (6 — 0 labeled examples)**: `overflowing_bin`, `exposed_electrical_wire`, `damaged_electrical_pole`, `damaged_transformer`, `waterlogging`, `drainage_damage`
  Use `scripts/collect_custom_dataset.py` to add genuine human-annotated images before enabling these classes.

## Quick Commands

Run commands from the repository root using the AI service virtual environment (`apps\ai-service\.venv\Scripts\python.exe`):

```powershell
# Preflight CUDA & weights check
apps\ai-service\.venv\Scripts\python.exe ai/scripts/train_yolo.py --preflight-only

# Evaluate detector on held-out test split (with training loss curve)
apps\ai-service\.venv\Scripts\python.exe ai/scripts/evaluate_yolo.py `
  --weights apps/ai-service/models/best.pt `
  --data ai/datasets/processed/civiora.yaml `
  --processed-dir ai/datasets/processed `
  --results-csv ai/runs/civiora/civic_detection/results.csv `
  --out-dir ai/runs/civiora/evaluation

# Export admin-approved feedback samples (blocks unapproved & eval-overlapping images)
apps\ai-service\.venv\Scripts\python.exe ai/scripts/export_approved_feedback.py --help

# Start FastAPI AI inference service
apps\ai-service\.venv\Scripts\uvicorn.exe app.main:app --app-dir apps/ai-service --host 0.0.0.0 --port 8000
```

See [AI_TRAINING_AND_DEPLOYMENT.md](../docs/AI_TRAINING_AND_DEPLOYMENT.md) for the full end-to-end dataset acquisition, training, calibration, and security runbook.
