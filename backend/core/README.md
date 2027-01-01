# VodaGPT.Слайд (Презентатор) — фабрика презентаций

Генератор корпоративных презентаций РВК: собирает `.pptx` из структурированных
данных по корпоративному шаблону. Два режима:

| Режим | Что делает | Когда использовать |
|---|---|---|
| **gen** | PPTX по JSON-спеке, любой состав слайдов | Любая презентация: продающая, аналитическая, отчётная, демо |
| **committee** | Шаблон + финмодель Excel + факты MD → колода для ИК/КомКпА | Защита бюджета, инвесткомитет, комитет по автоматизации |

Ядро — `src/run_factory.py`. Восстановлено по оригиналу
`projects/VodaGPT_Архитектура/source_slide/scripts/run_factory.py` и переработано:
фирменная палитра РВК, строгий порядок OOXML, мягкая деградация при отсутствии
слотов шаблона, автономный режим без LLM.

## Быстрый старт

```bash
cd projects/Слайд

# 1. Универсальный режим: любая презентация из JSON
python src/run_factory.py gen --spec examples/deck_demo.json --out out/deck.pptx

# 2. Комитетский режим: шаблон + финмодель + факты (без LLM)
python src/run_factory.py committee --config examples/config_committee.json \
    --no-llm --out out/committee

# 3. Проверка готовой колоды
python src/run_factory.py check out/deck.pptx

# 4. Визуальная проверка без LibreOffice
python src/render_png.py out/deck.pptx -o out/png --scale 1.4

# 5. Тесты
python -m unittest discover -s tests -v
```

Зависимости: `python-pptx>=1.0`, `openpyxl>=3.1`, `Pillow` (только для рендера).

## Режим gen: структура JSON

```json
{
  "deck_title": "Название колоды",
  "slides": [
    {"type": "title", "title": "...", "subtitle": "...", "meta": "..."},
    {"type": "content", "title": "...", "subtitle": "...", "items": ["...", "..."]},
    {"type": "columns", "title": "...", "columns": [
        {"head": "Заголовок", "items": ["...", "..."]}]},
    {"type": "kpi", "title": "...", "cards": [
        {"head": "Метрика", "big": "15 мин", "note": "пояснение"}]},
    {"type": "table", "title": "...", "header": ["A","B"], "rows": [["1","2"]]},
    {"type": "chart", "title": "...", "chart_type": "column",
        "categories": ["Q1","Q2"], "series": [{"name":"Ряд","values":[1,2]}]},
    {"type": "asis_tobe", "title": "...",
        "asis": ["..."], "change": ["..."], "tobe": ["..."]},
    {"type": "section", "number": "02", "title": "...", "subtitle": "..."}
  ]
}
```

Общие поля слайда: `title`, `subtitle`, `note` (мелкая сноска внизу).

### Типы слайдов

| Тип | Назначение | Обязательные поля |
|---|---|---|
| `title` | Титул | `title`; опц. `subtitle`, `meta` |
| `content` | Маркированный список, кегль подстраивается | `items` |
| `columns` | 2–4 колонки-блока | `columns[].head`, `.items` |
| `kpi` | Крупные KPI-карточки (до 4) | `cards[].big`; опц. `head`, `note` |
| `table` | Таблица с шапкой navy, итог жирным | `header`, `rows` |
| `chart` | Столбчатая / линейная / круговая | `categories`, `series` |
| `asis_tobe` | 3 колонки «как было / что меняем / как станет» | `asis`, `change`, `tobe` |
| `section` | Разделитель с номером | `number`, `title` |

### Опции таблицы
`widths` — веса ширин колонок (`[1.9, 1.0, 1.0]`), `font_size`, `total_row` (bool).

### Опции диаграммы
`chart_type`: `column` (по умолчанию) / `bar` / `line` / `pie`; `side_text` — текст справа от графика.

## Режим committee: входы

