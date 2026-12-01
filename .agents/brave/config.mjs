// Config da nova aba em `.agents/flow.config.json`, chave `brave`: quais seções aparecem, em que ordem e
// largura, quantos favoritos o topo mostra, a cidade do tempo, os canais seguidos do YouTube, os feeds extras do
// Do dia e quais leituras do Do dia são fixas (as outras ficam em rodízio). Os favoritos em si são a barra de
// favoritos do Brave; `apps` só existe até a página migrá-los para lá (depois a chave some). É config de
// ambiente (um vault por PC), fora do template público. Só o serviço grava o arquivo, e preserva as outras
// chaves (usadas pelas skills e pelo Painel).
import fs from "node:fs";
import { gravar } from "./notas.mjs";
import { FIXAS_PADRAO, IDS_LEITURAS, MAX_FIXAS } from "./fontes/dodia.mjs";

/** Seções que a página sabe mostrar, na ordem padrão, com a largura padrão (de 12 colunas). */
export const LARGURAS = { hoje: 3, missoes: 4, youtube: 3, dodia: 2 };
export const SECOES = Object.keys(LARGURAS);
// Nomes antigos (antes da grade): a config gravada com eles continua valendo.
const ANTIGOS = { rotina: "hoje", backlog: "missoes" };
const LARGURA_MIN = 2, LARGURA_MAX = 12;
const MAX_LISTA = 30;
/** Favoritos que o topo mostra antes do "+N" (teclas 1-0 e Shift+1-0 cobrem 20). */
export const FAVORITOS_PADRAO = 10, FAVORITOS_MIN = 10, FAVORITOS_MAX = 20;

const lerJson = (arquivo) => { try { return JSON.parse(fs.readFileSync(arquivo, "utf8")); } catch { return {}; } };

const urlValida = (u) => {
  if (typeof u !== "string" || u.length > 500) return false;
  try { return ["http:", "https:"].includes(new URL(u).protocol); } catch { return false; }
};
const nomeValido = (n) => typeof n === "string" && n.trim() && n.length <= 40;
const larguraValida = (l) => Number.isInteger(l) && l >= LARGURA_MIN && l <= LARGURA_MAX;
const appValido = (a) => !!a && nomeValido(a.nome) && urlValida(a.url);
const canalValido = (c) => !!c && urlValida(c.url);
const feedValido = (f) => !!f && nomeValido(f.nome) && urlValida(f.url);
const lista = (v) => (Array.isArray(v) ? v : []);
/** Uma leitura fixa é o id de uma fonte embutida ou o endereço de um dos feeds extras. */
const fixaConhecida = (feeds) => (f) => typeof f === "string" && (IDS_LEITURAS.includes(f) || feeds.some((x) => x.url === f));
const favoritosValido = (n) => Number.isInteger(n) && n >= FAVORITOS_MIN && n <= FAVORITOS_MAX;
const textoCurto = (t) => typeof t === "string" && t.trim() && t.length <= 80;
const cidadeValida = (c) => !!c && textoCurto(c.nome) && (c.regiao === undefined || c.regiao === "" || textoCurto(c.regiao))
  && Number.isFinite(c.lat) && Math.abs(c.lat) <= 90 && Number.isFinite(c.lon) && Math.abs(c.lon) <= 180;
const cidade = (c) => (cidadeValida(c) ? { nome: c.nome.trim(), regiao: (c.regiao ?? "").trim(), lat: c.lat, lon: c.lon } : null);

/**
 * Config normalizada: toda seção conhecida aparece uma vez (as que faltam entram no fim, ativas: uma seção
 * nova aparece sem precisar mexer na config), as desconhecidas saem, larguras fora da faixa voltam ao
 * padrão, e apps, canais e feeds inválidos são ignorados. `apps` (os atalhos antigos do topo) só sai quando
 * sobrou algum para migrar.
 */
