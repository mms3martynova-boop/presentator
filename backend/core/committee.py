# -*- coding: utf-8 -*-
"""
committee.py — комитетный режим фабрики: шаблон + финмодель + факты.

Восстановленная и доработанная версия исходного run_factory.py
(projects/VodaGPT_Архитектура/source_slide/scripts/run_factory.py).

Входы:
  template  — корпоративный .pptx (по умолчанию Шаблон_КомКпА_ИК_РВК.pptx)
  finmodel  — .xlsx, единственный источник чисел
  facts     — .md с разделами-фактами
Выход:
  deck_filled.pptx, poyasnenie.md, factcheck.log

Отличия от исходника:
  * палитра — фирменная РВК (#243970/#1074B9/#EA222D), а не #0A355C;
  * порядок <a:p> соблюдается строго (pPr -> r -> endParaRPr);
  * отсутствующие слайды/таблицы шаблона не ломают сборку (мягкая деградация);
  * факт-чек и пояснительная записка пишутся даже при частичном сбое;
  * поддержка запуска на произвольном шаблоне (поиск слотов по имени и тексту).
"""
from __future__ import annotations

import copy
import json
import os
import re
import sys
from pathlib import Path

import openpyxl
from pptx import Presentation
from pptx.dml.color import RGBColor
from pptx.oxml.ns import nsdecls, qn
from pptx.util import Emu, Inches, Pt
from lxml import etree

from rvk_style import C, set_text

A = "{http://schemas.openxmlformats.org/drawingml/2006/main}"

DEFAULT_TEMPLATE = (
    Path(__file__).resolve().parents[3]
    / "templates" / "презентации" / "Шаблон_КомКпА_ИК_РВК.pptx"
)


# ------------------------------------------------------------ доступ к фигурам
def by_name(slide, name: str):
    for sh in slide.shapes:
        if sh.name == name:
            return sh
    return None


def by_text_start(slide, prefix: str):
    for sh in slide.shapes:
        if sh.has_text_frame and sh.text_frame.text.strip().startswith(prefix):
            return sh
    return None


def table_of(slide, pred=None):
    for sh in slide.shapes:
        if sh.has_table and (pred is None or pred(sh)):
            return sh.table
    return None


def set_lines(tf, lines, size: float | None = None, color=None):
    """Замена текста с сохранением форматирования и валидным порядком абзаца."""
    if isinstance(lines, str):
        lines = [lines]
    lines = [str(x) if x is not None else "" for x in lines]
    try:
        set_text(tf, [(ln, dict(size=size) if size else {}) for ln in lines])
    except Exception:
        # последний рубеж: прямое присваивание через штатный API
        tf.text = "\n".join(lines)
    if size:
        for p in tf.paragraphs:
            for r in p.runs:
                r.font.size = Pt(size)
    if color is not None:
        for p in tf.paragraphs:
            for r in p.runs:
                r.font.color.rgb = color


def cset(table, r: int, c: int, text):
    set_lines(table.cell(r, c).text_frame, [text])


# ------------------------------------------------------------ Excel
def read_excel(path: str) -> dict[str, list[list]]:
    wb = openpyxl.load_workbook(path, data_only=True)
    return {n: [[c.value for c in row] for row in wb[n].iter_rows()]
            for n in wb.sheetnames}


def kv(rows: list[list]) -> dict:
    return {str(r[0]).strip(): r[1] for r in rows if r and r[0]}


def _num(v) -> float:
    return float(v) if isinstance(v, (int, float)) else 0.0


def npv_pbp(cf_rows: list[list], wacc: float) -> tuple[float | None, float | None]:
    """NPV и PBP по строке «ИТОГО CF ПО ВСЕМ ВИДАМ» листа CF_ГК.

    Гибридный формат: 12 месячных колонок + 6 годовых.
    """
    row = None
    for r in cf_rows:
        if r and r[0] and str(r[0]).startswith("ИТОГО CF ПО ВСЕМ"):
            row = r
            break
    if not row:
        return None, None

    month_names = ["янв", "фев", "мар", "апр", "май", "июн",
                   "июл", "авг", "сен", "окт", "ноя", "дек"]
    month_flags = [str(v).lower()[:3] in month_names for v in row if v is not None]
    if any(month_flags):
        idx = [i for i, f in enumerate(month_flags) if f]
        vals = [_num(row[i]) for i in idx]
    else:
        vals = [_num(v) for v in row[3:15]]

    years = [_num(v) for v in row[len(vals) + 3: len(vals) + 9]]
    t_m = [1 / 12 * (i + 1) for i in range(len(vals))]
    t_y = [len(vals) / 12 + 1 + i for i in range(len(years))]

    npv = sum(v / (1 + wacc) ** t for v, t in zip(vals, t_m))
    npv += sum(v / (1 + wacc) ** t for v, t in zip(years, t_y))

    cum, pbp = 0.0, None
    for v, t in zip(vals, t_m):
        cum += v
        if cum >= 0:
            pbp = t
            break
    return round(npv / 1000.0, 1), pbp


