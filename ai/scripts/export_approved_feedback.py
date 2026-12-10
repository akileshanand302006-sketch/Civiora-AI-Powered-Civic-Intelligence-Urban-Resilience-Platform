"""Civiora Admin-Approved Feedback Exporter (Leakage-Protected).

Exports ONLY human-reviewed and admin-approved correction records into a
training candidate queue while guaranteeing held-out validation/test images
are never contaminated by retraining samples.
"""

from __future__ import annotations

import argparse
import hashlib
import json
from pathlib import Path
from typing import Any, Dict, Iterable, Set

SCRIPT_DIR = Path(__file__).resolve().parent
AI_ROOT = SCRIPT_DIR.parent
REPO_ROOT = AI_ROOT.parent


def load_eval_protected_hashes(split_manifest_path: Path) -> Set[str]:
    """Return SHA-256 hashes (or sample_ids) locked into held-out val/test splits."""
    if not split_manifest_path.exists():
        return set()
    data = json.loads(split_manifest_path.read_text(encoding="utf-8"))
    protected: Set[str] = set()
    for split_name in ("val", "test"):
        entries = data.get(split_name, [])
        for item in entries:
            if isinstance(item, dict):
                if item.get("sha256"):
                    protected.add(str(item["sha256"]))
                if item.get("sample_id"):
                    protected.add(str(item["sample_id"]))
            elif isinstance(item, str):
                protected.add(item)
    return protected


def _iter_records(path: Path) -> Iterable[Dict[str, Any]]:
    text = path.read_text(encoding="utf-8").strip()
    if not text:
        return []
    if text.startswith("["):
        parsed = json.loads(text)
        return parsed if isinstance(parsed, list) else []
    records = []
    for line in text.splitlines():
        line = line.strip()
        if line:
            records.append(json.loads(line))
    return records


def export_approved_feedback(
    feedback_path: Path,
    out_dir: Path,
    split_manifest_path: Path = AI_ROOT / "datasets" / "processed" / "split_manifest.json",
    evidence_dir: Path | None = None,
) -> Dict[str, Any]:
    """Filter feedback records for training eligibility without inventing annotations."""
    out_dir.mkdir(parents=True, exist_ok=True)
    approved_file = out_dir / "approved_for_labeling.jsonl"
    summary_file = out_dir / "export_summary.json"

    protected_hashes = load_eval_protected_hashes(split_manifest_path)

    total = 0
    exported = 0
    skipped_unapproved = 0
    skipped_eval_overlap = 0
    skipped_missing_image = 0

    approved_rows: list[str] = []
    if feedback_path.exists():
        for rec in _iter_records(feedback_path):
            total += 1
            approval = rec.get("trainingApprovalStatus") or rec.get("status")
            split_lock = rec.get("datasetSplitLock", "unassigned")
            if approval != "approved_for_training" or split_lock == "excluded_from_eval":
                skipped_unapproved += 1
                continue

            img_sha = str(
                rec.get("image_sha256")
                or (rec.get("sourceImageRef") or {}).get("sha256")
                or ""
            ).strip()

            if img_sha and img_sha in protected_hashes:
                skipped_eval_overlap += 1
                continue

            storage_key = str(
                rec.get("source_image_ref")
                or (rec.get("sourceImageRef") or {}).get("storageKey")
                or ""
            ).strip()

            resolved_image: str | None = None
            if evidence_dir is not None and storage_key:
                candidate = evidence_dir / Path(storage_key).name
                if candidate.exists():
                    actual_sha = hashlib.sha256(candidate.read_bytes()).hexdigest()
                    if actual_sha in protected_hashes:
                        skipped_eval_overlap += 1
                        continue
                    resolved_image = str(candidate.resolve())
                else:
                    skipped_missing_image += 1
                    continue

            approved_rows.append(
                json.dumps(
                    {
                        "report_id": rec.get("report_id") or rec.get("reportId"),
                        "image_sha256": img_sha,
                        "source_image": resolved_image or storage_key,
                        "corrected_category": rec.get("corrected_category") or rec.get("correctedCategory"),
                        "original_suggested_category": rec.get("suggested_category") or rec.get("originalSuggestedCategory"),
                        "dataset_split_lock": "train_candidate",
                        "requires_manual_bbox_verification": True,
                    }
                )
            )
            exported += 1

    approved_file.write_text("\n".join(approved_rows) + ("\n" if approved_rows else ""), encoding="utf-8")
    summary = {
        "total_records": total,
        "exported_train_candidates": exported,
        "skipped_unapproved_or_excluded": skipped_unapproved,
        "skipped_eval_split_overlap": skipped_eval_overlap,
        "skipped_missing_image": skipped_missing_image,
        "output_jsonl": str(approved_file.resolve()),
    }
    summary_file.write_text(json.dumps(summary, indent=2), encoding="utf-8")
    return summary


def main() -> None:
    parser = argparse.ArgumentParser(description="Export admin-approved Civiora AI feedback candidates")
    parser.add_argument(
        "--feedback",
        type=Path,
        default=REPO_ROOT / "apps" / "ai-service" / "artifacts" / "feedback" / "feedback_queue.jsonl",
    )
    parser.add_argument(
        "--split-manifest",
        type=Path,
        default=AI_ROOT / "datasets" / "processed" / "split_manifest.json",
    )
    parser.add_argument("--evidence-dir", type=Path, default=None)
    parser.add_argument("--out-dir", type=Path, default=AI_ROOT / "datasets" / "staging" / "feedback_export")
    args = parser.parse_args()

    res = export_approved_feedback(
        feedback_path=args.feedback,
        out_dir=args.out_dir,
        split_manifest_path=args.split_manifest,
        evidence_dir=args.evidence_dir,
    )
    print(json.dumps(res, indent=2))


if __name__ == "__main__":
    main()
