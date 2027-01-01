import { useRef, useState, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { mcpUpdatePresentation, getProviderStatus } from '../lib/mcpClient.js'

const EXAMPLES = [
  'Добавь пустой слайд в конец',
  'Удали слайд №2',
  'Переставь слайд 3 на позицию 1',
  'Продублируй последний слайд',
  'Замени заголовок слайда 2 на «Итоги квартала»',
  'Переименуй презентацию «Новая» в «Итоги 2026»',
]

const PLACEHOLDER =
  'Например: переставь слайд 3 на позицию 1 или замени заголовок слайда 2 на «Итоги квартала»'

export default function AiCommandPanel() {
  const navigate = useNavigate()
  const [mode, setMode] = useState('idle') // idle | listening | working
  const [instruction, setInstruction] = useState('')
  const [target, setTarget] = useState('')
  const [result, setResult] = useState(null)
  const [error, setError] = useState('')
  const [provider, setProvider] = useState(null)
  const recognitionRef = useRef(null)

  useEffect(() => {
    let cancelled = false
    getProviderStatus()
      .then((status) => {
        if (!cancelled) setProvider(status)
      })
      .catch(() => {
        if (!cancelled) setProvider('template')
      })
    return () => {
      cancelled = true
    }
  }, [])

  const supported =
    typeof window !== 'undefined' &&
    ('SpeechRecognition' in window || 'webkitSpeechRecognition' in window)

  const startListening = () => {
    setError('')
    const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition
    if (!Recognition) return
    const recognition = new Recognition()
    recognition.lang = 'ru-RU'
    recognition.interimResults = false
    recognition.maxAlternatives = 1
    recognitionRef.current = recognition

    recognition.onstart = () => setMode('listening')
    recognition.onresult = (event) => {
      const transcript = event.results[0][0].transcript
      setInstruction((current) => (current ? `${current} ${transcript}` : transcript))
    }
    recognition.onerror = (event) => {
      if (event.error !== 'aborted') {
        setError(
          event.error === 'not-allowed'
            ? 'Доступ к микрофону запрещён. Разрешите его в настройках браузера.'
            : 'Не удалось распознать речь. Попробуйте ещё раз.'
        )
      }
      setMode('idle')
    }
    recognition.onend = () => setMode((m) => (m === 'listening' ? 'idle' : m))

    try {
      recognition.start()
    } catch {
      setError('Не удалось запустить распознавание речи')
      setMode('idle')
    }
  }

  const stopListening = () => {
    recognitionRef.current?.stop()
    setMode('idle')
  }

  const submit = async (event) => {
    event.preventDefault()
    setError('')
    setResult(null)
    setMode('working')
    try {
      const payload = await mcpUpdatePresentation({
        title: target.trim(),
        instruction: instruction.trim(),
      })
      setResult(payload)
      setInstruction('')
      setTimeout(() => navigate(`/tasks/${payload.task_id}`), 1200)
    } catch (err) {
      setError(err.message)
      setMode('idle')
    }
  }

  const listening = mode === 'listening'
  const working = mode === 'working'

  return (
    <section className="card form fade-in" style={{ marginTop: 16 }}>
      <div className="advisor-header">
        <h2 className="subtitle">Создать с помощью ИИ</h2>
        {provider && (
          <span className="advisor-confidence" title={provider === 'ollama'
            ? 'Команды интерпретирует локальная модель — данные не покидают компьютер'
            : 'Команды интерпретирует встроенный шаблонный распознаватель'}>
            ИИ: {provider === 'ollama' ? 'локальная модель' : 'шаблонный режим'}
          </span>
        )}
        {supported && (
          <span className="advisor-confidence">
            {listening ? 'Слушаю…' : 'Голос или текст'}
          </span>
        )}
      </div>
      <p className="hint">
        Скажите или напишите команду — Презентатор найдёт презентацию, применит
        изменение и создаст новую версию в истории. Работает через MCP-инструмент
        update_presentation.
      </p>

      <form onSubmit={submit}>
        <label className="field">
          <span className="label">Команда ИИ</span>
          <textarea
            className="input textarea"
            rows={3}
            value={instruction}
            onChange={(e) => setInstruction(e.target.value)}
            placeholder={PLACEHOLDER}
            disabled={working}
          />
        </label>

        <div className="grid-2">
          <label className="field">
            <span className="label">Какая презентация</span>
            <input
              className="input"
              value={target}
              onChange={(e) => setTarget(e.target.value)}
              placeholder="Название, например «Новая» (необязательно — без него берётся последняя презентация)"
              disabled={working}
            />
          </label>
          <div className="field">
            <span className="label">Голосовой ввод</span>
            {supported ? (
              <button
                type="button"
                className={`btn ${listening ? 'btn-danger' : 'btn-secondary'}`}
                onClick={listening ? stopListening : startListening}
                disabled={working}
              >
                {listening ? 'Остановить запись' : 'Говорить'}
              </button>
            ) : (
              <span className="hint">
                Голосовой ввод не поддерживается этим браузером — используйте текст.
              </span>
            )}
          </div>
        </div>

        <div className="field">
          <span className="hint">Примеры команд:</span>
          <div className="advisor-distribution">
            {EXAMPLES.map((example) => (
              <button
                key={example}
                type="button"
                className="advisor-chip"
                onClick={() => setInstruction(example)}
                disabled={working}
              >
                {example}
              </button>
            ))}
          </div>
        </div>

        {result && (
          <div className="alert alert-success">
            Команда выполнена: создана версия «{result.title}»
            {result.resolved_from && result.resolved_from !== result.title
              ? ` (на основе «${result.resolved_from}»)`.trim()
              : ''}
            . Открываем карточку задачи…
          </div>
        )}
        {error && <p className="alert alert-error">{error}</p>}

        <div className="form-actions">
          <button
            type="submit"
            className="btn btn-primary"
            disabled={working || !instruction.trim()}
          >
            {working ? 'Выполняем команду…' : 'Выполнить команду'}
          </button>
        </div>
      </form>
    </section>
  )
}
