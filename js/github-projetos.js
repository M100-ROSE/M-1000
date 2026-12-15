/*
 * github-projetos.js — scrapper/portfólio dinâmico do GitHub (M-1000)
 *
 * Busca ao vivo os repositórios públicos de GITHUB_USUARIO na API do GitHub
 * e renderiza um card por projeto com:
 *   nome · descrição · tecnologias (linguagens do repo + tópicos) ·
 *   link do repositório · link do site quando hospedado (homepage ou
 *   GitHub Pages respondendo em <usuario>.github.io/<repo>/)
 *
 * Estrategia de obtenção (do melhor para o pior caso):
 *   1. API do GitHub ao vivo, SEMPRE a cada carregamento/entrada na página
 *      (fetch com cache: 'no-store', sem cache fresco de localStorage) —
 *      repositório novo aparece de imediato;
 *   2. snapshot js/projetos-github.json (scripts/atualizar-projetos-github.mjs),
 *      se for mais novo que o cache reserva;
 *   3. cache em localStorage só como reserva offline (nunca vem antes da
 *      busca ao vivo; é regravado a cada busca bem-sucedida);
 *   4. mensagem de erro com botão "Tentar novamente".
 *
 * Uso no HTML:
 *   <div class="gh-grid" data-github-projetos>…</div>
 *   <input data-github-busca>            (opcional: filtra os cards)
 *   <p data-github-status role="status"> (opcional: anuncia a contagem)
 *
 * Todos os textos vindos da API são inseridos com textContent (sem HTML),
 * então uma descrição maliciosa não vira markup.
 */
