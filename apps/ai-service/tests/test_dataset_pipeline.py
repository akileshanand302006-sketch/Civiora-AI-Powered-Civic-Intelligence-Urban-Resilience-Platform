"""Unit and integration tests for the ai/ dataset acquisition, conversion, deduplication, and split pipeline."""

from __future__ import annotations

import json
import shutil
import sys
from pathlib import Path
from PIL import Image, ImageDraw

REPO_ROOT = Path(__file__).resolve().parents[3]
AI_SCRIPTS = REPO_ROOT / "ai" / "scripts"
sys.path.insert(0, str(AI_SCRIPTS))

from taxonomy import CivioraTaxonomy  # noqa: E402
from convert_voc import convert_voc_tree  # noqa: E402
from convert_coco import convert_coco_json  # noqa: E402
from validate_dataset import validate_manifest  # noqa: E402
from merge_datasets import merge_manifests  # noqa: E402
from split_dataset import split_dataset  # noqa: E402
from collect_custom_dataset import import_custom_yolo, init_custom_workspace  # noqa: E402
from export_approved_feedback import export_approved_feedback  # noqa: E402


def create_patterned_jpeg(path: Path, variant: int, size=(200, 150)) -> None:
    """Create a visually distinct image with different gradients/shapes so dHash differs cleanly."""
    path.parent.mkdir(parents=True, exist_ok=True)
    im = Image.new("RGB", size, color=(30, 30, 30))
    draw = ImageDraw.Draw(im)
    if variant % 2 == 0:
        draw.rectangle([10 + variant * 12, 10, 90 + variant * 10, 130], fill=(220, 180, 40))
    else:
        draw.ellipse([20 + variant * 8, 20, 160, 120], fill=(40, 200, 220))
    if variant >= 3:
        draw.line([(0, 0), (size[0], size[1])], fill=(255, 60, 60), width=6)
    if variant >= 5:
        draw.rectangle([0, 0, size[0] // 2, size[1] // 2], fill=(240, 240, 240))
    im.save(path, format="JPEG", quality=92)


def test_taxonomy_mappings():
    tax = CivioraTaxonomy()
    assert len(tax.classes) == 12
    assert tax.map_source_label("rdd2022", "D40") == "pothole"
    assert tax.map_source_label("rdd2022", "D00") == "longitudinal_crack"
    assert tax.map_source_label("taco", "Clear plastic bottle") == "plastic_bottle"
    assert tax.map_source_label("taco", "Garbage bag") == "garbage_pile"
    assert tax.get_backend_category("exposed_electrical_wire") == "exposed_electrical_hazard"
    assert tax.get_backend_category("damaged_transformer") == "transformer_hazard"


def test_voc_coco_merge_dedup_and_leakage_free_split(tmp_path):
    # 1. Create mini Pascal VOC dataset (4 distinct sequence groups)
    voc_dir = tmp_path / "voc"
    voc_img_paths = []
    for idx, grp in enumerate(["India_001", "Japan_002", "Czech_003", "Norway_004"]):
        img_p = voc_dir / "India" / "train" / "images" / f"{grp}_{idx}.jpg"
        create_patterned_jpeg(img_p, variant=idx)
        voc_img_paths.append(img_p)
        xml_p = voc_dir / "India" / "train" / "annotations" / "xmls" / f"{grp}_{idx}.xml"
        xml_p.parent.mkdir(parents=True, exist_ok=True)
        xml_p.write_text(
            f"""<annotation><filename>{img_p.name}</filename><size><width>200</width><height>150</height></size>
            <object><name>D40</name><bndbox><xmin>20</xmin><ymin>30</ymin><xmax>120</xmax><ymax>110</ymax></bndbox></object>
            </annotation>""",
            encoding="utf-8",
        )

    voc_out = tmp_path / "converted_voc"
    voc_stats = convert_voc_tree(voc_dir, voc_out, source_dataset="rdd2022")
    assert voc_stats["converted_images"] == 4
    assert voc_stats["class_counts"]["pothole"] == 4

    # 2. Create mini COCO dataset (2 distinct images + 1 exact byte copy of India_001_0.jpg)
    coco_dir = tmp_path / "coco"
    create_patterned_jpeg(coco_dir / "batch_1" / "bottle_a.jpg", variant=4)
    create_patterned_jpeg(coco_dir / "batch_2" / "bag_b.jpg", variant=5)
    dup_path = coco_dir / "batch_3" / "dup.jpg"
    dup_path.parent.mkdir(parents=True, exist_ok=True)
    shutil.copy2(voc_img_paths[0], dup_path)

    coco_json = coco_dir / "annotations.json"
    coco_json.write_text(
        json.dumps(
            {
                "images": [
                    {"id": 1, "file_name": "batch_1/bottle_a.jpg", "width": 200, "height": 150},
                    {"id": 2, "file_name": "batch_2/bag_b.jpg", "width": 200, "height": 150},
                    {"id": 3, "file_name": "batch_3/dup.jpg", "width": 200, "height": 150},
                ],
                "categories": [
                    {"id": 5, "name": "Clear plastic bottle", "supercategory": "Bottle"},
                    {"id": 38, "name": "Garbage bag", "supercategory": "Plastic bag"},
                ],
                "annotations": [
                    {"id": 10, "image_id": 1, "category_id": 5, "bbox": [10, 20, 60, 80], "segmentation": [[10, 20, 70, 20, 70, 100, 10, 100]]},
                    {"id": 11, "image_id": 2, "category_id": 38, "bbox": [30, 30, 90, 90], "segmentation": []},
                    {"id": 12, "image_id": 3, "category_id": 38, "bbox": [25, 25, 80, 80], "segmentation": []},
                ],
            }
        ),
        encoding="utf-8",
    )

    coco_out = tmp_path / "converted_coco"
    coco_stats = convert_coco_json(coco_json, coco_dir, coco_out, source_dataset="taco")
    assert coco_stats["converted_images"] == 3
    assert coco_stats["total_seg_annotations"] == 1

    # 3. Validate + Merge (deduplicate exact duplicate cleanly)
    val_rep = validate_manifest(voc_out / "metadata.jsonl")
    assert val_rep["valid_records"] == 4

    staging = tmp_path / "staging"
    merge_rep = merge_manifests([voc_out / "metadata.jsonl", coco_out / "metadata.jsonl"], staging, dhash_threshold=0)
    assert merge_rep["dropped_exact_duplicates"] == 1
    assert merge_rep["total_kept_images"] == 6
    assert "damaged_transformer" in merge_rep["unavailable_classes"]

    # 4. Split leakage-free 70/20/10
    processed = tmp_path / "processed"
    split_rep = split_dataset(staging / "merged_manifest.jsonl", processed, seed=42)
    assert split_rep["total_images"] == 6
    assert split_rep["leakage_check"]["overlapping_sample_ids"] == 0
    assert split_rep["leakage_check"]["overlapping_sequence_groups"] == 0
    assert (processed / "civiora.yaml").exists()
    assert (processed / "dataset_summary.json").exists()
    assert (processed / "dataset_summary.md").exists()


def test_custom_collection_rejects_unlabeled_images(tmp_path):
    init_custom_workspace(tmp_path)
    create_patterned_jpeg(tmp_path / "images" / "unlabeled_wire.jpg", variant=0)
    create_patterned_jpeg(tmp_path / "images" / "labeled_wire.jpg", variant=1)
    (tmp_path / "labels" / "labeled_wire.txt").write_text("7 0.5 0.5 0.3 0.4\n", encoding="utf-8")

    rep = import_custom_yolo(tmp_path, min_samples_per_class=1)
    assert rep["accepted_images"] == 1
    assert rep["rejected_unlabeled_count"] == 1
    assert "exposed_electrical_wire" in rep["ready_classes"]
    assert "damaged_transformer" in rep["unavailable_classes"]


def test_feedback_export_blocks_unapproved_and_eval_overlap(tmp_path):
    split_manifest = tmp_path / "split_manifest.json"
    split_manifest.write_text(
        json.dumps({"val": [{"sha256": "eval_sha_999"}], "test": [{"sha256": "test_sha_888"}]}),
        encoding="utf-8",
    )
    fb_file = tmp_path / "feedback.json"
    fb_file.write_text(
        json.dumps([
            {
                "reportId": "r1",
                "trainingApprovalStatus": "pending_review",
                "datasetSplitLock": "unassigned",
                "image_sha256": "pending_sha",
                "correctedCategory": "pothole",
            },
            {
                "reportId": "r2",
                "trainingApprovalStatus": "approved_for_training",
                "datasetSplitLock": "train_candidate",
                "image_sha256": "test_sha_888",
                "correctedCategory": "pothole",
            },
            {
                "reportId": "r3",
                "trainingApprovalStatus": "approved_for_training",
                "datasetSplitLock": "train_candidate",
                "image_sha256": "fresh_train_sha_111",
                "source_image_ref": "ev_fresh.jpg",
                "suggested_category": "pothole",
                "correctedCategory": "garbage_accumulation",
            },
        ]),
        encoding="utf-8",
    )
    rep = export_approved_feedback(fb_file, tmp_path / "out", split_manifest_path=split_manifest)
    assert rep["total_records"] == 3
    assert rep["exported_train_candidates"] == 1
    assert rep["skipped_unapproved_or_excluded"] == 1
    assert rep["skipped_eval_split_overlap"] == 1
