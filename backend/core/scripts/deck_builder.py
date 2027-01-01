# -*- coding: utf-8 -*-
"""
deck_builder.py — сборка слайдов по JSON-спеке (режим gen run_factory.py).

8 типов слайдов: title, content, columns, kpi, table, chart, asis_tobe, section.
Палитра и OOXML-хелперы — только из rvk_style (принцип 1 из README).
"""
from __future__ import annotations

from pptx.chart.data import CategoryChartData
from pptx.enum.chart import XL_CHART_TYPE
from pptx.enum.shapes import MSO_SHAPE
from pptx.enum.text import MSO_ANCHOR, PP_ALIGN
from pptx.util import Emu, Inches, Pt

from rvk_style import (
    C, box, filled, set_slide_title, set_text, textbox,
)

SLIDE_W = 13.33
SLIDE_H = 7.5
MARGIN = 0.42
CONTENT_W = SLIDE_W - 2 * MARGIN
CONTENT_TOP = 1.0
CONTENT_BOTTOM = 7.0


def _blank(prs):
    layout = prs.slide_layouts[6] if len(prs.slide_layouts) > 6 else prs.slide_layouts[-1]
    return prs.slides.add_slide(layout)


def _note(slide, d: dict):
    if d.get("note"):
        textbox(slide, MARGIN, SLIDE_H - 0.42, CONTENT_W, 0.3,
                [(d["note"], dict(size=8.0, color=C.text_muted))])


def _title_slide(prs, d: dict, first: bool = False):
    slide = _blank(prs)
    box(slide, 0, 0, SLIDE_W, 0.12, fill=C.navy)
    textbox(slide, MARGIN, 2.6, CONTENT_W, 1.1,
            [(d.get("title", ""), dict(size=28, bold=True, color=C.navy, ls=1.0))])
    if d.get("subtitle"):
        textbox(slide, MARGIN, 3.7, CONTENT_W, 0.6,
                [(d["subtitle"], dict(size=14, color=C.text_grey))])
    if d.get("meta"):
        textbox(slide, MARGIN, SLIDE_H - 0.75, CONTENT_W, 0.4,
                [(d["meta"], dict(size=10, color=C.text_muted))])


def _content_slide(prs, d: dict):
    slide = _blank(prs)
    set_slide_title(slide, d.get("title", ""), d.get("subtitle"))
    items = d.get("items") or []
    n = max(1, len(items))
    size = 14.0 if n <= 6 else (12.0 if n <= 10 else 10.5)
    set_text_box = textbox(slide, MARGIN, CONTENT_TOP, CONTENT_W,
                           CONTENT_BOTTOM - CONTENT_TOP,
                           [(str(x), dict(size=size, bullet=True, ls=1.05, sa=6))
                            for x in items])
    _note(slide, d)
    return set_text_box


def _columns_slide(prs, d: dict):
    slide = _blank(prs)
    set_slide_title(slide, d.get("title", ""), d.get("subtitle"))
    cols = d.get("columns") or []
    cols = cols[:4]
    n = max(1, len(cols))
    gap = 0.25
    w = (CONTENT_W - gap * (n - 1)) / n
    for i, col in enumerate(cols):
        x = MARGIN + i * (w + gap)
        box(slide, x, CONTENT_TOP, w, CONTENT_BOTTOM - CONTENT_TOP,
            fill=C.bg_grey)
        textbox(slide, x + 0.15, CONTENT_TOP + 0.15, w - 0.3, 0.4,
                [(col.get("head", ""), dict(size=12, bold=True, color=C.navy))])
        items = col.get("items") or []
        textbox(slide, x + 0.15, CONTENT_TOP + 0.6, w - 0.3,
                CONTENT_BOTTOM - CONTENT_TOP - 0.75,
                [(str(x_), dict(size=10.5, bullet=True, ls=1.05, sa=4))
                 for x_ in items])
    _note(slide, d)