export function normalizar(brave = {}) {
  const vistas = new Set();
  const secoes = [];
  for (const s of lista(brave.secoes)) {
    const id = ANTIGOS[s?.id] ?? s?.id;
    if (!SECOES.includes(id) || vistas.has(id)) continue;
    vistas.add(id);
    secoes.push({ id, ativa: s.ativa !== false, largura: larguraValida(s.largura) ? s.largura : LARGURAS[id] });
  }
  for (const id of SECOES) if (!vistas.has(id)) secoes.push({ id, ativa: true, largura: LARGURAS[id] });
  const feeds = lista(brave.feeds).filter(feedValido).slice(0, MAX_LISTA).map(({ nome, url }) => ({ nome: nome.trim(), url }));
  const apps = lista(brave.apps).filter(appValido).slice(0, MAX_LISTA).map(({ nome, url }) => ({ nome: nome.trim(), url }));
  return {
    secoes,
    favoritosNoTopo: favoritosValido(brave.favoritosNoTopo) ? brave.favoritosNoTopo : FAVORITOS_PADRAO,
    cidade: cidade(brave.cidade),
    ...(apps.length ? { apps } : {}),
    canais: lista(brave.canais).filter(canalValido).slice(0, MAX_LISTA).map(({ url }) => ({ url })),
    feeds,
    // Sem a chave, as fixas padrão; com ela (mesmo vazia), só as conhecidas, sem repetir.
    leiturasFixas: Array.isArray(brave.leiturasFixas)
      ? [...new Set(brave.leiturasFixas.filter(fixaConhecida(feeds)))].slice(0, MAX_FIXAS)
      : [...FIXAS_PADRAO],
    // A semana de Hoje em grade horária (A); sem a chave, lista por dia (B).
    semanaGrade: brave.semanaGrade === true,
  };
}

/** Corpo de POST /config validado (formato estrito, nada de corrigir por conta própria), ou null. */
export function lerConfigEnviada(c) {
  if (!c || typeof c !== "object" || !Array.isArray(c.secoes)) return null;
  const ids = c.secoes.map((s) => s?.id);
  if (ids.length !== SECOES.length || new Set(ids).size !== ids.length || !ids.every((id) => SECOES.includes(id))) return null;
  if (!c.secoes.every((s) => typeof s.ativa === "boolean" && larguraValida(s.largura))) return null;
  if (!favoritosValido(c.favoritosNoTopo) || (c.cidade !== null && !cidadeValida(c.cidade))) return null;
  for (const [chave, valido] of [["apps", appValido], ["canais", canalValido], ["feeds", feedValido]]) {
    if (chave === "apps" && c.apps === undefined) continue; // já migrados: a chave some
    if (!Array.isArray(c[chave]) || c[chave].length > MAX_LISTA || !c[chave].every(valido)) return null;
  }
  if (c.semanaGrade !== undefined && typeof c.semanaGrade !== "boolean") return null;
  const fixas = c.leiturasFixas;
  if (!Array.isArray(fixas) || fixas.length > MAX_FIXAS || new Set(fixas).size !== fixas.length || !fixas.every(fixaConhecida(c.feeds))) return null;
  return normalizar(c);
}

export const lerConfig = (arquivo) => normalizar(lerJson(arquivo).brave);

const DIAS = { sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6 };
/** Primeiro dia da semana do vault (`weekStart` na raiz, usado pelas skills e pelo Painel), 0 = domingo; sem ele, null (o locale do navegador). */
export const inicioDaSemana = (arquivo) => DIAS[lerJson(arquivo).weekStart] ?? null;

export function gravarConfig(arquivo, config) {
  let texto = "{}";
  try { texto = fs.readFileSync(arquivo, "utf8"); } catch (e) { if (e.code !== "ENOENT") throw e; }
  const atual = JSON.parse(texto); // arquivo ilegível: falha em vez de apagar as outras chaves
  gravar(arquivo, `${JSON.stringify({ ...atual, brave: config }, null, 2)}\n`);
}

export const ativa = (config, id) => config.secoes.some((s) => s.id === id && s.ativa);
