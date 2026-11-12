# Roadmap de desenvolvimento

Cada rodada só começa após **aprovação humana** da anterior. Todo relatório informa testes
executados de fato e classifica o resultado (APROVÁVEL / APROVÁVEL COM RESSALVAS / BLOQUEADO).

## Rodada 00 — Fundação técnica (esta)

Escopo: diagnóstico de diretório e Git, arquitetura, monorepo, apps mínimos executáveis, qualidade
(lint/typecheck/test/build), ambiente de exemplo, documentação.

Critérios de aceite:

- [x] Monorepo pnpm com `storefront`, `admin`, `api`, `shared`, `infra`, `docs`
- [x] Instalação limpa sem conflitos de versão
- [x] Typecheck, lint, format, testes e build passando
- [x] API com env validado, health live/ready, erros padronizados, segurança básica
- [x] Storefront com indexação desligada por padrão; admin `noindex`
- [x] `.env.example` sem credenciais reais; verificação de segredos
- [x] Documentação obrigatória criada
- [x] Repositório Git próprio inicializado e commit inicial (`e2acf18`, pelo proprietário)
- [x] Execução validada no Windows do proprietário com Node 24 (relatado pelo proprietário)

## Rodada 01.A — Design system, catálogo de bolsas e banco (concluída, aguardando aprovação)

- [x] Tokens e componentes do storefront e do admin (mobile-first)
- [x] Home, catálogo (busca, coleção, preço, ordenação, disponibilidade, paginação), produto
      `/bolsas/<slug>`, coleções; estados vazio, erro, carregamento e 404 real
- [x] Migration de catálogo e estoque com restrições no banco; drift zero
- [x] API pública somente leitura: produtos, produto por slug, coleções, produtos da coleção
- [x] Serviço de estoque com reserva atômica (sem exposição HTTP)
- [x] Testes de integração com PostgreSQL real (67)
- [x] PostgreSQL 17 via Docker validado no Windows (porta 5433, homologado pelo proprietário)

## Rodada 01.B — Autenticação administrativa (concluída, aguardando aprovação)

- [x] AdminUser, AdminSession, limitação de login e auditoria (migration incremental)
- [x] Argon2id, sessões opacas revogáveis, expiração por inatividade e absoluta, rotação no login
- [x] CSRF em duas camadas, CORS explícito, no-store, RBAC OWNER/MANAGER/VIEWER na API
- [x] Bootstrap local do primeiro OWNER (`pnpm admin:create`)
- [x] Login, painel protegido, sessão expirada e acesso negado no admin
- [x] Testes de integração com PostgreSQL real e verificação em navegador
- [ ] 2FA TOTP para OWNER (D-029)

## Rodada 01.C — Cadastro de bolsas no admin (entregue, aguardando homologação)

- [x] Bolsas: lista com busca/filtros/paginação, cadastro, edição, publicar/retirar/desativar
- [x] Cores (variações) com SKU, preço próprio, peso e medidas da embalagem
- [x] Coleções: cadastro, publicação, ordem, bolsas e capa
- [x] Fotos: envio múltiplo com pré-visualização, texto alternativo, cor, ordem, principal, remoção
- [x] Estoque: saldo por cor, movimentações idempotentes e histórico imutável
- [x] Revalidação do cache da loja após alterações; E2E painel → loja
- [ ] Homologação do Cloudflare R2 com bucket real (docs/MEDIA_STORAGE.md)

## Rodada 01 (plano original) — Design system e catálogo (modelo + admin de produtos)

- Tokens visuais e componentes base; layout do storefront e do admin.
- Migrations: catálogo (produtos, variações, imagens, categorias, coleções) e estoque.
- Autenticação administrativa segura (Argon2id, sessão, 2FA) e auditoria.
- CRUD de bolsas, variações, categorias, coleções; upload de fotos para R2.
- **Aceite**: proprietário cadastra uma bolsa real com fotos e variações; tudo auditado; testes
  de autorização.

## Rodada 02 — Vitrine comercial, mobile e SEO (entregue, aguardando homologação)

- [x] Home editorial com dados reais; catálogo com busca sem acentos, filtros (coleção, cor,
      preço, disponibilidade), ordenação e paginação na URL
- [x] Página da bolsa com galeria, cor com preço/foto/disponibilidade, relacionadas
- [x] Coleções com capa e ordem do painel; mobile revisado
- [x] SEO técnico com política explícita de não indexação; imagens otimizadas
- [x] E2E painel → vitrine (filtros, cor, edição, estoque, despublicação) em navegador real
- Lighthouse local (celular): desempenho 90–95, acessibilidade 100; SEO 69 só por bloqueio
  intencional de indexação. **Pendente:** medir em produção com fotos e domínio reais.
- Categorias: o catálogo só tem bolsas e não há entidade de categoria; coleções cumprem o papel.

## Rodada 03 — Administração comercial (entregue, aguardando homologação)

- [x] Banners da home (desktop/celular, período, prioridade, pré-visualização, publicação)
- [x] Campanhas com bolsas, coleções e banners; página pública só durante a vigência
- [x] Cupons: cadastro e regras testadas, **sem resgate** (não há checkout)
- [x] Configurações públicas/internas e páginas institucionais com aprovação explícita
- [x] E2E painel → home no navegador (computador e celular)
- Pendente (Dona Linna): textos oficiais das páginas, dados legais e contatos reais.

