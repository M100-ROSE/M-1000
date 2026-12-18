/*
 * github-projetos.js — scrapper/portfólio dinâmico do GitHub (M-1000)
 *
 * Busca ao vivo os repositórios públicos de GITHUB_USUARIO na API do GitHub
 * e renderiza um card por projeto com:
 *   nome · descrição · tecnologias (linguagens do repo + tópicos) ·
 *   link do repositório · link do site quando hospedado (homepage ou
 *   GitHub Pages respondendo em <usuario>.github.io/<repo>/)
 *
 * Estrategia de obtenção (snapshot primeiro, API em segundo plano):
 *   1. snapshot js/projetos-github.json (scripts/atualizar-projetos-github.mjs,
 *      gerado com token: traz linguagens e site de cada repo) — renderiza na
 *      hora, sem depender da cota da API;
 *   2. em segundo plano, no máximo 1x/hora por visitante, UMA chamada à lista
 *      de repos (sem /languages nem HEAD por repo: são ~90 requisições que
 *      estouram o limite de 60/h sem token) mesclada com o snapshot;
 *   3. cache em localStorage (TTL de 1h) como reserva offline;
 *   4. mensagem de erro com botão "Tentar novamente" só se nada acima existir.
 *
 * Curadoria: os cards seguem a mesma ordem do perfil do GitHub (README do
 * repositório M-100-ROSE), do mais complexo e interessante ao mais simples
 * (lista ORDEM_CURADORIA).
 *   - data-github-paginado="6" na home: acervo COMPLETO nessa ordem, em
 *     lotes de 6 com botão "Ver mais" (a busca expande tudo para filtrar e
 *     volta aos lotes quando é limpa);
 *   - sem o atributo (projetos.html): tudo de uma vez, nas três prateleiras
 *     (carros-chefe, aplicações/estudos diferenciados e estudos por stack).
 *
 * Uso no HTML:
 *   <div class="gh-grid" data-github-projetos data-github-paginado="6">…</div>
 *   <input data-github-busca>            (opcional: filtra os cards)
 *   <p data-github-status role="status"> (opcional: anuncia a contagem)
 *
 * Todos os textos vindos da API são inseridos com textContent (sem HTML),
 * então uma descrição maliciosa não vira markup.
 */
