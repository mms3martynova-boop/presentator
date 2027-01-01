# -*- coding: utf-8 -*-
"""Мостик к комитетному режиму (core/committee.py).

Оригинальный run_factory.py заказчика импортирует committee из своей папки;
здесь мы только переэкспортируем уже проверенный модуль, не дублируя код.
Работает и при запуске CLI напрямую (без пакета core на пути), и изнутри пакета.
"""
try:
    from core.committee import *  # noqa: F401,F403
    from core.committee import run_committee  # noqa: F401
except ImportError:
    import sys as _sys
    from pathlib import Path as _Path

    _sys.path.insert(0, str(_Path(__file__).resolve().parents[2]))
    from core.committee import *  # noqa: F401,F403
    from core.committee import run_committee  # noqa: F401
