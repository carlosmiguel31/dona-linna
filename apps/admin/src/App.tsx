import { CATALOG_SCOPE, formatBRL } from '@dona-linna/shared'
import { useState } from 'react'
import { AdminShell } from './components/AdminShell'
import type { NavItem } from './navigation'
import {
  Alert,
  Badge,
  Button,
  Card,
  DataTable,
  EmptyState,
  Field,
  Input,
  PageHeader,
  Select,
} from './components/ui'

/**
 * Rodada 01.A: somente estrutura visual e navegação.
 * NÃO há login, sessão nem operações de escrita. Nenhum dado é carregado da API.
 */
export function App({
  showComponentGallery = import.meta.env.DEV,
}: {
  showComponentGallery?: boolean
}) {
  const [current, setCurrent] = useState('inicio')
  const extra: NavItem[] = showComponentGallery ? [{ id: 'componentes', label: 'Componentes' }] : []

  return (
    <AdminShell current={current} onNavigate={setCurrent} extraItems={extra}>
      {current === 'componentes' && showComponentGallery ? <ComponentGallery /> : <Home />}
    </AdminShell>
  )
}

function Home() {
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Painel administrativo"
        description={`Catálogo: exclusivamente ${CATALOG_SCOPE}.`}
      />
      <Alert tone="warning" title="Acesso administrativo ainda não disponível">
        O login seguro (senha com Argon2id, sessão protegida e verificação em duas etapas) será
        implementado na Rodada 01.B. Até lá, nenhuma tela permite cadastrar ou alterar dados.
      </Alert>
      <Card title="Módulos planejados">
        <p className="text-sm text-muted">
          A navegação ao lado mostra a estrutura do painel. Cada módulo indica a rodada em que será
          entregue (ex.: R01.B) e permanece desabilitado até lá.
        </p>
      </Card>
    </div>
  )
}

type DemoRow = { sku: string; name: string; priceCents: number; status: 'active' | 'draft' }

/** Galeria de componentes — somente em desenvolvimento, com dados fictícios identificados. */
function ComponentGallery() {
  const rows: DemoRow[] = [
    { sku: 'EX-001', name: '[Exemplo fictício] Bolsa A', priceCents: 19990, status: 'active' },
    { sku: 'EX-002', name: '[Exemplo fictício] Bolsa B', priceCents: 24990, status: 'draft' },
  ]
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Componentes"
        description="Prévia de desenvolvimento — dados fictícios."
        actions={<Badge tone="warning">Somente desenvolvimento</Badge>}
      />
      <Card title="Botões">
        <div className="flex flex-wrap gap-2">
          <Button>Primário</Button>
          <Button variant="secondary">Secundário</Button>
          <Button variant="ghost">Terciário</Button>
          <Button variant="danger">Excluir</Button>
          <Button disabled>Desabilitado</Button>
        </div>
      </Card>
      <Card title="Alertas e selos">
        <div className="flex flex-col gap-3">
          <Alert tone="success" title="Salvo com sucesso" />
          <Alert tone="danger" title="Não foi possível salvar">
            Mensagem de erro específica.
          </Alert>
          <div className="flex gap-2">
            <Badge>Rascunho</Badge>
            <Badge tone="success">Publicado</Badge>
            <Badge tone="danger">Esgotado</Badge>
          </div>
        </div>
      </Card>
      <Card title="Formulário">
        <form className="grid gap-4 sm:grid-cols-2" onSubmit={(e) => e.preventDefault()}>
          <Field id="g-nome" label="Nome" hint="Como aparece na loja">
            <Input id="g-nome" />
          </Field>
          <Field id="g-preco" label="Preço (R$)" error="Informe um valor maior que zero">
            <Input id="g-preco" aria-invalid="true" inputMode="decimal" />
          </Field>
          <Field id="g-status" label="Status">
            <Select id="g-status">
              <option>Rascunho</option>
              <option>Publicado</option>
            </Select>
          </Field>
        </form>
      </Card>
      <Card title="Tabela">
        <DataTable<DemoRow>
          rows={rows}
          rowKey={(r) => r.sku}
          columns={[
            { key: 'sku', header: 'SKU', render: (r) => r.sku },
            { key: 'name', header: 'Nome', render: (r) => r.name },
            {
              key: 'status',
              header: 'Status',
              render: (r) =>
                r.status === 'active' ? (
                  <Badge tone="success">Publicado</Badge>
                ) : (
                  <Badge>Rascunho</Badge>
                ),
            },
            {
              key: 'price',
              header: 'Preço',
              align: 'right',
              render: (r) => formatBRL(r.priceCents),
            },
          ]}
          empty={<EmptyState title="Nenhum item" />}
        />
      </Card>
      <EmptyState title="Estado vazio" description="Exemplo de estado vazio do painel." />
    </div>
  )
}