(() => {
  'use strict';

  const GITHUB_USUARIO = 'M100-ROSE';
  // v3: cache da última busca ao vivo (TTL de 1h em CACHE_TTL_MS); depois do
  // snapshot na tela, ele dispensa nova chamada à API por 1h por visitante.
  const CACHE_CHAVE = 'm1000-github-projetos-v3';
  const CACHE_TTL_MS = 60 * 60 * 1000; // 1h: a atualização ao vivo é, no máximo, 1x/hora/visitante

  // Snapshot fica ao lado deste script (js/projetos-github.json),
  // independente da página que o carrega.
  const SNAPSHOT_URL = (() => {
    try {
      return new URL('projetos-github.json', document.currentScript.src).href;
    } catch {
      return 'js/projetos-github.json';
    }
  })();

  const HEADERS = { Accept: 'application/vnd.github+json' };

  /* ---------- utilidades ---------- */

  function normalizarTexto(texto) {
    return String(texto || '')
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase();
  }

  /** Só aceita http(s); qualquer outra homepage vira null (sem link). */
  function urlHttpSegura(valor) {
    if (!valor || typeof valor !== 'string') return null;
    try {
      const url = new URL(/^https?:\/\//i.test(valor.trim()) ? valor.trim() : `https://${valor.trim()}`);
      return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : null;
    } catch {
      return null;
    }
  }

  function el(tag, classe, texto) {
    const node = document.createElement(tag);
    if (classe) node.className = classe;
    if (texto !== undefined) node.textContent = texto;
    return node;
  }

  function formatarData(iso) {
    const data = new Date(iso);
    if (Number.isNaN(data.getTime())) return '';
    return new Intl.DateTimeFormat('pt-BR', { month: 'short', year: 'numeric' }).format(data);
  }

  async function buscarJson(url) {
    // no-store: repuxa da API a cada visita, sem resposta velha do cache HTTP
    const resposta = await fetch(url, { headers: HEADERS, cache: 'no-store' });
    if (!resposta.ok) throw new Error(`HTTP ${resposta.status} em ${url}`);
    return resposta.json();
  }

  /* ---------- cache ---------- */

  function lerCache() {
    try {
      const bruto = localStorage.getItem(CACHE_CHAVE);
      if (!bruto) return null;
      const { em, projetos } = JSON.parse(bruto);
      if (!Array.isArray(projetos)) return null;
      return { em, projetos };
    } catch {
      return null; // localStorage indisponível (ex.: alguns contextos file://)
    }
  }

  function salvarCache(projetos) {
    try {
      localStorage.setItem(CACHE_CHAVE, JSON.stringify({ em: Date.now(), projetos }));
    } catch {
      /* sem cache: a busca ao vivo continua funcionando */
    }
  }

  /* ---------- busca no GitHub ---------- */

  async function buscarRepositorios() {
    const todos = [];
    for (let pagina = 1; ; pagina++) {
      const lote = await buscarJson(
        `https://api.github.com/users/${GITHUB_USUARIO}/repos?type=owner&sort=updated&direction=desc&per_page=100&page=${pagina}`,
      );
      todos.push(...lote);
      if (lote.length < 100) break;
    }
    // Fora forks, arquivados e o repositório de perfil (README, não é projeto).
    return todos.filter(
      (repo) =>
        !repo.fork && !repo.archived && repo.name.toLowerCase() !== GITHUB_USUARIO.toLowerCase(),
    );
  }

  function cacheFresco(registro) {
    return !!registro && Number.isFinite(registro.em) && Date.now() - registro.em < CACHE_TTL_MS;
  }

  /**
   * Montagem barata a partir da lista de repos: UMA requisição no total.
   * Nada de /languages nem HEAD por repo (era 1 + 2×repo por visita, o que
   * estoura o limite de 60/h sem token em duas visitas). O que a lista não
   * traz — linguagens completas e o site detectado — vem do snapshot
   * anterior (`anterior`), gerado pelo script com token.
   */
  function montarProjeto(repo, anterior) {
    const tecnologias = [];
    const adicionar = (t) => {
      if (t && !tecnologias.some((x) => x.toLowerCase() === t.toLowerCase())) tecnologias.push(t);
    };
    adicionar(repo.language);
    for (const topico of repo.topics || []) adicionar(topico);
    for (const t of anterior?.tecnologias || []) adicionar(t);
    return {
      nome: repo.name,
      descricao: repo.description?.trim() || anterior?.descricao || null,
      tecnologias,
      linguagemPrincipal: repo.language || tecnologias[0] || null,
      topicos: repo.topics || [],
      urlRepositorio: repo.html_url,
      urlSite: urlHttpSegura(repo.homepage) || anterior?.urlSite || null,
      estrelas: repo.stargazers_count || 0,
      forks: repo.forks_count || 0,
      atualizadoEm: repo.updated_at,
    };
  }

  async function buscarProjetosAoVivo(anteriores) {
    const porNome = new Map((anteriores || []).map((p) => [p.nome.toLowerCase(), p]));
    const repos = await buscarRepositorios();
    return repos.map((repo) => montarProjeto(repo, porNome.get(repo.name.toLowerCase())));
  }

  async function buscarSnapshot() {
    // no-store: garante o snapshot publicado mais recente, não uma cópia do cache HTTP
    const resposta = await fetch(SNAPSHOT_URL, { headers: HEADERS, cache: 'no-store' });
    if (!resposta.ok) throw new Error(`HTTP ${resposta.status} em ${SNAPSHOT_URL}`);
    const dados = await resposta.json();
    if (!Array.isArray(dados.projetos)) throw new Error('Snapshot sem a lista de projetos.');
    const em = Date.parse(dados.geradoEm || '');
    return { projetos: dados.projetos, em: Number.isNaN(em) ? 0 : em };
  }

  /*
   * (sem obterProjetos: o fluxo snapshot-primeiro fica em carregar(), que
   * renderiza da melhor fonte local e só depois tenta atualizar ao vivo)
   */

  /* ---------- renderização ---------- */

  function criarCartao(projeto, indice, comTipo = false) {
    const card = el('article', 'gh-card');
    card.style.transitionDelay = `${(indice % 6) * 60}ms`;
    card.dataset.busca = normalizarTexto(
      `${projeto.nome} ${projeto.descricao || ''} ${(projeto.tecnologias || []).join(' ')}`,
    );
    // na grade misturada da home, marca o que é estudo de stack
    if (comTipo && ehEstudo(projeto)) card.appendChild(el('p', 'gh-card__tipo', 'Estudo de stack'));

    card.appendChild(el('h3', 'gh-card__nome', projeto.nome));
    card.appendChild(
      el('p', 'gh-card__desc', projeto.descricao || 'Sem descrição informada no repositório.'),
    );

    if (projeto.tecnologias?.length) {
      const lista = el('ul', 'gh-techs');
      lista.setAttribute('aria-label', 'Tecnologias');
      for (const tech of projeto.tecnologias) {
        const item = el('li', tech === projeto.linguagemPrincipal ? 'gh-tech--principal' : '', tech);
        if (tech === projeto.linguagemPrincipal) item.title = 'Linguagem principal';
        lista.appendChild(item);
      }
      card.appendChild(lista);
    }

    const meta = el('p', 'gh-card__meta');
    const partes = [];
    if (projeto.estrelas > 0) partes.push(`★ ${projeto.estrelas}`);
    if (projeto.forks > 0) partes.push(`${projeto.forks} fork(s)`);
    const quando = formatarData(projeto.atualizadoEm);
    if (quando) partes.push(`atualizado em ${quando}`);
    for (const parte of partes) meta.appendChild(el('span', '', parte));
    if (partes.length) card.appendChild(meta);

    const links = el('nav', 'gh-links');
    links.setAttribute('aria-label', `Links do projeto ${projeto.nome}`);

    const urlRepo = urlHttpSegura(projeto.urlRepositorio);
    if (urlRepo) {
      const a = el('a', 'gh-link', 'Ver no GitHub ↗');
      a.href = urlRepo;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      links.appendChild(a);
    }

    const urlSite = urlHttpSegura(projeto.urlSite);
    if (urlSite) {
      const a = el('a', 'gh-link gh-link--site', 'Visitar site ↗');
      a.href = urlSite;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      links.appendChild(a);
    }

    card.appendChild(links);
    return card;
  }

  let observadorCards = null;
  function observarCards(container) {
    const cards = [...container.querySelectorAll('.gh-card:not(.visivel)')];
    if (!('IntersectionObserver' in window)) {
      cards.forEach((c) => c.classList.add('visivel'));
      return;
    }
    observadorCards ??= new IntersectionObserver(
      (entradas) => {
        for (const entrada of entradas) {
          if (entrada.isIntersecting) {
            entrada.target.classList.add('visivel');
            observadorCards.unobserve(entrada.target);
          }
        }
      },
      { threshold: 0.15 },
    );
    cards.forEach((c) => observadorCards.observe(c));
  }

  /* Curadoria: mesma ordem do perfil do GitHub (README de M100-ROSE), do mais
     complexo e interessante ao mais simples. Os nomes ficam em minúsculas
     porque a comparação é feita com p.nome.toLowerCase(). Repo novo fora da
     lista não some: entra no fim, em "Outros projetos". */
  const NIVEIS = [
    {
      id: 'destaques',
      titulo: 'Carros-chefe',
      nomes: [
        'lito', 'painel-m1000', 'sistema-solar', 'm1000-api',
        'esp32-clima-m1000', 'simulador-fisica', 'visao-forma-m1000',
        'tempo-real-m1000',
      ],
    },
    {
      id: 'diferenciados',
      titulo: 'Aplicações completas e estudos diferenciados',
      nomes: [
        'masmorra-m1000', 'vagas15', 'docker-pilha-m1000', 'next-loja-m1000',
        'angular-orcamentos-m1000', 'flutter-app-m1000', 'nest-projetos-api',
        'remix-exoplanetas-m1000', 'sveltekit-constelacoes-m1000',
        'django-ocorrencias-m1000', 'laravel-discos-m1000',
        'rust-axum-leilao-m1000', 'kotlin-ktor-observacoes-m1000',
        'go-gin-encurtador-m1000', 'grpc-orbita-m1000', 'playwright-lua-m1000',
        'c-astro-cli-m1000', 'nuxt-blog-m1000', 'astro-diario', 'm-1000',
      ],
    },
    {
      id: 'estudos',
      titulo: 'Estudos por stack (CRUDs e CLIs)',
      nomes: [
        'vue-receitas', 'svelte-foco', 'tailwind-habitos',
        'fastify-estoque', 'express-tarefas-m1000', 'koa-laboratorio-m1000',
        'bun-api-m1000', 'deno-api-m1000',
        'django-escola-m1000', 'fastapi-financas-m1000', 'flask-biblioteca',
        'spring-boot-escola-m1000', 'maven-java-m1000', 'kotlin-gradle-m1000',
        'java-boletim',
        'go-api-m1000', 'go-fiber-clube-m1000',
        'rust-cli-m1000',
        'php-api-m1000', 'ruby-api-m1000', 'dotnet-tarefas',
        'dart-api-m1000', 'swift-cli-m1000', 'lua-cli-m1000',
      ],
    },
  ];
  const ORDEM_CURADORIA = NIVEIS.flatMap((nivel) => nivel.nomes);
  const POSICAO_CURADORIA = new Map(ORDEM_CURADORIA.map((nome, i) => [nome, i]));
  const NIVEL_DO_PROJETO = new Map();
  for (const nivel of NIVEIS) {
    for (const nome of nivel.nomes) NIVEL_DO_PROJETO.set(nome, nivel.id);
  }

  const nivelDoProjeto = (p) => NIVEL_DO_PROJETO.get(p.nome.toLowerCase()) || null;
  const ehEstudo = (p) => nivelDoProjeto(p) === 'estudos';

  /** Lote por vez na grade paginada (0 = tudo de uma vez, em prateleiras). */
  const porVez = (container) => Number(container.getAttribute('data-github-paginado')) || 0;

  const controlePaginacao = (container) =>
    [...container.children].find((n) => n.classList.contains('gh-paginacao'));

  // do mais complexo e interessante ao mais simples; desconhecidos vão para o fim
  function ordenarCuradoria(projetos) {
    const posicao = (p) => POSICAO_CURADORIA.get(p.nome.toLowerCase()) ?? ORDEM_CURADORIA.length;
    return [...projetos].sort((a, b) => posicao(a) - posicao(b));
  }

  function textoStatus(projetos, origem) {
    const total = projetos.length;
    const base = total === 1 ? '1 projeto no GitHub' : `${total} projetos no GitHub`;
    return origem === 'snapshot' ? `${base} (versão salva, sem conexão com a API)` : base;
  }

  function criarControle(container) {
    let caixa = controlePaginacao(container);
    if (!caixa) {
      caixa = el('div', 'gh-paginacao');
      const botao = el('button', 'gh-link gh-mais', 'Ver mais projetos');
      botao.type = 'button';
      botao.addEventListener('click', () => mostrarLote(container));
      const contagem = el('p', 'gh-paginacao__contagem', '');
      contagem.setAttribute('role', 'status');
      caixa.append(botao, contagem);
    }
    return caixa;
  }

  function atualizarControle(container) {
    const caixa = controlePaginacao(container);
    if (!caixa) return;
    const total = container._todos?.length || 0;
    const mostrados = container._mostrados || 0;
    const restam = total - mostrados;
    const botao = caixa.querySelector('.gh-mais');
    botao.hidden = restam <= 0;
    botao.textContent = `Ver mais ${Math.min(porVez(container), restam)} de ${total} projetos`;
    caixa.querySelector('.gh-paginacao__contagem').textContent =
      mostrados >= total
        ? `${total} projeto(s) exibido(s)`
        : `${mostrados} de ${total} projeto(s) exibido(s)`;
  }

  function mostrarLote(container, quantidade = porVez(container)) {
    const inicio = container._mostrados || 0;
    const lote = (container._todos || []).slice(inicio, inicio + quantidade);
    lote.forEach((p, i) => container.appendChild(criarCartao(p, inicio + i, true)));
    container._mostrados = inicio + lote.length;
    container.appendChild(criarControle(container)); // controle sempre por último no grid
    atualizarControle(container);
    observarCards(container);
  }

  function expandirTudo(container) {
    if ((container._mostrados || 0) < (container._todos?.length || 0)) {
      mostrarLote(container, container._todos.length);
    }
  }

  function reiniciarPaginacao(container) {
    if (!porVez(container) || !container._todos) return;
    [...container.children]
      .filter((n) => n.classList.contains('gh-card') || n.classList.contains('gh-paginacao'))
      .forEach((n) => n.remove());
    container._mostrados = 0;
    mostrarLote(container);
  }

  function renderizar(container, projetos) {
    container.replaceChildren();
    container.setAttribute('aria-busy', 'false');
    if (!projetos.length) {
      container.appendChild(
        el('p', 'gh-status', 'Nenhum repositório público encontrado no GitHub por enquanto.'),
      );
      return;
    }

    // lista completa da grade (usada pela contagem ao limpar a busca)
    container._todos = projetos;

    // home: acervo completo em lotes, na ordem do perfil (mais complexo primeiro)
    if (porVez(container)) {
      container.classList.add('gh-grid');
      container._todos = ordenarCuradoria(projetos);
      container._mostrados = 0;
      mostrarLote(container);
      return;
    }

    // projetos.html: tudo de uma vez, nas três prateleiras da curadoria
    container.classList.remove('gh-grid');
    const montarGrupo = (titulo, itens) => {
      if (!itens.length) return;
      const grupo = el('div', 'gh-grupo');
      grupo.appendChild(el('h3', 'gh-categoria', titulo));
      const grade = el('div', 'gh-grid');
      itens.forEach((projeto, i) => grade.appendChild(criarCartao(projeto, i)));
      grupo.appendChild(grade);
      container.appendChild(grupo);
    };
    const ordenados = ordenarCuradoria(projetos);
    for (const nivel of NIVEIS) {
      montarGrupo(nivel.titulo, ordenados.filter((p) => nivelDoProjeto(p) === nivel.id));
    }
    // repositórios novos que ainda não estão na curadoria continuam visíveis
    montarGrupo('Outros projetos', ordenados.filter((p) => !nivelDoProjeto(p)));
    observarCards(container);
  }

  function mostrarErro(container, aoTentarDeNovo) {
    container.replaceChildren();
    container.setAttribute('aria-busy', 'false');

    const caixa = el('div', 'gh-erro');
    caixa.appendChild(
      el(
        'p',
        '',
        'Não consegui buscar seus repositórios no GitHub agora (sem conexão ou limite da API). ' +
          'Os projetos continuam em github.com/' + GITHUB_USUARIO + '.',
      ),
    );

    const botoes = el('div', 'gh-links');
    const tentar = el('button', 'gh-link', 'Tentar novamente');
    tentar.type = 'button';
    tentar.addEventListener('click', aoTentarDeNovo);

    const perfil = el('a', 'gh-link', `github.com/${GITHUB_USUARIO} ↗`);
    perfil.href = `https://github.com/${GITHUB_USUARIO}`;
    perfil.target = '_blank';
    perfil.rel = 'noopener noreferrer';

    botoes.append(tentar, perfil);
    caixa.appendChild(botoes);
    container.appendChild(caixa);
  }

  /* ---------- filtro de busca ---------- */

  function aplicarBusca(termo) {
    const busca = normalizarTexto(termo);
    // a busca cobre o acervo inteiro: na grade paginada, expande tudo para
    // filtrar (e volta aos lotes de 6 quando a busca é limpa)
    document.querySelectorAll('[data-github-projetos]').forEach((container) => {
      if (!porVez(container)) return;
      if (busca) expandirTudo(container);
      else reiniciarPaginacao(container);
    });
    let visiveis = 0;
    document.querySelectorAll('[data-github-projetos] .gh-card').forEach((card) => {
      const mostrar = !busca || card.dataset.busca.includes(busca);
      card.hidden = !mostrar;
      if (mostrar) visiveis++;
    });
    // prateleira sem nenhum card visível some junto (título inclusive)
    document.querySelectorAll('[data-github-projetos] .gh-grupo').forEach((grupo) => {
      grupo.hidden = ![...grupo.querySelectorAll('.gh-card')].some((c) => !c.hidden);
    });
    const status = document.querySelector('[data-github-status]');
    if (status && busca) {
      status.textContent = visiveis ? `${visiveis} projeto(s) encontrado(s)` : 'Nada encontrado para essa busca.';
    } else if (status) {
      // busca limpa: volta a contagem normal (ex.: "46 projetos no GitHub")
      const container = document.querySelector('[data-github-projetos]');
      if (container?._origem && container._todos) {
        status.textContent = textoStatus(container._todos, container._origem);
      }
    }
    return visiveis;
  }

  /* ---------- inicialização ---------- */

  async function carregar() {
    const containers = [...document.querySelectorAll('[data-github-projetos]')];
    const status = document.querySelector('[data-github-status]');
    if (!containers.length) return;

    containers.forEach((c) => c.setAttribute('aria-busy', 'true'));
    if (status) status.textContent = 'Carregando projetos…';
    const busca = document.querySelector('[data-github-busca]');

    /* 1) fonte local imediata: snapshot publicado (completo, com linguagens
       e sites) — ou o cache ao vivo, se for mais novo que o snapshot e
       ainda estiver dentro do TTL */
    const reserva = lerCache();
    let exibidos = null;
    let origem = null;
    let snapshotEm = 0;
    try {
      const snap = await buscarSnapshot();
      snapshotEm = snap.em;
      if (reserva && reserva.em > snap.em && cacheFresco(reserva)) {
        exibidos = reserva.projetos;
        origem = 'github';
      } else {
        exibidos = snap.projetos;
        origem = 'snapshot';
      }
    } catch {
      if (reserva) {
        exibidos = reserva.projetos;
        origem = 'cache';
      }
    }

    if (exibidos) {
      containers.forEach((c) => {
        c._origem = origem;
        renderizar(c, exibidos);
      });
      if (status) status.textContent = textoStatus(exibidos, origem);
      if (busca?.value) aplicarBusca(busca.value);
    }

    /* 2) atualização ao vivo em segundo plano: no máximo 1x/hora por
       visitante (cache fresco mais novo que o snapshot dispensa a chamada).
       Se a API falhar (offline/limite), o snapshot já está na tela e a
       falha é silenciosa — nada de tela de erro para quem já vê os cards. */
    if (reserva && cacheFresco(reserva) && reserva.em >= snapshotEm) return;
    try {
      const aoVivo = await buscarProjetosAoVivo(exibidos || []);
      salvarCache(aoVivo);
      const mudou =
        !exibidos ||
        aoVivo.length !== exibidos.length ||
        aoVivo.some((p, i) => p.nome !== exibidos[i]?.nome || p.atualizadoEm !== exibidos[i]?.atualizadoEm);
      if (mudou) {
        containers.forEach((c) => {
          c._origem = 'github';
          renderizar(c, aoVivo);
        });
        if (busca?.value) aplicarBusca(busca.value);
      }
      if (status) status.textContent = textoStatus(aoVivo, 'github');
    } catch {
      if (!exibidos) {
        containers.forEach((c) => mostrarErro(c, () => carregar()));
        if (status) status.textContent = '';
      }
    }
  }

  let jaIniciou = false;
  function iniciar() {
    if (jaIniciou) return;
    if (!document.querySelector('[data-github-projetos]')) return;
    jaIniciou = true;
    document
      .querySelectorAll('[data-github-busca]')
      .forEach((input) => input.addEventListener('input', () => aplicarBusca(input.value)));
    carregar();
    // Voltou para a página pelo cache do navegador (botão voltar): a página
    // nem recarrega; carregar() revalida (a busca ao vivo só roda se o cache
    // tiver vencido o TTL de 1h).
    window.addEventListener('pageshow', (evento) => {
      if (evento.persisted) carregar();
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', iniciar);
  } else {
    iniciar();
  }
})();
