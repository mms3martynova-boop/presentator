// Шаблонный интерпретатор команд — резервный режим при недоступной
// локальной LLM. Возвращает список вызовов операций в том же формате,
// что и LLM-провайдер: [{ operation, params }].

// Новое название берём из последней кавычной группы: «Переименуй презентацию
// «Новая» в «Итоги 2026»» → «Итоги 2026». Поддерживаются «», "", ''.
// Название шаблона — из последних кавычек команды.
export function extractTemplateName(instruction) {
  const quoted = [...instruction.matchAll(/[«"]([^»"]+)[»"]|'([^']+)'/g)]
  if (!quoted.length) return null
  const match = quoted[quoted.length - 1]
  return (match[1] || match[2] || '').trim() || null
}

export function extractRenameTarget(instruction) {
  const quoted = [...instruction.matchAll(/[«"]([^»"]+)[»"]|'([^']+)'/g)]
  if (quoted.length >= 2) {
    const match = quoted[quoted.length - 1]
    return (match[1] || match[2] || '').trim()
  }
  const after = instruction.match(/переимен[а-яё]*\s*(?:презентацию|презентации)?\s*(?:«[^»]*»\s*)?(?:в|на)\s+(?:«)?(.+?)(?:»)?\s*$/i)
  return after && after[1] ? after[1].trim().slice(0, 200) : null
}

const NUMBER_WORD = /слайда?\s*№?\s*(\d+)/i

function extractSlideNumber(instruction) {
  const m = instruction.match(NUMBER_WORD)
  return m ? Number(m[1]) : null
}

export function templateCalls(instruction) {
  const low = instruction.toLowerCase()

  // Замена заголовка/текста слайда — проверяем до других правил,
  // чтобы «замени заголовок слайда 2» не поймало «слайд» раньше.
  if (/(замени|поменяй|измени)(?!.*шаблон)/.test(low) && /(заголовок|текст|содержание)/.test(low)) {
    const which = low.includes('перв') ? 'first'
      : low.includes('послед') ? 'last'
        : extractSlideNumber(instruction) ?? 'last'
    const quoted = [...instruction.matchAll(/[«"]([^»"]+)[»"]|'([^']+)'/g)].map((m) => (m[1] || m[2] || '').trim()).filter(Boolean)
    if (quoted.length) {
      const isText = /текст|содержание/.test(low) && !/заголовок/.test(low)
      const params = { which }
      if (isText) params.new_text = [quoted[quoted.length - 1]]
      else params.new_title = quoted[quoted.length - 1]
      return [{ operation: 'replace_text', params }]
    }
  }

  if (/(перестав|перемест|сдвин|поменяй местами|порядок)/.test(low) && /слайд/.test(low)) {
    const numbers = [...instruction.matchAll(/\d+/g)].map(Number)
    if (numbers.length >= 2) {
      return [{ operation: 'move_slide', params: { from: numbers[0], to: numbers[1] } }]
    }
    const m = instruction.match(/перестав[^\d]*слайда?\s*№?\s*(\d+).*(?:на|вперёд|вперед|раньше)/i)
    if (m) {
      const from = Number(m[1])
      return [{ operation: 'move_slide', params: { from, to: Math.max(1, from - 1) } }]
    }
  }

  if (/(продублир|копи[рй]|сделай копию)/.test(low) && /слайд/.test(low)) {
    const which = low.includes('перв') ? 'first'
      : low.includes('послед') ? 'last'
        : extractSlideNumber(instruction) ?? 'last'
    return [{ operation: 'duplicate_slide', params: { which } }]
  }

  const addNumber = low.match(/добав.*слайд[а]?\s*(?:№\s*)?(?:после\s*)?(\d+)/)
  if (addNumber && /после/.test(low)) {
    return [{ operation: 'add_slide', params: { position: Number(addNumber[1]) + 1 } }]
  }
  if (low.includes('в конец') && low.includes('слайд') && low.includes('добав')) {
    return [{ operation: 'add_slide', params: { position: 'end' } }]
  }
  if (low.includes('в начало') && low.includes('слайд') && low.includes('добав')) {
    return [{ operation: 'add_slide', params: { position: 'start' } }]
  }
  if (low.includes('добав') && low.includes('слайд')) {
    return [{ operation: 'add_slide', params: { position: 'end' } }]
  }
  if ((low.includes('удали') || low.includes('убери') || low.includes('удалить')) && low.includes('слайд')) {
    const which = low.includes('перв') ? 'first'
      : extractSlideNumber(instruction) ?? 'last'
    return [{ operation: 'delete_slide', params: { which } }]
  }
  if (/шаблон|оформлен/.test(low) && /примени|установи|поставь|возьми/.test(low)) {
    const templateName = extractTemplateName(instruction)
    if (templateName) {
      return [{ operation: 'apply_template', params: { template_name: templateName } }]
    }
    return [{ operation: 'save_instruction', params: { instruction } }]
  }
  if (/переимен/i.test(low)) {
    const newName = extractRenameTarget(instruction)
    if (newName) {
      return [{ operation: 'rename_presentation', params: { new_title: newName } }]
    }
  }
  return [{ operation: 'save_instruction', params: { instruction } }]
}
