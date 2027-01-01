import { supabase } from './supabase.js'
import { generatePresentation } from '../api.js'
import { interpretCommand, getProviderStatus } from './llmProvider.js'

// Локальная реализация MCP-инструмента update_presentation: работает
// поверх Supabase так же, как опубликованный сайт, где нет FastAPI.
// Формат команд совпадает с backend/app/routers/mcp.py::_update_presentation.
// Фраза сначала проходит через LLM-интерпретатор (локальная модель),
// при недоступности — через шаблонный парсер (fallback).

function emptySlide() {
  return { type: 'text', title: 'Пустой слайд', bullets: [] }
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

  for (const { operation, params } of interpreted.calls) {
    if (operation === 'add_empty_slide') {
      const slides = Array.isArray(request.slides) ? [...request.slides] : []
      if (params.position === 'start') slides.unshift(emptySlide())
      else slides.push(emptySlide())
      changed.slides = slides
      changed.slides_count = Math.max(slides.length, request.slides_count || 0)
    } else if (operation === 'delete_slide') {
      const slides = Array.isArray(request.slides) ? [...request.slides] : []
      if (!slides.length) throw new Error('В презентации нет структурированных слайдов для удаления')
      if (params.which === 'first') slides.shift()
      else slides.pop()
      changed.slides = slides
      changed.slides_count = Math.max(slides.length, 1)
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
