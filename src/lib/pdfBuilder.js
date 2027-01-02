import { jsPDF } from 'jspdf'
import { flattenBullets } from './bullets.js'

function hexToRgb(hex) {
  return [0, 2, 4].map((offset) => parseInt(hex.slice(offset, offset + 2), 16))
}

const SLIDE_W = 297
const SLIDE_H = 190
const MARGIN = 18
const BRAND_ASSET_PATHS = {
  logoVertical: '/assets/rosvodokanal/logo_vertical.png',
  logoHorizontal: '/assets/rosvodokanal/logo_horizontal.png',
  wave: '/assets/rosvodokanal/wave.png',
}
const KOMKPA_BRAND_ASSET_PATHS = {
  logoVertical: '/assets/komkpa/image2.png',
  logoHorizontal: '/assets/komkpa/image3.png',
  coverPhoto: '/assets/komkpa/image1.jpeg',
}

async function loadImageData(path) {
  const response = await fetch(path)
  if (!response.ok) throw new Error(`Не удалось загрузить ассет шаблона: ${path}`)
  const bytes = new Uint8Array(await response.arrayBuffer())
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  const mime = path.toLowerCase().endsWith('.jpeg') || path.toLowerCase().endsWith('.jpg') ? 'image/jpeg' : 'image/png'
  return `data:${mime};base64,${btoa(binary)}`
}

async function loadBrandAssets() {
  const [logoVertical, logoHorizontal, wave] = await Promise.all(
    Object.values(BRAND_ASSET_PATHS).map(loadImageData),
  )
  return { logoVertical, logoHorizontal, wave }
}

async function loadKomkpaBrandAssets() {
  const [logoVertical, logoHorizontal, coverPhoto] = await Promise.all(
    Object.values(KOMKPA_BRAND_ASSET_PATHS).map(loadImageData),
  )
  return { logoVertical, logoHorizontal, wave: null, coverPhoto }
}

function rgb(arr) {
  return { r: arr[0], g: arr[1], b: arr[2] }
}

function setFill(doc, color) {
  const c = rgb(color)
  doc.setFillColor(c.r, c.g, c.b)
}

function setText(doc, color) {
  const c = rgb(color)
  doc.setTextColor(c.r, c.g, c.b)
}

function setDraw(doc, color) {
  const c = rgb(color)
  doc.setDrawColor(c.r, c.g, c.b)
}

function addBackground(doc, theme) {
  setFill(doc, theme.colors.light)
  doc.rect(0, 0, SLIDE_W, SLIDE_H, 'F')
}

function addTitleSlide(doc, title, theme, visualAdvisor, brandAssets) {
  const c = theme.colors
  const komkpa = !visualAdvisor && theme.brandId === 'komkpa_rvk' && brandAssets?.coverPhoto
  if (komkpa) {
    doc.addImage(brandAssets.coverPhoto, 'JPEG', 0, 0, SLIDE_W, SLIDE_H)
  } else {
    setFill(doc, visualAdvisor ? [226, 232, 240] : c.dark)
    doc.rect(0, 0, SLIDE_W, SLIDE_H, 'F')
    if (visualAdvisor) {
      setFill(doc, [203, 213, 225])
      doc.rect(0, 0, SLIDE_W, SLIDE_H, 'F')
      setFill(doc, c.primary)
      doc.setGState(new doc.GState({ opacity: 0.08 }))
      doc.rect(0, 0, SLIDE_W, SLIDE_H, 'F')
      doc.setGState(new doc.GState({ opacity: 1 }))
    }
  }

  setText(doc, komkpa ? c.dark : visualAdvisor ? c.dark : [255, 255, 255])
  doc.setFont(theme.font, 'bold')
  doc.setFontSize(komkpa ? 28 : 32)
  const lines = doc.splitTextToSize(title, komkpa ? 247 : SLIDE_W - 2 * MARGIN)
  const titleX = komkpa ? 148.5 : visualAdvisor ? SLIDE_W / 2 : MARGIN
  const titleY = komkpa ? 93 : 70
  doc.text(lines, titleX, titleY, komkpa || visualAdvisor ? { align: 'center' } : undefined)

  if (komkpa) {
    doc.setFont('DejaVuSans', 'normal')
    doc.setFontSize(18)
    setText(doc, [102, 102, 102])
    doc.text('В.А. Коваленко – руководитель проекта', 148.5, 132, { align: 'center' })
    doc.setFontSize(14)
    setText(doc, [36, 57, 112])
    doc.text('www.rosvodokanal.ru', 10.9, 174)
    doc.text(formatPresentationDate(), 286.1, 178, { align: 'right' })
  }

  if (!komkpa) {
    setFill(doc, c.primary)
    doc.rect(visualAdvisor ? (SLIDE_W - 60) / 2 : MARGIN, 70 + lines.length * 12 + 6, 60, 1.5, 'F')
  }
  if (brandAssets) {
    if (komkpa && brandAssets.logoVertical) doc.addImage(brandAssets.logoVertical, 'PNG', 238, -10, 69.5, 56.2)
    else if (brandAssets.logoVertical) doc.addImage(brandAssets.logoVertical, 'PNG', 129.5, 8, 38, 51)
    if (brandAssets.wave) doc.addImage(brandAssets.wave, 'PNG', 0, 127, SLIDE_W, 63)
  }
}

