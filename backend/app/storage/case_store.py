"""Case & study loader supporting local disk and GCS with an LRU JPEG cache.

Public methods return canonical ``CaseSummary`` / ``Case`` objects with
``ground_truth`` and ``demo_annotations`` completely stripped.
"""

import json
import re
import threading
from collections import OrderedDict
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from app.schemas import Case, CaseSummary, PatientSummary, PriorReport, Study

_SAFE_ID_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$")
_DEFAULT_CACHE_SIZE = 256
_DEFAULT_LOCAL_CASES_DIR = Path(__file__).resolve().parents[3] / "datasets" / "cases"


class CaseNotFoundError(FileNotFoundError):
    """Raised when a requested case does not exist."""


class StudyNotFoundError(FileNotFoundError):
    """Raised when a requested study does not exist."""


class ImageNotFoundError(FileNotFoundError):
    """Raised when a requested JPEG slice or X-ray image does not exist."""


def _validate_id(value: str, label: str) -> str:
    if not value or not _SAFE_ID_RE.match(value) or ".." in value:
        raise ValueError(f"Invalid {label}")
    return value


@dataclass(frozen=True)
class InternalStudy:
    """Internal study metadata including patient_key and body_part for validation."""

    study: Study
    patient_key: str
    body_part: str
    image_size: tuple[int, int] | None = None
    slices_dir: str | None = None
    image_path: str | None = None
    tcia_date_clamped: bool = False


@dataclass(frozen=True)
class InternalCase:
    """Internal case manifest preserving private fields never returned by API routes."""

    case_id: str
    title: str
    current_study_id: str
    prior_study_ids: list[str]
    reason_for_exam: str
    studies: list[InternalStudy]
    patient: PatientSummary | None = None
    prior_report: PriorReport | None = None
    slice_map: dict[str, list[int]] = field(default_factory=dict)
    ground_truth: Any = field(default_factory=list)
    demo_annotations: Any = field(default_factory=list)

    def to_public_summary(self) -> CaseSummary:
        return CaseSummary(
            case_id=self.case_id,
            title=self.title,
            current_study_id=self.current_study_id,
            prior_study_ids=list(self.prior_study_ids),
            reason_for_exam=self.reason_for_exam,
            patient=self.patient.model_copy(deep=True) if self.patient is not None else None,
        )

    def to_public_case(self) -> Case:
        return Case(
            case_id=self.case_id,
            title=self.title,
            current_study_id=self.current_study_id,
            prior_study_ids=list(self.prior_study_ids),
            reason_for_exam=self.reason_for_exam,
            patient=self.patient.model_copy(deep=True) if self.patient is not None else None,
            studies=[item.study.model_copy(deep=True) for item in self.studies],
            prior_report=(
                self.prior_report.model_copy(deep=True) if self.prior_report is not None else None
            ),
            slice_map={k: list(v) for k, v in self.slice_map.items()},
        )


class _LRUImageCache:
    """Thread-safe in-memory LRU cache for JPEG bytes."""

    def __init__(self, maxsize: int = _DEFAULT_CACHE_SIZE) -> None:
        self._maxsize = maxsize
        self._lock = threading.Lock()
        self._items: OrderedDict[tuple[str, str, int, str], bytes] = OrderedDict()

    def get(self, key: tuple[str, str, int, str]) -> bytes | None:
        with self._lock:
            value = self._items.get(key)
            if value is not None:
                self._items.move_to_end(key)
            return value

    def set(self, key: tuple[str, str, int, str], value: bytes) -> None:
        with self._lock:
            self._items[key] = value
            self._items.move_to_end(key)
            while len(self._items) > self._maxsize:
                self._items.popitem(last=False)

    def __len__(self) -> int:
        with self._lock:
            return len(self._items)


