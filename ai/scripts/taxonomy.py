"""Central Civiora class taxonomy and source label mapping utilities."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any, Dict, List, Optional

AI_ROOT = Path(__file__).resolve().parent.parent
TAXONOMY_PATH = AI_ROOT / "config" / "civiora_taxonomy.json"


def load_taxonomy(path: Path = TAXONOMY_PATH) -> Dict[str, Any]:
    with open(path, "r", encoding="utf-8") as f:
        return json.load(f)


class CivioraTaxonomy:
    def __init__(self, path: Path = TAXONOMY_PATH):
        self.data = load_taxonomy(path)
        self.classes: List[Dict[str, Any]] = sorted(self.data["classes"], key=lambda c: int(c["id"]))
        self.id_to_name: Dict[int, str] = {int(c["id"]): c["name"] for c in self.classes}
        self.name_to_id: Dict[str, int] = {c["name"]: int(c["id"]) for c in self.classes}
        self.name_to_meta: Dict[str, Dict[str, Any]] = {c["name"]: c for c in self.classes}
        self.source_mappings: Dict[str, Dict[str, str]] = self.data.get("source_mappings", {})
        self.taco_excluded: set[str] = set(self.source_mappings.get("taco_excluded_micro_litter", []))

    def map_source_label(self, source_dataset: str, raw_label: str) -> Optional[str]:
        """Map a raw source label to a Civiora canonical class name, or None if unmapped/excluded."""
        if not raw_label:
            return None
        mapping = self.source_mappings.get(source_dataset, {})
        if raw_label in mapping:
            return mapping[raw_label]
        normalized = raw_label.strip()
        if normalized in mapping:
            return mapping[normalized]
        lower_map = {k.lower(): v for k, v in mapping.items()}
        if normalized.lower() in lower_map:
            return lower_map[normalized.lower()]
        return None

    def get_class_id(self, class_name: str) -> Optional[int]:
        return self.name_to_id.get(class_name)

    def get_backend_category(self, class_name: str) -> str:
        meta = self.name_to_meta.get(class_name)
        return meta["backend_category"] if meta else "other"

    def yolo_names_dict(self) -> Dict[int, str]:
        return dict(self.id_to_name)
