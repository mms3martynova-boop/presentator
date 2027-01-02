import { flattenBullets } from '../lib/bullets.js'

// Список пунктов с поддержкой вложенности до трёх уровней:
// маркеры •, –, · и CSS-отступы по уровню.
export default function BulletList({ items, className }) {
  return (
    <ul className={className}>
      {flattenBullets(items).map((item, i) => (
        <li key={i} className={item.level ? `bullet-lv${item.level}` : undefined}>
          {item.text}
        </li>
      ))}
    </ul>
  )
}
