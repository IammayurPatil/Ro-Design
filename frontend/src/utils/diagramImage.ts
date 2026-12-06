/**
 * Turns the on-screen System configuration drawing into a PNG for the PDF report.
 *
 * The drawing is styled by the page's CSS, which a stand-alone SVG image cannot see, so the diagram rules are copied
 * into the exported SVG. Dark-theme overrides are left out (the report is printed on white), the flowing animation is
 * stopped and the moving arrows (positioned by the animation) are dropped.
 */
const SVG_NS = 'http://www.w3.org/2000/svg'

function diagramCss(): string {
  const out: string[] = []
  for (const sheet of Array.from(document.styleSheets)) {
    let rules: CSSRuleList
    try { rules = sheet.cssRules } catch { continue } // cross-origin sheet
    for (const rule of Array.from(rules)) {
      // only plain style rules about the diagram; media queries and [data-theme] rules are the dark overrides
      if (rule instanceof CSSStyleRule && rule.selectorText.includes('pfd') && !rule.selectorText.includes('data-theme') && !rule.selectorText.includes(':root')) {
        out.push(rule.cssText)
      }
    }
  }
  out.push('.pfd-flow, .pfd-spin, .pfd-pop { animation: none !important; } .pfd-calc { opacity: 1 !important; }')
  return out.join('\n')
}

/** Renders `svg` (the `svg.pfd` element) to a PNG data URL. `scale` 2 keeps the text sharp in the PDF. */
export async function diagramToPng(svg: SVGSVGElement, scale = 2): Promise<string> {
  const vb = svg.viewBox.baseVal
  const w = vb.width || svg.clientWidth
  const h = vb.height || svg.clientHeight

  const clone = svg.cloneNode(true) as SVGSVGElement
  clone.querySelectorAll('.pfd-arrow, .pfd-edit, title').forEach((n) => n.remove())
  clone.removeAttribute('style')
  clone.removeAttribute('class')
  clone.setAttribute('class', 'pfd pfd-scope')
  clone.setAttribute('xmlns', SVG_NS)
  clone.setAttribute('width', String(w))
  clone.setAttribute('height', String(h))
  clone.setAttribute('data-stale', 'false')
  clone.setAttribute('style', "font-family: 'Segoe UI', Roboto, Arial, sans-serif")

  const style = document.createElementNS(SVG_NS, 'style')
  style.textContent = diagramCss()
  const paper = document.createElementNS(SVG_NS, 'rect')
  paper.setAttribute('width', String(w))
  paper.setAttribute('height', String(h))
  paper.setAttribute('fill', '#ffffff')
  clone.insertBefore(paper, clone.firstChild)
  clone.insertBefore(style, clone.firstChild)

  const url = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(clone))}`
  const img = new Image()
  img.decoding = 'async'
  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve()
    img.onerror = () => reject(new Error('Could not draw the system configuration picture.'))
    img.src = url
  })
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(w * scale)
  canvas.height = Math.round(h * scale)
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Could not draw the system configuration picture.')
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
  return canvas.toDataURL('image/png')
}
