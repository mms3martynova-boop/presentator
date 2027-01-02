import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { api } from '../api.js'
import ThemePicker from '../components/ThemePicker.jsx'
import AiCommandPanel from '../components/AiCommandPanel.jsx'
import { analyzeRequest, recommend, VIZ_LABELS } from '../lib/advisor.js'
import { splitText } from '../lib/content.js'
import { validateBullets } from '../lib/bullets.js'
import { deckSlideToSpec, parseDeckSlides, validateDeckSlides } from '../lib/deckGenerator.js'

const FAST_MODE_MAX_SLIDES = 5
const INITIAL_FORM = {
  title: '',
  text: '',
  slidesCount: 8,
  language: 'ru',
  audience: '',
  tone: '',
  theme: { templateId: 'default', templateVersionId: null },
  wantPdf: false,
  fastMode: false,
  slidesJson: '',
  deckMode: false,
  deckJson: '',
  deckOptions: { page_numbers: false, footer_text: '', generate_preview: true },
}

const CHART_KINDS = new Set(['bar', 'column', 'line', 'pie'])

const TEST_PRESENTATION_TEXT = `Жизненный цикл генерации
Запрос: Пользователь отправляет описание и ID шаблона.
LLM: Генерирует структуру (план) и тексты слайдов.
AI Advisor: Предлагает тип визуализации для каждого блока.
Генератор: Рендерит PPTX на основе шаблона.
Конвертер: LibreOffice превращает PPTX в PDF.
Хранение: Файл сохраняется в MinIO, статус пишется в БД.

Кейс 1: Автоматическое распределение контента
Входные данные: Текстовый документ на 5000 слов (отчет за квартал).
Решение: Система автоматически разбивает на смысловые блоки.
Результат: Презентация из 18 слайдов, где каждый слайд содержит только ключевые тезисы.
Пример данных: Фрагмент текста: «Выручка выросла на 15%... Основные драйверы роста... Риски на следующий квартал...»

Кейс 2: Подбор визуализации (AI Visual Advisor)
Вход: Сырые данные о продажах по месяцам (CSV).
Анализ: AI Advisor видит временной ряд.
Рекомендация: Линейный график (динамика) + Столбчатая диаграмма (абсолютные значения).
Данные: Январь: 100, Февраль: 120, Март: 90, Апрель: 150.

Интеграция с внешними ИИ-агентами (MCP)
Протокол: MCP over Streamable HTTP.
Агент получает доступ к инструменту generate_presentation.
Сценарий: Агент анализирует Slack-переписку → формирует резюме → вызывает «Презентатор» для создания отчета.

Работа с корпоративными шаблонами
Загрузка пользовательских PPTX шаблонов.
Версионирование: история изменений стилей.
Автоматическое применение: цвета, шрифты, логотипы подтягиваются из мастер-слайда.

Метрики эффективности
⚡ Скорость: Генерация 15 слайдов занимает ~2 минуты (против 2–3 часов вручную).
📐 Качество: 100% соответствие корпоративному стилю.
🤖 Масштабируемость: Поддержка одновременной обработки 50+ задач через очередь Redis.

План развития (Roadmap)
Q1: Внедрение RAG для поиска данных внутри презентации перед генерацией.
Q2: Поддержка анимации и переходов (ограничено форматом PPTX).
Q3: Интеграция с BI-системами (PowerBI, Tableau) для выгрузки графиков.
Q4: Обучение модели на корпоративных данных для улучшения промптов.`

function validateChart(slideNumber, chart) {
  if (!chart || typeof chart !== 'object' || Array.isArray(chart)) {
    return `Слайд ${slideNumber}: поле chart должно быть объектом`
  }
  if (chart.kind !== undefined && !CHART_KINDS.has(chart.kind)) {
    return `Слайд ${slideNumber}: поле chart.kind должно быть bar, column, line или pie`
  }
  if (!Array.isArray(chart.categories) || chart.categories.length === 0 || chart.categories.some((category) => typeof category !== 'string' || !category.trim())) {
    return `Слайд ${slideNumber}: поле chart.categories должно быть непустым списком названий`
  }
  if (!Array.isArray(chart.series) || chart.series.length === 0) {
    return `Слайд ${slideNumber}: поле chart.series должно быть непустым списком`
  }
  for (const [seriesIndex, series] of chart.series.entries()) {
    if (!series || typeof series !== 'object' || typeof series.name !== 'string' || !series.name.trim()) {
      return `Слайд ${slideNumber}: поле chart.series[${seriesIndex}].name обязательно`
    }
    if (!Array.isArray(series.values) || series.values.length !== chart.categories.length || series.values.some((value) => typeof value !== 'number' || !Number.isFinite(value))) {
      return `Слайд ${slideNumber}: chart.series[${seriesIndex}].values должен содержать числа по одному на каждую категорию`
    }
  }
  return null
}

