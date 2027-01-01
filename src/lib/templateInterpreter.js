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

export function templateCalls(instruction) {
  const low = instruction.toLowerCase()

  if (low.includes('в конец') && low.includes('слайд') && low.includes('добав')) {
    return [{ operation: 'add_empty_slide', params: { position: 'end' } }]
  }
  if (low.includes('в начало') && low.includes('слайд') && low.includes('добав')) {
    return [{ operation: 'add_empty_slide', params: { position: 'start' } }]
  }
  if ((low.includes('удали') || low.includes('убери') || low.includes('удалить')) && low.includes('слайд')) {
    return [{ operation: 'delete_slide', params: { which: low.includes('перв') ? 'first' : 'last' } }]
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