function addSlideHeader(doc, spec, theme, brandAssets) {
  const c = theme.colors
  const komkpa = theme.brandId === 'komkpa_rvk'
  const titleX = komkpa ? 10.9 : MARGIN
  const titleW = komkpa ? 230 : SLIDE_W - 2 * MARGIN

  setText(doc, c.dark)
  doc.setFont(theme.font, 'bold')
  doc.setFontSize(22)
  const lines = doc.splitTextToSize(spec.title, titleW)
  doc.text(lines, titleX, komkpa ? 11 : 18)

  setFill(doc, c.primary)
  if (komkpa) doc.rect(10.9, 18.7, 275, 0.7, 'F')
  else doc.rect(MARGIN, 18 + lines.length * 9 + 2, 40, 1, 'F')
  if (brandAssets) {
    if (komkpa && brandAssets.logoHorizontal) doc.addImage(brandAssets.logoHorizontal, 'PNG', 261.3, -3, 32.3, 26.1)
    else if (brandAssets.logoHorizontal) doc.addImage(brandAssets.logoHorizontal, 'PNG', 250, 5, 29, 11)
    if (brandAssets.wave) doc.addImage(brandAssets.wave, 'PNG', 0, 179, SLIDE_W, 11)
  }
}

function addClosingSlide(doc, theme, brandAssets) {
  addBackground(doc, theme)
  if (brandAssets) {
    if (brandAssets.logoVertical) doc.addImage(brandAssets.logoVertical, 'PNG', 130, 28, 37, 49)
    if (brandAssets.wave) doc.addImage(brandAssets.wave, 'PNG', 0, 154, SLIDE_W, 36)
  }
}

function formatPresentationDate() {
  const date = new Date()
  const day = String(date.getDate()).padStart(2, '0')
  const month = String(date.getMonth() + 1).padStart(2, '0')
  return `${day}.${month}.${date.getFullYear()}`
}

function addPageNumber(doc, number, theme) {
  setText(doc, theme.brandId === 'komkpa_rvk' ? theme.colors.primary : theme.colors.muted)
  doc.setFont(theme.font, 'normal')
  doc.setFontSize(9)
  doc.text(String(number), theme.brandId === 'komkpa_rvk' ? SLIDE_W - 10.9 : SLIDE_W - MARGIN, SLIDE_H - 8, { align: 'right' })
}

function drawTextSlide(doc, spec, theme, yStart) {
  const c = theme.colors
  const flat = flattenBullets(spec.bullets)
  if (flat.length === 0) return

  const totalLen = flat.reduce((sum, item) => sum + item.text.length, 0)
  let fontSize = 20
  if (totalLen > 900) fontSize = 12
  else if (totalLen > 600) fontSize = 14
  else if (totalLen > 400) fontSize = 16
  else if (totalLen > 250) fontSize = 18

  const MARKERS = ['\u2022', '\u2013', '\u00B7']
  doc.setFont(theme.font, 'normal')

  const maxW = SLIDE_W - 2 * MARGIN - 8
  let y = yStart
  for (const item of flat) {
    const indent = MARGIN + item.level * 6
    doc.setFontSize(Math.max(fontSize - item.level * 2, 10))
    setText(doc, c.text)
    doc.text(MARKERS[item.level] || MARKERS[2], indent, y)
    const wrapped = doc.splitTextToSize(item.text, maxW - item.level * 6)
    doc.text(wrapped, indent + 8, y)
    y += wrapped.length * (fontSize * 0.5 + 4) + 4
    if (y > SLIDE_H - MARGIN) break
  }
}

