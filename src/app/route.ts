import { useEffect, useState } from 'preact/hooks'

/** Stránky aplikace. URL je v hashi, takže funguje na GitHub Pages bez serveru. */
export type Route =
  | { name: 'projects' }
  | { name: 'new-project' }
  | { name: 'board'; slug: string; parent?: string }
  | { name: 'hierarchy'; slug: string }
  | { name: 'roadmap'; slug: string }
  | { name: 'epics'; slug: string }
  | { name: 'bugs'; slug: string; parent?: string }
  | { name: 'item'; slug: string; id: string }
  | { name: 'new'; slug: string }

const SEGMENT = /^[A-Za-z0-9._-]+$/

export function parseRoute(hash: string): Route {
  const raw = hash.replace(/^#\/?/, '')
  const queryAt = raw.indexOf('?')
  const path = queryAt === -1 ? raw : raw.slice(0, queryAt)
  const query = new URLSearchParams(queryAt === -1 ? '' : raw.slice(queryAt + 1))
  const parts = path
    .split('/')
    .filter(Boolean)
    .map((part) => {
      try {
        return decodeURIComponent(part)
      } catch {
        return ''
      }
    })
  if (!parts.every((p) => SEGMENT.test(p))) return { name: 'projects' }
  if (parts[0] === 'new-project' && parts.length === 1) return { name: 'new-project' }
  if (parts[0] === 'p' && parts.length === 2) {
    // Filtr nástěnky podle Epicu nebo Story; neplatné ID se ignoruje.
    const parent = query.get('parent')
    return parent && SEGMENT.test(parent)
      ? { name: 'board', slug: parts[1]!, parent }
      : { name: 'board', slug: parts[1]! }
  }
  if (parts[0] === 'p' && parts[2] === 'hierarchy' && parts.length === 3) {
    return { name: 'hierarchy', slug: parts[1]! }
  }
  if (parts[0] === 'p' && parts[2] === 'roadmap' && parts.length === 3) {
    return { name: 'roadmap', slug: parts[1]! }
  }
  if (parts[0] === 'p' && parts[2] === 'epics' && parts.length === 3) {
    return { name: 'epics', slug: parts[1]! }
  }
  if (parts[0] === 'p' && parts[2] === 'bugs' && parts.length === 3) {
    const parent = query.get('parent')
    return parent && SEGMENT.test(parent)
      ? { name: 'bugs', slug: parts[1]!, parent }
      : { name: 'bugs', slug: parts[1]! }
  }
  if (parts[0] === 'p' && parts[2] === 'new' && parts.length === 3) {
    return { name: 'new', slug: parts[1]! }
  }
  if (parts[0] === 'p' && parts[2] === 'item' && parts.length === 4) {
    return { name: 'item', slug: parts[1]!, id: parts[3]! }
  }
  return { name: 'projects' }
}

export function routeHref(route: Route): string {
  switch (route.name) {
    case 'projects':
      return '#/'
    case 'new-project':
      return '#/new-project'
    case 'board': {
      const base = `#/p/${encodeURIComponent(route.slug)}`
      return route.parent ? `${base}?parent=${encodeURIComponent(route.parent)}` : base
    }
    case 'hierarchy':
      return `#/p/${encodeURIComponent(route.slug)}/hierarchy`
    case 'epics':
      return `#/p/${encodeURIComponent(route.slug)}/epics`
    case 'bugs': {
      const base = `#/p/${encodeURIComponent(route.slug)}/bugs`
      return route.parent ? `${base}?parent=${encodeURIComponent(route.parent)}` : base
    }
    case 'roadmap':
      return `#/p/${encodeURIComponent(route.slug)}/roadmap`
    case 'item':
      return `#/p/${encodeURIComponent(route.slug)}/item/${encodeURIComponent(route.id)}`
    case 'new':
      return `#/p/${encodeURIComponent(route.slug)}/new`
  }
}

/** Přejde na stránku. `replace` nepřidá záznam do historie prohlížeče. */
export function navigate(route: Route, options: { replace?: boolean } = {}): void {
  const href = routeHref(route)
  if (options.replace) {
    history.replaceState(history.state, '', href)
    window.dispatchEvent(new HashChangeEvent('hashchange'))
  } else {
    location.hash = href
  }
}

/** Aktuální stránka; při změně hashe (i tlačítky zpět/vpřed) se překreslí. */
export function useRoute(): { route: Route; isEmpty: boolean } {
  const [hash, setHash] = useState(() => location.hash)
  useEffect(() => {
    const update = () => setHash(location.hash)
    window.addEventListener('hashchange', update)
    return () => window.removeEventListener('hashchange', update)
  }, [])
  return { route: parseRoute(hash), isEmpty: hash === '' || hash === '#' }
}
