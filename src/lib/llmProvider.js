// Слой LLM-провайдера для интерпретатора команд «Создать с помощью ИИ».
// Основной режим — локальная модель через Ollama (OpenAI-совместимый API),
// резервный — шаблонный парсер. Наружу отправляется только фраза
// пользователя и схема операций: сами презентации не покидают браузер.

import { templateCalls } from './templateInterpreter.js'
import { OPERATIONS, OPERATION_NAMES } from './presentationOperations.js'

const env = import.meta.env || {}

const PROVIDER = env.VITE_LLM_PROVIDER || env.LLM_PROVIDER || 'auto'
const BASE_URL = (env.VITE_LLM_BASE_URL || env.LLM_BASE_URL || 'http://localhost:11434/v1').replace(/\/+$/, '')
const MODEL = env.VITE_LLM_MODEL || env.LLM_MODEL || 'qwen2.5:7b-instruct'
const REQUEST_TIMEOUT_MS = 10000
const PROBE_TIMEOUT_MS = 3000
const PROBE_TTL_MS = 30000

export { OPERATIONS }

const SYSTEM_PROMPT = [
  'Ты — интерпретатор команд для редактирования презентаций.',
  'Преврати фразу пользователя в список вызовов операций.',
  'Доступные операции:',
  ...OPERATIONS.map((op) => {
    const params = Object.entries(op.params).map(([key, desc]) => `${key} (${desc})`).join(', ')
    return `- ${op.name} — ${op.description}; параметры: ${params}`
  }),
  'Других операций нет: если команда не соответствует ни одной — верни {"calls": []}.',
  'Номера слайдов считаются с 1. Например, «переставь слайд 3 вперёд» — move_slide from=3 to=2.',
  'Ответь строго одним валидным JSON-объектом без пояснений и без markdown, в формате:',
  '{"calls": [{"operation": "<имя операции>", "params": { ... }}]}',
].join('\n')

class CommandError extends Error {}

function isBoltPreview() {
  return typeof window !== 'undefined' && /\.bolt\./.test(window.location.hostname)
}

function withTimeout(ms) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), ms)
  return { signal: controller.signal, done: () => clearTimeout(timer) }
}

async function fetchJson(url, options, timeoutMs) {
  const { signal, done } = withTimeout(timeoutMs)
  try {
    const response = await fetch(url, { ...options, signal })
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    return await response.json()
  } finally {
    done()
  }
}

let probeCache = { at: 0, available: false }

async function probeOllama() {
  if (Date.now() - probeCache.at < PROBE_TTL_MS) return probeCache.available
  try {
    await fetchJson(`${BASE_URL}/models`, { method: 'GET' }, PROBE_TIMEOUT_MS)
    probeCache = { at: Date.now(), available: true }
  } catch {
    probeCache = { at: Date.now(), available: false }
  }
  return probeCache.available
}

// Текущий режим провайдера: 'ollama' или 'template'. В превью Bolt нет
// доступа к localhost воркера — там всегда шаблонный режим.
export async function getProviderStatus() {
  if (PROVIDER === 'template') return 'template'
  if (PROVIDER === 'ollama') return 'ollama'
  if (isBoltPreview()) return 'template'
  return (await probeOllama()) ? 'ollama' : 'template'
}

function extractJson(text) {
  const start = text.indexOf('{')
  const end = text.lastIndexOf('}')
  if (start === -1 || end <= start) {
    throw new CommandError('Не понял команду: модель вернула ответ без JSON')
  }
  try {
    return JSON.parse(text.slice(start, end + 1))
  } catch {
    throw new CommandError('Не понял команду: модель вернула не валидный JSON')
  }
}

function isBlankString(value) {
  return typeof value !== 'string' || !value.trim()
}

function hasSlideNumber(params, key) {
  const n = Number(params[key])
  return Number.isInteger(n) && n >= 1
}

function validateCalls(raw) {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.calls)) {
    throw new CommandError('Не понял команду: модель вернула не список вызовов')
  }
  const calls = []
  const dropped = []
  for (const call of raw.calls) {
    const name = call && call.operation
    const params = call && call.params && typeof call.params === 'object' ? call.params : {}
    if (!OPERATION_NAMES.has(name)) {
      dropped.push(`операция «${String(name)}» не входит в список допустимых`)
      continue
    }
    if (name === 'move_slide' && !(hasSlideNumber(params, 'from') && hasSlideNumber(params, 'to'))) {
      dropped.push('move_slide: from и to должны быть номерами слайдов (с 1)')
      continue
    }
    if (name === 'reorder_slides') {
      const order = params.order
      const valid = Array.isArray(order) && order.length > 0
        && order.every((n) => Number.isInteger(Number(n)) && Number(n) >= 1)
        && new Set(order.map(Number)).size === order.length
      if (!valid) {
        dropped.push('reorder_slides: order должен быть списком неповторяющихся номеров слайдов')
        continue
      }
      params.order = order.map(Number)
    }
    if (name === 'rename_presentation' && isBlankString(params.new_title)) {
      dropped.push('rename_presentation: пустое новое название')
      continue
    }
    if (name === 'apply_template' && isBlankString(params.template_name)) {
      dropped.push('apply_template: пустое название шаблона')
      continue
    }
    if (name === 'replace_text') {
      if (!isBlankString(params.which) && params.which !== undefined
        && params.which !== 'first' && params.which !== 'last' && !hasSlideNumber(params, 'which')) {
        dropped.push('replace_text: which должен быть "first", "last" или номером слайда')
        continue
      }
      if (isBlankString(params.new_title) && isBlankString(params.new_text)) {
        dropped.push('replace_text: нужен new_title или new_text (или оба)')
        continue
      }
    }
    calls.push({ operation: name, params })
  }
  return { calls, dropped }
}

async function chat(messages) {
  const data = await fetchJson(`${BASE_URL}/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: MODEL, messages, temperature: 0.1, stream: false }),
  }, REQUEST_TIMEOUT_MS)
  return data.choices?.[0]?.message?.content ?? ''
}

async function ollamaInterpret(instruction) {
  const messages = [
    { role: 'system', content: SYSTEM_PROMPT },
    { role: 'user', content: instruction },
  ]
  let raw
  try {
    raw = extractJson(await chat(messages))
  } catch (err) {
    if (err instanceof CommandError) {
      // Одна повторная попытка с уточнением формата ответа
      raw = extractJson(await chat([
        ...messages,
        { role: 'user', content: 'Предыдущий ответ не был валидным JSON. Ответь строго в формате {"calls": [...]} без пояснений.' },
      ]))
    } else {
      throw err
    }
  }
  const { calls, dropped } = validateCalls(raw)
  if (!calls.length) {
    throw new CommandError(
      dropped.length
        ? `Не понял команду: ${dropped.join('; ')}`
        : 'Не понял команду — в ней нет действий из списка операций',
    )
  }
  return { calls, dropped }
}

// Возвращает { mode, calls, dropped }. Сетевые проблемы Ollama (недоступен,
// таймаут) тихо переводят команду в шаблонный режим; ошибка интерпретации
// валидного ответа модели выбрасывается в интерфейс.
export async function interpretCommand(instruction) {
  const status = await getProviderStatus()
  if (status === 'ollama') {
    try {
      const { calls, dropped } = await ollamaInterpret(instruction)
      return { mode: 'ollama', calls, dropped }
    } catch (err) {
      if (err instanceof CommandError) throw err
      console.warn('[LLM] Локальная модель недоступна — перехожу в шаблонный режим:', err.message)
    }
  }
  return { mode: 'template', calls: templateCalls(instruction), dropped: [] }
}
