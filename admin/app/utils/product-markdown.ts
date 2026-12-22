function escapeHtml(value: string) {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function inlineMarkdown(value: string) {
  let html = escapeHtml(value)
  html = html.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>')
  html = html.replace(/`([^`]+)`/g, '<code>$1</code>')
  html = html.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
  html = html.replace(/__([^_]+)__/g, '<strong>$1</strong>')
  html = html.replace(/\*([^*\n]+)\*/g, '<em>$1</em>')
  html = html.replace(/_([^_\n]+)_/g, '<em>$1</em>')
  return html
}

export function renderProductMarkdown(source?: string | null) {
  if (!source?.trim()) return ''
  const lines = source.replace(/\r\n?/g, '\n').split('\n')
  const blocks: string[] = []
  let index = 0
  while (index < lines.length) {
    const line = lines[index]!.trim()
    if (!line) { index++; continue }
    if (/^([-*_])\1\1+\s*$/.test(line)) { blocks.push('<hr>'); index++; continue }
    const heading = line.match(/^(#{1,3})\s+(.+)$/)
    if (heading) { const level = Math.min(heading[1]!.length + 1, 4); blocks.push(`<h${level}>${inlineMarkdown(heading[2]!)}</h${level}>`); index++; continue }
    if (line.startsWith('|') && index + 1 < lines.length && /^\s*\|?\s*:?-{3,}/.test(lines[index + 1]!)) {
      const cells = (row: string) => row.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map(cell => cell.trim())
      const head = cells(line)
      index += 2
      const rows: string[] = []
      while (index < lines.length && lines[index]!.trim().startsWith('|')) {
        rows.push(`<tr>${cells(lines[index]!).map(cell => `<td>${inlineMarkdown(cell)}</td>`).join('')}</tr>`)
        index++
      }
      blocks.push(`<div class="product-description-table-wrap"><table><thead><tr>${head.map(cell => `<th>${inlineMarkdown(cell)}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table></div>`)
      continue
    }
    if (/^>\s?/.test(line)) {
      const quote: string[] = []
      while (index < lines.length && /^>\s?/.test(lines[index]!.trim())) quote.push(inlineMarkdown(lines[index++]!.trim().replace(/^>\s?/, '')))
      blocks.push(`<blockquote>${quote.join('<br>')}</blockquote>`)
      continue
    }
    if (/^[-*+]\s+/.test(line)) {
      const items: string[] = []
      while (index < lines.length && /^\s*[-*+]\s+/.test(lines[index]!)) items.push(`<li>${inlineMarkdown(lines[index++]!.trim().replace(/^[-*+]\s+/, ''))}</li>`)
      blocks.push(`<ul>${items.join('')}</ul>`)
      continue
    }
    if (/^\d+\.\s+/.test(line)) {
      const items: string[] = []
      while (index < lines.length && /^\s*\d+\.\s+/.test(lines[index]!)) items.push(`<li>${inlineMarkdown(lines[index++]!.trim().replace(/^\d+\.\s+/, ''))}</li>`)
      blocks.push(`<ol>${items.join('')}</ol>`)
      continue
    }
    const paragraph: string[] = []
    while (index < lines.length && lines[index]!.trim() && !/^(#{1,3}\s|>|[-*+]\s|\d+\.\s)/.test(lines[index]!.trim())) paragraph.push(lines[index++]!.trim())
    blocks.push(`<p>${paragraph.map(inlineMarkdown).join('<br>')}</p>`)
  }
  return blocks.join('')
}
