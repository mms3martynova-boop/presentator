import { supabase } from './supabase.js'
import { generatePresentation } from '../api.js'
import { interpretCommand, getProviderStatus } from './llmProvider.js'
import { resolveWhich } from './presentationOperations.js'

// Локальная реализация MCP-инструмента update_presentation: работает
// поверх Supabase так же, как опубликованный сайт, где нет FastAPI.
// Формат команд совпадает с backend/app/routers/mcp.py::_update_presentation.
// Фраза сначала проходит через LLM-интерпретатор (локальная модель),
// при недоступности — через шаблонный парсер (fallback).

function emptySlide() {
  return { type: 'text', title: 'Пустой слайд', bullets: [] }
}

function workingSlides(request) {
  return Array.isArray(request.slides) ? [...request.slides] : []
}

async function findTemplateId(name) {
  const needle = name.toLowerCase()
  const { data, error } = await supabase
    .from('templates')
    .select('id, name')
    .order('updated_at', { ascending: false })
    .limit(50)
  if (error) throw new Error('Не удалось получить список шаблонов')
  const match = (data || []).find((row) => row.name?.toLowerCase().includes(needle))
  if (!match) throw new Error(`Шаблон «${name}» не найден. Загрузите его в разделе «Корпоративные шаблоны»`)
  return match.id
}

export { getProviderStatus }

export async function mcpUpdatePresentation({ taskId, title, instruction }) {
  if (!instruction || !instruction.trim()) {
    throw new Error('Опишите изменение презентации')
  }

  const interpreted = await interpretCommand(instruction.trim())

  let parent = null
  if (taskId) {
    parent = await loadTask(taskId)
  } else if (title && title.trim()) {
    const needle = title.trim().toLowerCase()
    const { data, error } = await supabase
      .from('tasks')
      .select('id, title, request, outline')
      .order('created_at', { ascending: false })
      .limit(50)
    if (error) throw new Error('Не удалось получить историю задач')
    parent = (data || []).find((row) => row.title?.toLowerCase().includes(needle))
    if (!parent) throw new Error(`Презентация «${title.trim()}» не найдена`)
  } else {
    // Название не указано — берём последнюю презентацию из истории.
    const { data, error } = await supabase
      .from('tasks')
      .select('id, title, request, outline')
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle()
    if (error || !data) throw new Error('В истории нет ни одной презентации — создайте её сначала')
    parent = data
  }

  const request = { ...(parent.request || {}) }
  const changed = {}
  // Слайды редактируются последовательно всеми вызовами; в БД кладём результат.
  let slides = workingSlides(request)

  const slideCount = () => slides.length

  const applyToSlides = (mutator) => {
    mutator(slides)
    changed.slides = slides
    changed.slides_count = Math.max(slides.length, request.slides_count || 0)
  }

  for (const { operation, params } of interpreted.calls) {
    if (operation === 'add_slide') {
      applyToSlides((target) => {
        if (params.position === 'start') target.unshift(emptySlide())
        else if (params.position === 'end' || params.position === undefined) target.push(emptySlide())
        else {
          const at = Number(params.position)
          target.splice(Number.isInteger(at) && at >= 1 ? at - 1 : target.length, 0, emptySlide())
        }
      })
    } else if (operation === 'delete_slide') {
      if (!slides.length) throw new Error('В презентации нет структурированных слайдов для удаления')
      const resolved = resolveWhich(params.which, slideCount())
      if (!resolved) throw new Error(`Слайд №${params.which} не найден — в презентации ${slides.length} слайдов`)
      applyToSlides((target) => {
        if (resolved.kind === 'first') target.shift()
        else if (resolved.kind === 'last') target.pop()
        else target.splice(resolved.index, 1)
      })
    } else if (operation === 'move_slide') {
      const from = resolveWhich(params.from, slideCount())
      const to = Number(params.to)
      if (!from || !Number.isInteger(to) || to < 1 || to > slideCount() + 1) {
        throw new Error(`Не удалось переместить слайд: проверьте номера (всего слайдов: ${slideCount()})`)
      }
      applyToSlides((target) => {
        const [moved] = target.splice(from.kind === 'first' ? 0 : from.kind === 'last' ? target.length - 1 : from.index, 1)
        target.splice(to - 1, 0, moved)
      })
    } else if (operation === 'duplicate_slide') {
      const resolved = resolveWhich(params.which, slideCount())
      if (!resolved) throw new Error(`Слайд №${params.which} не найден — в презентации ${slides.length} слайдов`)
      applyToSlides((target) => {
        const index = resolved.kind === 'first' ? 0 : resolved.kind === 'last' ? target.length - 1 : resolved.index
        const copy = JSON.parse(JSON.stringify(target[index]))
        target.splice(index + 1, 0, copy)
      })
    } else if (operation === 'reorder_slides') {
      const order = params.order.map(Number)
      if (slides.length && (order.length !== slides.length
        || order.some((n) => n < 1 || n > slides.length))) {
        throw new Error(`Новый порядок должен содержать номера от 1 до ${slides.length} без повторов`)
      }
      applyToSlides((target) => {
        target.splice(0, target.length, ...order.map((n) => target[n - 1]))
      })
    } else if (operation === 'replace_text') {
      const resolved = resolveWhich(params.which ?? 'last', slideCount())
      if (!slides.length || !resolved) throw new Error(`Слайд не найден — в презентации ${slides.length} слайдов`)
      const target = slides[resolved.kind === 'first' ? 0 : resolved.kind === 'last' ? slides.length - 1 : resolved.index]
      const patch = {}
      if (params.new_title && params.new_title.trim()) patch.title = params.new_title.trim()
      if (Array.isArray(params.new_text) && params.new_text.length) patch.bullets = params.new_text.map(String)
      slides[resolved.kind === 'first' ? 0 : resolved.kind === 'last' ? slides.length - 1 : resolved.index] = { ...target, ...patch }
      changed.slides = slides
    } else if (operation === 'rename_presentation') {
      changed.title = params.new_title.trim().slice(0, 200)
    } else if (operation === 'apply_template') {
      changed.template_id = await findTemplateId(params.template_name)
    } else if (operation === 'save_instruction') {
      changed.instruction = String(params.instruction || instruction).slice(0, 4000)
    }
  }

  const newRequest = { ...request, ...changed }
  const newTitle = changed.title || parent.title
  const wantPdf = request.want_pdf ?? false

  const { data, error } = await supabase
    .from('tasks')
    .insert({
      parent_task_id: parent.id,
      title: newTitle,
      want_pdf: wantPdf,
      request: newRequest,
      status: 'processing',
      progress: 0,
    })
    .select()
    .single()
  if (error) throw new Error('Не удалось создать задачу: ' + error.message)

  const task = data
  setTimeout(() => {
    generatePresentation(task).catch(async (err) => {
      await supabase
        .from('tasks')
        .update({ status: 'failed', progress: 0, error: err.message })
        .eq('id', task.id)
    })
  }, 0)

  return {
    task_id: task.id,
    parent_task_id: parent.id,
    title: task.title,
    status: task.status,
    progress: task.progress,
    resolved_from: parent.title,
    applied_changes: Object.keys(changed),
    interpreted_by: interpreted.mode,
    dropped: interpreted.dropped,
  }
}

