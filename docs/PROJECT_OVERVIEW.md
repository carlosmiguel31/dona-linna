# Visão geral do projeto

## O que é

Loja virtual própria da **Dona Linna**, marca brasileira de bolsas femininas. É um e-commerce
completo, profissional e preparado para vendas reais, com painel administrativo próprio.

**Escopo do catálogo na primeira versão comercial: EXCLUSIVAMENTE bolsas.** Outras categorias
(acessórios, beachwear, roupas) ficam fora até decisão registrada em `DECISIONS.md`. A regra está
codificada em `packages/shared/src/catalog.ts` (`CATALOG_SCOPE = 'bolsas'`) e coberta por teste.

## Como o trabalho é conduzido

- Desenvolvimento em **rodadas** (00, 01, 02…), cada uma com escopo fechado e critérios de aceite.
- **Nenhuma rodada começa sem aprovação humana** da rodada anterior.
- Cada rodada termina com relatório: o que foi feito, testes executados de fato, problemas,
  pendências e classificação (APROVÁVEL / APROVÁVEL COM RESSALVAS / BLOQUEADO).

## Projetos relacionados

| Projeto            | Papel                             | Relação com este repositório             |
| ------------------ | --------------------------------- | ---------------------------------------- |
| `links-dona-linna` | Linktree / vitrine atual da marca | Independente. Apenas consulta visual.    |
| `dona-linna`       | **Este projeto** — e-commerce     | Repositório Git próprio (a inicializar). |

O plano antigo de migração (`dona-linna-r01a.bundle`) foi **abandonado** e não é usado.

## Partes do sistema

- **Storefront** (`apps/storefront`): loja pública, otimizada para SEO e celular.
- **Admin** (`apps/admin`): painel da loja (produtos, estoque, pedidos, clientes, relatórios…).
- **API** (`apps/api`): única fonte de verdade de preços, estoque, pedidos e pagamentos.
- **Shared** (`packages/shared`): contratos comuns (schemas Zod, dinheiro, CEP, erros).

## Integrações planejadas

- **Mercado Pago** (Checkout Pro inicialmente): Pix, cartão, parcelamento, webhooks, reembolsos.
- **Melhor Envio**: cotação, etiquetas e rastreamento.
- **Cloudflare R2** (compatível com S3): fotos de produtos.

Nenhuma integração está configurada na Rodada 00.

## Documentos

| Documento                 | Conteúdo                                                 |
| ------------------------- | -------------------------------------------------------- |
| `PRODUCT_REQUIREMENTS.md` | Requisitos de storefront e admin, regras de negócio      |
| `SYSTEM_ARCHITECTURE.md`  | Arquitetura, módulos, fluxos de checkout/pagamento/frete |
| `DATABASE_DESIGN.md`      | Modelagem inicial do banco                               |
| `SECURITY.md`             | Segurança, LGPD, regras de e-commerce no Brasil          |
| `DESIGN_DIRECTION.md`     | Direção visual proposta para a Rodada 01                 |
| `DEVELOPMENT_ROADMAP.md`  | Rodadas, escopo e critérios de aceite                    |
| `DECISIONS.md`            | Registro de decisões e alternativas avaliadas            |