## Rodada 04 — Sacola e checkout preparado (entregue, aguardando homologação)

- [x] Sacola persistente no navegador, sincronizada entre abas, sem login
- [x] Cotação no servidor (preços, estoque, prévia de cupom) sem efeitos comerciais
- [x] Checkout em 3 etapas, sem finalização; dados pessoais só na memória da página
- [x] Contratos de frete e pagamento documentados (docs/CHECKOUT.md)
- Pendente: frete (Rodada 05), pagamento e pedido transacional (Rodada 06)

## Rodada 05 — Frete com Melhor Envio (entregue, aguardando homologação)

- [x] Cotação por CEP na sacola e no checkout, seleção por vale assinado, total estimado no servidor
- [x] Tokens só no servidor, host fixo, falhas tratadas, cache curto, limites
- [x] Embalagem: 1 bolsa por envio (padrão seguro) — pendência: embalagem para 2+ bolsas
- [ ] Homologação no Sandbox real do Melhor Envio (sem credenciais nesta rodada)

## Rodada 05.1 — Conexão OAuth do Melhor Envio (entregue, aguardando homologação)

- [x] Conectar/reconectar pelo painel (OWNER), callback com state de uso único, tokens só no servidor
- [x] E2E contra provedor HTTP simulado
- [ ] Conectar uma conta Sandbox real, receber o callback e cotar (docs/MELHOR_ENVIO_OAUTH.md §7)
- [ ] Antes de produção: states e tokens em armazenamento compartilhado/seguro (§10)

## Próximas — Pedidos e estoque transacional

- Carrinho persistente, revalidação de preço no backend, reserva de estoque com expiração.
- Criação de pedido idempotente; máquina de estados.
- **Aceite**: teste de concorrência prova que não há sobrevenda; idempotência testada.

## Rodada 04 — Frete (Melhor Envio, sandbox)

- Cotação por CEP, empacotamento, regras de frete grátis, prazo de manuseio, falhas.
- **Aceite**: cotações reais do sandbox; indisponibilidade tratada sem valor inventado.

## Rodada 05 — Pagamentos (Mercado Pago, credenciais de teste)

- Checkout Pro, Pix, cartão, parcelamento; webhook autenticado; idempotência; conciliação;
  páginas de retorno que consultam o servidor.
- **Aceite**: fluxos aprovado/pendente/recusado/cancelado testados com contas de teste;
  webhook repetido não duplica efeito; pagamento nunca confirmado pelo navegador.

## Rodada 06 — Operação do pedido

- Etiquetas e rastreio, status de envio, reembolsos, acompanhamento pelo cliente, e-mails
  transacionais.

## Rodada 07 — Admin completo

- Dashboard com indicadores reais, clientes, relatórios, auditoria (banners, cupons e
  configurações já entregues na Rodada 03; resgate de cupom entra com o checkout).

## Rodada 08 — Conformidade e endurecimento

- Páginas legais, consentimento de cookies, solicitações LGPD, testes E2E, revisão de segurança,
  backups com teste de restauração, monitoramento.

## Rodada 09 — Lançamento

- Produção com credenciais reais, domínio, indexação ligada, checklist de go-live, compra real de
  baixo valor com reembolso.

## Custos operacionais conhecidos (valores a confirmar no momento da contratação)

| Item                   | Natureza do custo                                                         |
| ---------------------- | ------------------------------------------------------------------------- |
| Mercado Pago           | Tarifa por transação (varia por meio de pagamento e prazo de recebimento) |
| Melhor Envio           | Sem mensalidade; etiquetas pagas antecipadamente (saldo)                  |
| Hospedagem API + banco | Mensal; banco gerenciado com backup é o item mais relevante               |
| Storefront             | Plano gratuito pode bastar no início; avaliar limites comerciais          |
| Cloudflare R2          | Por armazenamento; sem custo de saída de dados                            |
| Domínio                | Anual                                                                     |
| E-mail transacional    | Por volume (Resend, Postmark, SES etc.)                                   |

## Riscos conhecidos

| Risco                                              | Mitigação                                                                       |
| -------------------------------------------------- | ------------------------------------------------------------------------------- |
| Dados comerciais/fiscais ainda não fornecidos      | Lista em `PRODUCT_REQUIREMENTS.md` §4; bloqueia lançamento, não desenvolvimento |
| Peso/dimensões incorretos → frete errado           | Campos obrigatórios por variação; conferência no admin                          |
| Nota fiscal fora do escopo inicial                 | Definir com o contador; integração futura (ex.: emissor NF-e)                   |
| Webhook perdido ou atrasado                        | Conciliação periódica + página de retorno consultando servidor                  |
| Sobrevenda em pico de acesso                       | Reserva atômica no banco + testes de concorrência                               |
| Dependência de um só desenvolvedor                 | Documentação por rodada, decisões registradas                                   |
| Versões muito recentes (Prisma 7, Next 16, Vite 8) | Versões fixadas; atualização como decisão explícita                             |
| Perda de dados                                     | Backup gerenciado + cópia externa + restauração testada                         |
