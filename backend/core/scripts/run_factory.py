#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
run_factory.py — ФАБРИКА ПРЕЗЕНТАЦИЙ (VodaGPT.Слайд / Презентатор).

Собирает PPTX двумя способами:

  РЕЖИМ A — «spec» (универсальный, P0):
      python run_factory.py gen --spec deck.json [--template tpl.pptx] --out deck.pptx
      Любая презентация: слайды описываются JSON-структурой (типы title,
      content, columns, kpi, table, chart, asis_tobe, section).
      Пустой --template => встроенная корпоративная тема РВК.

  РЕЖИМ B — «committee» (комитетный, шаблон + финмодель + факты):
      python run_factory.py committee --config config.json [--no-llm]
      Корпоративный шаблон + финмодель Excel + факты проекта =>
      колода для ИК/КомКпА + пояснительная записка + протокол факт-чека.

Общие принципы:
  Excel/JSON — числа и структура (единственный источник цифр);
  LLM        — тексты (или фолбэк-парсер фактов без LLM);
  шаблон     — стиль, в который кладутся данные (оформление не выдумываем).

Выход: deck.pptx + poyasnenie.md + factcheck.log
"""
from __future__ import annotations

import argparse
import json
import os
import re
import sys
from pathlib import Path

_HERE = Path(__file__).resolve().parent
if str(_HERE) not in sys.path:
    sys.path.insert(0, str(_HERE))

from pptx import Presentation  # noqa: E402

import deck_builder  # noqa: E402
from rvk_style import C, delete_slide  # noqa: E402

VERSION = "1.0.0"
DEFAULT_TEMPLATE = (
    _HERE.parents[2] / "templates" / "презентации" / "Шаблон_КомКпА_ИК_РВК.pptx"
)


# ===================================================== общие утилиты
def log_line(log: list[str], kind: str, msg: str):
    log.append(f"{kind}: {msg}")
    return f"{kind}: {msg}"


def ensure_parent(path: str) -> Path:
    p = Path(path)
    p.parent.mkdir(parents=True, exist_ok=True)
    return p


def fmt_num(v, dash: bool = True) -> str:
    """Формат числа как в корпоративных колодах: пробел-разделитель,
    отрицательные в скобках."""
    if v is None or v == "":
        return "-" if dash else ""
    if isinstance(v, str):
        return v
    try:
        f = float(v)
    except (TypeError, ValueError):
        return str(v)
    s = f"{abs(round(f)):,}".replace(",", " ")
    return f"({s})" if f < 0 else s


def _resolve(path: str | None) -> str | None:
    """Путь из конфига: абсолютный как есть, относительный — от cwd."""
    if not path:
        return None
    p = Path(path).expanduser()
    if p.is_absolute():
        return str(p)
    return str(Path.cwd() / p)


# ===================================================== РЕЖИМ A: spec
def load_spec(path: str) -> dict:
    with open(path, encoding="utf-8") as f:
        spec = json.load(f)
    if not isinstance(spec, dict):
        raise ValueError("spec должен быть JSON-объектом")
    if "slides" not in spec or not isinstance(spec["slides"], list):
        raise ValueError("в spec нет массива 'slides'")
    if not spec["slides"]:
        raise ValueError("spec.slides пуст — нечего собирать")
    return spec


def open_presentation(template: str | None) -> tuple[Presentation, bool]:
    """Открывает шаблон. Возвращает (prs, from_template).

    from_template=True => в шаблоне есть титульный слайд, который переиспользуем
    под первый слайд и чистим остальные демо-слайды.
    """
    if template and Path(template).exists():
        prs = Presentation(template)
        return prs, True
    # встроенная тема: 16:9, без демо-слайдов
    prs = Presentation()
    prs.slide_width = 12192000
    prs.slide_height = 6858000
    while len(prs.slides) > 0:
        delete_slide(prs, 0)
    return prs, False


def validate_spec(spec: dict, log: list[str]) -> list[dict]:
    """Проверяет слайды и отбрасывает невалидные с предупреждением."""
    valid, seen_kinds = [], set(deck_builder.BUILDERS)
    for i, d in enumerate(spec["slides"], start=1):
        if not isinstance(d, dict):
            log_line(log, "WARNING", f"слайд {i}: не объект — пропущен")
            continue
        kind = d.get("type", "content")
        if kind not in seen_kinds:
            log_line(log, "WARNING",
                     f"слайд {i}: неизвестный тип '{kind}' — собран как content")
            d = {**d, "type": "content"}
        if kind != "section" and not d.get("title"):
            log_line(log, "WARNING", f"слайд {i}: пустой заголовок")
        valid.append(d)
    return valid


def build_from_spec(spec: dict, out_path: str, template: str | None,
                    log: list[str]) -> str:
    slides = validate_spec(spec, log)
    prs, from_template = open_presentation(template)

    if from_template:
        # шаблон: первый слайд-титул переиспользуем, остальные демо-слайды удаляем
        while len(prs.slides) > 1:
            delete_slide(prs, len(prs.slides) - 1)
        log_line(log, "INFO",
                 f"шаблон: титул переиспользован, демо-слайды удалены")

    for idx, d in enumerate(slides):
        deck_builder.build_slide(prs, d, first=(idx == 0 and from_template))

    # если первый слайд НЕ титул — шаблонный титул надо убрать
    if from_template and slides and slides[0].get("type") != "title":
        # титул шаблона остался неиспользованным: ставим на него первый слайд
        log_line(log, "WARNING",
                 "первый слайд не типа 'title' — титул шаблона заменён содержимым")

    out = ensure_parent(out_path)
    prs.save(str(out))
    log_line(log, "INFO", f"PPTX сохранён: {out} ({len(prs.slides)} слайдов)")
    return str(out)


# ===================================================== факт-чек
_NUM_RX = re.compile(r"(\d+(?:[.,]\d+)?)\s*(млн|тыс|%|руб)")


def factcheck(texts: dict, allowed: set[float], log: list[str]) -> int:
    """Сверяет рублёвые/процентные числа в текстах с допустимыми значениями.

    allowed — множество «разрешённых» величин (из Excel/спек). Число в тексте
    считается валидным, если совпало с точностью до тысяч/миллионов.
    Возвращает число предупреждений.
    """
    bad = 0
    for field, blob in texts.items():
        if not blob:
            continue
        payload = json.dumps(blob, ensure_ascii=False)
        for raw, unit in _NUM_RX.findall(payload):
            val = round(float(raw.replace(",", ".")))
            if unit == "%" and val <= 100:
                continue
            variants = {val, val * 1000, round(val / 1000.0, 1)}
            if variants & allowed:
                continue
            log_line(log, "WARNING",
                     f"число «{raw} {unit}» в поле «{field}» не найдено в источнике — проверить вручную")
            bad += 1
    return bad


# ===================================================== запись сопроводительных файлов
def write_poyasnenie(path: str, title: str, slides: list[dict],
                     notes: list[str], sources: list[tuple[str, str]]):
    out = [f"# Пояснительная записка — {title}\n",
           "Сгенерировано фабрикой презентаций (VodaGPT.Слайд).\n",
           "## Состав колоды\n"]
    for i, (d, note) in enumerate(zip(slides, notes), start=1):
        out.append(f"### Слайд {i}. {d.get('title', d.get('type', ''))}\n{note}\n")
    if sources:
        out.append("## Источники ключевых значений\n")
        for val, src in sources:
            out.append(f"- **{val}** — {src}")
        out.append("")
    ensure_parent(path).write_text("\n".join(out), encoding="utf-8")


def write_log(path: str, log: list[str]):
    ensure_parent(path).write_text("\n".join(log) + "\n", encoding="utf-8")


SPEC_NOTES = {
    "title": "Титул: название, подзаголовок и подпись из spec.",
    "content": "Маркированный список: пункты из spec.items.",
    "columns": "Колонки-блоки: заголовок + пункты каждой колонки из spec.columns.",
    "kpi": "KPI-карточки: крупная цифра + пояснение из spec.cards.",
    "table": "Таблица: шапка и строки из spec.header/rows, итоговая строка жирным.",
    "chart": "Диаграмма: категории и ряды из spec.categories/series (данные редактируемые).",
    "asis_tobe": "Три колонки «как было / что меняем / как станет» из spec.",
    "section": "Разделитель: номер раздела и название.",
}


# ===================================================== CLI
def cmd_gen(args) -> int:
    log: list[str] = []
    spec = load_spec(args.spec)
    template = _resolve(args.template) if args.template else (
        str(DEFAULT_TEMPLATE) if DEFAULT_TEMPLATE.exists() and args.with_template else None
    )

    out = args.out or str(Path(args.spec).with_suffix(".pptx"))
    build_from_spec(spec, out, template, log)

    slides = spec["slides"]
    base = Path(out).with_suffix("")
    notes = [SPEC_NOTES.get(d.get("type", "content"), "") for d in slides]
    write_poyasnenie(str(base) + "_poyasnenie.md",
                     spec.get("deck_title", "презентация"), slides, notes, [])
    write_log(str(base) + "_factcheck.log", log)

    print("\n".join(log))
    print(f"ГОТОВО: {out}")
    return 0


def cmd_committee(args) -> int:
    from committee import run_committee
    return run_committee(args)


def cmd_check(args) -> int:
    """Проверка готового PPTX: слайды, пустые заголовки, запрещённые цвета."""
    from verify import verify_deck
    return verify_deck(args.pptx)


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(
        prog="run_factory.py",
        description="Фабрика презентаций VodaGPT.Слайд / Презентатор")
    ap.add_argument("--version", action="version", version=f"%(prog)s {VERSION}")
    sub = ap.add_subparsers(dest="cmd", required=True)

    g = sub.add_parser("gen", help="сборка PPTX по JSON-спеке (универсальный режим)")
    g.add_argument("--spec", required=True, help="JSON-описание колоды")
    g.add_argument("--template", default=None, help="корпоративный шаблон .pptx")
    g.add_argument("--with-template", action="store_true",
                   help="взять шаблон по умолчанию (Шаблон_КомКпА_ИК_РВК.pptx)")
    g.add_argument("--out", default=None, help="выходной .pptx")
    g.set_defaults(func=cmd_gen)

    c = sub.add_parser("committee", help="комитетная колода: шаблон+финмодель+факты")
    c.add_argument("--config", default="config.json")
    c.add_argument("--no-llm", action="store_true", help="без LLM (парсер фактов)")
    c.add_argument("--out", default="output", help="каталог результатов")
    c.set_defaults(func=cmd_committee)

    v = sub.add_parser("check", help="проверить готовый PPTX")
    v.add_argument("pptx")
    v.set_defaults(func=cmd_check)

    args = ap.parse_args(argv)
    return args.func(args)


if __name__ == "__main__":
    sys.exit(main())
