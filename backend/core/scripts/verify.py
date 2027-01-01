# -*- coding: utf-8 -*-
"""
verify.py — автопроверка готового PPTX (команда check run_factory.py).

Проверяет:
  * количество слайдов и пустые заголовки;
  * запрещённые цвета (#003576, #0071BC — НЕ фирменные);
  * порядок детей абзаца: pPr -> r -> endParaRPr (иначе PowerPoint
    «теряет» абзац);
  * размер слайда 16:9 (13,33 x 7,5 дюйма).

Возвращает 0, если критичных проблем нет, иначе 1.
"""
from __future__ import annotations

from lxml import etree
from pptx import Presentation
from pptx.oxml.ns import qn

FORBIDDEN_HEX = {"003576", "0071BC"}
EXPECTED_W, EXPECTED_H = 12192000, 6858000
_TAG_ORDER = {qn("a:pPr"): 0, qn("a:r"): 1, qn("a:endParaRPr"): 2}


def _iter_colors(element):
    for clr in element.iter(qn("a:srgbClr")):
        yield (clr.get("val") or "").upper()


def _para_order_ok(p) -> bool:
    order = [_TAG_ORDER[c.tag] for c in p if c.tag in _TAG_ORDER]
    return order == sorted(order)


def verify_deck(path: str) -> int:
    prs = Presentation(path)
    problems: list[str] = []
    warnings: list[str] = []

    if (prs.slide_width, prs.slide_height) != (EXPECTED_W, EXPECTED_H):
        warnings.append(
            f"размер слайда {prs.slide_width}x{prs.slide_height} — не 16:9 "
            f"(ожидается {EXPECTED_W}x{EXPECTED_H})")

    for i, slide in enumerate(prs.slides, start=1):
        has_title = False
        for sh in slide.shapes:
            if sh.has_text_frame and sh.text_frame.text.strip():
                has_title = True
            if sh.has_table:
                for row in sh.table.rows:
                    for cell in row.cells:
                        for bad in _iter_colors(cell._tc):
                            if bad in FORBIDDEN_HEX:
                                problems.append(
                                    f"слайд {i}: запрещённый цвет #{bad} в таблице")
            for bad in _iter_colors(sh._element):
                if bad in FORBIDDEN_HEX:
                    problems.append(
                        f"слайд {i}: запрещённый цвет #{bad} в фигуре '{sh.name}'")
            if sh.has_text_frame:
                for p in sh.text_frame._txBody.findall(qn("a:p")):
                    if not _para_order_ok(p):
                        problems.append(
                            f"слайд {i}: нарушен порядок детей <a:p> "
                            f"(pPr -> r -> endParaRPr) в '{sh.name}'")
        if not has_title:
            warnings.append(f"слайд {i}: нет текста (пустой слайд)")

    for w in warnings:
        print(f"WARNING: {w}")
    for p in problems:
        print(f"ERROR: {p}")
    print(f"ПРОВЕРЕНО: {len(prs.slides)} слайдов, "
          f"проблем: {len(problems)}, предупреждений: {len(warnings)}")
    return 1 if problems else 0