function validateSlides(slides) {
  for (const [index, slide] of slides.entries()) {
    const slideNumber = index + 1
    if (!slide || typeof slide !== 'object' || Array.isArray(slide)) {
      return `Слайд ${slideNumber} должен быть объектом`
    }
    if (slide.chart !== undefined) {
      const chartError = validateChart(slideNumber, slide.chart)
      if (chartError) return chartError
    }
    if (slide.bullets !== undefined && slide.bullets !== null) {
      const bulletsError = validateBullets(slideNumber, slide.bullets)
      if (bulletsError) return bulletsError
    }
    if (slide.type === 'chart' && slide.chart === undefined) {
      return `Слайд ${slideNumber}: для type "chart" нужно передать поле chart`
    }
  }
  return null
}

function parseSlides(raw) {
  if (!raw.trim()) return { slides: null }
  try {
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) {
      return { error: 'Структурированные данные должны быть списком слайдов в формате JSON' }
    }
    const validationError = validateSlides(parsed)
    if (validationError) return { error: validationError }
    return { slides: parsed }
  } catch {
    return { error: 'Структурированные данные должны быть корректным JSON' }
  }
}

function previewOutline(form) {
  if (form.deckMode) return deckPreviewOutline(form.deckJson)
  const { slides } = parseSlides(form.slidesJson)
  if (slides) return slides
  if (form.text.trim()) {
    const max = form.fastMode ? FAST_MODE_MAX_SLIDES : 40
    const remaining = Math.max(Number(form.slidesCount) - 0, 1)
    return splitText(form.text.trim(), Math.min(remaining, max))
  }
  return []
}

function deckPreviewOutline(raw) {
  const { slides, error } = parseDeckSlides(raw)
  if (error || !slides) return []
  return slides.map((slide, index) => {
    try {
      return deckSlideToSpec(slide)
    } catch {
      return { title: `Слайд ${index + 1}`, bullets: [] }
    }
  })
}

const TEST_STRUCTURED_SLIDES = [
  { title: 'Показатели по регионам', type: 'table', table: { headers: ['Регион', 'Абоненты', 'Объём, тыс. м³'], rows: [['Тверь', '128 000', '340'], ['Ростов', '96 500', '280']] } },
  {
  title: 'Ключевые итоги года',
  type: 'bullets',
  bullets: [
    'Филиальная сеть',
    { text: 'присоединено 12 новых филиалов', level: 2 },
    { text: 'открыты точки в 3 регионах', level: 2 },
    'Платёжная дисциплина',
    { text: 'собранность выросла до 98%', level: 2 },
    { text: 'дебиторка снижена на 18%', level: 2 },
    'Клиентский сервис',
    {
      text: 'личный кабинет для юрлиц',
      level: 2,
      children: [
        { text: 'онлайн-показания счётчиков', level: 3 },
        { text: 'автосписание по счётчикам', level: 3 },
      ],
    },
  ],
},
  { title: 'Динамика обслуживания', type: 'chart', chart: { kind: 'bar', categories: ['2023', '2024', '2025'], series: [{ name: 'Заявки', values: [120, 145, 160] }, { name: 'Выполнено', values: [110, 138, 155] }] } },
]

