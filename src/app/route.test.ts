import { describe, expect, it } from 'vitest'
import { parseRoute, routeHref, type Route } from './route'

describe('route', () => {
  it.each<[string, Route]>([
    ['', { name: 'projects' }],
    ['#/', { name: 'projects' }],
    ['#/p/hub-app', { name: 'board', slug: 'hub-app' }],
    ['#/p/hub-app/', { name: 'board', slug: 'hub-app' }],
    ['#/p/hub-app/item/hub-x6v4q', { name: 'item', slug: 'hub-app', id: 'hub-x6v4q' }],
    ['#/p/hub-app/new', { name: 'new', slug: 'hub-app' }],
    ['#/p/hub-app/new/x', { name: 'projects' }],
    ['#/neco/jineho', { name: 'projects' }],
    ['#/p/../item/x', { name: 'item', slug: '..', id: 'x' }],
    ['#/p/a%2Fb', { name: 'projects' }],
    ['#/p/%E0%A4%A', { name: 'projects' }],
    ['#/p/<script>', { name: 'projects' }],
  ])('%s', (hash, route) => {
    expect(parseRoute(hash)).toEqual(route)
  })

  it('routeHref je inverzní k parseRoute', () => {
    for (const route of [
      { name: 'projects' },
      { name: 'board', slug: 'hub-app' },
      { name: 'item', slug: 'me', id: 'me-n4k7r' },
      { name: 'new', slug: 'hub-app' },
    ] as Route[]) {
      expect(parseRoute(routeHref(route))).toEqual(route)
    }
  })
})
