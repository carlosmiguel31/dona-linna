# Administração comercial (Rodada 03)

Banners, campanhas, cupons, configurações da loja e páginas institucionais. Nada aqui altera
preço ou estoque, cria pedido, aplica desconto ou envia e-mail. Não há checkout nesta fase.

## 1. Migration `20261106120000_commercial_admin`

- Aditiva: 7 enums, 9 tabelas, 14 valores novos em `AdminAuditEvent`. Nenhuma tabela ou coluna
  existente é alterada ou removida.
- Preflight no início: exige a migration da 01.C aplicada e recusa tabelas homônimas de outra
  origem. Sem `BEGIN/COMMIT` explícitos; instruções idempotentes (`IF NOT EXISTS`,
  `DROP CONSTRAINT IF EXISTS` + `ADD`). Se falhar no meio, corrigir a causa e repetir
  `pnpm db:migrate` (ou `prisma migrate resolve --rolled-back 20261106120000_commercial_admin`
  e aplicar de novo) — reaplicar é seguro.
- Dados iniciais: só a linha única de `store_settings` (nome "Dona Linna", demais campos vazios)
  e as 6 páginas institucionais como **rascunho vazio**. Nenhum banner, campanha, cupom ou texto.
- CHECKs no banco (defesa em profundidade, espelham `packages/shared/src/commercial.ts`):
  período (fim > início), destino do botão seguro (`/caminho` ou `https://`; nunca
  `javascript:`/`data:`/`//`), chaves de imagem geradas pelo servidor (`banners/<uuid>.webp`),
  banner publicado com imagem e texto alternativo, prioridade −1000..1000, código de cupom
  normalizado, percentual 1–90, valor fixo em centavos > 0, limites coerentes, página publicada
  com aprovação registrada.

## 2. Permissões

| Recurso                                    | OWNER | MANAGER | VIEWER |
| ------------------------------------------ | ----- | ------- | ------ |
| Banners, campanhas, cupons — ler           | sim   | sim     | sim    |
| Banners, campanhas, cupons — alterar       | sim   | sim     | não    |
| Configurações e páginas — ler (públicos)   | sim   | sim     | sim    |
| Configurações internas (e-mail, notas)     | sim   | não     | não    |
| Configurações e páginas — alterar/publicar | sim   | não     | não    |

Toda a autorização é na API (`marketing:read`, `marketing:write`, `settings:read`,
`settings:write`); o painel só esconde botões por conveniência. Toda alteração exige sessão,
CSRF e origem do painel, é validada com Zod e auditada (`admin_audit_logs`).

## 3. Banners

- Posições: `home_hero` (destaque principal) e `home_secondary` (faixa entre seções).
- Status: rascunho → publicado → (retirado = rascunho) / arquivado (somente leitura).
- Publicar exige imagem principal e texto alternativo; período não encerrado; campanha vinculada
  não arquivada.
- Na loja (`GET /v1/store/banners`): publicado, com imagem e alt, dentro do período e, se ligado
  a campanha, com a campanha ativa e no período. Ordem: prioridade (maior primeiro), publicação
  mais recente, id. Máximo de 5 por posição.
- Imagens: computador até 2400 px, celular até 1200 px, convertidas para WebP pelo servidor
  (mesmo armazenamento das fotos, inclusive o local). O navegador nunca escolhe o caminho.
- Envio no painel (correção 03.1): botão "Selecionar imagem" (seletor do sistema) ou arrastar
  e soltar; mostra nome, tamanho, dimensões e prévia; recusa no navegador formato, mais de
  10 MB, arquivo vazio, menor lado abaixo de 400 px ou arquivo que não abre como imagem; o
  botão "Enviar" só habilita com arquivo válido. Aceita `.jpg`, `.jpeg`, `.jfif` (Windows),
  `.png`, `.webp` e `.avif`; a API confere a assinatura real do arquivo.
- Texto (título, subtítulo, botão) é sempre texto: React escapa, nada vira HTML.
- Carrossel sem rotação automática: botões anterior/próximo, indicadores, anúncio para leitor
  de tela. Sem banners, a home mostra o destaque editorial com bolsas reais.

