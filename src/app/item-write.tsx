import { useRef, useState } from 'preact/hooks'
import type { LoadedItem } from '../lib/detail'
import { isConflict } from '../lib/github'
import { diffItems, hasChanges, type ItemChanges } from '../lib/item-diff'
import { parseItem } from '../lib/item'
import { alwaysRetry, type RetryGuard, type RetryVerdict } from '../lib/retry'
import { STATUS_TITLES } from '../lib/board'
import { today, type AppliedTransition } from '../lib/workflow'
import { useHub } from './hub-context'

export type Prepare = (content: string, date: string) => AppliedTransition

/** Akce nad položkou; po konfliktu se dá zopakovat nad novou verzí. */
export interface WriteAction {
  /** Popisek na tlačítku Zopakovat, např. „→ Testing“. */
  label: string
  /** Má opakování nad novou verzí ještě smysl? Výchozí: vždy. */
  guard?: RetryGuard
  /** Po úspěšném zápisu (i zopakovaném), např. vyčistit poznámku. */
  onDone?: () => void
}

export type WriteProblem =
  | { kind: 'conflict'; label: string; changes: ItemChanges; verdict: RetryVerdict }
  /** Po konfliktu se nepodařilo načíst aktuální verzi. */
  | { kind: 'reload-failed'; message: string }
  | { kind: 'error'; message: string }
  | null

export const messageOf = (error: unknown) =>
  error instanceof Error ? error.message : String(error)

export interface ItemWriteOptions {
  item: LoadedItem
  /** Po uložení předá novou verzi položky. */
  onSaved: (item: LoadedItem) => void
  /** Načte aktuální verzi položky z hubu (po konfliktu), zobrazí ji a vrátí. */
  onReload: () => Promise<LoadedItem>
}

interface Pending {
  prepare: Prepare
  action: WriteAction
  /** Verze, nad kterou akce naposledy selhala konfliktem. */
  base: LoadedItem
  /** Aktuální verze načtená po konfliktu; zopakování jde nad ní. */
  latest?: LoadedItem
}

/**
 * Společná logika zápisu položky: změna se připraví nad aktuálním textem souboru
 * a zapíše jedním commitem se `sha`, takže cizí změnu nikdy nepřepíše. Při konfliktu
 * sama načte aktuální verzi, ukáže, co se změnilo, a podle `guard` nabídne akci
 * zopakovat nad novou verzí (s jejím `sha`). Rozepsané hodnoty drží volající.
 */
export function useItemWrite({ item, onSaved, onReload }: ItemWriteOptions) {
  const { client } = useHub()
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<WriteProblem>(null)
  const pending = useRef<Pending | null>(null)

  /** Zapíše akci nad `target`. Vrátí `true`, když se změna zapsala. */
  async function write(target: LoadedItem, prepare: Prepare, action: WriteAction) {
    setProblem(null)
    let applied: AppliedTransition
    try {
      applied = prepare(target.content, today())
    } catch (error) {
      setProblem({ kind: 'error', message: messageOf(error) })
      return false
    }
    setBusy(true)
    try {
      const result = await client.writeFile(
        target.path,
        applied.content,
        target.sha,
        applied.message,
      )
      pending.current = null
      onSaved({
        ...target,
        content: applied.content,
        sha: result.sha,
        parsed: parseItem(applied.content),
      })
      action.onDone?.()
      return true
    } catch (error) {
      if (!isConflict(error)) {
        setProblem({ kind: 'error', message: messageOf(error) })
        return false
      }
      pending.current = { prepare, action, base: target }
      await evaluate()
      return false
    } finally {
      setBusy(false)
    }
  }

  /** Načte aktuální verzi a rozhodne, jestli jde akci zopakovat. */
  async function evaluate() {
    const p = pending.current
    if (!p) return
    let latest: LoadedItem
    try {
      latest = await onReload()
    } catch (error) {
      setProblem({ kind: 'reload-failed', message: messageOf(error) })
      return
    }
    p.latest = latest
    const changes = diffItems(p.base.parsed, latest.parsed)
    let verdict = (p.action.guard ?? alwaysRetry)(p.base.parsed, latest.parsed)
    if (verdict.ok) {
      // Akce nad novou verzí může být zbytečná (např. stejná hodnota už je nastavená).
      try {
        p.prepare(latest.content, today())
      } catch (error) {
        verdict = { ok: false, reason: messageOf(error) }
      }
    }
    setProblem({ kind: 'conflict', label: p.action.label, changes, verdict })
  }

  function run(prepare: Prepare, action: WriteAction) {
    pending.current = null
    return write(item, prepare, action)
  }

  async function retry() {
    const p = pending.current
    if (!p?.latest) return false
    return write(p.latest, p.prepare, p.action)
  }

  async function reloadAgain() {
    setBusy(true)
    try {
      await evaluate()
    } finally {
      setBusy(false)
    }
  }

  function dismiss() {
    pending.current = null
    setProblem(null)
  }

  return { busy, problem, run, retry, reloadAgain, dismiss }
}

