# -*- coding: utf-8 -*-
"""Мостик к единственному источнику палитры РВК (core/rvk_style.py).

Оригинальный run_factory.py заказчика импортирует rvk_style из своей папки;
здесь мы только переэкспортируем уже проверенный модуль, не дублируя код.
Работает и при запуске CLI напрямую (без пакета core на пути), и изнутри пакета.
"""
try:
    from core.rvk_style import *  # noqa: F401,F403
    from core.rvk_style import C, delete_slide  # noqa: F401
except ImportError:
    import sys as _sys
    from pathlib import Path as _Path

    _sys.path.insert(0, str(_Path(__file__).resolve().parents[2]))
    from core.rvk_style import *  # noqa: F401,F403
    from core.rvk_style import C, delete_slide  # noqa: F401