def _kpi_slide(prs, d: dict):
    slide = _blank(prs)
    set_slide_title(slide, d.get("title", ""), d.get("subtitle"))
    cards = (d.get("cards") or [])[:4]
    n = max(1, len(cards))
    gap = 0.25
    w = (CONTENT_W - gap * (n - 1)) / n
    h = 2.6
    y = CONTENT_TOP + 0.5
    for i, card in enumerate(cards):
        x = MARGIN + i * (w + gap)
        box(slide, x, y, w, h, fill=C.bg_navy)
        textbox(slide, x + 0.15, y + 0.2, w - 0.3, 0.4,
                [(card.get("head", ""), dict(size=11, bold=True, color=C.blue))])
        textbox(slide, x + 0.15, y + 0.7, w - 0.3, 1.0,
                [(str(card.get("big", "")), dict(size=28, bold=True, color=C.navy))])
        if card.get("note"):
            textbox(slide, x + 0.15, y + 1.8, w - 0.3, 0.7,
                    [(card["note"], dict(size=9.5, color=C.text_grey))])
    _note(slide, d)


def _table_slide(prs, d: dict):
    slide = _blank(prs)
    set_slide_title(slide, d.get("title", ""), d.get("subtitle"))
    header = d.get("header") or []
    rows = d.get("rows") or []
    n_rows = len(rows) + (1 if header else 0)
    if n_rows == 0:
        n_rows = 1
    widths = d.get("widths")
    shape = slide.shapes.add_table(
        n_rows, max(1, len(header)), Inches(MARGIN), Inches(CONTENT_TOP),
        Inches(CONTENT_W), Inches(min(5.5, 0.4 * n_rows)))
    table = shape.table
    if header:
        for c, h in enumerate(header):
            cell = table.cell(0, c)
            set_text(cell.text_frame, [str(h)], size=d.get("font_size", 11),
                     color=C.white)
            cell.fill.solid()
            cell.fill.fore_color.rgb = C.navy
    if widths:
        total = float(sum(widths))
        for c, w in enumerate(widths[:len(table.columns)]):
            table.columns[c].width = Emu(int(Inches(CONTENT_W * w / total)))
    font = d.get("font_size", 11)
    for r, row in enumerate(rows, start=1 if header else 0):
        is_total = d.get("total_row") and r == len(rows)
        for c in range(len(table.columns)):
            val = row[c] if c < len(row) else ""
            cell = table.cell(r, c)
            set_text(cell.text_frame,
                     [(str(val), dict(size=font, bold=bool(is_total)))])
            cell.fill.solid()
            cell.fill.fore_color.rgb = C.bg_white if r % 2 else C.bg_grey
    _note(slide, d)


_CHART_TYPES = {
    "column": XL_CHART_TYPE.COLUMN_CLUSTERED,
    "bar": XL_CHART_TYPE.BAR_CLUSTERED,
    "line": XL_CHART_TYPE.LINE,
    "pie": XL_CHART_TYPE.PIE,
}


def _chart_slide(prs, d: dict):
    slide = _blank(prs)
    set_slide_title(slide, d.get("title", ""), d.get("subtitle"))
    chart_type = _CHART_TYPES.get(d.get("chart_type", "column"),
                                  XL_CHART_TYPE.COLUMN_CLUSTERED)
    data = CategoryChartData()
    data.categories = [str(x) for x in (d.get("categories") or [])]
    for s in (d.get("series") or []):
        data.add_series(str(s.get("name", "")), s.get("values") or [])
    text_w = 3.0 if d.get("side_text") else 0.0
    chart_w = CONTENT_W - text_w
    shape = slide.shapes.add_chart(
        chart_type, Inches(MARGIN), Inches(CONTENT_TOP),
        Inches(chart_w), Inches(CONTENT_BOTTOM - CONTENT_TOP), data)
    chart = shape.chart
    chart.has_legend = len(d.get("series") or []) > 1
    if chart.has_legend:
        chart.legend.include_in_layout = False
    if d.get("side_text"):
        textbox(slide, MARGIN + chart_w + 0.2, CONTENT_TOP, text_w - 0.2,
                CONTENT_BOTTOM - CONTENT_TOP,
                [(d["side_text"], dict(size=10.5, color=C.text_grey, ls=1.1))])
    _note(slide, d)