const FIELD_TITLES: Record<string, string> = {
  status: 'Stav',
  assignee: 'Assignee',
  'claimed-at': 'Claimed',
  blocked: 'Blokace',
  priority: 'Priorita',
  title: 'Název',
  labels: 'Labels',
  parent: 'Parent',
  pr: 'PR',
}

const showValue = (field: string, value: string) =>
  (field === 'status' ? STATUS_TITLES[value] : undefined) ?? (value || '—')

/** Kdo položku mezitím změnil, podle nových záznamů v Logu. */
export function changedBy(changes: ItemChanges): string {
  return changes.authors.length ? changes.authors.join(', ') : 'někdo jiný'
}

export function WriteProblemView({
  problem,
  busy,
  onRetry,
  onReloadAgain,
  onDismiss,
  kept,
}: {
  problem: WriteProblem
  busy: boolean
  onRetry: () => void
  onReloadAgain: () => void
  onDismiss: () => void
  /** Co zůstane, např. „poznámka zůstane“. */
  kept: string
}) {
  if (problem?.kind === 'conflict') {
    const { changes, verdict, label } = problem
    return (
      <div class="alert alert-warning conflict" role="alert">
        <p>
          <strong>Položku mezitím změnil {changedBy(changes)}.</strong> Nic jsem nepřepsal a načetl
          jsem aktuální verzi, {kept}.
        </p>
        {hasChanges(changes) ? (
          <ul class="conflict-changes" aria-label="Změny">
            {changes.fields.map((c) => (
              <li key={c.field}>
                {FIELD_TITLES[c.field] ?? c.field}: {showValue(c.field, c.from)} →{' '}
                {showValue(c.field, c.to)}
              </li>
            ))}
            {changes.sections.map((title) => (
              <li key={`s-${title}`}>Změněná sekce: {title}</li>
            ))}
            {changes.newLog.map((entry, i) => (
              <li key={`l-${i}`}>Log: {entry}</li>
            ))}
          </ul>
        ) : (
          <p>V hlavičce, sekcích ani Logu není vidět žádný rozdíl.</p>
        )}
        {!verdict.ok && <p class="conflict-refused">{verdict.reason} Nic jsem nezapsal.</p>}
        <div class="transitions">
          {verdict.ok && (
            <button type="button" class="button button-primary" onClick={onRetry} disabled={busy}>
              Zopakovat: {label}
            </button>
          )}
          <button type="button" class="button" onClick={onDismiss} disabled={busy}>
            Zavřít
          </button>
        </div>
      </div>
    )
  }
  if (problem?.kind === 'reload-failed') {
    return (
      <div class="alert alert-error" role="alert">
        <p>
          Položku mezitím změnil někdo jiný, nic jsem nepřepsal. Aktuální verzi se nepodařilo
          načíst: {problem.message}
        </p>
        <button type="button" class="button" onClick={onReloadAgain} disabled={busy}>
          Zkusit znovu
        </button>
      </div>
    )
  }
  if (problem?.kind === 'error') {
    return (
      <p class="alert alert-error" role="alert">
        {problem.message}
      </p>
    )
  }
  return null
}

/** Props pro `WriteProblemView` z `useItemWrite`. */
export function problemProps(w: ReturnType<typeof useItemWrite>) {
  return {
    problem: w.problem,
    busy: w.busy,
    onRetry: () => void w.retry(),
    onReloadAgain: () => void w.reloadAgain(),
    onDismiss: w.dismiss,
  }
}