export default function GeneratePage() {
  const navigate = useNavigate()
  const [form, setForm] = useState(INITIAL_FORM)
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)

  const update = (field) => (event) => {
    const value = event.target.type === 'checkbox' ? event.target.checked : event.target.value
    setForm((current) => ({ ...current, [field]: value }))
  }

  const insertTestStructuredSlides = () => {
    setForm((current) => ({
      ...current,
      text: '',
      slidesJson: JSON.stringify(TEST_STRUCTURED_SLIDES, null, 2),
      deckMode: false,
    }))
  }

  const insertTestPresentation = () => {
    setForm((current) => ({
      ...current,
      text: TEST_PRESENTATION_TEXT,
      slidesJson: '',
      deckMode: false,
    }))
  }

  const maxSlides = form.fastMode ? FAST_MODE_MAX_SLIDES : 40

  const advisorPreview = useMemo(() => {
    const outline = previewOutline(form)
    if (outline.length === 0) return null
    const ctx = analyzeRequest({
      title: form.title,
      text: form.text,
      slides: outline,
      slides_count: Number(form.slidesCount),
      audience: form.audience,
      tone: form.tone,
    })
    const recommendations = outline.map((slide) => {
      const rec = recommend(slide, ctx)
      return { title: slide.title, ...rec }
    })
    const counts = {}
    let totalConf = 0
    for (const rec of recommendations) {
      counts[rec.visualization] = (counts[rec.visualization] || 0) + 1
      totalConf += rec.confidence
    }
    const distribution = Object.entries(counts)
      .sort((a, b) => b[1] - a[1])
      .map(([viz, count]) => ({ viz, label: VIZ_LABELS[viz] || viz, count }))
    return {
      distribution,
      recommendations,
      avgConfidence: Math.round((totalConf / recommendations.length) * 100) / 100,
      totalSlides: recommendations.length,
    }
  }, [form])

  const submit = async (event) => {
    event.preventDefault()
    setError('')
    if (form.deckMode) {
      await submitDeck()
      return
    }
    const { slides, error: slidesError } = parseSlides(form.slidesJson)
    if (slidesError) {
      setError(slidesError)
      return
    }
    if (!form.text.trim() && !slides) {
      setError('Опишите содержание презентации или добавьте структурированные данные')
      return
    }
    const aiGenerated = analyzeRequest({
      title: form.title,
      text: form.text,
      slides: slides || [],
      slides_count: Number(form.slidesCount),
      audience: form.audience,
      tone: form.tone,
    }).visualAdvisor
    setSubmitting(true)
    try {
      const task = await api.createTask({
        title: form.title.trim(),
        text: form.text.trim() || null,
        slides,
        slides_count: Number(form.slidesCount),
        language: form.language,
        audience: form.audience.trim() || null,
        tone: form.tone.trim() || null,
        ai_generated: aiGenerated,
        template_id: form.theme.templateId,
        template_version_id: form.theme.templateVersionId,
        want_pdf: form.wantPdf,
        mode: 'sync',
      })
      navigate(`/tasks/${task.id}`)
    } catch (err) {
      setError(err.message)
    } finally {
      setSubmitting(false)
    }
  }

  const submitDeck = async () => {
    const { slides, error: parseError } = parseDeckSlides(form.deckJson)
    if (parseError) {
      setError(parseError)
      return
    }
    try {
      validateDeckSlides(slides)
    } catch (err) {
      setError(err.message)
      return
    }
    setSubmitting(true)
    try {
      const mapped = slides.map((slide) => deckSlideToSpec(slide))
      const task = await api.createTask({
        title: form.title.trim(),
        slides: mapped,
        slides_count: mapped.length,
        template_id: form.theme.templateId,
        template_version_id: form.theme.templateVersionId,
        want_pdf: form.wantPdf,
        options: {
          page_numbers: form.deckOptions.page_numbers,
          footer_text: form.deckOptions.footer_text.trim() || null,
          generate_preview: form.deckOptions.generate_preview,
        },
        mode: 'sync',
      })
      navigate(`/tasks/${task.id}`)
    } catch (err) {
      setError(err.message)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <section className="page">
      <header className="page-header">
        <h1 className="title">Новая презентация</h1>
        <p className="muted">Опишите содержание, и Презентатор соберёт слайды в выбранном оформлении.</p>
      </header>

      <form className="card form fade-in" onSubmit={submit}>
        <label className="field">
          <span className="label">Название презентации</span>
          <input className="input" value={form.title} onChange={update('title')} maxLength={200} required />
        </label>

        <div className="field">
          <div className="actions">
            <span className="label">Описание или структура содержания</span>
            <button type="button" className="btn btn-secondary btn-small" onClick={insertTestPresentation}>
              Вставить тестовую презентацию
            </button>
          </div>
          <textarea
            className="input textarea"
            rows={8}
            value={form.text}
            onChange={update('text')}
            placeholder={'Каждый блок с новой строки. Заголовок слайда можно начать с #.\n\n# Итоги квартала\n- Выручка выросла на 12%\n- Открыто два новых офиса'}
          />
        </div>

        <div className="grid-2">
          <label className="field">
            <span className="label">Количество слайдов</span>
            <input
              className="input"
              type="number"
              min={1}
              max={maxSlides}
              value={form.slidesCount}
              onChange={update('slidesCount')}
            />
            {form.fastMode && <span className="hint">В быстром режиме не больше {FAST_MODE_MAX_SLIDES} слайдов</span>}
          </label>
          <label className="field">
            <span className="label">Язык</span>
            <select className="input" value={form.language} onChange={update('language')}>
              <option value="ru">Русский</option>
              <option value="en">English</option>
            </select>
          </label>
          <label className="field">
            <span className="label">Аудитория</span>
            <input className="input" value={form.audience} onChange={update('audience')} placeholder="Например, совет директоров" />
          </label>
          <label className="field">
            <span className="label">Тон изложения</span>
            <input className="input" value={form.tone} onChange={update('tone')} placeholder="Например, деловой и краткий" />
          </label>
        </div>

        <div className="field">
          <span className="label">Оформление</span>
          <ThemePicker value={form.theme} onChange={(theme) => setForm((cur) => ({ ...cur, theme }))} />
        </div>

        <div className="field">
          <label className="check">
            <input
              type="checkbox"
              checked={form.deckMode}
              onChange={update('deckMode')}
            />
            <span>Режим DeckGenerator: собрать из готовых слайдов (типизированный JSON)</span>
          </label>
        </div>

        {form.deckMode && (
          <div className="details fade-in">
            <label className="field">
              <span className="hint">
                {'Список слайдов [{"type": "title_slide|bar_chart|comparison_table|text_block|process", "data": {…}}]. Пример: [{"type": "bar_chart", "data": {"title": "Продажи", "categories": ["2023", "2024"], "values": [[10, 12]], "series_names": ["Выручка"]}}]'}
              </span>
              <textarea
                className="input textarea mono"
                rows={8}
                value={form.deckJson}
                onChange={update('deckJson')}
              />
            </label>
            <div className="checks">
              <label className="check">
                <input
                  type="checkbox"
                  checked={form.deckOptions.page_numbers}
                  onChange={(e) => setForm((cur) => ({ ...cur, deckOptions: { ...cur.deckOptions, page_numbers: e.target.checked } }))}
                />
                <span>Показывать номера страниц</span>
              </label>
              <label className="check">
                <input
                  type="checkbox"
                  checked={form.deckOptions.generate_preview}
                  onChange={(e) => setForm((cur) => ({ ...cur, deckOptions: { ...cur.deckOptions, generate_preview: e.target.checked } }))}
                />
                <span>Создать предпросмотр</span>
              </label>
            </div>
            <label className="field">
              <span className="label">Текст нижнего колонтитула</span>
              <input
                className="input"
                value={form.deckOptions.footer_text}
                onChange={(e) => setForm((cur) => ({ ...cur, deckOptions: { ...cur.deckOptions, footer_text: e.target.value } }))}
                placeholder="Например: ООО «Росводоканал» · 2026"
              />
            </label>
          </div>
        )}

        <div className="checks">
          <label className="check">
            <input type="checkbox" checked={form.wantPdf} onChange={update('wantPdf')} />
            <span>Также создать PDF-версию для скачивания</span>
          </label>
          <label className="check">
            <input type="checkbox" checked={form.fastMode} onChange={update('fastMode')} />
            <span>Быстрый режим: результат сразу (до {FAST_MODE_MAX_SLIDES} слайдов)</span>
          </label>
        </div>

        <details className="details">
          <summary>Структурированные данные (для опытных пользователей)</summary>
          <div className="field">
            <div className="actions">
              <span className="label">Список слайдов в формате JSON</span>
              <button type="button" className="btn btn-secondary btn-small" onClick={insertTestStructuredSlides}>
                Вставить тестовую презентацию
              </button>
            </div>
            <span className="hint">
              {'Список слайдов в формате JSON, например: [{"title": "Продажи", "chart": {"categories": ["2023", "2024"], "series": [{"name": "Выручка", "values": [10, 12]}]}}]'}
            </span>
            <textarea
              className="input textarea mono"
              rows={6}
              value={form.slidesJson}
              onChange={update('slidesJson')}
            />
          </div>
        </details>

        {advisorPreview && (
          <div className="advisor-panel fade-in">
            <div className="advisor-header">
              <h3 className="subtitle">Рекомендации визуализации</h3>
              <span className="advisor-confidence">
                Уверенность: {Math.round(advisorPreview.avgConfidence * 100)}%
              </span>
            </div>
            <div className="advisor-distribution">
              {advisorPreview.distribution.map((d) => (
                <span key={d.viz} className="advisor-chip">
                  <span className="advisor-chip-count">{d.count}</span>
                  {d.label}
                </span>
              ))}
            </div>
            <ul className="advisor-list">
              {advisorPreview.recommendations.map((rec, i) => (
                <li key={i} className="advisor-item">
                  <span className="advisor-item-num">{i + 1}</span>
                  <div className="advisor-item-body">
                    <span className="advisor-item-title">{rec.title || `Слайд ${i + 1}`}</span>
                    <span className="advisor-item-viz">{VIZ_LABELS[rec.visualization] || rec.visualization}</span>
                  </div>
                  <span className="advisor-item-conf" title={rec.reasoning}>
                    {Math.round(rec.confidence * 100)}%
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}

        {error && <p className="alert alert-error">{error}</p>}

        <div className="form-actions">
          <button type="submit" className="btn btn-primary" disabled={submitting || !form.title.trim()}>
            {submitting ? 'Создаём презентацию…' : 'Создать презентацию'}
          </button>
        </div>
      </form>
      <AiCommandPanel />
    </section>
  )
}