async function loadTask(taskId) {
  const { data, error } = await supabase
    .from('tasks')
    .select('id, title, request, outline')
    .eq('id', taskId)
    .maybeSingle()
  if (error || !data) throw new Error('Задача не найдена')
  return data
}

// Полный JSON-RPC контракт MCP — для внешних клиентов и отладки.
export const mcpJsonRpc = {
  protocolVersion: '2025-03-26',
  serverInfo: { name: 'presentator-web', version: '1.1.0' },
  tools: [
    {
      name: 'update_presentation',
      description:
        'Изменить существующую презентацию по текстовой команде: найти задачу по id или названию и создать новую версию в истории.',
      inputSchema: {
        type: 'object',
        properties: {
          task_id: { type: 'string' },
          title: { type: 'string' },
          instruction: { type: 'string' },
        },
        required: ['instruction'],
      },
    },
  ],
}

export async function handleJsonRpc(body) {
  const { method, id, params = {} } = body || {}
  if (method === 'initialize') {
    return {
      jsonrpc: '2.0',
      id,
      result: {
        protocolVersion: mcpJsonRpc.protocolVersion,
        capabilities: { tools: {} },
        serverInfo: mcpJsonRpc.serverInfo,
      },
    }
  }
  if (method === 'tools/list') {
    return { jsonrpc: '2.0', id, result: { tools: mcpJsonRpc.tools } }
  }
  if (method === 'tools/call') {
    const name = params.name
    const args = params.arguments || {}
    if (name === 'update_presentation') {
      try {
        const payload = await mcpUpdatePresentation(args)
        return {
          jsonrpc: '2.0',
          id,
          result: {
            content: [{ type: 'text', text: JSON.stringify(payload, null, 2) }],
            isError: false,
          },
        }
      } catch (err) {
        return {
          jsonrpc: '2.0',
          id,
          result: {
            content: [{ type: 'text', text: err.message }],
            isError: true,
          },
        }
      }
    }
    return {
      jsonrpc: '2.0',
      id,
      error: { code: -32601, message: `Неизвестный инструмент: ${name}` },
    }
  }
  return {
    jsonrpc: '2.0',
    id,
    error: { code: -32601, message: `Метод не найден: ${method}` },
  }
}