def _asis_tobe_slide(prs, d: dict):
    slide = _blank(prs)
    set_slide_title(slide, d.get("title", ""), d.get("subtitle"))
    cols = [
        ("Как было", d.get("asis") or [], C.bg_grey, C.text),
        ("Что меняем", d.get("change") or [], C.bg_blue, C.text),
        ("Как станет", d.get("tobe") or [], C.bg_navy, C.text),
    ]
    gap = 0.25
    w = (CONTENT_W - gap * 2) / 3
    for i, (head, items, bg, color) in enumerate(cols):
        x = MARGIN + i * (w + gap)
        box(slide, x, CONTENT_TOP, w, CONTENT_BOTTOM - CONTENT_TOP, fill=bg)
        textbox(slide, x + 0.15, CONTENT_TOP + 0.15, w - 0.3, 0.4,
                [(head, dict(size=12, bold=True, color=C.navy))])
        textbox(slide, x + 0.15, CONTENT_TOP + 0.6, w - 0.3,
                CONTENT_BOTTOM - CONTENT_TOP - 0.75,
                [(str(x_), dict(size=10.5, bullet=True, ls=1.05, sa=4))
                 for x_ in items])
    _note(slide, d)


def _section_slide(prs, d: dict):
    slide = _blank(prs)
    box(slide, 0, 0, SLIDE_W, SLIDE_H, fill=C.navy)
    number = str(d.get("number", ""))
    if number:
        textbox(slide, MARGIN, 2.3, CONTENT_W, 1.0,
                [(number, dict(size=40, bold=True, color=C.cyan))])
    textbox(slide, MARGIN, 3.3, CONTENT_W, 1.0,
            [(d.get("title", ""), dict(size=26, bold=True, color=C.white, ls=1.0))])
    if d.get("subtitle"):
        textbox(slide, MARGIN, 4.4, CONTENT_W, 0.6,
                [(d["subtitle"], dict(size=13, color=C.grey_light))])


_BUILDERS = {
    "title": _title_slide,
    "content": _content_slide,
    "columns": _columns_slide,
    "kpi": _kpi_slide,
    "table": _table_slide,
    "chart": _chart_slide,
    "asis_tobe": _asis_tobe_slide,
    "section": _section_slide,
}

BUILDERS = _BUILDERS


def build_slide(prs, d: dict, first: bool = False):
    """Строит один слайд по описанию d. first=True => переиспользуем титул шаблона."""
    kind = d.get("type", "content")
    builder = _BUILDERS.get(kind)
    if builder is None:
        builder = _BUILDERS["content"]
    if kind == "title" and first:
        # титульный слайд шаблона уже открыт — заполняем его, а не создаём новый
        slide = prs.slides[0]
        for shp in list(slide.shapes):
            shp._element.getparent().remove(shp._element)
        _title_slide_into(slide, d)
        return slide
    return builder(prs, d)


def _title_slide_into(slide, d: dict):
    box(slide, 0, 0, SLIDE_W, 0.12, fill=C.navy)
    textbox(slide, MARGIN, 2.6, CONTENT_W, 1.1,
            [(d.get("title", ""), dict(size=28, bold=True, color=C.navy, ls=1.0))])
    if d.get("subtitle"):
        textbox(slide, MARGIN, 3.7, CONTENT_W, 0.6,
                [(d["subtitle"], dict(size=14, color=C.text_grey))])
    if d.get("meta"):
        textbox(slide, MARGIN, SLIDE_H - 0.75, CONTENT_W, 0.4,
                [(d["meta"], dict(size=10, color=C.text_muted))])
