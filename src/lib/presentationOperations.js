// Единый список операций MCP-инструмента update_presentation — полное
// покрытие домена редактирования презентации. Схема используется и для
// системного промпта LLM, и для валидации её ответа, и шаблонной грамматикой.

export const OPERATIONS = [
  {
    name: 'add_slide',
    description: 'Добавить пустой слайд',
    params: {
      position: 'необязательно; "start" — в начало, "end" (по умолчанию) — в конец, либо номер позиции (целое число, 1-базное)',
    },
  },
  {
    name: 'delete_slide',
    description: 'Удалить слайд',
    params: {
      which: '"first" — первый, "last" — последний, либо номер слайда (целое число, 1-базное)',
    },
  },
  {
    name: 'move_slide',
    description: 'Переместить слайд',
    params: {
      from: 'номер слайда (целое число, 1-базное)',
      to: 'новая позиция (целое число, 1-базное)',
    },
  },
  {
    name: 'duplicate_slide',
    description: 'Продублировать слайд',
    params: {
      which: '"first" — первый, "last" — последний, либо номер слайда (целое число, 1-базное)',
    },
  },
  {
    name: 'rename_presentation',
    description: 'Переименовать презентацию',
    params: { new_title: 'новое название, строка' },
  },
  {
    name: 'replace_text',
    description: 'Заменить заголовок и/или текст слайда',
    params: {
      which: '"first", "last" либо номер слайда (целое число, 1-базное); необязательно',
      new_title: 'необязательно; новый заголовок слайда, строка',
      new_text: 'необязательно; новый текст слайда — список пунктов (строк)',
    },
  },
  {
    name: 'reorder_slides',
    description: 'Изменить порядок слайдов',
    params: {
      order: 'новый порядок — список номеров слайдов, например [3, 1, 2]',
    },
  },
  {
    name: 'apply_template',
    description: 'Применить корпоративный шаблон по названию',
    params: { template_name: 'название шаблона, строка' },
  },
  {
    name: 'save_instruction',
    description: 'Сохранить фразу как инструкцию к доработке, если команда не соответствует другим операциям',
    params: { instruction: 'исходная фраза пользователя, строка' },
  },
]

export const OPERATION_NAMES = new Set(OPERATIONS.map((op) => op.name))

// Разбирает which: "first" | "last" | номер (1-базный). Возвращает
// { kind: 'first' } | { kind: 'last' } | { kind: 'index', index } или null.
export function resolveWhich(value, slideCount) {
  if (value === 'first') return { kind: 'first' }
  if (value === 'last') return { kind: 'last' }
  const n = Number(value)
  if (Number.isInteger(n) && n >= 1) {
    if (!slideCount || n > slideCount) return null
    return { kind: 'index', index: n - 1 }
  }
  return null
}