## 4. Campanhas

- Agrupam bolsas, coleções e banners por um período. Não mudam preço e não criam desconto.
- Status: rascunho, ativa, desativada, arquivada. Ativar uma campanha já encerrada é recusado.
- Página pública `/campanhas/<slug>` só com a campanha ativa e no período; caso contrário 404.
  Nenhum contador regressivo, percentual ou urgência é exibido.

## 5. Cupons — o que existe e o que falta

Existe: cadastro, regras (percentual ou valor fixo em centavos, compra mínima, limites total e
por cliente, validade, bolsas/coleções elegíveis, combinação), ativar/desativar/arquivar,
auditoria com valores antigos e novos, e a função pura `evaluateCoupon` (testada) para o
futuro checkout.

**Não existe** (por decisão desta rodada): rota pública de cupom, aplicação em compra, registro
de uso, reserva ou baixa de estoque. Os limites de uso **não são garantidos** até o checkout
validar cada pedido no servidor, dentro de transação, com contagem de usos confirmados. O
desconto será sempre calculado no servidor com preços do servidor — nunca enviado pelo
navegador. O painel mostra esse aviso em todas as telas de cupom.

## 6. Configurações

- Públicas: nome, frase, descrição institucional ("Sobre" da home), e-mail, WhatsApp, Instagram,
  endereço, texto do rodapé, aviso no topo (com chave liga/desliga) e exibição de "Como funciona
  a compra". Campos vazios não aparecem na loja.
- Internas (só OWNER lê): e-mail para avisos futuros e observações. Nunca saem pela API pública.
- **Credenciais não ficam aqui.** Mercado Pago, Melhor Envio e R2 continuam em variáveis de
  ambiente/segredos do servidor; o schema recusa campos desconhecidos.
- CNPJ, razão social e endereço legal continuam "A confirmar" (`config/store-info.ts`) até a
  loja fornecer os dados oficiais.

## 7. Páginas institucionais

Sobre, Contato, Privacidade, Trocas e devoluções, Entrega e Termos. Nascem como rascunho vazio.
Publicar exige texto e a confirmação explícita de que é o texto oficial aprovado; quem publicou e
quando ficam registrados. Página publicada não é editada no lugar (retire, edite, publique de
novo). Formatação mínima segura: `## ` subtítulo, `- ` item, linha em branco separa parágrafos;
HTML digitado aparece como texto. Rascunho → 404 na loja e "A confirmar" no rodapé.

**Pendências comerciais (dependem da Dona Linna):** textos oficiais de todas as páginas
(privacidade e termos revisados juridicamente), política de trocas conforme o CDC, prazos e
modalidades de entrega, dados legais da empresa e canais de contato reais.

## 8. Atualização da loja

| Mudança                                              | Quando aparece                                       |
| ---------------------------------------------------- | ---------------------------------------------------- |
| Publicar/retirar/arquivar banner, editar publicado   | Imediato (API avisa a loja, cache por tag `catalog`) |
| Banner ou campanha entrando/saindo do período        | Até 60 s (validade do cache), sem ação no painel     |
| Configurações públicas, páginas publicadas/retiradas | Imediato (mesmo aviso)                               |
| Loja sem receber o aviso (segredo/URL errados)       | Até 60 s                                             |

As páginas novas seguem a política de não indexação (docs/STOREFRONT.md); o sitemap inclui só
páginas institucionais publicadas.

## 9. Testes

- Unitários: regras compartilhadas (datas no fuso da loja, links seguros, cupons, blocos de
  texto), componentes da loja (banner, link seguro, XSS, rodapé), telas do painel.
- Integração (PostgreSQL real): `commercial.test.ts` e `migration-03.test.ts`.
- E2E no navegador: `pnpm e2e:commercial` (login → banner → pré-visualização → publicar → home
  computador/celular → alterar → conferir → retirar → conferir → sair). Só com a API ligada ao
  `donalinna_test`. `pnpm e2e:banner-upload` cobre o upload pelo seletor nativo (JPG, PNG,
  WebP, substituição, recusas, publicação e home no computador e no celular).
