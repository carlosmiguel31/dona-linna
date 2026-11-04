# Requisitos do produto

> Catálogo da primeira versão comercial: **EXCLUSIVAMENTE bolsas femininas.**

## 1. Storefront (loja pública)

| ID    | Requisito                                                                                         |
| ----- | ------------------------------------------------------------------------------------------------- |
| SF-01 | Página inicial com banners configuráveis pelo admin e destaques reais                             |
| SF-02 | Catálogo de bolsas com paginação                                                                  |
| SF-03 | Coleções (curadoria, ex.: "Verão 2027") e categorias (ex.: tiracolo, clutch, tote)                |
| SF-04 | Busca por nome/descrição e filtros (categoria, coleção, cor, faixa de preço)                      |
| SF-05 | Página de produto com URL própria (`/bolsas/<slug>`), indexável, com dados estruturados `Product` |
| SF-06 | Galeria de fotos, descrição, material, dimensões e peso reais                                     |
| SF-07 | Variações (cor/modelo) com estoque e, se houver, preço próprios                                   |
| SF-08 | Carrinho persistente (anônimo e logado), revalidado pela API a cada alteração                     |
| SF-09 | Checkout responsivo: identificação, endereço, frete, pagamento                                    |
| SF-10 | Cálculo automático de frete por CEP (Melhor Envio), com prazos reais                              |
| SF-11 | Pagamento via Pix e cartão (Mercado Pago Checkout Pro)                                            |
| SF-12 | Página de confirmação que reflete o status **confirmado pelo servidor**                           |
| SF-13 | Acompanhamento do pedido (status e rastreio) por link seguro e/ou área do cliente                 |
| SF-14 | Páginas institucionais obrigatórias: dados da empresa, trocas e devoluções, privacidade, termos   |

## 2. Administração

| ID    | Requisito                                                                                    |
| ----- | -------------------------------------------------------------------------------------------- |
| AD-01 | Login seguro (senha forte com hash Argon2id, sessão em cookie httpOnly, 2FA TOTP)            |
| AD-02 | Papéis: proprietário, operador (sem acesso a configurações sensíveis/relatórios financeiros) |
| AD-03 | Dashboard com indicadores **calculados a partir de pedidos reais** (sem números de exemplo)  |
| AD-04 | Cadastro, edição, desativação de bolsas (sem exclusão física de produto vendido)             |
| AD-05 | Upload, ordenação, texto alternativo e remoção de fotos (R2)                                 |
| AD-06 | Variações (cor, modelo), SKU, peso e dimensões por variação                                  |
| AD-07 | Controle de estoque com histórico de movimentações (entrada, ajuste, venda, devolução)       |
| AD-08 | Gestão de categorias e coleções                                                              |
| AD-09 | Pedidos: lista, filtros, detalhe, mudança de status, cancelamento, reembolso                 |
| AD-10 | Pagamentos: status por pedido, conciliação com o Mercado Pago                                |
| AD-11 | Clientes: consulta, histórico de pedidos, atendimento a solicitações LGPD                    |
| AD-12 | Cupons e promoções (percentual/valor fixo, validade, limite de uso, valor mínimo)            |
| AD-13 | Banners da página inicial (imagem, link, período de exibição)                                |
| AD-14 | Frete: CEP de origem, serviços habilitados, regras de frete grátis, prazo de manuseio        |
| AD-15 | Envios: gerar etiqueta, imprimir, código de rastreio, status                                 |
| AD-16 | Relatórios de vendas por período, produto, forma de pagamento; exportação CSV                |
| AD-17 | Configurações gerais (dados da loja, contatos, políticas)                                    |
| AD-18 | Auditoria: toda ação administrativa crítica registrada (quem, quando, o quê, antes/depois)   |

## 3. Regras de negócio inegociáveis

1. Valores financeiros em **centavos inteiros** (`Int`), nunca float.
2. Preço, desconto e frete são **sempre recalculados no backend**; valores vindos do navegador são ignorados.
3. Um pedido só é considerado **pago** após confirmação do Mercado Pago **no servidor** (webhook
   autenticado + consulta à API do Mercado Pago). Retorno do navegador nunca confirma pagamento.
4. Estoque **reservado** na criação do pedido, com expiração; nunca vender acima do disponível.
5. Criação de pedido e processamento de webhook **idempotentes**.
6. **Nenhum dado de cartão** trafega ou é armazenado pela Dona Linna (o Checkout Pro cuida disso).
7. Não usar dados fictícios como se fossem reais (produtos, preços, fretes, depoimentos, indicadores).

## 4. Informações comerciais ainda necessárias (fornecidas pelo proprietário)

- [ ] Razão social, CNPJ, endereço e contatos oficiais (obrigatórios no site — Decreto 7.962/2013)
- [ ] Domínio definitivo da loja
- [ ] Conta Mercado Pago (vendedor) e credenciais de **teste** para desenvolvimento
- [ ] Conta Melhor Envio, CEP de origem e transportadoras desejadas
- [ ] Catálogo real: nomes, descrições, fotos, preços, variações, **peso e dimensões embaladas**
- [ ] Política de trocas e devoluções (respeitando o direito de arrependimento de 7 dias — CDC art. 49)
- [ ] Política de privacidade e encarregado (DPO) ou canal de contato LGPD
- [ ] Regras de frete grátis e parcelamento (quantas parcelas sem juros, se houver)
- [ ] Prazo de postagem (manuseio) após confirmação do pagamento
- [ ] Emissão de nota fiscal: regime tributário e emissor (fora do escopo inicial; ver riscos)
- [ ] Grafia oficial dos produtos existentes (ex.: "Clulth Nina" vs. "Clutch Nina")
