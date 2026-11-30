// Backlog para o Quests (nova aba): só dados. Qual card mostrar, quanto adiar e como a prioridade muda são
// regras do Quests (~/codes/quests/src/backlog.ts), para valer igual em qualquer tela (Brave hoje, relógio depois).
import { campo, notasDoGrupo } from "./notas.mjs";

const ESTADOS_VIVOS = new Set(["aberto", "fechado"]);
export const PRIORIDADE_PADRAO = 1500;
const DATA = /^\d{4}-\d{2}-\d{2}$/;

const inteiro = (texto, padrao) => {
  const n = Number.parseInt(texto, 10);
  return Number.isFinite(n) ? n : padrao;
};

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

const texto = (v, max) => typeof v === "string" && v.trim() && v.length <= max;
const id = (v) => typeof v === "string" && /^[\w-]{1,40}$/.test(v);

/**
 * Corpo de POST /acao validado, ou null. Datas, passos e notas de prioridade vêm do Quests; aqui só se
 * confere o formato, porque tudo vira texto no frontmatter e nada pode injetar outra linha.
 */
export function lerAcao(c) {
  if (!c || typeof c !== "object") return null;
  switch (c.acao) {
    case "abrir":
    case "irAoGrupo":
      return id(c.id) ? { acao: c.acao, id: c.id } : null;
    case "encerrar":
    case "youtubeAtualizar":
      return { acao: c.acao };
    case "adiar":
      return id(c.id) && DATA.test(c.revisar ?? "") && Number.isInteger(c.adiamentos) && c.adiamentos > 0
        ? { acao: "adiar", id: c.id, revisar: c.revisar, adiamentos: c.adiamentos } : null;
    case "nota":
      return id(c.id) && texto(c.texto, 500) ? { acao: "nota", id: c.id, texto: c.texto.replace(/\s+/g, " ").trim() } : null;
    case "priorizar": {
      const pares = Object.entries(c.prioridades ?? {});
      const ok = pares.length > 0 && pares.length <= 50
        && pares.every(([k, v]) => id(k) && Number.isInteger(v) && v >= 0 && v <= 5000);
      return ok ? { acao: "priorizar", prioridades: Object.fromEntries(pares) } : null;
    }
    case "youtubeRemover":
      return typeof c.videoId === "string" && /^[\w-]{6,20}$/.test(c.videoId) ? { acao: "youtubeRemover", videoId: c.videoId } : null;
    default:
      return null;
  }
}
