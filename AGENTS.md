# M-1000 — instruções do projeto

Portfólio estático (HTML/CSS/JS, sem build) de Kaike Guerlinguer (@M100-ROSE), publicado via GitHub (M100-ROSE/M-1000) e Render (Static Site, publish directory `.`).

## Regra permanente

- **Sempre subir após qualquer alteração.** Ao concluir qualquer mudança, fazer `git add` + commit (padrão Conventional Commits, em pt-BR) + `git push` para `origin/master`, e conferir o `git status` limpo/sincronizado ao final. Nunca deixar alteração só local sem avisar.

## Estrutura

- `index.html` / `projetos.html` / `contatos.html` — páginas do site
- `css/style.css` — estilos (paleta preto + amarelo `#ffc61a`; fontes Syne + Space Grotesk)
- `js/script.js` — introdução (galáxia/buraco negro), flor de fundo e história na rolagem
- `js/github-projetos.js` — cards dos repositórios do GitHub (API ao vivo a **cada** carregamento/entrada na página, sem cache fresco — `cache: 'no-store'` e cache de `localStorage` só como reserva offline; fallback para o snapshot)
- `js/projetos-github.json` — snapshot dos projetos (reserva offline)
- `scripts/atualizar-projetos-github.mjs` — scrapper Node que gera o snapshot: `node scripts/atualizar-projetos-github.mjs`
