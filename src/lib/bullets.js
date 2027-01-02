// Вложенные списки слайдов: уровни 1–3. Элемент bullets — строка (уровень 1)
// или объект { text, level: 1..3, children: [...] }. Плоские строки из старых
// презентаций полностью совместимы: flattenBullets приводит всё к одному
// виду [{ text, level }] с уровнем 0..2 (0-based) для рендеров.

export function flattenBullets(items) {
  const flat = []
  const walk = (list, defaultLevel0) => {
    for (const item of list ?? []) {
      if (typeof item === 'string') {
        flat.push({ text: item, level: Math.min(defaultLevel0, 2) })
        continue
      }
      if (!item || typeof item !== 'object' || Array.isArray(item)) continue
      const level0 = item.level === undefined
        ? Math.min(defaultLevel0, 2)
        : Math.min(2, Math.max(0, Number(item.level) - 1))
      if (typeof item.text === 'string' && item.text.trim()) {
        flat.push({ text: item.text, level: level0 })
      }
      if (Array.isArray(item.children)) walk(item.children, level0 + 1)
    }
  }
  walk(items, 0)
  return flat
}

export function bulletTexts(items) {
  return flattenBullets(items).map((b) => b.text)
}

// Валидация structured-данных: возвращает строку с понятным описанием
// ошибки или null, если структура корректна.
export function validateBullets(slideNumber, items, path = 'bullets', parentLevel = 0) {
  if (!Array.isArray(items)) {
    return `Слайд ${slideNumber}: поле ${path} должно быть списком`
  }
  for (const [i, item] of items.entries()) {
    const label = `${path}[${i}]`
    const stringLevel = parentLevel + 1
    if (typeof item === 'string') {
      if (stringLevel > 3) {
        return `Слайд ${slideNumber}: ${label} — вложенность глубже трёх уровней не поддерживается`
      }
      continue
    }
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      return `Слайд ${slideNumber}: ${label} должен быть строкой или объектом { text, level, children }`
    }
    if (typeof item.text !== 'string' || !item.text.trim()) {
      return `Слайд ${slideNumber}: ${label}.text обязателен`
    }
    let effective = parentLevel + 1
    if (item.level !== undefined) {
      if (!Number.isInteger(item.level) || item.level < 1 || item.level > 3) {
        return `Слайд ${slideNumber}: ${label}.level должен быть целым числом от 1 до 3`
      }
      effective = item.level
    }
    if (effective > 3) {
      return `Слайд ${slideNumber}: ${label} — вложенность глубже трёх уровней не поддерживается`
    }
    if (item.children !== undefined && item.children !== null) {
      if (!Array.isArray(item.children)) {
        return `Слайд ${slideNumber}: ${label}.children должен быть списком`
      }
      const nested = validateBullets(slideNumber, item.children, `${label}.children`, effective)
      if (nested) return nested
    }
  }
  return null
}

// Для редактора содержания: плоский текст с отступами «  - » для дочерних.
export function bulletsToEditableText(items) {
  return flattenBullets(items)
    .map(({ text, level }) => (level ? `${'  '.repeat(level)}- ${text}` : text))
    .join('\n')
}

// Обратно: строки редактора (с отступами ≥ 2 пробелов) → bullets.
export function parseEditableBullets(value) {
  const out = []
  for (const raw of String(value).split('\n')) {
    const text = raw.trim()
    if (!text) continue
    const level0 = Math.min(2, Math.floor(raw.match(/^[\t ]*/)[0].replace(/\t/g, '  ').length / 2))
    if (level0 > 0) out.push({ text: text.replace(/^[-*•]\s+/, ''), level: level0 + 1 })
    else out.push(text)
  }
  return out
}