function drawTableSlide(doc, spec, theme, yStart) {
  const c = theme.colors
  const data = spec.table
  const cols = data.headers.length
  const colW = (SLIDE_W - 2 * MARGIN) / cols
  const rowH = 10
  const rows = data.rows.length + 1
  let fontSize = 12
  if (rows > 12) fontSize = 9
  else if (rows > 8) fontSize = 10

  let y = yStart
  doc.setFont(theme.font, 'bold')
  doc.setFontSize(fontSize)

  setFill(doc, c.primary)
  doc.rect(MARGIN, y - 6, SLIDE_W - 2 * MARGIN, rowH, 'F')
  setText(doc, [255, 255, 255])
  data.headers.forEach((h, i) => {
    doc.text(doc.splitTextToSize(String(h), colW - 4), MARGIN + i * colW + 2, y)
  })
  y += rowH

  doc.setFont(theme.font, 'normal')
  setText(doc, c.text)
  for (const row of data.rows) {
    setFill(doc, [255, 255, 255])
    doc.rect(MARGIN, y - 6, SLIDE_W - 2 * MARGIN, rowH, 'F')
    setDraw(doc, [203, 213, 225])
    doc.setLineWidth(0.3)
    doc.rect(MARGIN, y - 6, SLIDE_W - 2 * MARGIN, rowH)
    row.forEach((cell, i) => {
      doc.text(doc.splitTextToSize(String(cell), colW - 4), MARGIN + i * colW + 2, y)
    })
    y += rowH
    if (y > SLIDE_H - MARGIN) break
  }
}

function drawChartSlide(doc, spec, theme, yStart) {
  const c = theme.colors
  const data = spec.chart
  const chartX = MARGIN
  const chartY = yStart
  const chartW = SLIDE_W - 2 * MARGIN
  const chartH = SLIDE_H - yStart - MARGIN

  const values = data.series.flatMap((s) => s.values)
  const maxVal = Math.max(...values, 0)
  const minVal = Math.min(...values, 0)
  const range = maxVal - minVal || 1

  if (data.kind === 'pie') {
    const total = data.series[0].values.reduce((a, b) => a + b, 0) || 1
    const cx = chartX + chartW / 2
    const cy = chartY + chartH / 2
    const radius = Math.min(chartW, chartH) / 2 - 10
    const palette = [c.primary, c.accent, c.muted, [148, 163, 184], [167, 139, 250], [251, 146, 60]]
    let startAngle = 0
    data.categories.forEach((cat, i) => {
      const val = data.series[0].values[i] || 0
      const angle = (val / total) * 2 * Math.PI
      setFill(doc, palette[i % palette.length])
      doc.ellipse(cx, cy, radius, radius, startAngle, startAngle + angle, 'F')
      startAngle += angle
    })
    setText(doc, c.text)
    doc.setFontSize(10)
    data.categories.forEach((cat, i) => {
      doc.text(`${cat}: ${data.series[0].values[i] || 0}`, chartX, chartY + chartH - 4 + i * 0)
    })
  } else {
    const plotH = chartH - 20
    const plotY = chartY
    const zeroY = plotY + plotH * (maxVal / range)
    const cats = data.categories
    const stepX = chartW / cats.length

    setDraw(doc, c.muted)
    doc.setLineWidth(0.3)
    doc.line(chartX, zeroY, chartX + chartW, zeroY)

    setText(doc, c.muted)
    doc.setFontSize(9)
    doc.setFont(theme.font, 'normal')
    cats.forEach((cat, i) => {
      doc.text(String(cat), chartX + i * stepX + stepX / 2, chartY + chartH + 2, { align: 'center' })
    })

    const palette = [c.primary, c.accent, c.muted, [148, 163, 184]]
    if (data.kind === 'line') {
      data.series.forEach((s, si) => {
        setDraw(doc, palette[si % palette.length])
        doc.setLineWidth(1.5)
        for (let i = 0; i < cats.length - 1; i++) {
          const x1 = chartX + i * stepX + stepX / 2
          const x2 = chartX + (i + 1) * stepX + stepX / 2
          const y1 = zeroY - (s.values[i] / range) * plotH
          const y2 = zeroY - (s.values[i + 1] / range) * plotH
          doc.line(x1, y1, x2, y2)
        }
      })
    } else {
      const barW = stepX / (data.series.length + 1)
      data.series.forEach((s, si) => {
        setFill(doc, palette[si % palette.length])
        s.values.forEach((val, i) => {
          const x = chartX + i * stepX + si * barW + stepX / 4
          const h = (val / range) * plotH
          const y = val >= 0 ? zeroY - h : zeroY
          doc.rect(x, y, barW - 1, Math.abs(h), 'F')
        })
      })
    }

    if (data.series.length > 1 || data.kind === 'line') {
      setText(doc, c.text)
      doc.setFontSize(9)
      data.series.forEach((s, i) => {
        const lx = chartX + chartW - 50
        const ly = chartY + 4 + i * 8
        setFill(doc, palette[i % palette.length])
        doc.rect(lx, ly - 3, 4, 3, 'F')
        setText(doc, c.text)
        doc.text(s.name, lx + 6, ly)
      })
    }
  }
}