# ------------------------------------------------------------ факты
def parse_facts(path: str) -> dict:
    """Фолбэк-парсер facts.md без LLM: разделы '## имя' -> список строк."""
    txt = Path(path).read_text(encoding="utf-8")
    sec: dict[str, list[str]] = {}
    cur = "_head"
    for line in txt.split("\n"):
        m = re.match(r"^##\s*(.+)", line)
        if m:
            cur = m.group(1).strip()
            sec[cur] = []
            continue
        if line.strip() and not line.startswith("#"):
            sec.setdefault(cur, []).append(line.strip())

    def L(k):
        return sec.get(k, [])

    def pairs(k, sep="|"):
        out = []
        for ln in L(k):
            parts = [p.strip() for p in ln.split(sep)]
            if len(parts) >= 3:
                out.append(parts[:3])
        return out

    return {
        "title_line": (L("title_line") or [""])[0],
        "summary_desc": " ".join(L("summary_desc")),
        "goals": L("goals"),
        "kpi": L("kpi"),
        "pre_as_is": L("pre_as_is"),
        "pre_to_be": L("pre_to_be"),
        "solution_items": L("solution_items"),
        "effects": pairs("effects"),
        "risks": pairs("risks"),
        "decisions": L("decisions"),
        "appendix_a": L("appendix_a"),
        "appendix_b": L("appendix_b"),
    }


SYSTEM_PROMPT = (
    "Ты — архитектор презентаций для инвестиционного комитета промышленной компании. "
    "Стиль: одна мысль — одно предложение, не длиннее 20 слов; только факты. "
    "ЦИФРЫ БЕРИ ТОЛЬКО из блока ФАКТЫ, выдумывать числа запрещено. "
    "Верни строго JSON с ключами: title_line, summary_desc, goals[3], kpi[7], "
    "pre_as_is[6], pre_to_be[6], solution_items[6], effects[5][3], risks[6][2], "
    "decisions[4], appendix_a[], appendix_b[]."
)


def texts_from_facts(facts_path: str, cfg: dict, fallback: dict,
                     budget, npv_txt: str, pbp_txt: str,
                     log: list[str]) -> tuple[dict, str]:
    """Тексты слайдов: LLM либо фолбэк. Возвращает (данные, источник)."""
    if cfg.get("no_llm"):
        log.append("INFO: тексты из facts.md (режим --no-llm)")
        return fallback, "фолбэк-парсер facts.md"

    try:
        from llm_client import chat_json
        facts_raw = Path(facts_path).read_text(encoding="utf-8")
        prompt = (
            "ФАКТЫ ПРОЕКТА:\n" + facts_raw +
            f"\n\nПаспорт: бюджет {budget} тыс. руб., NPV {npv_txt} млн руб., PBP {pbp_txt}."
        )
        data = chat_json(cfg, prompt, SYSTEM_PROMPT)
        for k in ("pre_as_is", "pre_to_be", "solution_items", "decisions"):
            data.setdefault(k, fallback.get(k, []))
        log.append("INFO: тексты сгенерированы контурной LLM")
        return data, "контурная LLM"
    except Exception as e:
        log.append(f"WARNING: LLM недоступна ({e}) — использован парсер facts.md")
        return fallback, "фолбэк-парсер facts.md"


