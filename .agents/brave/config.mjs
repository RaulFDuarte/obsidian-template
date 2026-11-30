// Config da nova aba em `.agents/flow.config.json`, chave `brave`: quais seções aparecem, em que ordem e
// largura, os atalhos de apps do topo, os canais seguidos do YouTube e os feeds da newsletter. É config de
// ambiente (um vault por PC), fora do template público. Só o serviço grava o arquivo, e preserva as outras
// chaves (usadas pelas skills e pelo Painel).
import fs from "node:fs";
import { gravar } from "./notas.mjs";

/** Seções que a página sabe mostrar, na ordem padrão, com a largura padrão (de 12 colunas). */
export const LARGURAS = { hoje: 3, missoes: 4, youtube: 3, dodia: 2 };
export const SECOES = Object.keys(LARGURAS);
// Nomes antigos (antes da grade): a config gravada com eles continua valendo.
const ANTIGOS = { rotina: "hoje", backlog: "missoes" };
const LARGURA_MIN = 2, LARGURA_MAX = 12;
const MAX_LISTA = 30;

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
 * Config normalizada: toda seção conhecida aparece uma vez (as que faltam entram no fim, ativas: uma seção
 * nova aparece sem precisar mexer na config), as desconhecidas saem, larguras fora da faixa voltam ao
 * padrão, e apps, canais e feeds inválidos são ignorados.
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
  return {
    secoes,
    apps: lista(brave.apps).filter(appValido).slice(0, MAX_LISTA).map(({ nome, url }) => ({ nome: nome.trim(), url })),
    canais: lista(brave.canais).filter(canalValido).slice(0, MAX_LISTA).map(({ url }) => ({ url })),
    feeds: lista(brave.feeds).filter(feedValido).slice(0, MAX_LISTA).map(({ nome, url }) => ({ nome: nome.trim(), url })),
  };
}

/** Corpo de POST /config validado (formato estrito, nada de corrigir por conta própria), ou null. */
export function lerConfigEnviada(c) {
  if (!c || typeof c !== "object" || !Array.isArray(c.secoes)) return null;
  const ids = c.secoes.map((s) => s?.id);
  if (ids.length !== SECOES.length || new Set(ids).size !== ids.length || !ids.every((id) => SECOES.includes(id))) return null;
  if (!c.secoes.every((s) => typeof s.ativa === "boolean" && larguraValida(s.largura))) return null;
  for (const [chave, valido] of [["apps", appValido], ["canais", canalValido], ["feeds", feedValido]]) {
    if (!Array.isArray(c[chave]) || c[chave].length > MAX_LISTA || !c[chave].every(valido)) return null;
  }
  return normalizar(c);
}

export const lerConfig = (arquivo) => normalizar(lerJson(arquivo).brave);

export function gravarConfig(arquivo, config) {
  let texto = "{}";
  try { texto = fs.readFileSync(arquivo, "utf8"); } catch (e) { if (e.code !== "ENOENT") throw e; }
  const atual = JSON.parse(texto); // arquivo ilegível: falha em vez de apagar as outras chaves
  gravar(arquivo, `${JSON.stringify({ ...atual, brave: config }, null, 2)}\n`);
}

export const ativa = (config, id) => config.secoes.some((s) => s.id === id && s.ativa);
