import logging
import json
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from pathlib import Path

from app.config import settings
from app.routers import api, mcp, mock_api, templates

logging.basicConfig(
    level=logging.INFO, format="%(asctime)s %(levelname)s [%(name)s] %(message)s"
)

TAGS_METADATA = [
    {
        "name": "Аутентификация",
        "description": "Проверка API-ключа и получение профиля пользователя.",
    },
    {
        "name": "Задачи",
        "description": (
            "Создание задач генерации презентаций, отслеживание статуса, "
            "история генераций, повторная сборка и скачивание результатов в PPTX/PDF."
        ),
    },
    {
        "name": "Шаблоны",
        "description": (
            "Управление корпоративными PPTX-шаблонами: загрузка, версионирование, "
            "откат к предыдущим версиям, предпросмотр в PDF, удаление."
        ),
    },
    {
        "name": "AI Visual Advisor",
        "description": (
            "Анализ данных слайда и рекомендация оптимального способа визуализации: "
            "текст, таблица, график, диаграмма, сравнение, изображение."
        ),
    },
    {
        "name": "MCP",
        "description": (
            "MCP-сервер на базе протокола Streamable HTTP для интеграции "
            "с внешними ИИ-агентами. Реализует JSON-RPC 2.0 поверх HTTP "
            "с поддержкой SSE-стрима."
        ),
    },
    {
        "name": "Служебное",
        "description": "Проверка работоспособности сервиса (health check).",
    },
]

app = FastAPI(
    title="Презентатор (Presentation Generator)",
    version="1.0.0",
    description=(
        "## Интеллектуальная система автоматического создания корпоративных презентаций\n\n"
        "Система формирует многостраничные презентации в форматах **PPTX** и **PDF** "
        "по текстовому описанию или структурированным данным, с поддержкой:\n\n"
        "- Корпоративных шаблонов с версионированием\n"
        "- AI Visual Advisor — подбор способа визуализации данных\n"
        "- LLM-генерации структуры и содержания слайдов\n"
        "- MCP-сервера для интеграции с внешними ИИ-агентами\n\n"
        "### Аутентификация\n"
        "Все запросы требуют API-ключ в заголовке `X-API-Key`. "
        "Создаётся скриптом `create_api_key.py`.\n\n"
        "### Режимы генерации\n"
        "- **Асинхронный** (`mode=async`) — задача ставится в очередь, "
        "ответ `202 Accepted` с ID задачи.\n"
        "- **Синхронный** (`mode=sync`) — генерация до 5 слайдов, "
        "ответ `200 OK` с готовой задачей."
    ),
    openapi_tags=TAGS_METADATA,
    openapi_url="/api/openapi.json",
    docs_url="/api/docs",
    redoc_url="/api/redoc",
    swagger_ui_oauth2_redirect_url="/api/docs/oauth2-redirect",
)

def _static_openapi():
    if app.openapi_schema is not None:
        return app.openapi_schema
    spec_path = Path(__file__).resolve().parents[2] / "public" / "api" / "openapi.json"
    if spec_path.exists():
        app.openapi_schema = json.loads(spec_path.read_text(encoding="utf-8"))
    else:
        from fastapi.openapi.utils import get_openapi

        app.openapi_schema = get_openapi(
            title=app.title,
            version=app.version,
            description=app.description,
            routes=app.routes,
        )
    return app.openapi_schema

app.openapi = _static_openapi
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_methods=["*"],
    allow_headers=["*"],
)
app.include_router(api.router)
app.include_router(templates.router)
app.include_router(mcp.router)
app.include_router(mock_api.router)

@app.get(
    "/health",
    tags=["Служебное"],
    summary="Проверка работоспособности",
    description='Возвращает `{"status": "ok"}`, если сервис запущен и отвечает на запросы.',
)
def health():
    return {"status": "ok"}
