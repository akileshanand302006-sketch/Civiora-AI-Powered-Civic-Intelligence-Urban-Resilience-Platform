"""Automated resumable dataset downloader and safe archive extractor for Civiora."""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import shutil
import sys
import tarfile
import time
import urllib.error
import urllib.request
import zipfile
from pathlib import Path
from typing import Any, Dict, List, Optional

SCRIPT_DIR = Path(__file__).resolve().parent
AI_ROOT = SCRIPT_DIR.parent
RAW_DIR = AI_ROOT / "datasets" / "raw"
PROVENANCE_FILE = RAW_DIR / "provenance.json"

ZENODO_TACO_RECORD = "https://zenodo.org/api/records/3354286"
TACO_ZIP_URL = "https://zenodo.org/api/records/3354286/files/TACO.zip/content"
TACO_ANNOTATIONS_GITHUB_URL = "https://raw.githubusercontent.com/pedropro/TACO/master/data/annotations.json"

RDD2022_FIGSHARE_API = "https://api.figshare.com/v2/articles/21431547/versions/1"
RDD2022_ZIP_URL = "https://ndownloader.figshare.com/files/38030910"
RDD2022_DIR_STRUCT_URL = "https://ndownloader.figshare.com/files/38030823"
RDD2022_LABEL_MAP_URL = "https://ndownloader.figshare.com/files/38030820"

ROBOFLOW_WORKSPACE = "project-o3ot9"
ROBOFLOW_PROJECT = "indian-road-potholes"


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        while chunk := f.read(1024 * 1024):
            h.update(chunk)
    return h.hexdigest()


def check_disk_space(target_dir: Path, required_bytes: int) -> Dict[str, Any]:
    target_dir.mkdir(parents=True, exist_ok=True)
    usage = shutil.disk_usage(target_dir)
    ok = usage.free >= required_bytes
    return {
        "free_bytes": usage.free,
        "free_gb": round(usage.free / (1024 ** 3), 2),
        "required_bytes": required_bytes,
        "required_gb": round(required_bytes / (1024 ** 3), 2),
        "sufficient": ok,
    }


def head_content_length(url: str) -> Optional[int]:
    try:
        req = urllib.request.Request(url, method="HEAD", headers={"User-Agent": "Civiora-Dataset-Downloader/1.0"})
        with urllib.request.urlopen(req, timeout=20) as resp:
            cl = resp.headers.get("Content-Length")
            return int(cl) if cl else None
    except Exception:
        return None


def get_figshare_rdd2022_size() -> Optional[int]:
    try:
        req = urllib.request.Request(RDD2022_FIGSHARE_API, headers={"User-Agent": "Civiora-Dataset-Downloader/1.0"})
        with urllib.request.urlopen(req, timeout=20) as resp:
            meta = json.loads(resp.read().decode("utf-8"))
        for f in meta.get("files", []):
            if f.get("name", "").endswith(".zip"):
                return int(f["size"])
    except Exception:
        return None
    return None


def download_resumable(url: str, dest: Path, expected_size: Optional[int] = None) -> Dict[str, Any]:
    """Resumable HTTP download using .part staging file and Range requests."""
    dest.parent.mkdir(parents=True, exist_ok=True)
    part_path = dest.with_suffix(dest.suffix + ".part")

    if expected_size is None:
        expected_size = head_content_length(url)

    if dest.exists():
        actual_size = dest.stat().st_size
        if expected_size is None or actual_size == expected_size:
            return {
                "status": "skipped_existing",
                "path": str(dest),
                "size_bytes": actual_size,
                "sha256": sha256_file(dest),
            }

    # Pre-flight disk check (leave 2 GB headroom)
    needed = (expected_size or 0) + 2 * (1024 ** 3)
    disk = check_disk_space(dest.parent, needed)
    if not disk["sufficient"]:
        raise RuntimeError(
            f"Insufficient disk space for {dest.name}: need {disk['required_gb']} GB, "
            f"only {disk['free_gb']} GB free."
        )

    existing_bytes = part_path.stat().st_size if part_path.exists() else 0
    headers = {"User-Agent": "Civiora-Dataset-Downloader/1.0"}
    mode = "wb"
    if existing_bytes > 0:
        headers["Range"] = f"bytes={existing_bytes}-"
        mode = "ab"

    req = urllib.request.Request(url, headers=headers)
    try:
        resp = urllib.request.urlopen(req, timeout=60)
    except urllib.error.HTTPError as e:
        if e.code == 416 and expected_size and existing_bytes >= expected_size:
            for attempt in range(8):
                try:
                    part_path.replace(dest)
                    break
                except PermissionError:
                    if attempt == 7:
                        raise
                    time.sleep(1.0)
            return {
                "status": "resumed_completed",
                "path": str(dest),
                "size_bytes": dest.stat().st_size,
                "sha256": sha256_file(dest),
            }
        # Fallback to fresh download if server rejects Range
        if existing_bytes > 0:
            part_path.unlink(missing_ok=True)
            req = urllib.request.Request(url, headers={"User-Agent": "Civiora-Dataset-Downloader/1.0"})
            resp = urllib.request.urlopen(req, timeout=60)
            existing_bytes = 0
            mode = "wb"
        else:
            raise

    with resp:
        if resp.status == 200 and existing_bytes > 0:
            # Server ignored Range header; restart cleanly
            existing_bytes = 0
            mode = "wb"
        total = expected_size or (
            existing_bytes + int(resp.headers.get("Content-Length", "0"))
            if resp.headers.get("Content-Length")
            else None
        )
        downloaded = existing_bytes
        last_log = time.time()
        with open(part_path, mode) as out:
            while True:
                chunk = resp.read(1024 * 1024)
                if not chunk:
                    break
                out.write(chunk)
                downloaded += len(chunk)
                now = time.time()
                if now - last_log >= 5.0:
                    pct = f"{(downloaded / total) * 100:.1f}%" if total else f"{downloaded / (1024*1024):.1f} MB"
                    print(f"  [{dest.name}] {downloaded / (1024*1024):.1f} MB ({pct})", flush=True)
                    last_log = now

    for attempt in range(8):
        try:
            part_path.replace(dest)
            break
        except PermissionError:
            if attempt == 7:
                raise
            time.sleep(1.0)
    return {
        "status": "downloaded",
        "path": str(dest),
        "size_bytes": dest.stat().st_size,
        "sha256": sha256_file(dest),
    }


