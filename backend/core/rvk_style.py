# -*- coding: utf-8 -*-
"""
rvk_style.py — единый источник палитры и OOXML-хелперов для генератора «Слайд».

Правило палитры РВК (брендбук, стр. 17-18):
  основные: #243970 (navy), #1074B9 (blue), #EA222D (red)
  доп.:     #FFFFFF, #D2D2D2, #65B3E4, #A83338
НИКОГДА: #003576, #0071BC — это НЕ фирменные цвета.

Ключевой принцип вставки текста: НЕ трогать <a:bodyPr> (автоподгонку шаблона)
и соблюдать порядок детей абзаца: <a:pPr> -> <a:r> -> <a:endParaRPr>.
Нарушение порядка делает OOXML невалидным, и PowerPoint «теряет» абзац.
"""
from __future__ import annotations

import copy
from xml.sax.saxutils import escape

from lxml import etree
from pptx.dml.color import RGBColor
from pptx.enum.shapes import MSO_SHAPE
from pptx.enum.text import MSO_ANCHOR, PP_ALIGN
from pptx.oxml.ns import nsdecls, qn
from pptx.util import Emu, Pt

EMU = 914400


# --------------------------------------------------------------- палитра
class C:
    """Фирменная палитра РВК. Единственный источник цвета в проекте."""

    navy = RGBColor(0x24, 0x39, 0x70)
    blue = RGBColor(0x10, 0x74, 0xB9)
    red = RGBColor(0xEA, 0x22, 0x2D)
    white = RGBColor(0xFF, 0xFF, 0xFF)
    grey_light = RGBColor(0xD2, 0xD2, 0xD2)
    cyan = RGBColor(0x65, 0xB3, 0xE4)
    red_dark = RGBColor(0xA8, 0x33, 0x38)

    # рабочие оттенки (не брендбук, а нейтральная типографика)
    text = RGBColor(0x33, 0x33, 0x33)
    text_grey = RGBColor(0x55, 0x55, 0x55)
    text_muted = RGBColor(0x8C, 0x8C, 0x8C)
    dark = RGBColor(0x1A, 0x1A, 0x1A)
    line = RGBColor(0xC3, 0xCE, 0xDB)

    # подложки блоков
    bg_navy = RGBColor(0xE7, 0xEA, 0xF2)
    bg_blue = RGBColor(0xE8, 0xF1, 0xFA)
    bg_grey = RGBColor(0xF2, 0xF4, 0xF7)
    bg_white = RGBColor(0xFD, 0xFE, 0xFF)

    # запрещённые (для проверки в тестах)
    FORBIDDEN = {RGBColor(0x00, 0x35, 0x76), RGBColor(0x00, 0x71, 0xBC)}


LANG = "ru-RU"
FONT = "Arial"


# ------------------------------------------------------------ OOXML ядро
def _rpr(size: float, bold: bool = False, color: RGBColor = C.dark,
         italic: bool = False) -> str:
    b = 1 if bold else 0
    i = 1 if italic else 0
    return (
        f'<a:rPr lang="{LANG}" sz="{int(round(size * 100))}" b="{b}" i="{i}" dirty="0">'
        f'<a:solidFill><a:srgbClr val="{str(color)}"/></a:solidFill>'
        f'<a:latin typeface="{FONT}"/><a:cs typeface="{FONT}"/>'
        f'</a:rPr>'
    )


