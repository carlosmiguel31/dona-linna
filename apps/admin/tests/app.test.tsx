import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { App } from '../src/App'

describe('admin — tela de identificação', () => {
  it('identifica o painel sem exibir dados simulados', () => {
    render(<App />)
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Painel administrativo')
    expect(screen.getByText(/exclusivamente bolsas/)).toBeInTheDocument()
    expect(screen.queryByText(/R\$/)).not.toBeInTheDocument()
  })
})
