// Config da nova aba em `.agents/flow.config.json`, chave `brave`: quais seções aparecem, em que ordem,
// e os atalhos de apps. É config de ambiente (um vault por PC), fora do template público. Só o serviço
// grava o arquivo, e preserva as outras chaves (usadas pelas skills e pelo Painel).
import fs from "node:fs";
import { gravar } from "./notas.mjs";

/** Seções que a página sabe mostrar, na ordem padrão. Uma seção nova entra aqui e em fontes/. */
export const SECOES = ["rotina", "backlog", "youtube"];

const lerJson = (arquivo) => { try { return JSON.parse(fs.readFileSync(arquivo, "utf8")); } catch { return {}; } };

/**
 * Config normalizada: toda seção conhecida aparece uma vez (as que faltam entram no fim, ativas: uma seção
 * nova aparece sem precisar mexer na config), as desconhecidas saem, e apps inválidos são ignorados.
 */
export function normalizar(brave = {}) {
  const vistas = new Set();
  const secoes = [];
  for (const s of Array.isArray(brave.secoes) ? brave.secoes : []) {
    if (!s || !SECOES.includes(s.id) || vistas.has(s.id)) continue;
    vistas.add(s.id);
    secoes.push({ id: s.id, ativa: s.ativa !== false });
  }
  for (const id of SECOES) if (!vistas.has(id)) secoes.push({ id, ativa: true });
  const apps = (Array.isArray(brave.apps) ? brave.apps : []).filter(appValido).map(({ nome, url }) => ({ nome: nome.trim(), url }));
  return { secoes, apps };
}

function appValido(a) {
  if (!a || typeof a.nome !== "string" || !a.nome.trim() || a.nome.length > 40 || typeof a.url !== "string") return false;
  try { return ["http:", "https:"].includes(new URL(a.url).protocol); } catch { return false; }
}

/** Corpo de POST /config validado (formato estrito, nada de corrigir por conta própria), ou null. */
export function lerConfigEnviada(c) {
  if (!c || typeof c !== "object" || !Array.isArray(c.secoes) || !Array.isArray(c.apps) || c.apps.length > 50) return null;
  const ids = c.secoes.map((s) => s?.id);
  if (ids.length !== SECOES.length || new Set(ids).size !== ids.length || !ids.every((id) => SECOES.includes(id))) return null;
  if (!c.secoes.every((s) => typeof s.ativa === "boolean")) return null;
  if (!c.apps.every(appValido)) return null;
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