def set_text(tf, lines, size: float = 10, color: RGBColor = C.text,
             ls: float = 0.95, sa: float = 2, align=PP_ALIGN.LEFT,
             bullet: bool = False):
    """Полная замена текста с валидным порядком pPr -> r -> endParaRPr.

    lines: list[str] либо list[(text, {опции})].
    Опции: size, bold, color, ls (межстрочный), sa (отступ после),
           bullet, align, italic.
    ВАЖНО: bodyPr (автоподгонка) не трогаем никогда — иначе ломается вёрстка шаблона.
    """
    txBody = tf._txBody
    for p in list(txBody.findall(qn("a:p"))):
        txBody.remove(p)

    if not lines:
        lines = [("", {})]

    for item in lines:
        text, o = (item if isinstance(item, tuple) else (item, {}))
        sz = o.get("size", size)
        b = o.get("bold", False)
        it = o.get("italic", False)
        col = o.get("color", color)
        l_sp = o.get("ls", ls)
        s_after = o.get("sa", sa)
        bl = o.get("bullet", bullet)
        al = o.get("align", align)

        algn = {PP_ALIGN.LEFT: "l", PP_ALIGN.CENTER: "ctr",
                PP_ALIGN.RIGHT: "r", PP_ALIGN.JUSTIFY: "just"}.get(al, "l")

        if bl:
            ppr = (f'<a:pPr marL="171450" indent="-171450" algn="{algn}">'
                   '<a:buFont typeface="Arial"/><a:buChar char="\u2022"/>')
        else:
            ppr = f'<a:pPr marL="0" indent="0" algn="{algn}"><a:buNone/>'

        ppr += (f'<a:lnSpc><a:spcPct val="{int(l_sp * 100000)}"/></a:lnSpc>'
                f'<a:spcBef><a:spcPts val="0"/></a:spcBef>'
                f'<a:spcAft><a:spcPts val="{int(s_after * 100)}"/></a:spcAft></a:pPr>')

        xml = (f'<a:p {nsdecls("a")}>{ppr}'
               f'<a:r>{_rpr(sz, b, col, it)}<a:t xml:space="preserve">{escape(text)}</a:t></a:r>'
               f'<a:endParaRPr lang="{LANG}" sz="{int(round(sz * 100))}" dirty="0"/></a:p>')
        txBody.append(etree.fromstring(xml))

    tf.word_wrap = True


def replace_text_keep_format(tf, lines):
    """Замена текста с наследованием форматирования ПЕРВОГО run исходного абзаца.

    Используется, когда нужно сохранить обрезку/стиль плейсхолдера шаблона.
    Порядок детей абзаца выдерживается: pPr -> r -> endParaRPr (run вставляется
    ПЕРЕД endParaRPr, а не после — иначе PowerPoint теряет абзац).
    """
    txBody = tf._txBody
    paras = txBody.findall(qn("a:p"))
    if not paras:
        set_text(tf, lines)
        return

    proto = paras[0]
    ppr = proto.find(qn("a:pPr"))
    rpr = None
    for r in proto.findall(qn("a:r")):
        rpr = r.find(qn("a:rPr"))
        if rpr is not None:
            break
    epr = proto.find(qn("a:endParaRPr"))

    ppr_xml = etree.tostring(ppr, encoding="unicode") if ppr is not None else ""
    rpr_xml = etree.tostring(rpr, encoding="unicode") if rpr is not None else ""
    epr_xml = etree.tostring(epr, encoding="unicode") if epr is not None else ""

    for p in paras:
        txBody.remove(p)

    if not lines:
        lines = [""]

    for item in lines:
        text = item[0] if isinstance(item, tuple) else item
        xml = (f'<a:p {nsdecls("a")}>{ppr_xml}'
               f'<a:r>{rpr_xml}<a:t xml:space="preserve">{escape(text)}</a:t></a:r>'
               f'{epr_xml}</a:p>')
        txBody.append(etree.fromstring(xml))


# ------------------------------------------------------------ фигуры
def box(slide, x, y, w, h, fill=None, line=None, line_w: float = 0.75,
        shape=MSO_SHAPE.RECTANGLE, radius=None):
    sh = slide.shapes.add_shape(shape, Emu(int(x * EMU)), Emu(int(y * EMU)),
                                Emu(int(w * EMU)), Emu(int(h * EMU)))
    if fill is None:
        sh.fill.background()
    else:
        sh.fill.solid()
        sh.fill.fore_color.rgb = fill
    if line is None:
        sh.line.fill.background()
    else:
        sh.line.color.rgb = line
        sh.line.width = Pt(line_w)
    sh.shadow.inherit = False
    tf = sh.text_frame
    tf.word_wrap = True
    tf.margin_left = Emu(64008)
    tf.margin_right = Emu(54864)
    tf.margin_top = Emu(36576)
    tf.margin_bottom = Emu(27432)
    if radius is not None:
        try:
            sh.adjustments[0] = radius
        except Exception:
            pass
    return sh


