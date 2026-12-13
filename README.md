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
├── scripts/fix-urls.sh       # corrige URLs de idioma geradas pelo Hugo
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
aplica `scripts/fix-urls.sh` e publica em `gh-pages` via GitHub Actions.

## Licença

MIT
