// Grupos de abas parados (lidos das notas, usados pela fonte `missoes`) e a fonte `foco` (o grupo em que
// se está trabalhando). O que mexe no Brave (abrir grupo, foco, brain.fm) fica no serviço e chega em `ctx`.
import { campo, notasDoGrupo } from "../notas.mjs";
import { acao } from "./base.mjs";

const ESTADOS_VIVOS = new Set(["aberto", "fechado"]);
export const PRIORIDADE_PADRAO = 1500;
const DATA = /^\d{4}-\d{2}-\d{2}$/;
// Revisar: um dia, ou um dia e hora ("2026-12-05 14:30").
const REVISAR = /^\d{4}-\d{2}-\d{2}( ([01]\d|2[0-3]):[0-5]\d)?$/;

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
  return notas.filter((n) => ESTADOS_VIVOS.has(n.estado)).map((n) => itemDaNota(n, tocado, mtime));
}

/** Uma nota de grupo como item do backlog (sem olhar o estado dela). */
export function itemDaNota(n, tocado, mtime) {
  return {
    id: n.id,
    titulo: n.arquivo,
    categoria: campo(n, "categoria") || null,
    motivo: campo(n, "motivo") || null,
    revisar: REVISAR.test(campo(n, "revisar")) ? campo(n, "revisar") : null,
    adiamentos: Math.max(0, inteiro(campo(n, "adiamentos"), 0)),
    prioridade: inteiro(campo(n, "prioridade"), PRIORIDADE_PADRAO),
    notas: notasDoGrupo(n),
    tocadoEm: new Date(tocado[n.id] ?? mtime(n)).toISOString(),
  };
}

const comId = (c) => (typeof c.id === "string" && /^[\w-]{1,40}$/.test(c.id) ? { id: c.id } : null);

/**
 * O foco não é uma seção que se desliga: o badge, o popup e toda nova aba dependem dele.
 * ctx: `foco()` (público ou null), `retorno()` (para onde a nova aba volta depois de encerrar, ou null),
 * `consumirRetorno()`, `encerrar()`, `irAoGrupo(id)`.
 */
export function criarFoco(ctx) {
  return {
    id: "foco",
    dados: () => ({ foco: ctx.foco(), retorno: ctx.retorno() }),
    acoes: {
      // A nova aba que já voltou para onde o foco começou avisa, para a próxima não voltar também.
      retornoLido: acao(() => ({}), () => { ctx.consumirRetorno(); return { ok: true }; }),
      encerrar: acao(() => ({}), () => ctx.encerrar()),
      irAoGrupo: acao(comId, ({ id }) => ctx.irAoGrupo(id)),
    },
  };
}
