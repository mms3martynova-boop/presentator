# -*- coding: utf-8 -*-
"""
llm_client.py — клиент локальной LLM (OpenAI-совместимый API, ИИ-шлюз РВК).

Без внешних зависимостей (stdlib urllib). Только внутренний endpoint:
никаких облаков, данные не покидают контур.

Использование:
    from llm_client import chat, chat_json
    txt = chat(cfg, prompt, system=SYSTEM)
    obj = chat_json(cfg, prompt, system=SYSTEM)

cfg: {"llm_url": "http://.../v1", "llm_model": "qwen2.5-14b-instruct", "llm_timeout": 900}
"""
from __future__ import annotations

import json
import urllib.error
import urllib.request


class LLMError(RuntimeError):
    """Ошибка обращения к контурной LLM."""


def _post(cfg: dict, payload: dict, timeout: int) -> dict:
    url = cfg["llm_url"].rstrip("/") + "/chat/completions"
    data = json.dumps(payload, ensure_ascii=False).encode("utf-8")
    headers = {"Content-Type": "application/json"}
    if cfg.get("llm_key"):
        headers["Authorization"] = "Bearer " + cfg["llm_key"]
    req = urllib.request.Request(url, data=data, headers=headers)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return json.loads(r.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        body = e.read().decode("utf-8", "replace")[:400]
        raise LLMError(f"HTTP {e.code} от {url}: {body}") from e
    except urllib.error.URLError as e:
        raise LLMError(f"LLM недоступна ({url}): {e.reason}") from e
    except json.JSONDecodeError as e:
        raise LLMError(f"LLM вернула не-JSON ответ: {e}") from e


def chat(cfg: dict, prompt: str, system: str | None = None,
         temperature: float = 0.2, max_tokens: int | None = None) -> str:
    """Один вызов контурной модели. Возвращает текст ответа."""
    msgs = []
    if system:
        msgs.append({"role": "system", "content": system})
    msgs.append({"role": "user", "content": prompt})

    payload = {
        "model": cfg.get("llm_model", "local"),
        "messages": msgs,
        "temperature": temperature,
    }
    if max_tokens:
        payload["max_tokens"] = max_tokens

    resp = _post(cfg, payload, int(cfg.get("llm_timeout", 900)))
    try:
        return resp["choices"][0]["message"]["content"]
    except (KeyError, IndexError) as e:
        raise LLMError(f"Неожиданный формат ответа LLM: {str(resp)[:300]}") from e


def chat_json(cfg: dict, prompt: str, system: str | None = None,
              retries: int = 1) -> dict:
    """Вызов с обязательным JSON на выходе.

    Вырезает JSON-объект из ответа, при первом сбое повторяет запрос
    с усиленным требованием вернуть только JSON.
    """
    last_err: Exception | None = None
    for attempt in range(retries + 1):
        sys_msg = system
        if attempt and system:
            sys_msg = system + "\n\nВАЖНО: верни ТОЛЬКО валидный JSON, без текста до и после."
        text = chat(cfg, prompt, sys_msg)
        start, end = text.find("{"), text.rfind("}")
        if start != -1 and end > start:
            try:
                return json.loads(text[start:end + 1])
            except json.JSONDecodeError as e:
                last_err = e
        else:
            last_err = ValueError("в ответе нет JSON-объекта")
    raise LLMError(f"LLM не вернула валидный JSON после {retries + 1} попыток: {last_err}")


def health(cfg: dict) -> bool:
    """Проверка доступности LLM (для health-check перед пакетной сборкой)."""
    try:
        chat(cfg, "ping", max_tokens=4)
        return True
    except LLMError:
        return False
