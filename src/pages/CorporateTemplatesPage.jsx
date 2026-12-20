import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import TemplateFormDialog from '../components/TemplateFormDialog.jsx'
import { formatDate } from '../labels.js'
import { installReferenceTemplate, listTemplates } from '../templatesApi.js'

export default function CorporateTemplatesPage() {
  const navigate = useNavigate()
  const [templates, setTemplates] = useState(null)
  const [error, setError] = useState('')
  const [creating, setCreating] = useState(false)
  const [installing, setInstalling] = useState(false)

  const load = useCallback(() => {
    listTemplates()
      .then((data) => {
        setTemplates(data)
        setError('')
      })
      .catch((err) => setError(err.message))
  }, [])

  useEffect(() => {
    load()
  }, [load])

  const installReference = async () => {
    setInstalling(true)
    setError('')
    try {
      const created = await installReferenceTemplate()
      setCreating(false)
      navigate(`/corporate-templates/${created.id}`)
    } catch (err) {
      setError(err.message)
    } finally {
      setInstalling(false)
    }
  }

  return (
    <section className="page">
      <header className="page-header">
        <div className="page-title-row">
          <h1 className="title">Корпоративные шаблоны</h1>
          <div className="page-title-row">
            <button
              type="button"
              className="btn btn-ghost"
              onClick={installReference}
              disabled={installing}
            >
              {installing ? 'Добавляем эталон…' : 'Установить «Росводоканал»'}
            </button>
            <button type="button" className="btn btn-primary" onClick={() => setCreating(true)}>
              Загрузить шаблон
            </button>
          </div>
        </div>
        <p className="muted">
          Фирменные презентации PowerPoint. Их цвета, шрифты, фон и отступы применяются к новым презентациям.
        </p>
        <p className="muted small">
          Кнопка «Установить «Росводоканал»» добавляет эталонный шаблон, собранный по брендбуку:
          палитра Pantone 275/300/485 C, шрифт PF BeauSans Pro (fallback Arial), логотип и «волна».
        </p>
      </header>

      {error && <p className="alert alert-error">{error}</p>}
      {templates === null && !error && <p className="muted">Загружаем шаблоны…</p>}

      {templates?.length === 0 && (
        <div className="card empty">
          <p>Пока нет ни одного корпоративного шаблона.</p>
        </div>
      )}

      {templates?.length > 0 && (
        <ul className="list">
          {templates.map((template) => (
            <li key={template.id}>
              <Link to={`/corporate-templates/${template.id}`} className="card list-item">
                <div className="list-item-main">
                  <strong className="list-title">{template.name}</strong>
                  <div className="list-item-meta">
                    {template.brand && <span className="tag">{template.brand}</span>}
                    <span className="muted small">Обновлён {formatDate(template.updated_at)}</span>
                  </div>
                </div>
                <div className="list-meta">
                  {template.current && <span className="tag tag-success">Версия {template.current.version_number}</span>}
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}

      {creating && (
        <TemplateFormDialog
          onClose={() => setCreating(false)}
          onSaved={(created) => navigate(`/corporate-templates/${created.id}`)}
        />
      )}
    </section>
  )
}