def safe_extract_zip(archive_path: Path, extract_dir: Path) -> Path:
    """Safely extract zip files preventing zip-slip path traversal."""
    extract_dir = extract_dir.resolve()
    extract_dir.mkdir(parents=True, exist_ok=True)
    marker = extract_dir / ".extracted.ok"
    if marker.exists():
        print(f"  [SKIP] Archive already extracted at {extract_dir}")
        return extract_dir

    with zipfile.ZipFile(archive_path, "r") as zf:
        members = zf.infolist()
        for member in members:
            target = (extract_dir / member.filename).resolve()
            if not str(target).startswith(str(extract_dir)):
                raise ValueError(f"Blocked unsafe zip entry (path traversal): {member.filename}")
        zf.extractall(extract_dir)

    marker.write_text(f"extracted_from={archive_path.name}\n", encoding="utf-8")
    return extract_dir


def safe_extract_tar(archive_path: Path, extract_dir: Path) -> Path:
    """Safely extract tar/tar.gz archives preventing path traversal and unsafe symlinks."""
    extract_dir = extract_dir.resolve()
    extract_dir.mkdir(parents=True, exist_ok=True)
    marker = extract_dir / ".extracted.ok"
    if marker.exists():
        return extract_dir

    with tarfile.open(archive_path, "r:*") as tf:
        for member in tf.getmembers():
            target = (extract_dir / member.name).resolve()
            if not str(target).startswith(str(extract_dir)):
                raise ValueError(f"Blocked unsafe tar entry: {member.name}")
            if member.issym() or member.islnk():
                raise ValueError(f"Blocked symlink in tar archive: {member.name}")
        tf.extractall(extract_dir)

    marker.write_text(f"extracted_from={archive_path.name}\n", encoding="utf-8")
    return extract_dir


def acquire_taco(raw_dir: Path, extract: bool = True) -> Dict[str, Any]:
    print("[TACO] Acquiring Trash Annotations in Context (Zenodo 3354286)...")
    taco_dir = raw_dir / "taco"
    archive_path = taco_dir / "TACO.zip"
    res = download_resumable(TACO_ZIP_URL, archive_path)
    ann_res = download_resumable(TACO_ANNOTATIONS_GITHUB_URL, taco_dir / "annotations_github.json")

    extracted_path = None
    if extract:
        extracted_path = str(safe_extract_zip(archive_path, taco_dir / "extracted"))

    return {
        "dataset": "taco",
        "source_url": "https://github.com/pedropro/TACO",
        "doi": "https://zenodo.org/records/3354286",
        "license": "CC-BY-4.0",
        "archive": res,
        "annotations_backup": ann_res,
        "extracted_dir": extracted_path,
        "acquired_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
    }