`config.json`:

```json
{
  "template": "путь/к/Шаблон_КомКпА_ИК_РВК.pptx",
  "finmodel": "путь/к/финмодель.xlsx",
  "facts":    "путь/к/факты.md",
  "llm_url":  "http://<ИИ-шлюз>:8001/v1",
  "llm_model": "qwen2.5-14b-instruct",
  "llm_timeout": 900
}
```

**Листы финмодели** (единственный источник чисел): `ВХОД`, `ГРАФИК`,
`КОМАНДА`, `БЮДЖЕТ`, `CF_ГК`, `CF_ЦР`, `СТОИМОСТЬ`, `КОМПАНИИ`.

**Разделы facts.md** (`## имя`): `title_line`, `summary_desc`, `goals[3]`,
`kpi[7]`, `pre_as_is[6]`, `pre_to_be[6]`, `solution_items[6]`, `effects[5|3]`,
`risks[6|2]`, `decisions[4]`, `appendix_a`, `appendix_b`.

Порядок работы: финмодель → WACC → NPV/PBP (расчёт фабрики по строке
«ИТОГО CF ПО ВСЕМ ВИДАМ») → тексты (LLM или парсер фактов) → факт-чек →
заполнение шаблона → `deck_filled.pptx` + `poyasnenie.md` + `factcheck.log`.

`--no-llm` — режим без модели: тексты берутся из `facts.md` как есть.
Если LLM недоступна в обычном режиме, фабрика сама откатывается на парсер
и пишет `WARNING` в лог — сборка не падает.

## Принципы (не нарушать)

1. **Палитра только фирменная:** `#243970`, `#1074B9`, `#EA222D` (+ белый,
   `#D2D2D2`, `#65B3E4`, `#A83338`). Запрещены `#003576`, `#0071BC`.
   Единственный источник — `src/rvk_style.py` (`class C`).
2. **Порядок `<a:p>`: `pPr` → `r` → `endParaRPr`.** Нарушение делает OOXML
   невалидным, и PowerPoint «теряет» абзац. `run_factory.py check` это ловит.
3. **`<a:bodyPr>` не трогать** — там автоподгонка шаблона; её изменение ломает вёрстку.
4. **Цифры — только из источника.** Всё, чего нет в финмодели/спеке, попадает
   в `factcheck.log` как WARNING.
5. **Стиль задаёт шаблон**, генератор только кладёт данные.

## Состав

```
projects/Слайд/
├── README.md                    # этот файл
├── docs/ПРИНЦИПЫ_колоды.md      # принципы шаблона и вёрстки
├── src/
│   ├── run_factory.py           # CLI: gen / committee / check
│   ├── deck_builder.py          # 8 типов слайдов
│   ├── rvk_style.py             # палитра + OOXML-хелперы
│   ├── committee.py             # комитетный режим (шаблон+Excel+факты)
│   ├── llm_client.py            # клиент контурной LLM (stdlib)
│   ├── verify.py                # автопроверка PPTX
│   ├── render_png.py            # рендер слайдов в PNG (PIL)
│   └── render_preview.py        # рендер геометрии в HTML
├── examples/
│   ├── deck_demo.json           # 9 слайдов, все типы
│   ├── config_committee.json    # конфиг комитетного режима
│   ├── facts_example.md         # пример фактов
│   └── finmodel_template.xlsx   # эталонная финмодель (8 листов)
├── tests/test_factory.py        # 10 автотестов
└── out/                         # результаты сборки
```

## Ограничения

- Схемы AS-IS/TO-BE картинками не рисуются: используйте `ais_tobe` с текстом
  либо вставляйте готовое изображение вручную.
- Один формат шаблона — 16:9, 13,33×7,5 дюйма. Другой размер слайда в шаблоне
  вызовет предупреждение в `check`.
- Word/PDF на входе не поддерживаются (это P2 по ТЗ Презентатора).
