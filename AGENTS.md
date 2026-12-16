# M-1000 — instruções do projeto

Portfólio estático (HTML/CSS/JS, sem build) de Kaike Guerlinguer (@M100-ROSE), publicado via GitHub (M100-ROSE/M-1000) e Render (Static Site, publish directory `.`).

## Regra permanente

- **Sempre subir após qualquer alteração.** Ao concluir qualquer mudança, fazer `git add` + commit (padrão Conventional Commits, em pt-BR) + `git push` para `origin/master`, e conferir o `git status` limpo/sincronizado ao final. Nunca deixar alteração só local sem avisar.

## Estrutura

- `index.html` / `projetos.html` / `contatos.html` — páginas do site
- `css/style.css` — estilos (paleta preto + amarelo `#ffc61a`; fontes Syne + Space Grotesk)
- `js/script.js` — introdução (galáxia/buraco negro), flor de fundo e história na rolagem
- `js/github-projetos.js` — cards dos repositórios do GitHub (**snapshot primeiro**, renderiza na hora; atualização ao vivo em segundo plano = 1 chamada à lista, no máximo 1x/hora por visitante via cache `localStorage`, mesclada ao snapshot; falha da API é silenciosa se o snapshot já está na tela). Curadoria em duas prateleiras ("Produtos e apps" / "Estudos por stack" — lista `ESTUDOS_POR_STACK` no arquivo); na home, `data-github-apenas-produtos` mostra só produtos fora dos 4 destaques
- `js/projetos-github.json` — snapshot completo dos projetos (gerado com token por `scripts/atualizar-projetos-github.mjs`; **regenerar após criar/renomear repositório**)
- `scripts/atualizar-projetos-github.mjs` — scrapper Node que gera o snapshot: `node scripts/atualizar-projetos-github.mjs`
