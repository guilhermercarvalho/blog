# Guilherme Carvalho · Blog

[![Hugo](https://img.shields.io/badge/Hugo-0.159-FF4088?style=flat&logo=hugo)](https://gohugo.io/)
[![Theme](https://img.shields.io/badge/Theme-PaperMod-blue)](https://github.com/adityatelange/hugo-PaperMod)

Blog técnico sobre backend, sistemas distribuídos e prática de engenharia.

🌐 **Site:** [guilhermercarvalho.github.io/blog](https://guilhermercarvalho.github.io/blog/)

## Estrutura

```
.
├── content/                  # git submodule privado (artigos, páginas e rascunhos)
│   ├── pt/                   # idioma padrão, publicado na raiz do /blog/
│   │   ├── posts/            # artigos publicados
│   │   ├── drafts/           # rascunhos com draft: true (fora do build)
│   │   ├── about.md
│   │   └── search.md
│   └── en/                   # espelho em inglês (/blog/en/)
├── layouts/partials/         # ganchos do PaperMod (GA com consentimento)
├── archetypes/default.md     # modelo de novo artigo
├── hugo.toml                 # idiomas, menus, taxonomias, ignoreFiles
└── .github/workflows/        # build + deploy para gh-pages
```

O `content` fica em um repositório **privado** no GitLab, montado como submodule. Isso mantém rascunhos
fora do repositório público sem impedir o deploy; o CI autentica com `GITLAB_CONTENT_TOKEN`.

## Rodar localmente

```bash
git clone --recurse-submodules https://github.com/guilhermercarvalho/blog.git
cd blog
hugo server            # http://localhost:1313/blog/
hugo server -D         # inclui rascunhos
```

Requer Hugo **extended** 0.159+.

## Escrever

```bash
hugo new posts/meu-artigo.md          # cria com draft: true
hugo new --kind default ...           # usa archetypes/default.md
```

- Artigos publicados ficam em `content/pt/posts/` (e `content/en/posts/` na versão em inglês).
- Rascunhos ficam em `content/pt/drafts/`. O `ignoreFiles` do `hugo.toml` garante que nada ali seja publicado.
- `slug` no front matter define a URL final dentro de `/posts/`.

## Analytics e consentimento

O Google Analytics só é carregado depois do aceite no banner. A escolha fica em
`localStorage['cookie-consent']` e é compartilhada com o portfólio (mesma origem).
As páginas legais ficam no site principal: `/privacy.html`, `/cookies.html` e `/terms.html`.

## Publicação

Push em `main` no GitHub: o workflow monta o submodule, roda o Hugo (`--environment production`),
valida que nenhuma URL de idioma saiu errada e publica em `gh-pages` via GitHub Actions.

## Validação de conteúdo

Todo push em `main` e todo PR rodam um pipeline de validação de conteúdo antes do deploy:

```bash
npm ci
npm run validate     # coerência, anonimização e segredos
npm run spellcheck   # ortografia PT/EN com cspell
```

O script `scripts/validate-content.mjs` verifica:

- front matter e slugs únicos dos posts, links internos para `/posts/<slug>/`;
- linhagem da árvore (`tree.parents`): pais existentes, sem auto-referência e sem ciclos;
- coerência do glossário: entradas duplicadas, links publicados/“em breve” e contagem/trilha conferidas quando declaradas (a página não mantém contagem fixa para não divergir);
- anonimização: termos privados de uma denylist, e-mails fora da allowlist, CPF/CNPJ/telefone e padrões de segredo;
- saída publicada (`public/`), quando gerada: rascunhos vazando e vazamento de termos/segredos.

A denylist de termos privados **não fica neste repositório**: em CI vem do secret `CONTENT_DENYLIST` (um termo por linha); localmente, de `.validation/denylist.txt` (ignorado pelo git). O relatório nunca imprime o termo encontrado, apenas arquivo, linha e índice da regra.

## Comentários

Cada post tem um formulário de comentário com três campos: comentário, e-mail (nunca publicado) e visibilidade (privado ou público). O envio é feito via Web3Forms: o autor recebe o comentário por e-mail com o endereço informado, sem guardar nada no site.

Comentários públicos são publicados de forma anônima depois de aprovados. O conteúdo público fica em `comments.json` dentro do bundle do post:

```json
[
  { "date": "2026-12-14", "body": "Texto do comentário, sem nome ou e-mail." }
]
```

Para adicionar um comentário público aprovado:

```bash
npm run comment:add -- <slug> "texto do comentário" --date 2026-12-14
```

O script recusa e-mails no corpo e o validador de conteúdo falha se `comments.json` tiver chaves além de `date` e `body`, data inválida ou qualquer dado sensível. A chave do Web3Forms vem do secret `WEB3FORMS_KEY` (`HUGO_WEB3FORMS_KEY` no build); sem ela o formulário não é renderizado em produção.

## Licença

MIT
