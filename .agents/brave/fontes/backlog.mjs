// Fontes `backlog` (grupos de abas parados) e `foco` (o grupo em que se está trabalhando) da nova aba.
// Só dados e validação: qual card mostrar, quanto adiar e como a prioridade muda são regras do Quests
// (quests/src/backlog.ts), para valer igual em qualquer tela. O que mexe no Brave (abrir grupo, foco,
// brain.fm) fica no serviço e chega aqui em `ctx`.
import { campo, notasDoGrupo } from "../notas.mjs";
import { acao } from "./base.mjs";

const ESTADOS_VIVOS = new Set(["aberto", "fechado"]);
export const PRIORIDADE_PADRAO = 1500;
const DATA = /^\d{4}-\d{2}-\d{2}$/;

const inteiro = (texto, padrao) => {
  const n = Number.parseInt(texto, 10);
  return Number.isFinite(n) ? n : padrao;
};

/**
 * Posição de cada grupo já comparado no ranking do backlog (1 = mais prioritário), por id. Mesma conta do
 * "#n de N" do Quests: 1 + quantos grupos vivos têm prioridade maior (quem nunca foi comparado conta como
 * 1500), então empates dividem a posição. Grupos nunca comparados ficam de fora: no Obsidian, um número
 * neles seria inventado.
 */
export function rankings(notas) {
  const vivas = notas.filter((n) => ESTADOS_VIVOS.has(n.estado));
  const prioridade = (n) => inteiro(campo(n, "prioridade"), PRIORIDADE_PADRAO);
  const todas = vivas.map(prioridade);
  return new Map(vivas.filter((n) => campo(n, "prioridade") !== "")
    .map((n) => [n.id, 1 + todas.filter((p) => p > prioridade(n)).length]));
}

/**
 * Notas de grupo vivas como itens do backlog.
 * `tocado` (id > ms) é o que o serviço viu: aba do grupo ativada ou grupo aberto pelo Quests.
 * Sem registro, vale o mtime da nota: o serviço também reescreve a nota (títulos de aba, estado),
 * então o mtime só pode fazer o grupo parecer mais recente do que é, nunca mais velho.
 */
export function itensBacklog(notas, tocado, mtime) {
  return notas.filter((n) => ESTADOS_VIVOS.has(n.estado)).map((n) => ({
    id: n.id,
    titulo: n.arquivo,
    categoria: campo(n, "categoria") || null,
    motivo: campo(n, "motivo") || null,
    revisar: DATA.test(campo(n, "revisar")) ? campo(n, "revisar") : null,
    adiamentos: Math.max(0, inteiro(campo(n, "adiamentos"), 0)),
    prioridade: inteiro(campo(n, "prioridade"), PRIORIDADE_PADRAO),
    notas: notasDoGrupo(n),
    tocadoEm: new Date(tocado[n.id] ?? mtime(n)).toISOString(),
  }));
}

// Tudo o que chega aqui vira texto no frontmatter: nada pode injetar outra linha.
const texto = (v, max) => typeof v === "string" && v.trim() && v.length <= max;
const id = (v) => typeof v === "string" && /^[\w-]{1,40}$/.test(v);
const comId = (c) => (id(c.id) ? { id: c.id } : null);

/**
 * ctx: `notas()`, `tocados()`, `mtime(nota)` e as ações do serviço (`abrir`, `adiar`, `nota`, `priorizar`).
 * Datas, passos e notas de prioridade vêm do Quests; aqui só se confere o formato.
 */
export function criarBacklog(ctx) {
  return {
    id: "backlog",
    dados: () => ({ itens: itensBacklog(ctx.notas(), ctx.tocados(), ctx.mtime) }),
    acoes: {
      abrir: acao(comId, ({ id }) => ctx.abrir(id)),
      adiar: acao(
        (c) => (id(c.id) && DATA.test(c.revisar ?? "") && Number.isInteger(c.adiamentos) && c.adiamentos > 0
          ? { id: c.id, revisar: c.revisar, adiamentos: c.adiamentos } : null),
        (p) => ctx.adiar(p),
      ),
      nota: acao(
        (c) => (id(c.id) && texto(c.texto, 500) ? { id: c.id, texto: c.texto.replace(/\s+/g, " ").trim() } : null),
        (p) => ctx.nota(p),
      ),
      priorizar: acao(
        (c) => {
          const pares = Object.entries(c.prioridades ?? {});
          const ok = pares.length > 0 && pares.length <= 50
            && pares.every(([k, v]) => id(k) && Number.isInteger(v) && v >= 0 && v <= 5000);
          return ok ? { prioridades: Object.fromEntries(pares) } : null;
        },
        (p) => ctx.priorizar(p),
      ),
    },
  };
}

/**
 * O foco não é uma seção que se desliga: o badge, o popup e toda nova aba dependem dele.
 * ctx: `foco()` (público ou null), `encerrar()`, `irAoGrupo(id)`.
 */
export function criarFoco(ctx) {
  return {
    id: "foco",
    dados: () => ({ foco: ctx.foco() }),
    acoes: {
      encerrar: acao(() => ({}), () => ctx.encerrar()),
      irAoGrupo: acao(comId, ({ id }) => ctx.irAoGrupo(id)),
    },
  };
}
