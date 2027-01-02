const configuredMock = String(import.meta.env.VITE_MOCK_API || import.meta.env.MOCK_API || '').toLowerCase() === 'true'
const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || import.meta.env.API_BASE_URL || ''
export const isMockApi = configuredMock || Boolean(API_BASE_URL) || !import.meta.env.VITE_SUPABASE_URL

const memoryPresentations = new Map()
const memoryTemplates = [
  { id: 'rosvodokanal', name: 'Росводоканал', brand: 'rosvodokanal' },
  { id: 'golden', name: 'Golden', brand: 'golden' },
  { id: 'komkpa_rvk', name: 'КомКпА ИК РВК', brand: 'komkpa_rvk' },
]

function createdAtOf(item) {
  return item.createdAt ?? (Date.parse(item.created_at ?? '') || Date.now())
}

function statusOf(item) {
  const elapsed = Date.now() - createdAtOf(item)
  if (elapsed >= 1400) return { status: 'completed', progress: 100 }
  if (elapsed >= 400) return { status: 'processing', progress: 60 }
  return { status: 'queued', progress: 0 }
}

function mapPresentation(item) {
  const state = statusOf(item)
  return {
    id: item.id,
    title: item.title,
    status: state.status,
    progress: state.progress,
    error: null,
    parent_task_id: null,
    want_pdf: item.want_pdf,
    request: { text: item.text, template_id: item.template_id, template_version_id: null },
    outline: item.outline,
    has_pptx: state.status === 'completed',
    has_pdf: state.status === 'completed' && item.want_pdf,
    created_at: new Date(createdAtOf(item)).toISOString(),
    updated_at: new Date().toISOString(),
    _pptx_key: state.status === 'completed' ? `mock/${item.id}.pptx` : null,
    _pdf_key: state.status === 'completed' && item.want_pdf ? `mock/${item.id}.pdf` : null,
    ai_generated: false,
  }
}

function memoryCreate(body) {
  const id = crypto.randomUUID()
  const item = {
    id,
    title: body.title || 'Новая презентация',
    text: body.text || body.description || '',
    template_id: body.template_id || 'rosvodokanal',
    want_pdf: Boolean(body.want_pdf),
    createdAt: Date.now(),
    outline: [{ title: 'Структура презентации', type: 'text', bullets: ['Запрос принят mock API', 'Слайды будут собраны по выбранному шаблону'] }],
  }
  memoryPresentations.set(id, item)
  return mapPresentation(item)
}

async function requestJson(path, options = {}) {
  const response = await fetch(`${API_BASE_URL}${path}`, { ...options, headers: { 'Content-Type': 'application/json', ...(options.headers || {}) } })
  if (!response.ok) throw new Error(`Mock API: ${response.status}`)
  return response.json()
}

async function withMemory(request, fallback) {
  try {
    return await request()
  } catch (error) {
    if (!isMockApi) throw error
    return fallback()
  }
}

export const mockApi = {
  async listTemplates() {
    return withMemory(
      () => requestJson('/api/templates'),
      () => memoryTemplates.map((template) => ({
        ...template,
        description: 'Шаблон для демонстрации API',
        current: { id: `${template.id}-v1`, version_number: 1, theme: { colors: { primary: '1074B9', light: 'FFFFFF', dark: '243970' } } },
        versions: [{ id: `${template.id}-v1`, version_number: 1 }],
      })),
    )
  },

  async listTasks() {
    return withMemory(
      () => requestJson('/api/presentations').then((items) => items.map(mapPresentation)),
      () => [...memoryPresentations.values()].map(mapPresentation),
    )
  },

  async getTask(id) {
    return withMemory(
      () => requestJson('/api/presentations').then((items) => {
        const item = items.find((entry) => entry.id === id)
        if (!item) throw new Error('Презентация не найдена')
        return mapPresentation(item)
      }),
      () => {
        const item = memoryPresentations.get(id)
        if (!item) throw new Error('Презентация не найдена')
        return mapPresentation(item)
      },
    )
  },

  async createTask(body) {
    return withMemory(
      () => requestJson('/api/presentations', { method: 'POST', body: JSON.stringify({ title: body.title, text: body.text, template_id: body.template_id, want_pdf: body.want_pdf }) }).then(mapPresentation),
      () => memoryCreate(body),
    )
  },

  async rebuildTask(taskId, changes) {
    const parent = await this.getTask(taskId)
    return this.createTask({
      ...parent.request,
      ...changes,
      title: changes.title || parent.title,
      text: changes.text || parent.request.text,
      template_id: changes.template_id || parent.request.template_id,
      want_pdf: changes.want_pdf ?? parent.want_pdf,
    })
  },

  async deleteTask() {
    return undefined
  },

  async saveTaskOutline() {
    return undefined
  },
}
