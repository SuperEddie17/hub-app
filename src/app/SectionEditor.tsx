import { useState } from 'preact/hooks'
import { editSection } from '../lib/sections'
import { renderMarkdown } from '../ui/markdown'
import { useItemWrite, WriteProblemView, type ItemWriteOptions } from './item-write'

export interface SectionEditorProps extends ItemWriteOptions {
  title: string
  /** Text sekce ze souboru, `''` když sekce chybí. */
  body: string
  onClose: () => void
}

type Mode = 'edit' | 'preview'

/**
 * Úprava textu jedné sekce s náhledem markdownu. Na telefonu se přepíná
 * Úprava / Náhled, na širokém displeji jsou obě části vedle sebe.
 */
export function SectionEditor(props: SectionEditorProps) {
  const { item, title, body, onClose } = props
  const [draft, setDraft] = useState(body)
  const [mode, setMode] = useState<Mode>('edit')
  const { busy, problem, run, reload } = useItemWrite(props)
  const id = `section-${title.replace(/\W+/g, '-')}`

  async function save(e: Event) {
    e.preventDefault()
    if (await run((content, date) => editSection(content, item.kind, title, draft, date))) {
      onClose()
    }
  }

  return (
    <form class={`section-editor mode-${mode}`} onSubmit={save} aria-label={`Úprava: ${title}`}>
      <div class="section-editor-modes" role="group" aria-label="Zobrazení">
        <button
          type="button"
          class="button"
          aria-pressed={mode === 'edit'}
          onClick={() => setMode('edit')}
        >
          Úprava
        </button>
        <button
          type="button"
          class="button"
          aria-pressed={mode === 'preview'}
          onClick={() => setMode('preview')}
        >
          Náhled
        </button>
      </div>

      <div class="section-editor-panes">
        <label class="field section-editor-edit" for={id}>
          <span class="visually-hidden">Text sekce {title}</span>
          <textarea
            id={id}
            name="section"
            rows={10}
            value={draft}
            onInput={(e) => setDraft(e.currentTarget.value)}
            disabled={busy}
            spellcheck
          />
        </label>
        <div class="section-editor-preview" aria-label={`Náhled: ${title}`} role="region">
          {draft.trim() ? (
            <div
              class="markdown"
              // Obsah je vyčištěný přes DOMPurify v renderMarkdown().
              dangerouslySetInnerHTML={{ __html: renderMarkdown(draft) }}
            />
          ) : (
            <p class="muted">Prázdné.</p>
          )}
        </div>
      </div>

      <div class="transitions">
        <button type="submit" class="button button-primary" disabled={busy || draft === body}>
          Uložit
        </button>
        <button type="button" class="button" onClick={onClose} disabled={busy}>
          Zrušit
        </button>
      </div>

      <WriteProblemView problem={problem} busy={busy} onReload={reload} kept="text zůstane" />
    </form>
  )
}