def _parse_manifest(raw: dict[str, Any]) -> InternalCase:
    case_id = str(raw["case_id"])
    default_patient_key = str(raw.get("patient_key", ""))
    default_body_part = str(raw["body_part"]) if "body_part" in raw else "chest"
    tcia_date_clamped = bool(raw.get("tcia_date_clamped", False))

    internal_studies: list[InternalStudy] = []
    for entry in raw.get("studies", []):
        study_dict = {
            "study_id": entry["study_id"],
            "case_id": entry.get("case_id", case_id),
            "role": entry["role"],
            "modality": entry["modality"],
            "date": entry["date"],
            "description": entry["description"],
            "slice_count": entry.get("slice_count"),
            "pixel_spacing_mm": entry.get("pixel_spacing_mm"),
            "slice_thickness_mm": entry.get("slice_thickness_mm"),
        }
        study_obj = Study.model_validate(study_dict)
        raw_img_size = entry.get("image_size")
        image_size: tuple[int, int] | None = None
        if isinstance(raw_img_size, (list, tuple)) and len(raw_img_size) == 2:
            image_size = (int(raw_img_size[0]), int(raw_img_size[1]))

        internal_studies.append(
            InternalStudy(
                study=study_obj,
                patient_key=str(entry.get("patient_key", default_patient_key)),
                body_part=str(entry.get("body_part", default_body_part)),
                image_size=image_size,
                slices_dir=entry.get("slices_dir"),
                image_path=entry.get("image_path"),
                tcia_date_clamped=bool(entry.get("tcia_date_clamped", tcia_date_clamped)),
            )
        )

    prior_report_raw = raw.get("prior_report")
    prior_report = PriorReport.model_validate(prior_report_raw) if prior_report_raw else None
    patient_raw = raw.get("patient")
    patient_obj = PatientSummary.model_validate(patient_raw) if patient_raw else None

    return InternalCase(
        case_id=case_id,
        title=str(raw["title"]),
        current_study_id=str(raw["current_study_id"]),
        prior_study_ids=[str(pid) for pid in raw.get("prior_study_ids", [])],
        reason_for_exam=str(raw.get("reason_for_exam", "")),
        studies=internal_studies,
        patient=patient_obj,
        prior_report=prior_report,
        slice_map={str(k): [int(i) for i in v] for k, v in raw.get("slice_map", {}).items()},
        ground_truth=raw.get("ground_truth") if raw.get("ground_truth") is not None else [],
        demo_annotations=(
            raw.get("demo_annotations") if raw.get("demo_annotations") is not None else []
        ),
    )