(() => {
  'use strict';

  const GITHUB_USUARIO = 'M100-ROSE';
  // v3: cache guardado só como reserva offline — nunca serve antes da busca
  // ao vivo, então projeto novo aparece já no próximo carregamento.
  const CACHE_CHAVE = 'm1000-github-projetos-v3';
  const TIMEOUT_SITE_MS = 6000;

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

  /** Executa fn sobre os itens com no máximo `limite` promessas em aberto. */
  async function mapearComConcorrencia(itens, limite, fn) {
    const resultados = new Array(itens.length);
    let proximo = 0;
    async function trabalhador() {
      while (proximo < itens.length) {
        const i = proximo++;
        resultados[i] = await fn(itens[i], i);
      }
    }
    await Promise.all(Array.from({ length: Math.min(limite, itens.length) }, trabalhador));
    return resultados;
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

  async function buscarLinguagens(dono, repo) {
    try {
      return await buscarJson(`https://api.github.com/repos/${dono}/${repo}/languages`);
    } catch {
      return {};
    }
  }

  /** Site hospedado: homepage do repo ou GitHub Pages respondendo. */
  async function detectarSite(repo) {
    const homepage = urlHttpSegura(repo.homepage);
    if (homepage) return homepage;

    const nome = repo.name.toLowerCase();
    const dono = repo.owner.login.toLowerCase();
    const candidato =
      nome === dono || nome === `${dono}.github.io`
        ? `https://${dono}.github.io/`
        : `https://${dono}.github.io/${repo.name}/`;

    const controlador = new AbortController();
    const timer = setTimeout(() => controlador.abort(), TIMEOUT_SITE_MS);
    try {
      const resposta = await fetch(candidato, {
        method: 'HEAD',
        redirect: 'follow',
        signal: controlador.signal,
        cache: 'no-store',
      });
      return resposta.ok ? candidato : null;
    } catch {
      return null; // 404/CORS/timeout = sem site nesse endereço
    } finally {
      clearTimeout(timer);
    }
  }

  async function montarProjeto(repo) {
    const linguagens = await buscarLinguagens(repo.owner.login, repo.name);
    const tecnologias = Object.entries(linguagens)
      .sort((a, b) => b[1] - a[1])
      .map(([nome]) => nome);
    for (const topico of repo.topics || []) {
      if (!tecnologias.some((t) => t.toLowerCase() === topico.toLowerCase())) tecnologias.push(topico);
    }
    return {
      nome: repo.name,
      descricao: repo.description?.trim() || null,
      tecnologias,
      linguagemPrincipal: repo.language || tecnologias[0] || null,
      topicos: repo.topics || [],
      urlRepositorio: repo.html_url,
      urlSite: await detectarSite(repo),
      estrelas: repo.stargazers_count || 0,
      forks: repo.forks_count || 0,
      atualizadoEm: repo.updated_at,
    };
  }

  async function buscarProjetosAoVivo() {
    const repos = await buscarRepositorios();
    return mapearComConcorrencia(repos, 4, montarProjeto);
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

  /**
   * Ao vivo (sempre) → o mais novo entre snapshot e cache reserva.
   * Retorna { projetos, origem } onde origem ∈ {cache, github, snapshot}.
   * O cache nunca vem antes da API: ele só é lido antes para servir de
   * reserva caso a busca ao vivo falhe (offline/limite da API).
   */
  async function obterProjetos() {
    const reserva = lerCache();

    try {
      const projetos = await buscarProjetosAoVivo();
      salvarCache(projetos);
      return { projetos, origem: 'github' };
    } catch (erroAoVivo) {
      let snapshot = null;
      try {
        snapshot = await buscarSnapshot();
      } catch {
        /* sem snapshot acessível: segue para o cache reserva */
      }
      // Snapshot regenerado depois do cache vence o cache velho (projetos novos entram mesmo offline);
      // um cache ao vivo mais recente que o snapshot continua vencendo.
      if (snapshot && (!reserva || snapshot.em >= reserva.em)) {
        return { projetos: snapshot.projetos, origem: 'snapshot' };
      }
      if (reserva) return { projetos: reserva.projetos, origem: 'cache' };
      if (snapshot) return { projetos: snapshot.projetos, origem: 'snapshot' };
      throw erroAoVivo;
    }
  }

  /* ---------- renderização ---------- */

  function criarCartao(projeto, indice) {
    const card = el('article', 'gh-card');
    card.style.transitionDelay = `${(indice % 6) * 60}ms`;
    card.dataset.busca = normalizarTexto(
      `${projeto.nome} ${projeto.descricao || ''} ${(projeto.tecnologias || []).join(' ')}`,
    );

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

  function textoStatus(projetos, origem) {
    const total = projetos.length;
    const base = total === 1 ? '1 projeto no GitHub' : `${total} projetos no GitHub`;
    return origem === 'snapshot' ? `${base} (versão salva, sem conexão com a API)` : base;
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
    projetos.forEach((projeto, i) => container.appendChild(criarCartao(projeto, i)));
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
    let visiveis = 0;
    document.querySelectorAll('[data-github-projetos] .gh-card').forEach((card) => {
      const mostrar = !busca || card.dataset.busca.includes(busca);
      card.hidden = !mostrar;
      if (mostrar) visiveis++;
    });
    const status = document.querySelector('[data-github-status]');
    if (status && busca) {
      status.textContent = visiveis ? `${visiveis} projeto(s) encontrado(s)` : 'Nada encontrado para essa busca.';
    }
    return visiveis;
  }

  /* ---------- inicialização ---------- */

  async function carregar() {
    const containers = [...document.querySelectorAll('[data-github-projetos]')];
    const status = document.querySelector('[data-github-status]');
    if (!containers.length) return;

    containers.forEach((c) => c.setAttribute('aria-busy', 'true'));
    if (status) status.textContent = 'Buscando projetos no GitHub…';

    try {
      const { projetos, origem } = await obterProjetos();
      containers.forEach((c) => renderizar(c, projetos));
      if (status) status.textContent = textoStatus(projetos, origem);
      const busca = document.querySelector('[data-github-busca]');
      if (busca?.value) aplicarBusca(busca.value);
    } catch {
      containers.forEach((c) => mostrarErro(c, () => carregar()));
      if (status) status.textContent = '';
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
    // nem recarrega, então repuxamos os projetos do GitHub ao entrar de novo.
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
