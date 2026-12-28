# M-1000 — portfólio de Kaike Guerlinguer

Site de portfólio estático de **Kaike Guerlinguer (@M100-ROSE)**, feito em **HTML, CSS e JavaScript puro**, sem framework e sem etapa de build. Apresenta o perfil profissional, projetos (com catálogo carregado do GitHub), contatos, currículos em PDF e uma demo do projeto LITO.

## Páginas

- `index.html` — página inicial: apresentação, projetos em destaque (6 cards paginados do catálogo GitHub), demo do LITO e links para currículos.
- `projetos.html` — acervo completo de projetos com campo de busca por nome ou tecnologia.
- `contatos.html` — canais de contato e download dos currículos (Web e IoT).
- `demo-lito/` — cópia publicada do app LITO para testar no navegador (tem README próprio em `demo-lito/README.md`; câmera exige HTTPS ou `localhost`).

## Como rodar localmente

Não há dependências nem build. Por causa do `fetch` do snapshot JSON (`js/projetos-github.json`), sirva a pasta por HTTP em vez de abrir com `file://`:

```bash
# na raiz do repositório
python -m http.server 8080
```

Depois acesse `http://localhost:8080/`. Qualquer servidor estático funciona (por exemplo `npx serve .`).

## Catálogo de projetos (GitHub)

- `js/github-projetos.js` renderiza os cards nos elementos com `data-github-projetos` (`index.html` e `projetos.html`).
- Estratégia: usa primeiro o snapshot local `js/projetos-github.json`; em segundo plano consulta a API pública do GitHub no máximo 1 vez por hora por visitante (cache em `localStorage`) e mescla os dados. Se a API falhar ou estourar o limite, o snapshot continua sendo exibido.
- O snapshot é gerado pelo script Node.js (requer Node 18+ por usar `fetch`):

```bash
node scripts/atualizar-projetos-github.mjs
```

Variáveis de ambiente opcionais:

- `GITHUB_USER` — usuário do GitHub (padrão `M100-ROSE`)
- `GITHUB_TOKEN` — token de acesso pessoal para aumentar o limite da API (60 requisições/hora sem token). O token é lido só do ambiente e nunca fica no código; não versione tokens.

O script ignora forks e repositórios arquivados, exclui o repositório de perfil, coleta linguagens/tópicos e detecta homepage ou GitHub Pages de cada repositório, gravando o resultado em `js/projetos-github.json`.

## Assets e currículos

`scripts/gerar-assets.py` **não faz parte do build**; é um utilitário local que gera os GIFs de demo em `assets/`, a imagem de compartilhamento `assets/og-image.png` e os PDFs em `curriculos/`. Requer Python com `Pillow` e `reportlab`:

```bash
pip install pillow reportlab
python scripts/gerar-assets.py
```

Os assets gerados já estão versionados; rode o script apenas se quiser recriá-los.

## Estrutura

```text
index.html
projetos.html
contatos.html
fundoindex.svg
css/style.css
js/
  script.js                  # interações da página inicial (ex.: blob do nome)
  github-projetos.js         # catálogo dinâmico de projetos (snapshot + API GitHub)
  projetos-github.json       # snapshot gerado dos repositórios públicos
assets/                      # GIFs de demo e og-image.png
curriculos/                  # currículos em PDF (Web e IoT)
scripts/
  atualizar-projetos-github.mjs
  gerar-assets.py
demo-lito/                   # demo estática do projeto LITO
```

## Deploy

O site é publicado como **Render Static Site** com publish directory `.` (raiz). Como não há comando de build, basta publicar os arquivos estáticos diretamente.

## Validação

- Sintaxe JavaScript verificada com `node --check` em `js/script.js`, `js/github-projetos.js` e `scripts/atualizar-projetos-github.mjs` (sem erros).
- Smoke test com `python -m http.server`: `/`, `/projetos.html`, `/contatos.html`, `/js/github-projetos.js`, `/js/projetos-github.json`, `/demo-lito/`, `/css/style.css` e `/assets/og-image.png` responderam HTTP 200.
- Não há suíte de testes automatizados neste projeto estático.
