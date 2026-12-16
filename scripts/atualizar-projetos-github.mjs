#!/usr/bin/env node
/**
 * Scrapper de projetos do GitHub — portfólio M-1000 (Kaike Guerlinguer)
 *
 * Busca todos os repositórios públicos do usuário na API do GitHub e gera
 * `js/projetos-github.json` (snapshot usado como reserva offline pelo site).
 * Em navegação, `js/github-projetos.js` serve este snapshot primeiro e só
 * atualiza ao vivo (1 chamada à lista, sem /languages) no máximo 1x/hora por
 * visitante. Este script é quem traz o snapshot completo (linguagens + site
 * detectado por repo), por isso roda com GITHUB_TOKEN. Rode após criar/renomear
 * repositórios: `node scripts/atualizar-projetos-github.mjs`.
 *
 * Para cada repositório ele coleta:
 *   - nome, descrição e datas
 *   - tecnologias: linguagens do repositório (endpoint /languages, ordenadas
 *     pela quantidade de bytes) + tópicos (topics)
 *   - link do repositório (html_url)
 *   - link do site hospedado: campo `homepage` quando existe; senão, testa se
 *     `https://<usuario>.github.io/<repositorio>/` responde (GitHub Pages)
 *
 * Uso:
 *   node scripts/atualizar-projetos-github.mjs
 *
 * Variáveis de ambiente (opcionais):
 *   GITHUB_USER   usuário do GitHub (padrão: M100-ROSE)
 *   GITHUB_TOKEN  token para aumentar o limite da API (60/h sem token)
 */

import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const USUARIO = process.env.GITHUB_USER || 'M100-ROSE';
const TOKEN = process.env.GITHUB_TOKEN || '';
const INCLUIR_FORKS = false;        // forks não são projetos seus
const INCLUIR_ARQUIVADOS = false;
const EXCLUIR_PERFIL = true;        // repo de README de perfil (nome = usuário)

const SAIDA = join(dirname(fileURLToPath(import.meta.url)), '..', 'js', 'projetos-github.json');

const HEADERS = {
  Accept: 'application/vnd.github+json',
  'User-Agent': `M1000-Portfolio/${USUARIO}`,
  'X-GitHub-Api-Version': '2022-11-28',
  ...(TOKEN ? { Authorization: `Bearer ${TOKEN}` } : {}),
};

/** GET na API do GitHub com mensagem clara em caso de limite da API. */
async function githubJson(url) {
  const resposta = await fetch(url, { headers: HEADERS });
  if (resposta.status === 403 && resposta.headers.get('x-ratelimit-remaining') === '0') {
    throw new Error('Limite da API do GitHub atingido. Tente de novo mais tarde ou defina GITHUB_TOKEN.');
  }
  if (!resposta.ok) throw new Error(`GitHub API ${resposta.status} em ${url}`);
  return resposta.json();
}

/** Todos os repositórios públicos do usuário, paginados, mais recentes primeiro. */
async function buscarRepositorios() {
  const todos = [];
  for (let pagina = 1; ; pagina++) {
    const lote = await githubJson(
      `https://api.github.com/users/${USUARIO}/repos?type=owner&sort=updated&direction=desc&per_page=100&page=${pagina}`,
    );
    todos.push(...lote);
    if (lote.length < 100) return todos;
  }
}

/** Linguagens do repositório: { "Python": 148857, ... } (falha = sem tecnologias). */
async function buscarLinguagens(dono, repo) {
  try {
    return await githubJson(`https://api.github.com/repos/${dono}/${repo}/languages`);
  } catch {
    return {};
  }
}

/** Normaliza homepage para uma URL http(s) válida ou null (nunca linka javascript: etc.). */
function urlHttpSegura(valor) {
  if (!valor || typeof valor !== 'string') return null;
  try {
    const url = new URL(/^https?:\/\//i.test(valor.trim()) ? valor.trim() : `https://${valor.trim()}`);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : null;
  } catch {
    return null;
  }
}

/**
 * Descobre se o projeto está hospedado:
 * 1) campo `homepage` do repositório;
 * 2) GitHub Pages em https://<usuario>.github.io/<repositorio>/ (repo de perfil
 *    e repo <usuario>.github.io são servidos na raiz).
 */
async function detectarSite(repo) {
  const homepage = urlHttpSegura(repo.homepage);
  if (homepage) return homepage;

  const nome = repo.name.toLowerCase();
  const dono = repo.owner.login.toLowerCase();
  const candidatos = [
    nome === dono || nome === `${dono}.github.io`
      ? `https://${dono}.github.io/`
      : `https://${dono}.github.io/${repo.name}/`,
  ];
  for (const url of candidatos) {
    try {
      const resposta = await fetch(url, { method: 'HEAD', redirect: 'follow' });
      if (resposta.ok) return url;
    } catch {
      /* sem site nesse endereço */
    }
  }
  return null;
}

/**
 * Descrição de reserva: repo sem `description` no GitHub ganha o primeiro
 * parágrafo do README (sem badges/HTML), para o card nunca nascer vazio.
 * Só roda na geração do snapshot (com token) — o navegador não faz isso.
 */
async function buscarDescricaoDoReadme(repo) {
  try {
    const resposta = await fetch(
      `https://api.github.com/repos/${repo.owner.login}/${repo.name}/readme`,
      { headers: { ...HEADERS, Accept: 'application/vnd.github.raw+json' } },
    );
    if (!resposta.ok) return null;
    const markdown = await resposta.text();
    const limpo = markdown
      .replace(/<!--[\s\S]*?-->/g, ' ')
      .replace(/<[^>]+>/g, ' ')
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => l && !l.startsWith('#') && !l.startsWith('![') && !l.startsWith('|') && !l.startsWith('<'));
    const paragrafo = limpo[0] || '';
    const texto = paragrafo
      .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
      .replace(/[*_`>#]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    return texto ? texto.slice(0, 220) : null;
  } catch {
    return null;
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
    descricao: repo.description?.trim() || (await buscarDescricaoDoReadme(repo)),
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

async function main() {
  console.log(`Buscando repositórios de github.com/${USUARIO} …`);
  const repositorios = (await buscarRepositorios()).filter(
    (repo) =>
      (INCLUIR_FORKS || !repo.fork) &&
      (INCLUIR_ARQUIVADOS || !repo.archived) &&
      !(EXCLUIR_PERFIL && repo.name.toLowerCase() === USUARIO.toLowerCase()),
  );

  const projetos = await Promise.all(repositorios.map(montarProjeto));

  await mkdir(dirname(SAIDA), { recursive: true });
  await writeFile(
    SAIDA,
    `${JSON.stringify({ geradoEm: new Date().toISOString(), usuario: USUARIO, projetos }, null, 2)}\n`,
    'utf8',
  );

  for (const p of projetos) {
    console.log(
      `OK  ${p.nome} — [${p.tecnologias.join(', ') || 'sem tecnologias'}]${p.urlSite ? ` — site: ${p.urlSite}` : ''}`,
    );
  }
  console.log(`\n${projetos.length} projeto(s) salvos em ${SAIDA}`);
}

main().catch((erro) => {
  console.error(`\nErro: ${erro.message}`);
  process.exit(1);
});
