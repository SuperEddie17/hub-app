import { describe, expect, it } from 'vitest'
import { parseRoute, routeHref, type Route } from './route'

describe('route', () => {
  it.each<[string, Route]>([
    ['', { name: 'projects' }],
    ['#/', { name: 'projects' }],
    ['#/p/hub-app', { name: 'board', slug: 'hub-app' }],
    ['#/p/hub-app/', { name: 'board', slug: 'hub-app' }],
    ['#/p/hub-app?parent=hub-dvt4t', { name: 'board', slug: 'hub-app', parent: 'hub-dvt4t' }],
    ['#/p/hub-app?parent=', { name: 'board', slug: 'hub-app' }],
    ['#/p/hub-app?parent=a%2Fb', { name: 'board', slug: 'hub-app' }],
    ['#/p/hub-app?jine=x', { name: 'board', slug: 'hub-app' }],
    ['#/p/hub-app/item/hub-x6v4q', { name: 'item', slug: 'hub-app', id: 'hub-x6v4q' }],
    ['#/p/hub-app/new', { name: 'new', slug: 'hub-app' }],
    ['#/p/hub-app/hierarchy', { name: 'hierarchy', slug: 'hub-app' }],
    ['#/p/hub-app/hierarchy/x', { name: 'projects' }],
    ['#/p/hub-app/roadmap', { name: 'roadmap', slug: 'hub-app' }],
    ['#/p/hub-app/epics', { name: 'epics', slug: 'hub-app' }],
    ['#/p/hub-app/bugs', { name: 'bugs', slug: 'hub-app' }],
    ['#/p/hub-app/bugs?parent=hub-dvt4t', { name: 'bugs', slug: 'hub-app', parent: 'hub-dvt4t' }],
    ['#/p/hub-app/bugs/x', { name: 'projects' }],
    ['#/p/hub-app/new/x', { name: 'projects' }],
    ['#/new-project', { name: 'new-project' }],
    ['#/new-project/x', { name: 'projects' }],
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
      { name: 'new-project' },
      { name: 'board', slug: 'hub-app' },
      { name: 'board', slug: 'hub-app', parent: 'hub-dvt4t' },
      { name: 'item', slug: 'me', id: 'me-n4k7r' },
      { name: 'new', slug: 'hub-app' },
      { name: 'hierarchy', slug: 'hub-app' },
      { name: 'roadmap', slug: 'hub-app' },
      { name: 'epics', slug: 'hub-app' },
      { name: 'bugs', slug: 'hub-app' },
      { name: 'bugs', slug: 'hub-app', parent: 'hub-dvt4t' },
    ] as Route[]) {
      expect(parseRoute(routeHref(route))).toEqual(route)
    }
  })
})
