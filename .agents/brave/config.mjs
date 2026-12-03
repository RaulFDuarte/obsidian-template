// Config da nova aba em `.agents/flow.config.json`, chave `brave`: quais seções aparecem, em que ordem e
// largura, quantos favoritos o topo mostra, o tema (preset e ajustes), a cidade do tempo, os canais seguidos do YouTube, os feeds extras do
// Do dia e quais leituras do Do dia são fixas (as outras ficam em rodízio). Os favoritos em si são a barra de
// favoritos do Brave; `apps` só existe até a página migrá-los para lá (depois a chave some). É config de
// ambiente (um vault por PC), fora do template público. Só o serviço grava o arquivo, e preserva as outras
// chaves (usadas pelas skills e pelo Painel).
import fs from "node:fs";
import { gravar } from "./notas.mjs";
import { ESTADOS_LEITURA, FIXAS_PADRAO, IDS_LEITURAS, LEITURAS, MAX_FIXAS, MAX_RODIZIO } from "./fontes/dodia.mjs";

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
/**
 * Uma leitura do Do dia: `{ id, estado }` (fonte embutida) ou `{ nome, url, estado }` (feed extra), com o
 * estado desligada, fixa ou rodizio. Devolve a leitura limpa ou null; `chave` (id ou endereço) é única na lista.
 */
function leitura(l) {
  if (!l || !ESTADOS_LEITURA.includes(l.estado)) return null;
  if (typeof l.id === "string" && l.url === undefined) return IDS_LEITURAS.includes(l.id) ? { id: l.id, estado: l.estado } : null;
  return feedValido(l) ? { nome: l.nome.trim(), url: l.url, estado: l.estado } : null;
}
export const chaveLeitura = (l) => l.id ?? l.url;
const rodizioValido = (n) => Number.isInteger(n) && n >= 1 && n <= MAX_RODIZIO;
const semRepetir = (itens) => { const vistas = new Set(); return itens.filter((l) => !vistas.has(chaveLeitura(l)) && vistas.add(chaveLeitura(l))); };

/** Config gravada antes da lista única (`feeds` + `leiturasFixas`): as embutidas na ordem do serviço, depois os feeds, cada uma fixa ou em rodízio como estava. */
function leiturasAntigas(brave) {
  const fixas = new Set(Array.isArray(brave.leiturasFixas) ? brave.leiturasFixas : FIXAS_PADRAO);
  const estado = (chave) => (fixas.has(chave) ? "fixa" : "rodizio");
  return [
    ...LEITURAS.map((l) => ({ id: l.id, estado: estado(l.id) })),
    ...lista(brave.feeds).filter(feedValido).map((f) => ({ nome: f.nome, url: f.url, estado: estado(f.url) })),
  ];
}
/** Presets do tema (os mesmos de quests/src/theme/presets.ts; um teste confere). */
export const PRESETS_TEMA = ["quests", "claro", "grafite", "contraste", "aurora"];
const TEMA_PADRAO = { preset: "quests" };
const corHex = (c) => typeof c === "string" && /^#[0-9a-f]{6}$/i.test(c);
const imagemValida = (u) => urlValida(u) && !/["'()\\\s]/.test(u);
const desfoqueValido = (n) => Number.isInteger(n) && n >= 0 && n <= 200 && n % 25 === 0;
const fundoValido = (f) => !!f && ((f.tipo === "degrade" && corHex(f.de) && corHex(f.para)) || (f.tipo === "imagem" && imagemValida(f.url)));
/** Tema `{ preset, acento?, fundo?, desfoque? }`: o que for inválido sai, e sem preset válido vale o padrão. */
function tema(t) {
  if (!t || !PRESETS_TEMA.includes(t.preset)) return { ...TEMA_PADRAO };
  return {
    preset: t.preset,
    ...(corHex(t.acento) ? { acento: t.acento.toLowerCase() } : {}),
    ...(fundoValido(t.fundo) ? { fundo: t.fundo.tipo === "degrade" ? { tipo: "degrade", de: t.fundo.de.toLowerCase(), para: t.fundo.para.toLowerCase() } : { tipo: "imagem", url: t.fundo.url } } : {}),
    ...(desfoqueValido(t.desfoque) ? { desfoque: t.desfoque } : {}),
  };
}
const temaValido = (t) => t === undefined || (!!t && PRESETS_TEMA.includes(t.preset)
  && (t.acento === undefined || corHex(t.acento)) && (t.fundo === undefined || fundoValido(t.fundo)) && (t.desfoque === undefined || desfoqueValido(t.desfoque)));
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
  // Sem a chave, o formato antigo migra; com ela (mesmo vazia, se o usuário excluiu todas), só as válidas, sem repetir.
  let fixas = 0, feeds = 0;
  const leituras = semRepetir((Array.isArray(brave.leituras) ? brave.leituras : leiturasAntigas(brave)).map(leitura).filter(Boolean))
    .filter((l) => l.id || ++feeds <= MAX_LISTA)
    .map((l) => (l.estado === "fixa" && ++fixas > MAX_FIXAS ? { ...l, estado: "rodizio" } : l));
  const apps = lista(brave.apps).filter(appValido).slice(0, MAX_LISTA).map(({ nome, url }) => ({ nome: nome.trim(), url }));
  return {
    secoes,
    favoritosNoTopo: favoritosValido(brave.favoritosNoTopo) ? brave.favoritosNoTopo : FAVORITOS_PADRAO,
    cidade: cidade(brave.cidade),
    ...(apps.length ? { apps } : {}),
    canais: lista(brave.canais).filter(canalValido).slice(0, MAX_LISTA).map(({ url }) => ({ url })),
    leituras,
    leiturasEmRodizio: rodizioValido(brave.leiturasEmRodizio) ? brave.leiturasEmRodizio : 1,
    // A semana de Hoje em grade horária (A); sem a chave, lista por dia (B).
    semanaGrade: brave.semanaGrade === true,
    tema: tema(brave.tema),
  };
}

/** Corpo de POST /config validado (formato estrito, nada de corrigir por conta própria), ou null. */
export function lerConfigEnviada(c) {
  if (!c || typeof c !== "object" || !Array.isArray(c.secoes)) return null;
  const ids = c.secoes.map((s) => s?.id);
  if (ids.length !== SECOES.length || new Set(ids).size !== ids.length || !ids.every((id) => SECOES.includes(id))) return null;
  if (!c.secoes.every((s) => typeof s.ativa === "boolean" && larguraValida(s.largura))) return null;
  if (!favoritosValido(c.favoritosNoTopo) || (c.cidade !== null && !cidadeValida(c.cidade))) return null;
  for (const [chave, valido] of [["apps", appValido], ["canais", canalValido]]) {
    if (chave === "apps" && c.apps === undefined) continue; // já migrados: a chave some
    if (!Array.isArray(c[chave]) || c[chave].length > MAX_LISTA || !c[chave].every(valido)) return null;
  }
  if (c.semanaGrade !== undefined && typeof c.semanaGrade !== "boolean") return null;
  if (!temaValido(c.tema)) return null;
  const leituras = c.leituras;
  if (!Array.isArray(leituras) || !leituras.every(leitura) || semRepetir(leituras).length !== leituras.length) return null;
  if (leituras.filter((l) => !l.id).length > MAX_LISTA || leituras.filter((l) => l.estado === "fixa").length > MAX_FIXAS) return null;
  if (!rodizioValido(c.leiturasEmRodizio)) return null;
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