class CaseStore:
    """Loads cases and study JPEGs from local disk or GCS with a 256-item LRU cache."""

    def __init__(
        self,
        *,
        mode: str = "local",
        local_cases_dir: Path | str | None = None,
        gcs_bucket: str = "",
        gcs_prefix: str = "cases",
        gcs_client: Any | None = None,
        cache_size: int = _DEFAULT_CACHE_SIZE,
    ) -> None:
        if mode not in {"local", "gcs"}:
            raise ValueError(f"Unsupported CASE_STORE mode: {mode}")
        self._mode = mode
        self._local_dir = Path(local_cases_dir) if local_cases_dir else _DEFAULT_LOCAL_CASES_DIR
        self._gcs_bucket = gcs_bucket
        self._gcs_prefix = gcs_prefix.strip("/")
        self._gcs_client = gcs_client
        self._cache = _LRUImageCache(maxsize=cache_size)

    def _get_bucket(self) -> Any:
        if not self._gcs_bucket:
            raise RuntimeError("GCS_BUCKET must be configured when CASE_STORE=gcs")
        client = self._gcs_client
        if client is None:
            from google.cloud import storage  # lazy import

            client = storage.Client()
            self._gcs_client = client
        return client.bucket(self._gcs_bucket)

    def _list_case_ids(self) -> list[str]:
        if self._mode == "local":
            if not self._local_dir.exists():
                return []
            return sorted(
                p.name
                for p in self._local_dir.iterdir()
                if p.is_dir() and (p / "manifest.json").is_file()
            )
        bucket = self._get_bucket()
        prefix = f"{self._gcs_prefix}/"
        case_ids: set[str] = set()
        for blob in bucket.list_blobs(prefix=prefix):
            name: str = blob.name
            if not name.startswith(prefix):
                continue
            rel = name[len(prefix) :]
            parts = rel.split("/")
            if len(parts) == 2 and parts[1] == "manifest.json":
                case_ids.add(parts[0])
        return sorted(case_ids)

    def _read_manifest_bytes(self, case_id: str) -> bytes:
        _validate_id(case_id, "case_id")
        if self._mode == "local":
            manifest_path = self._local_dir / case_id / "manifest.json"
            if not manifest_path.is_file():
                raise CaseNotFoundError(f"Case not found: {case_id}")
            return manifest_path.read_bytes()
        bucket = self._get_bucket()
        blob = bucket.blob(f"{self._gcs_prefix}/{case_id}/manifest.json")
        if hasattr(blob, "exists") and not blob.exists():
            raise CaseNotFoundError(f"Case not found: {case_id}")
        try:
            return bytes(blob.download_as_bytes())
        except Exception as exc:
            raise CaseNotFoundError(f"Case not found: {case_id}") from exc

    def _read_asset_bytes(self, case_id: str, rel_path: str) -> bytes:
        _validate_id(case_id, "case_id")
        normalized = Path(rel_path)
        if normalized.is_absolute() or ".." in normalized.parts:
            raise ValueError("Invalid asset path")

        if self._mode == "local":
            case_root = (self._local_dir / case_id).resolve()
            asset_path = (case_root / normalized).resolve()
            if case_root not in asset_path.parents:
                raise ValueError("Asset path escapes case directory")
            if not asset_path.is_file():
                raise ImageNotFoundError(f"Image not found: {rel_path}")
            return asset_path.read_bytes()

        bucket = self._get_bucket()
        blob_path = f"{self._gcs_prefix}/{case_id}/{normalized.as_posix()}"
        blob = bucket.blob(blob_path)
        if hasattr(blob, "exists") and not blob.exists():
            raise ImageNotFoundError(f"Image not found: {blob_path}")
        try:
            return bytes(blob.download_as_bytes())
        except Exception as exc:
            raise ImageNotFoundError(f"Image not found: {blob_path}") from exc

    # --- Private internal helpers (NEVER return directly from API routes) ---

    def load_case_internal(self, case_id: str) -> InternalCase:
        raw = json.loads(self._read_manifest_bytes(case_id).decode("utf-8"))
        return _parse_manifest(raw)

    def load_demo_annotations(self, case_id: str) -> Any:
        """Private loader returning ``demo_annotations`` strictly for internal measure_tool use."""
        ann = self.load_case_internal(case_id).demo_annotations
        if isinstance(ann, dict):
            return dict(ann)
        if isinstance(ann, list):
            return list(ann)
        return []

    def find_study_internal(self, study_id: str) -> tuple[InternalCase, InternalStudy]:
        _validate_id(study_id, "study_id")
        for case_id in self._list_case_ids():
            internal = self.load_case_internal(case_id)
            for item in internal.studies:
                if item.study.study_id == study_id:
                    return internal, item
        raise StudyNotFoundError(f"Study not found: {study_id}")

    # --- Public stripped API views ---

    def list_cases(self) -> list[CaseSummary]:
        return [
            self.load_case_internal(case_id).to_public_summary()
            for case_id in self._list_case_ids()
        ]

    def get_case(self, case_id: str) -> Case:
        return self.load_case_internal(case_id).to_public_case()

    def get_slice_jpeg(self, study_id: str, index: int, window: str = "lung") -> bytes:
        if window not in {"lung", "soft"}:
            raise ValueError(f"Invalid window: {window}")
        if index < 0:
            raise ImageNotFoundError(f"Slice index out of range: {index}")

        cache_key = (study_id, "slice", index, window)
        cached = self._cache.get(cache_key)
        if cached is not None:
            return cached

        internal_case, internal_study = self.find_study_internal(study_id)
        if (
            internal_study.study.slice_count is not None
            and index >= internal_study.study.slice_count
        ):
            raise ImageNotFoundError(f"Slice index out of range: {index}")

        base_dir = internal_study.slices_dir or f"{study_id}/slices"
        candidates = [
            f"{study_id}/{window}/{index:04d}.jpg",
            f"{study_id}/{window}/{index}.jpg",
            f"{base_dir}/{window}/{index:04d}.jpg",
            f"{base_dir}/{window}/{index}.jpg",
            f"{base_dir}/{index:04d}_{window}.jpg",
            f"{base_dir}/{index:04d}.jpg",
            f"{base_dir}/{index}.jpg",
        ]
        last_err: Exception | None = None
        for rel_path in candidates:
            try:
                data = self._read_asset_bytes(internal_case.case_id, rel_path)
            except ImageNotFoundError as exc:
                last_err = exc
                continue
            self._cache.set(cache_key, data)
            return data
        raise ImageNotFoundError(f"Slice {index} ({window}) not found for {study_id}") from last_err

    def get_xray_jpeg(self, study_id: str) -> bytes:
        cache_key = (study_id, "image", 0, "")
        cached = self._cache.get(cache_key)
        if cached is not None:
            return cached

        internal_case, internal_study = self.find_study_internal(study_id)
        candidates = (
            [internal_study.image_path]
            if internal_study.image_path
            else [
                f"{study_id}/image.jpg",
                f"{study_id}/xray.jpg",
                f"{study_id}/cxr.jpg",
            ]
        )
        last_err: Exception | None = None
        for rel_path in candidates:
            try:
                data = self._read_asset_bytes(internal_case.case_id, rel_path)
            except ImageNotFoundError as exc:
                last_err = exc
                continue
            self._cache.set(cache_key, data)
            return data
        raise ImageNotFoundError(f"X-ray image not found for {study_id}") from last_err

    @property
    def cache_len(self) -> int:
        return len(self._cache)

    def save_uploaded_case(
        self,
        case_id: str,
        manifest: dict[str, Any],
        assets: dict[str, bytes],
    ) -> Case:
        """Persist a newly uploaded de-identified case to local disk or GCS."""
        _validate_id(case_id, "case_id")
        manifest_bytes = (json.dumps(manifest, indent=2) + "\n").encode("utf-8")

        if self._mode == "local":
            case_root = (self._local_dir / case_id).resolve()
            case_root.mkdir(parents=True, exist_ok=True)
            for rel_path, content in assets.items():
                norm = Path(rel_path)
                if norm.is_absolute() or ".." in norm.parts:
                    raise ValueError("Invalid asset path")
                dest = (case_root / norm).resolve()
                if case_root not in dest.parents:
                    raise ValueError("Asset path escapes case directory")
                dest.parent.mkdir(parents=True, exist_ok=True)
                dest.write_bytes(content)
            (case_root / "manifest.json").write_bytes(manifest_bytes)
            return self.get_case(case_id)

        bucket = self._get_bucket()
        for rel_path, content in assets.items():
            norm = Path(rel_path)
            if norm.is_absolute() or ".." in norm.parts:
                raise ValueError("Invalid asset path")
            blob = bucket.blob(f"{self._gcs_prefix}/{case_id}/{norm.as_posix()}")
            blob.upload_from_string(content, content_type="image/jpeg")
        m_blob = bucket.blob(f"{self._gcs_prefix}/{case_id}/manifest.json")
        m_blob.upload_from_string(manifest_bytes, content_type="application/json")
        return self.get_case(case_id)