function drawComparisonSlide(doc, spec, theme, yStart) {
  const c = theme.colors
  const data = spec.comparison
  const gap = 8
  const colW = (SLIDE_W - 2 * MARGIN - gap) / 2
  const leftX = MARGIN
  const rightX = leftX + colW + gap

  setFill(doc, c.primary)
  doc.rect(leftX, yStart - 6, colW, 10, 'F')
  setText(doc, [255, 255, 255])
  doc.setFont(theme.font, 'bold')
  doc.setFontSize(16)
  doc.text(doc.splitTextToSize(data.left_title, colW - 4), leftX + 2, yStart)

  setFill(doc, c.accent)
  doc.rect(rightX, yStart - 6, colW, 10, 'F')
  doc.text(doc.splitTextToSize(data.right_title, colW - 4), rightX + 2, yStart)

  let leftY = yStart + 14
  let rightY = yStart + 14
  doc.setFont(theme.font, 'normal')
  doc.setFontSize(14)
  setText(doc, c.text)

  for (const item of data.left_items || []) {
    doc.text('\u2022', leftX, leftY)
    const wrapped = doc.splitTextToSize(item, colW - 8)
    doc.text(wrapped, leftX + 6, leftY)
    leftY += wrapped.length * 8 + 3
  }
  for (const item of data.right_items || []) {
    doc.text('\u2022', rightX, rightY)
    const wrapped = doc.splitTextToSize(item, colW - 8)
    doc.text(wrapped, rightX + 6, rightY)
    rightY += wrapped.length * 8 + 3
  }
}

function drawImageSlide(doc, spec, theme, yStart) {
  const base64 = spec.image.base64
  const maxW = SLIDE_W - 2 * MARGIN
  const maxH = SLIDE_H - yStart - MARGIN
  try {
    doc.addImage(`data:image/png;base64,${base64}`, 'PNG', MARGIN, yStart, maxW, maxH, undefined, 'FAST')
  } catch {
    setText(doc, theme.colors.muted)
    doc.setFontSize(14)
    doc.text('Изображение недоступно для предпросмотра', MARGIN, yStart + 10)
  }
}

async function loadFont(doc, url, fileName, style) {
  const response = await fetch(url)
  if (!response.ok) throw new Error(`Не удалось загрузить шрифт: ${url}`)
  const buffer = await response.arrayBuffer()
  const bytes = new Uint8Array(buffer)
  let binary = ''
  for (let i = 0; i < bytes.length; i += 1) binary += String.fromCharCode(bytes[i])
  doc.addFileToVFS(fileName, btoa(binary))
  doc.addFont(fileName, 'DejaVuSans', style)
}

function mapProfileAssets(assets) {
  if (!assets) return null
  const pick = (pattern) =>
    Object.entries(assets).find(([key]) => pattern.test(key))?.[1] ?? null
  return {
    logoVertical: pick(/vertical/i),
    logoHorizontal: pick(/horizontal/i),
    wave: pick(/wave|волн/i),
  }
}

export async function buildPdf(title, slides, presentationTheme) {
  const visualAdvisor = slides.some((slide) => slide.visualAdvisor)
  const colors = Object.fromEntries(Object.entries(presentationTheme.colors).map(([key, hex]) => [key, hexToRgb(hex)]))
  const theme = { colors, font: 'DejaVuSans', brandId: presentationTheme.brandId }
  const brandAssets = presentationTheme.brandId === 'rosvodokanal'
    ? await loadBrandAssets()
    : presentationTheme.brandId === 'komkpa_rvk'
      ? await loadKomkpaBrandAssets()
      : mapProfileAssets(presentationTheme.brandAssets)
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: [SLIDE_W, SLIDE_H] })
  await loadFont(doc, '/fonts/DejaVuSans.ttf', 'DejaVuSans.ttf', 'normal')
  await loadFont(doc, '/fonts/DejaVuSans-Bold.ttf', 'DejaVuSans-Bold.ttf', 'bold')

  addTitleSlide(doc, title, theme, visualAdvisor, brandAssets)
  addPageNumber(doc, 1, theme)

  for (const [index, spec] of slides.entries()) {
    doc.addPage()
    if (spec.type === 'closing' && brandAssets) {
      addClosingSlide(doc, theme, brandAssets)
      addPageNumber(doc, index + 2, theme)
      continue
    }

    addBackground(doc, theme)
    addSlideHeader(doc, spec, theme, brandAssets)
    addPageNumber(doc, index + 2, theme)

    const yStart = 36
    if (spec.type === 'text') drawTextSlide(doc, spec, theme, yStart)
    else if (spec.type === 'table') drawTableSlide(doc, spec, theme, yStart)
    else if (spec.type === 'chart') drawChartSlide(doc, spec, theme, yStart)
    else if (spec.type === 'comparison') drawComparisonSlide(doc, spec, theme, yStart)
    else if (spec.type === 'image') drawImageSlide(doc, spec, theme, yStart)
  }

  return doc.output('blob')
}
