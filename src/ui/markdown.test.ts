import { describe, expect, it } from 'vitest'
import { renderMarkdown } from './markdown'

describe('renderMarkdown', () => {
  it('vykreslí běžný markdown včetně checkboxů z AC', () => {
    const html = renderMarkdown('**tučně** a `kód`\n\n- [x] hotovo\n- [ ] zbývá')
    expect(html).toContain('<strong>tučně</strong>')
    expect(html).toContain('<code>kód</code>')
    expect(html).toMatch(/<input[^>]*checked[^>]*>/)
    expect(html).toMatch(/<input[^>]*disabled[^>]*>/)
  })

  it('odstraní skripty, obsluhy událostí a javascript: odkazy', () => {
    const html = renderMarkdown(
      '<script>alert(1)</script><img src=x onerror="alert(2)">\n\n[klik](javascript:alert(3)) <a href="javascript:alert(4)">a</a>\n\n<iframe src="https://example.com"></iframe>',
    )
    expect(html).not.toContain('<script')
    expect(html).not.toContain('onerror')
    expect(html).not.toContain('javascript:')
    expect(html).not.toContain('<iframe')
    expect(html).toContain('klik')
  })

  it('odkazy ven otevře do nové karty bez přístupu k aplikaci', () => {
    const html = renderMarkdown('[PR](https://github.com/SuperEddie17/hub-app/pull/1)')
    expect(html).toContain('target="_blank"')
    expect(html).toContain('rel="noopener noreferrer"')
  })

  it('odkazy v rámci aplikace nechá být', () => {
    expect(renderMarkdown('[detail](#/p/hub-app)')).not.toContain('target=')
  })
})
