"""Imaging provider interfaces and data structures (strictly zero cross-provider fallback)."""

from abc import ABC, abstractmethod
from dataclasses import dataclass

from app.agents.schemas import SingleImageRead
from app.schemas import Modality, StudyRole


@dataclass(frozen=True)
class PreparedImage:
    image_id: str
    study_id: str
    role: StudyRole
    modality: Modality
    label: str
    slice_index: int | None
    jpeg_bytes: bytes


class ImagingProvider(ABC):
    """Interface for reading prepared chest scan images from ONE study at a time."""

    provider_name: str

    @abstractmethod
    async def read_study_images(
        self,
        *,
        role: StudyRole,
        images: list[PreparedImage],
        run_id: str | None = None,
    ) -> list[SingleImageRead]:
        """Read images belonging to a single study independently."""
