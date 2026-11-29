import DOMPurify from 'dompurify'
import { marked } from 'marked'

// Odkazy z obsahu hubu se otevírají mimo aplikaci a bez přístupu k ní.
DOMPurify.addHook('afterSanitizeAttributes', (node) => {
  if (node.tagName === 'A' && node.getAttribute('href')) {
    const href = node.getAttribute('href')!
    if (!href.startsWith('#')) {
      node.setAttribute('target', '_blank')
      node.setAttribute('rel', 'noopener noreferrer')
    }
  }
})

/**
 * Převede markdown z hubu na bezpečné HTML. Obsah hubu píšou i agenti, takže
 * se vždy čistí přes DOMPurify (žádné skripty, obsluhy událostí ani `javascript:`).
 */
export function renderMarkdown(source: string): string {
  const html = marked.parse(source, { async: false, gfm: true, breaks: false })
  return DOMPurify.sanitize(html, {
    USE_PROFILES: { html: true },
    FORBID_TAGS: ['style', 'form', 'button', 'iframe'],
    ADD_ATTR: ['target'],
  })
}