def acquire_rdd2022(raw_dir: Path, extract: bool = True) -> Dict[str, Any]:
    print("[RDD2022] Acquiring Road Damage Dataset 2022 (Figshare 21431547.v1)...")
    rdd_dir = raw_dir / "rdd2022"
    archive_path = rdd_dir / "RDD2022_released_through_CRDDC2022.zip"
    struct_res = download_resumable(RDD2022_DIR_STRUCT_URL, rdd_dir / "Directory_Structure_CRDDC_RDD2022.txt")
    lmap_res = download_resumable(RDD2022_LABEL_MAP_URL, rdd_dir / "label_map.pbtxt")
    res = download_resumable(RDD2022_ZIP_URL, archive_path)

    extracted_path = None
    if extract:
        ext_root = safe_extract_zip(archive_path, rdd_dir / "extracted")
        for nested_zip in sorted(ext_root.rglob("*.zip")):
            safe_extract_zip(nested_zip, nested_zip.parent / nested_zip.stem)
        extracted_path = str(ext_root)

    return {
        "dataset": "rdd2022",
        "source_url": "https://github.com/sekilab/RoadDamageDetector",
        "doi": "https://doi.org/10.6084/m9.figshare.21431547.v1",
        "license": "CC-BY-4.0",
        "archive": res,
        "directory_structure": struct_res,
        "label_map": lmap_res,
        "extracted_dir": extracted_path,
        "acquired_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
    }


def acquire_roboflow_indian_potholes(raw_dir: Path, version: int = 1) -> Dict[str, Any]:
    print("[Roboflow] Inspecting indian-road-potholes dataset...")
    rf_dir = raw_dir / "indian_road_potholes"
    rf_dir.mkdir(parents=True, exist_ok=True)
    api_key = os.getenv("ROBOFLOW_API_KEY", "").strip()
    if not api_key:
        return {
            "dataset": "indian_road_potholes",
            "source_url": "https://universe.roboflow.com/project-o3ot9/indian-road-potholes",
            "license": "Roboflow Universe dataset license (verify workspace terms before deployment)",
            "status": "skipped_missing_api_key",
            "message": "Set ROBOFLOW_API_KEY to download via Roboflow API/SDK or place exported dataset under ai/datasets/raw/indian_road_potholes/extracted.",
            "acquired_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        }

    try:
        from roboflow import Roboflow  # type: ignore

        rf = Roboflow(api_key=api_key)
        project = rf.workspace(ROBOFLOW_WORKSPACE).project(ROBOFLOW_PROJECT)
        dataset = project.version(version).download("yolov8", location=str(rf_dir / "extracted"))
        return {
            "dataset": "indian_road_potholes",
            "source_url": "https://universe.roboflow.com/project-o3ot9/indian-road-potholes",
            "license": getattr(project, "license", "Roboflow Universe"),
            "status": "downloaded",
            "extracted_dir": str(dataset.location),
            "acquired_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        }
    except ImportError:
        return {
            "dataset": "indian_road_potholes",
            "source_url": "https://universe.roboflow.com/project-o3ot9/indian-road-potholes",
            "status": "skipped_roboflow_sdk_unavailable",
            "message": "Install `roboflow` package or export COCO/YOLOv8 archive manually into ai/datasets/raw/indian_road_potholes/extracted.",
            "acquired_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        }


def main() -> None:
    parser = argparse.ArgumentParser(description="Civiora public dataset downloader")
    parser.add_argument(
        "--datasets",
        nargs="+",
        default=["taco"],
        choices=["taco", "rdd2022", "roboflow", "all"],
        help="Datasets to download/verify",
    )
    parser.add_argument("--check-only", action="store_true", help="Only inspect remote sizes and free disk space")
    parser.add_argument("--skip-extract", action="store_true", help="Download archives without extracting")
    parser.add_argument("--raw-dir", type=Path, default=RAW_DIR)
    args = parser.parse_args()

    selected = ["taco", "rdd2022", "roboflow"] if "all" in args.datasets else args.datasets
    disk_status = check_disk_space(args.raw_dir, 15 * (1024 ** 3))
    print(f"Disk space check on {args.raw_dir}: {disk_status['free_gb']} GB free")

    if args.check_only:
        sizes = {
            "taco_zip_mb": round((head_content_length(TACO_ZIP_URL) or 0) / (1024 * 1024), 2),
            "rdd2022_zip_mb": round((get_figshare_rdd2022_size() or head_content_length(RDD2022_ZIP_URL) or 0) / (1024 * 1024), 2),
            "disk": disk_status,
        }
        print(json.dumps(sizes, indent=2))
        return

    provenance: Dict[str, Any] = {}
    if PROVENANCE_FILE.exists():
        try:
            provenance = json.loads(PROVENANCE_FILE.read_text(encoding="utf-8"))
        except Exception:
            provenance = {}

    if "taco" in selected:
        provenance["taco"] = acquire_taco(args.raw_dir, extract=not args.skip_extract)
    if "rdd2022" in selected:
        provenance["rdd2022"] = acquire_rdd2022(args.raw_dir, extract=not args.skip_extract)
    if "roboflow" in selected:
        provenance["indian_road_potholes"] = acquire_roboflow_indian_potholes(args.raw_dir)

    PROVENANCE_FILE.parent.mkdir(parents=True, exist_ok=True)
    PROVENANCE_FILE.write_text(json.dumps(provenance, indent=2), encoding="utf-8")
    print(f"Saved provenance report to {PROVENANCE_FILE}")


if __name__ == "__main__":
    main()
