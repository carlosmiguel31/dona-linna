# Armazenamento de fotos (Rodada 01.C)

## Desenho

- Upload **sempre pela API** (multipart, 1 arquivo, até 10 MB). Credenciais de armazenamento
  existem só na API — nunca no painel ou na loja.
- Validação: extensão permitida (jpg, jpeg, png, webp, avif) **e** assinatura real do arquivo
  (bytes iniciais) **e** formato detectado pelo `sharp`; o `Content-Type` do navegador é ignorado.
  Recusados: SVG, GIF, animações, arquivos truncados, menos de 400 px no menor lado, mais de
  10 000 px ou 50 MP.
- Toda foto é re-codificada para **WebP** (máx. 1600 px, qualidade 82), com rotação aplicada e
  **sem metadados** (EXIF/GPS). Isso também neutraliza conteúdo malicioso embutido.
- Chave gerada pelo servidor: `products/<uuid>.webp` ou `collections/<uuid>.webp`. O nome do
  arquivo enviado nunca é usado → sem path traversal; CHECK no banco garante o formato.
- Sem sobrescrita: disco local abre com `wx`; R2 usa `If-None-Match: *` (412 → erro).
- Exclusão: o registro sai do banco primeiro; o objeto só é apagado se **nenhum** outro registro
  (foto ou capa) o referencia. Falha ao apagar vira "órfão" no log, sem desfazer a operação.
  Falha ao gravar no banco após o upload remove o objeto recém-enviado (compensação).

## Drivers (`STORAGE_DRIVER`)

| Driver           | Uso                                              | Onde ficam as fotos                            | URL pública                                                                       |
| ---------------- | ------------------------------------------------ | ---------------------------------------------- | --------------------------------------------------------------------------------- |
| `local` (padrão) | desenvolvimento e testes                         | `LOCAL_STORAGE_DIR` (`.storage/`, fora do Git) | `http://HOST:PORT/media/...` servida pela API (nosniff, CSP `default-src 'none'`) |
| `r2`             | produção (obrigatório com `NODE_ENV=production`) | bucket Cloudflare R2                           | `ASSETS_PUBLIC_BASE_URL` (domínio público do bucket)                              |

## O que foi validado e o que NÃO foi

**Validado localmente (testes automatizados e navegador):** driver local completo; pipeline de
imagens; chaves seguras; contagem de referências; envio, ordem, principal, remoção; capa de
coleção; exibição na loja via `/media`.

**Validado só contra um servidor S3 FALSO (teste unitário):** formato das requisições do driver
R2 — caminho `/<bucket>/<chave>`, assinatura AWS SigV4 (região `auto`, serviço `s3`), conteúdo
assinado (`x-amz-content-sha256`), `If-None-Match: *`, tratamento de 412/403/404.

**NÃO validado (depende de credenciais reais, não usadas nesta rodada):** conexão com um bucket
R2 real, permissões do token, domínio público do bucket e cache/CDN. **A integração com o R2 não
deve ser considerada funcionando até essa homologação.** Passos quando houver bucket:

1. Criar bucket e token R2 com permissão **Object Read & Write somente nesse bucket**.
2. Configurar o domínio público do bucket (ou `r2.dev` em teste) → `ASSETS_PUBLIC_BASE_URL`.
3. Preencher `STORAGE_DRIVER=r2` e `R2_*` no `.env` da API (nunca versionado).
4. Enviar uma foto pelo painel e conferir: objeto no bucket, imagem na loja, remoção.
