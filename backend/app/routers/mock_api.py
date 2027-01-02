import time
import uuid
from datetime import datetime, timezone

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

router = APIRouter(prefix="/api", tags=["Preview API"])

TEMPLATES = [
    {
        "id": "rosvodokanal",
        "name": "Росводоканал",
        "description": "Фирменный шаблон Росводоканала",
        "brand": "rosvodokanal",
        "current": {"id": "rvk-v1", "version_number": 1, "theme": {"colors": {"primary": "1074B9", "light": "FFFFFF", "dark": "243970"}}},
    },
    {
        "id": "golden",
        "name": "Golden",
        "description": "Деловой золотой шаблон",
        "brand": "golden",
        "current": {"id": "golden-v1", "version_number": 1, "theme": {"colors": {"primary": "B8860B", "light": "FFFDF5", "dark": "4A3510"}}},
    },
    {
        "id": "komkpa_rvk",
        "name": "КомКпА ИК РВК",
        "description": "Эталонный шаблон КомКпА ИК РВК",
        "brand": "komkpa_rvk",
        "current": {"id": "komkpa-v1", "version_number": 1, "theme": {"colors": {"primary": "1074B9", "light": "FFFFFF", "dark": "243870"}}},
    },
]
PRESENTATIONS: dict[str, dict] = {}


class PresentationCreate(BaseModel):
    title: str = Field(default="Новая презентация", max_length=200)
    text: str | None = Field(default=None, max_length=50_000)
    description: str | None = Field(default=None, max_length=50_000)
    template_id: str = "rosvodokanal"
    want_pdf: bool = False


def _state(item: dict) -> tuple[str, int]:
    elapsed = time.monotonic() - item["created_monotonic"]
    if elapsed >= 1.4:
        return "done", 100
    if elapsed >= 0.4:
        return "rendering", 60
    return "queued", 0


def _serialize(item: dict) -> dict:
    status, progress = _state(item)
    now = datetime.now(timezone.utc).isoformat()
    return {
        "id": item["id"],
        "title": item["title"],
        "text": item["text"],
        "template_id": item["template_id"],
        "status": status,
        "progress": progress,
        "outline": item["outline"],
        "created_at": item["created_at"],
        "updated_at": now,
        "has_pptx": status == "done",
        "has_pdf": status == "done" and item["want_pdf"],
    }


@router.get("/templates")
def list_preview_templates():
    return TEMPLATES


@router.get("/templates/{template_id}")
def read_preview_template(template_id: str):
    for template in TEMPLATES:
        if template["id"] == template_id:
            return template
    raise HTTPException(status_code=404, detail="Шаблон не найден")


@router.get("/presentations")
def list_preview_presentations():
    return [_serialize(item) for item in PRESENTATIONS.values()]


@router.post("/presentations", status_code=201)
def create_preview_presentation(body: PresentationCreate):
    presentation_id = str(uuid.uuid4())
    item = {
        "id": presentation_id,
        "title": body.title,
        "text": body.text or body.description or "",
        "template_id": body.template_id,
        "want_pdf": body.want_pdf,
        "created_monotonic": time.monotonic(),
        "created_at": datetime.now(timezone.utc).isoformat(),
        "outline": [{"title": "Структура презентации", "type": "text", "bullets": ["Запрос принят mock API", "Слайды будут собраны по выбранному шаблону"]}],
    }
    PRESENTATIONS[presentation_id] = item
    return _serialize(item)


@router.get("/presentations/{presentation_id}/status")
def preview_presentation_status(presentation_id: str):
    item = PRESENTATIONS.get(presentation_id)
    if item is None:
        raise HTTPException(status_code=404, detail="Презентация не найдена")
    result = _serialize(item)
    return {key: result[key] for key in ("id", "status", "progress", "updated_at")}


@router.get("/presentations/{presentation_id}/qa")
def preview_presentation_qa(presentation_id: str):
    if presentation_id not in PRESENTATIONS:
        raise HTTPException(status_code=404, detail="Презентация не найдена")
    return {"presentation_id": presentation_id, "status": "passed", "issues": [], "checked_slides": 1}