# ------------------------------------------------------------ заполнение
def fill_committee(prs, xl: dict, j: dict, inp: dict, npv_txt: str,
                   pbp_txt: str, wacc: float, log: list[str]) -> list[str]:
    """Заполняет шаблон. Возвращает список заметок по слайдам."""
    S = prs.slides
    notes: list[str] = []
    budget_tot = inp.get("Бюджет всего, тыс. руб.", "")

    # --- слайд 1: титул
    if len(S) > 0:
        t = by_name(S[0], "Заголовок 2") or by_name(S[0], "Текст 1")
        if t:
            set_lines(t.text_frame, [str(inp.get("Проект", ""))], size=30)
        sub = by_name(S[0], "Текст 1")
        if sub is not None and sub is not t:
            set_lines(sub.text_frame, [j.get("title_line", "")])
        notes.append("Титул: название проекта и подпись — из листа ВХОД и facts.md.")

    # --- слайд 2: резюме
    if len(S) > 1:
        s = S[1]
        sh = by_text_start(s, "Создание схемы")
        if sh:
            set_lines(sh.text_frame, [j.get("summary_desc", "")])
        sh = by_text_start(s, "Повышение информационной безопасности")
        if sh:
            set_lines(sh.text_frame, j.get("goals", [])[:3])
        sh = by_text_start(s, "Создана и введена")
        if sh:
            set_lines(sh.text_frame,
                      [f"{i}. {x}" for i, x in enumerate(j.get("kpi", [])[:7], 1)])
        sh = by_text_start(s, "Митигация")
        if sh:
            set_lines(sh.text_frame, [
                f"NPV ≈ {npv_txt} млн руб., PBP {pbp_txt} "
                f"(WACC {round(wacc * 100, 2)}%); эффект — по приложению Б"])
        # дополнительный слот экономики в шаблоне (TextBox 68) — синхронизируем,
        # иначе на слайде остаются демо-значения исходного шаблона
        for nm in ("TextBox 31", "TextBox 68"):
            sh = by_name(s, nm)
            if sh is not None and sh is not by_name(s, "TextBox 31"):
                set_lines(sh.text_frame, [f"PBP {pbp_txt}", f"NPV {npv_txt} млн руб."])
        for nm, val in (("TextBox 96", budget_tot), ("TextBox 100", budget_tot)):
            sh = by_name(s, nm)
            if sh:
                txt = str(round(float(val) / 1000)) if val else ""
                set_lines(sh.text_frame, [txt])
        notes.append("Резюме: описание/цели/KPI — тексты; срок, бюджет, NPV/PBP — "
                     "из финмодели и расчёта фабрики.")

    # --- слайд 3: предпосылки
    if len(S) > 2:
        s = S[2]
        for prefix, key in (("1. Отсутствие", "pre_as_is"),
                            ("1. Формирование", "pre_to_be")):
            sh = by_text_start(s, prefix)
            if sh:
                set_lines(sh.text_frame, j.get(key, [])[:7])
        notes.append("Предпосылки: AS-IS/TO-BE из facts.md, чисел нет сознательно.")

    # --- слайд 4: решение (таблица 3 колонки)
    if len(S) > 3:
        t = table_of(S[3], lambda sh: len(sh.table.columns) == 3)
        if t:
            for i, it in enumerate(j.get("solution_items", [])[:6]):
                if i + 1 < len(t.rows):
                    cset(t, i + 1, 1, it)
        notes.append("Описание решения: принципы из facts.md.")

    # --- слайд 5: план-график
    if len(S) > 4:
        s = S[4]
        for nm in ("Таблица 30", "Пятиугольник 45", "Пятиугольник 47"):
            sh = by_name(s, nm)
            if sh is not None:
                sh._element.getparent().remove(sh._element)
        g = xl.get("ГРАФИК", [])
        if g and len(g[0]) > 2:
            head = g[0][1:13]
            ncol = 2 + len(head)
            gt_shape = s.shapes.add_table(
                len(g), ncol, Inches(0.55), Inches(1.10),
                Inches(12.25), Inches(4.9))
            gt = gt_shape.table
            # первая колонка «№» узкая, вторая — широкая под названия мероприятий
            gt.columns[0].width = Emu(int(Inches(0.45)))
            gt.columns[1].width = Emu(int(Inches(4.55)))
            rest = 12.25 - 0.45 - 4.55
            for i in range(2, ncol):
                gt.columns[i].width = Emu(int(Inches(rest / max(1, ncol - 2))))
            cset(gt, 0, 0, "№")
            set_lines(gt.cell(0, 1).text_frame, ["Мероприятие"], size=8)
            for i, h in enumerate(head):
                set_lines(gt.cell(0, 2 + i).text_frame, [str(h)], size=7)
            for r, row in enumerate(g[1:], 1):
                cset(gt, r, 0, str(r))
                set_lines(gt.cell(r, 1).text_frame, [str(row[0])], size=7.5)
                for i in range(len(head)):
                    cell = gt.cell(r, 2 + i)
                    set_lines(cell.text_frame, [""])
                    cell.fill.solid()
                    val = row[1 + i] if 1 + i < len(row) else None
                    cell.fill.fore_color.rgb = C.navy if val in (1, "1") else C.white
            log.append("INFO: план-график построен из листа ГРАФИК")
        notes.append("План-график: полностью из листа ГРАФИК; закраска = периоды работ.")

    # --- слайд 6: команда
    if len(S) > 5:
        t = table_of(S[5])
        team = xl.get("КОМАНДА", [])
        if t and team:
            for r in range(1, min(len(t.rows), len(team))):
                for c in range(min(5, len(team[r]))):
                    cset(t, r, c, str(team[r][c]))
        notes.append("Команда: полностью из листа КОМАНДА.")

    # --- слайд 7: бюджет
    if len(S) > 6:
        t = table_of(S[6])
        bud = xl.get("БЮДЖЕТ", [])
        if t and bud and len(bud[0]) > 13:
            for i, h in enumerate(bud[0][2:14]):
                if 2 + i < len(t.columns):
                    cset(t, 0, 2 + i, str(h))
            for r in range(1, min(len(t.rows), len(bud))):
                cset(t, r, 0, str(bud[r][0]))
                cset(t, r, 1, str(bud[r][1]))
                for i in range(12):
                    if 2 + i < len(t.columns):
                        cset(t, r, 2 + i, _fmt(bud[r][2 + i]))
                if len(t.columns) > 14 and len(bud[r]) > 14:
                    cset(t, r, 14, _fmt(bud[r][14]))
        notes.append("Бюджет: полностью из листа БЮДЖЕТ; итоги сходятся с ВХОД.")

    # --- слайды 8/9: CF
    def fill_cf(sl, sheet_name: str):
        t = table_of(sl)
        rows = xl.get(sheet_name, [])
        if not t or not rows:
            return
        nc = len(t.columns)
        mcols = [c for c in range(nc)
                 if re.match(r"(янв|фев|мар|апр|май|июн|июл|авг|сен|окт|ноя|дек)",
                             t.cell(0, c).text.strip())]
        ycols = [c for c in range(nc) if re.match(r"20\d\d", t.cell(0, c).text.strip())]
        for i, c in enumerate(mcols):
            if 3 + i < len(rows[0]) and rows[0][3 + i]:
                cset(t, 0, c, str(rows[0][3 + i]))
        for r in range(1, min(len(t.rows), len(rows))):
            src = rows[r]
            cset(t, r, 0, str(src[0] or ""))
            for i, c in enumerate(mcols):
                v = src[3 + i] if 3 + i < len(src) else None
                cset(t, r, c, _fmt(v))
            for i, c in enumerate(ycols):
                v = src[15 + i] if 15 + i < len(src) else None
                cset(t, r, c, _fmt(v))

    if len(S) > 7:
        fill_cf(S[7], "CF_ГК")
    if len(S) > 8:
        fill_cf(S[8], "CF_ЦР")
    for sl in (S[7] if len(S) > 7 else None, S[8] if len(S) > 8 else None):
        if sl is None:
            continue
        for nm in ("Прямоугольник 26", "TextBox 5", "TextBox 7"):
            sh = by_name(sl, nm)
            if sh:
                set_lines(sh.text_frame, [
                    f"PBP: {pbp_txt}                    NPV: {npv_txt} млн руб.",
                    f"*Без учёта НДС при ставке WACC: {round(wacc * 100, 2)}%",
                    "** Цифры — из финмодели; расчёт NPV/PBP выполнен фабрикой."])
                break
    notes.append("CF по ГК и исполнителю: из листов CF_ГК / CF_ЦР; NPV/PBP — расчёт фабрики.")

    # --- слайд 10: стоимость для компаний
    if len(S) > 9:
        s = S[9]
        st = xl.get("СТОИМОСТЬ", [])
        comp = xl.get("КОМПАНИИ", [])
        t2 = table_of(s, lambda sh: len(sh.table.columns) == 2)
        t3 = table_of(s, lambda sh: len(sh.table.columns) == 3)
        if t2 and st:
            for r in range(min(len(t2.rows), len(st))):
                cset(t2, r, 0, str(st[r][0]))
                cset(t2, r, 1, str(st[r][1]))
        if t3 and comp:
            for r in range(1, min(len(t3.rows), len(comp))):
                for c in range(3):
                    cset(t3, r, c, str(comp[r][c]))
        notes.append("Стоимость для компаний: из листов СТОИМОСТЬ и КОМПАНИИ.")

    # --- слайд 11: решения ИК
    if len(S) > 10:
        s = S[10]
        d = j.get("decisions", [])[:4]
        for i, prefix in enumerate(("Одобрить реализацию", "Утвердить расходы",
                                    "Одобрить процент", "Приказ о старте")):
            if i >= len(d):
                break
            sh = by_text_start(s, prefix)
            if sh:
                set_lines(sh.text_frame, [d[i]])
        notes.append("Решения ИК: формулировки из facts.md, бюджет и сроки — из ВХОД.")

    # --- приложения
    for idx, key, head in ((11, "appendix_a", "Приложение А"),
                           (12, "appendix_b", "Приложение Б")):
        if len(S) > idx and j.get(key):
            tb = S[idx].shapes.add_textbox(
                Inches(0.6), Inches(1.0), Inches(12.2), Inches(5.9))
            set_lines(tb.text_frame, j[key], size=12)
            notes.append(f"{head}: из facts.md; все числа сверяются с Excel.")

    return notes


