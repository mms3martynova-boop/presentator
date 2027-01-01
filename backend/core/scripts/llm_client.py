# -*- coding: utf-8 -*-
"""Мостик к клиенту контурной LLM (core/llm_client.py).

Работает и при запуске CLI напрямую (без пакета core на пути), и изнутри пакета.
"""
try:
    from core.llm_client import *  # noqa: F401,F403
    from core.llm_client import LLMError, chat, chat_json, health  # noqa: F401
except ImportError:
    import sys as _sys
    from pathlib import Path as _Path

    _sys.path.insert(0, str(_Path(__file__).resolve().parents[2]))
    from core.llm_client import *  # noqa: F401,F403
    from core.llm_client import LLMError, chat, chat_json, health  # noqa: F401
