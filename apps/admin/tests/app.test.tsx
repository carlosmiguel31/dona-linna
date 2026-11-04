import { fireEvent, render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { App } from '../src/App'
import { DataTable, EmptyState } from '../src/components/ui'

describe('admin — estrutura sem autenticação fictícia', () => {
  it('não oferece login, senha nem operações de escrita', () => {
    const { container } = render(<App showComponentGallery={false} />)
    expect(container.querySelector('input[type="password"]')).toBeNull()
    expect(
      screen.queryByRole('button', { name: /entrar|login|salvar|cadastrar/i }),
    ).not.toBeInTheDocument()
    expect(screen.getByText('Acesso administrativo ainda não disponível')).toBeInTheDocument()
    expect(screen.getByText(/exclusivamente bolsas/)).toBeInTheDocument()
  })

  it('módulos futuros aparecem desabilitados com a rodada de entrega', () => {
    render(<App showComponentGallery={false} />)
    const nav = screen.getByRole('navigation', { name: 'Administração' })
    const produtos = within(nav).getByRole('button', { name: /Bolsas/ })
    expect(produtos).toBeDisabled()
    expect(produtos).toHaveTextContent('R01.B')
    expect(within(nav).getByRole('button', { name: 'Início' })).toHaveAttribute(
      'aria-current',
      'page',
    )
  })

  it('galeria de componentes só existe quando habilitada (desenvolvimento)', () => {
    render(<App showComponentGallery={false} />)
    expect(screen.queryByRole('button', { name: 'Componentes' })).not.toBeInTheDocument()
  })

  it('galeria em desenvolvimento identifica dados fictícios', () => {
    render(<App showComponentGallery />)
    fireEvent.click(screen.getByRole('button', { name: 'Componentes' }))
    expect(screen.getByText('Somente desenvolvimento')).toBeInTheDocument()
    expect(screen.getAllByText(/Exemplo fictício/).length).toBeGreaterThan(0)
  })
})

describe('componentes do admin', () => {
  it('tabela vazia mostra o estado vazio informado', () => {
    render(
      <DataTable
        rows={[]}
        rowKey={() => 'x'}
        columns={[]}
        empty={<EmptyState title="Nada aqui" />}
      />,
    )
    expect(screen.getByText('Nada aqui')).toBeInTheDocument()
    expect(screen.queryByRole('table')).not.toBeInTheDocument()
  })
})