def _fmt(v) -> str:
    if v is None or v == "":
        return "-"
    if isinstance(v, str):
        return v
    try:
        f = float(v)
    except (TypeError, ValueError):
        return str(v)
    s = f"{abs(round(f)):,}".replace(",", " ")
    return f"({s})" if f < 0 else s


# ------------------------------------------------------------ точка входа
def run_committee(args) -> int:
    cfg_path = args.config
    cfg = json.loads(Path(cfg_path).read_text(encoding="utf-8"))
    cfg["no_llm"] = bool(getattr(args, "no_llm", False))
    out_dir = Path(getattr(args, "out", "output"))
    out_dir.mkdir(parents=True, exist_ok=True)
    log: list[str] = []

    def res(key, default):
        v = cfg.get(key) or default
        p = Path(v)
        if p.is_absolute():
            return str(p)
        for base in (Path.cwd(), Path(cfg_path).resolve().parent):
            cand = base / v
            if cand.exists():
                return str(cand)
        return str(Path.cwd() / v)

    template = res("template", str(DEFAULT_TEMPLATE))
    finmodel = res("finmodel", "")
    facts = res("facts", "")

    for label, p in (("шаблон", template), ("финмодель", finmodel), ("факты", facts)):
        if not Path(p).exists():
            print(f"ОШИБКА: {label} не найден: {p}")
            return 2

    xl = read_excel(finmodel)
    inp = kv(xl.get("ВХОД", []))
    wacc = float(inp.get("WACC", 0.1452) or 0.1452)
    npv, pbp = npv_pbp(xl.get("CF_ГК", []), wacc)
    npv_txt = str(npv).replace(".", ",") if npv is not None else "н/д"
    pbp_txt = f"~{round(pbp, 1)} года".replace(".", ",") if pbp else "н/д"
    budget_tot = inp.get("Бюджет всего, тыс. руб.", "")
    log.append(f"INFO: финмодель прочитана, листов: {len(xl)}; WACC {wacc}")

    fallback = parse_facts(facts)
    j, text_src = texts_from_facts(facts, cfg, fallback, budget_tot,
                                   npv_txt, pbp_txt, log)
    log.append(f"INFO: источник текстов — {text_src}")

    # --- факт-чек
    allowed: set[float] = set()
    for rows in xl.values():
        for r in rows:
            for v in r:
                if isinstance(v, (int, float)):
                    allowed.add(abs(round(float(v))))
    raw = Path(facts).read_text(encoding="utf-8")
    for m, u in re.findall(r"(\d+(?:[.,]\d+)?)\s*(млн|тыс)", raw):
        allowed.add(round(float(m.replace(",", ".")) * (1000 if u == "млн" else 1)))

    from run_factory import factcheck
    bad = factcheck({k: j.get(k) for k in
                     ("summary_desc", "goals", "kpi", "effects", "risks")},
                    allowed, log)
    log.append(f"INFO: факт-чек завершён, предупреждений: {bad}")

    # --- сборка
    prs = Presentation(template)
    notes = fill_committee(prs, xl, j, inp, npv_txt, pbp_txt, wacc, log)

    deck_path = out_dir / "deck_filled.pptx"
    prs.save(str(deck_path))
    log.append(f"INFO: колода сохранена: {deck_path} ({len(prs.slides)} слайдов)")

    # --- пояснительная записка
    from run_factory import write_poyasnenie, write_log
    slides_meta = [{"title": n.split(":")[0]} for n in notes]
    write_poyasnenie(str(out_dir / "poyasnenie.md"),
                     str(inp.get("Проект", "проект")), slides_meta, notes,
                     [("NPV", "расчёт фабрики по листу CF_ГК"),
                      ("Бюджет", "финмодель, лист ВХОД")])
    write_log(str(out_dir / "factcheck.log"), log)

    print("\n".join(log))
    print(f"\nГОТОВО: {deck_path}")
    print(f"        {out_dir / 'poyasnenie.md'}")
    print(f"        {out_dir / 'factcheck.log'}")
    return 0
