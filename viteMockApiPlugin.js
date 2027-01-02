import fs from 'node:fs'
import process from 'node:process'
import path from 'node:path'
import { randomUUID } from 'node:crypto'

const templateList = [
  {
    id: 'rosvodokanal',
    name: 'Росводоканал',
    description: 'Фирменный шаблон Росводоканала',
    brand: 'rosvodokanal',
    current: { id: 'rvk-v1', version_number: 1, theme: { colors: { primary: '1074B9', light: 'FFFFFF', dark: '243970' } } },
  },
  {
    id: 'golden',
    name: 'Golden',
    description: 'Деловой золотой шаблон',
    brand: 'golden',
    current: { id: 'golden-v1', version_number: 1, theme: { colors: { primary: 'B8860B', light: 'FFFDF5', dark: '4A3510' } } },
  },
  {
    id: 'komkpa_rvk',
    name: 'КомКпА ИК РВК',
    description: 'Эталонный шаблон КомКпА ИК РВК',
    brand: 'komkpa_rvk',
    current: { id: 'komkpa-v1', version_number: 1, theme: { colors: { primary: '1074B9', light: 'FFFFFF', dark: '243870' } } },
  },
]

function mockApiPlugin() {
  const presentations = new Map()

  function sendJson(response, status, body) {
    response.statusCode = status
    response.setHeader('Content-Type', 'application/json; charset=utf-8')
    response.end(JSON.stringify(body))
  }

  function stateOf(presentation) {
    const elapsed = Date.now() - presentation.createdAt
    if (elapsed >= 1400) return { status: 'done', progress: 100 }
    if (elapsed >= 400) return { status: 'rendering', progress: 60 }
    return { status: 'queued', progress: 0 }
  }

  function serialize(presentation) {
    const state = stateOf(presentation)
    return {
      ...presentation,
      status: state.status,
      progress: state.progress,
      created_at: new Date(presentation.createdAt).toISOString(),
      updated_at: new Date().toISOString(),
      has_pptx: state.status === 'done',
      has_pdf: state.status === 'done',
    }
  }

  function readBody(request) {
    return new Promise((resolve, reject) => {
      let raw = ''
      request.on('data', (chunk) => { raw += chunk })
      request.on('end', () => {
        if (!raw) return resolve({})
        try {
          resolve(JSON.parse(raw))
        } catch {
          reject(new Error('Некорректный JSON'))
        }
      })
      request.on('error', reject)
    })
  }

  async function handle(request, response, next) {
    const url = new URL(request.url || '/', 'http://localhost')
    const pathname = url.pathname
    if (!pathname.startsWith('/api/')) return next()

    if (pathname === '/api/openapi.json' && request.method === 'GET') {
      const file = path.resolve(process.cwd(), 'public/api/openapi.json')
      response.statusCode = 200
      response.setHeader('Content-Type', 'application/json; charset=utf-8')
      response.end(fs.readFileSync(file, 'utf8'))
      return
    }

    if (pathname === '/api/templates' && request.method === 'GET') {
      sendJson(response, 200, templateList)
      return
    }
    const templateMatch = pathname.match(/^\/api\/templates\/([^/]+)$/)
    if (templateMatch && request.method === 'GET') {
      const template = templateList.find((item) => item.id === templateMatch[1])
      if (!template) return sendJson(response, 404, { detail: 'Шаблон не найден' })
      sendJson(response, 200, template)
      return
    }

    if (pathname === '/api/presentations' && request.method === 'GET') {
      sendJson(response, 200, [...presentations.values()].map(serialize))
      return
    }
    if (pathname === '/api/presentations' && request.method === 'POST') {
      try {
        const body = await readBody(request)
        const id = randomUUID()
        const presentation = {
          id,
          title: body.title || 'Новая презентация',
          text: body.text || body.description || '',
          template_id: body.template_id || body.templateId || 'rosvodokanal',
          outline: [
            { title: 'Структура презентации', type: 'text', bullets: ['Запрос принят mock API', 'Слайды будут собраны по выбранному шаблону'] },
          ],
          createdAt: Date.now(),
        }
        presentations.set(id, presentation)
        sendJson(response, 201, serialize(presentation))
      } catch (error) {
        sendJson(response, 400, { detail: error.message })
      }
      return
    }

    const statusMatch = pathname.match(/^\/api\/presentations\/([^/]+)\/status$/)
    if (statusMatch && request.method === 'GET') {
      const presentation = presentations.get(statusMatch[1])
      if (!presentation) return sendJson(response, 404, { detail: 'Презентация не найдена' })
      const item = serialize(presentation)
      sendJson(response, 200, { id: item.id, status: item.status, progress: item.progress, updated_at: item.updated_at })
      return
    }

    const qaMatch = pathname.match(/^\/api\/presentations\/([^/]+)\/qa$/)
    if (qaMatch && request.method === 'GET') {
      const presentation = presentations.get(qaMatch[1])
      if (!presentation) return sendJson(response, 404, { detail: 'Презентация не найдена' })
      sendJson(response, 200, { presentation_id: presentation.id, status: 'passed', issues: [], checked_slides: 1 })
      return
    }

    return next()
  }

  return {
    name: 'presentator-mock-api',
    configureServer(server) {
      server.middlewares.use(handle)
    },
    configurePreviewServer(server) {
      server.middlewares.use(handle)
    },
  }
}

export default mockApiPlugin
