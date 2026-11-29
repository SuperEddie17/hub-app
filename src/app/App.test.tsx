import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/preact'
import { App } from './App'

describe('App', () => {
  it('vykreslí hlavičku aplikace', () => {
    render(<App />)
    expect(screen.getByRole('heading', { name: 'Hub' })).toBeTruthy()
  })
})