def filled(slide, x, y, w, h, fill, lines, size: float = 10, color=C.white,
           anchor=MSO_ANCHOR.TOP, line=None, shape=MSO_SHAPE.RECTANGLE,
           ls: float = 0.95, sa: float = 2, radius=None):
    sh = box(slide, x, y, w, h, fill=fill, line=line, shape=shape, radius=radius)
    set_text(sh.text_frame, lines, size=size, color=color, ls=ls, sa=sa)
    sh.text_frame.vertical_anchor = anchor
    return sh


def textbox(slide, x, y, w, h, lines, size: float = 10, color=C.text,
            anchor=MSO_ANCHOR.TOP, ls: float = 0.95, sa: float = 2):
    tb = slide.shapes.add_textbox(Emu(int(x * EMU)), Emu(int(y * EMU)),
                                  Emu(int(w * EMU)), Emu(int(h * EMU)))
    tf = tb.text_frame
    tf.word_wrap = True
    tf.margin_left = Emu(27432)
    tf.margin_right = Emu(18288)
    tf.margin_top = Emu(0)
    tf.margin_bottom = Emu(0)
    set_text(tf, lines, size=size, color=color, ls=ls, sa=sa)
    tf.vertical_anchor = anchor
    return tb


# ------------------------------------------------------- шапка слайда
def find_title_placeholder(slide):
    """Заголовок слайдов 2-11 шаблона — плейсхолдер 'Текст 1' (idx=11, BODY),
    а НЕ TITLE. На слайде 1 заголовок — 'Заголовок 2' (idx=0).
    Проверяем оба имени, иначе кажется, что заголовка нет."""
    candidates = []
    for sh in slide.placeholders:
        idx = sh.placeholder_format.idx
        if sh.name == "Заголовок 2" or idx == 0:
            return sh
        if idx == 11 or sh.name == "Текст 1":
            candidates.append(sh)
    return candidates[0] if candidates else None


def set_slide_title(slide, title: str, sub: str | None = None,
                    max_w: float = 10.3, base_size: float = 17.0):
    """Заголовок через плейсхолдер шаблона (сохраняет логотип и линию макета).

    Если плейсхолдер не найден — рисуем свой текстовый блок.
    """
    ph = find_title_placeholder(slide)
    if ph is not None and ph.has_text_frame:
        sz = base_size
        while sz > 11.0 and len(title) * sz * 0.52 / 72 > max_w:
            sz -= 0.5
        try:
            replace_text_keep_format(ph.text_frame, [title])
            for p in ph.text_frame.paragraphs:
                for r in p.runs:
                    r.font.size = Pt(sz)
                    r.font.bold = True
                    r.font.name = FONT
                    r.font.color.rgb = C.navy
        except Exception:
            set_text(ph.text_frame, [(title, dict(size=sz, bold=True, color=C.navy))])
        ph_top = Emu(ph.top) if ph.top is not None else Emu(0)
    else:
        textbox(slide, 0.42, 0.13, max_w, 0.66,
                [(title, dict(size=base_size, bold=True, color=C.navy))],
                anchor=MSO_ANCHOR.MIDDLE, ls=1.0)

    if sub:
        textbox(slide, 0.42, 0.86, 12.3, 0.26,
                [(sub, dict(size=10.0, color=C.text_muted))], ls=1.0)


def section_head(slide, x, y, w, label, color=C.blue):
    box(slide, x, y + 0.05, 0.06, 0.16, fill=color)
    textbox(slide, x + 0.12, y, w, 0.26,
            [(label, dict(size=9.8, bold=True, color=color))])


def clone_slide(prs, src_index: int):
    """Клонирует слайд шаблона вместе с его фигурами (для типовых макетов)."""
    src = prs.slides[src_index]
    layout = src.slide_layout
    new = prs.slides.add_slide(layout)
    for shp in list(new.shapes):
        shp._element.getparent().remove(shp._element)
    for shp in src.shapes:
        new.shapes._spTree.append(copy.deepcopy(shp._element))
    return new


def delete_slide(prs, index: int):
    """Удаляет слайд по индексу (через id-список презентации).

    Корректно снимает связь slide part с presentation part, иначе PowerPoint
    ругается на «повреждённый файл» при открытии.
    """
    sldIdLst = prs.slides._sldIdLst
    ids = list(sldIdLst)
    if index < 0 or index >= len(ids):
        return
    sldId = ids[index]
    rId = sldId.get(qn("r:id"))
    prs.part.drop_rel(rId)
    sldIdLst.remove(sldId)
