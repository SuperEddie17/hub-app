import { useEffect, useState } from 'preact/hooks'
import { allowedParentKinds, loadParentOptions, type ParentOption } from '../lib/create'
import { KIND_LABEL, type ItemKind } from '../lib/detail'
import { useHub } from './hub-context'

export interface ParentPickerProps {
  slug: string
  /** Typ položky, které se rodič vybírá; určuje nabídku podle pravidel README. */
  childKind: ItemKind
  /** ID vybraného rodiče, nebo `''`. */
  value: string
  onChange: (parent: ParentOption | null) => void
  disabled?: boolean
  /** ID, která se nenabízí (např. položka sama). */
  exclude?: readonly string[]
}

/** Skupiny shora dolů jako hierarchie: Epicy, pak Story. */
const GROUP_ORDER: ItemKind[] = ['epic', 'story']

type Load =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'loaded'; options: ParentOption[] }

/**
 * Výběr rodiče podle pravidel README hubu: Task pod Story nebo Epic, Story pod Epic.
 * Epic rodiče nemá, pro něj se nic nevykreslí.
 */
export function ParentPicker({
  slug,
  childKind,
  value,
  onChange,
  disabled,
  exclude = [],
}: ParentPickerProps) {
  const { client } = useHub()
  const [load, setLoad] = useState<Load>({ status: 'loading' })
  const [attempt, setAttempt] = useState(0)
  const kinds = allowedParentKinds(childKind)

  useEffect(() => {
    if (!kinds.length) return
    let cancelled = false
    setLoad({ status: 'loading' })
    loadParentOptions(client, slug, childKind).then(
      (options) => !cancelled && setLoad({ status: 'loaded', options }),
      (error: unknown) =>
        !cancelled &&
        setLoad({
          status: 'error',
          message: error instanceof Error ? error.message : 'Rodiče se nepodařilo načíst.',
        }),
    )
    return () => {
      cancelled = true
    }
  }, [client, slug, childKind, attempt, kinds.length])

  if (!kinds.length) return null

  const options =
    load.status === 'loaded' ? load.options.filter((o) => !exclude.includes(o.id)) : []
  const hint = kinds.map((k) => KIND_LABEL[k]).join(' nebo ')
  // Současný rodič, který v nabídce není (hotový, zrušený, neexistující), zůstane vidět.
  const unknownValue = value && load.status === 'loaded' && !options.some((o) => o.id === value)

  return (
    <label class="field">
      <span>
        Rodič <span class="field-hint">({hint}, volitelné)</span>
      </span>
      <select
        name="parent"
        value={value}
        disabled={disabled || load.status !== 'loaded'}
        onChange={(e) => {
          const id = e.currentTarget.value
          if (!id) onChange(null)
          else {
            const option = options.find((o) => o.id === id)
            if (option) onChange(option)
          }
        }}
      >
        <option value="">{load.status === 'loading' ? 'Načítám…' : '— bez rodiče —'}</option>
        {unknownValue && <option value={value}>{value} (mimo nabídku)</option>}
        {GROUP_ORDER.filter((k) => kinds.includes(k)).map((kind) => {
          const group = options.filter((o) => o.kind === kind)
          if (!group.length) return null
          return (
            <optgroup key={kind} label={KIND_LABEL[kind]}>
              {group.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.title} ({o.id})
                </option>
              ))}
            </optgroup>
          )
        })}
      </select>
      {load.status === 'error' && (
        <span class="alert alert-error" role="alert">
          Rodiče se nepodařilo načíst. {load.message}{' '}
          <button type="button" class="button" onClick={() => setAttempt((n) => n + 1)}>
            Zkusit znovu
          </button>
        </span>
      )}
      {load.status === 'loaded' && !load.options.length && (
        <span class="field-hint">Projekt zatím nemá žádný aktivní {hint}.</span>
      )}
    </label>
  )
}
