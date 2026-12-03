// Fonte `missoes`: uma lista só com os grupos de abas do Brave (notas em Prática/Tarefas/Brave) e as tarefas
// sem data do Projetos. As duas se ordenam (Elo do box de comparação), se adiam e se agendam (⏳) igual.
// Grupo com tarefa datada sai daqui: está na agenda (fonte `agenda`, coluna Hoje).
// Só dados e validação: qual card mostrar, quanto adiar e como a prioridade muda são regras do Quests
// (quests/src/backlog.ts). O que mexe no Brave e nas notas fica no serviço e chega aqui em `ctx`.
import { createRequire } from "node:module";
import fs from "node:fs";
import { campo, concluirTarefa, gravar, mudarStatus } from "../notas.mjs";
import { acao } from "./base.mjs";
import { PRIORIDADE_PADRAO, itemDaNota, itensBacklog } from "./backlog.mjs";

const require = createRequire(import.meta.url);
// O mesmo leitor do Projetos que o plugin flow-inbox usa (arquivar, contar atrasadas).
export const projetosJs = require("../../scripts/projetos.js");

const DATA = /^\d{4}-\d{2}-\d{2}$/;
// Revisar: um dia, ou um dia e hora ("2026-12-05 14:30").
const REVISAR = /^\d{4}-\d{2}-\d{2}( ([01]\d|2[0-3]):[0-5]\d)?$/;
const PREFIXO = "t-"; // id de tarefa na nova aba; o resto é o 🆔 (ou o id derivado) do Projetos
const idGrupo = (v) => typeof v === "string" && /^[\w-]{1,40}$/.test(v);
const texto = (v, max) => typeof v === "string" && v.trim() && v.length <= max;
// Id da aba de onde a tarefa foi aberta: ela vira a primeira aba do grupo (null = sem aba, ex.: o popup).
const idAba = (v) => (Number.isInteger(v) && v >= 0 ? v : null);
/** De onde o foco começou, para o encerrar voltar: hoje só a tela de Projetos, com a tarefa (o id dela lá). */
export const origemFoco = (v) => (v?.tipo === "projetos" && (v.missao == null || idGrupo(v.missao)) ? { tipo: "projetos", missao: v.missao ?? null } : null);
export const ehTarefa = (id) => id.startsWith(PREFIXO);
/** Caminho da nota do grupo como os links do Projetos o escrevem (relativo ao vault, sem `.md`). */
const caminhoNota = (arquivo) => `${projetosJs.PASTA_VIVA}${arquivo}`;

/** "AAAA-MM-DD HH:mm" (local, como o serviço grava `excluido:`) em ISO; sem data válida, null. */
const isoLocal = (s) => {
  const d = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(s) ? new Date(s.replace(" ", "T")) : null;
  return d && !Number.isNaN(d.getTime()) ? d.toISOString() : null;
};

/**
 * Grupos excluídos no Brave que esperam a decisão na nova aba: nota com `estado: apagado` e tarefa `[/]`.
 * Cada um diz quantas abas a nota guarda e desde quando foi excluído.
 */
export function itensExcluidos(notas, status, tocado, mtime) {
  return notas.filter((n) => n.estado === "apagado" && status(n.arquivo) === "/").map((n) => ({
    ...itemDaNota(n, tocado, mtime),
    excluido: { abas: n.itens.length, desde: isoLocal(campo(n, "excluido")) ?? new Date(mtime(n)).toISOString() },
  }));
}

/** Estado das tarefas sem data (prioridade, adiamento, quando apareceram), fora do Projetos: é da nova aba. */
function lerEstado(arquivo) {
  try { return JSON.parse(fs.readFileSync(arquivo, "utf8")).tarefas ?? {}; } catch { return {}; }
}

/** As tarefas sem data como itens da lista, no mesmo formato dos grupos (fontes/backlog.mjs). */
export function itensTarefas(semData, estado, agora) {
  return semData.map((t) => {
    const e = estado[t.id] ?? {};
    return {
      id: `${PREFIXO}${t.id}`,
      tipo: "tarefa",
      titulo: t.titulo,
      categoria: t.categoria,
      epico: t.epico,
      motivo: null,
      revisar: REVISAR.test(e.revisar ?? "") ? e.revisar : null,
      adiamentos: Number.isInteger(e.adiamentos) ? e.adiamentos : 0,
      prioridade: Number.isInteger(e.prioridade) ? e.prioridade : PRIORIDADE_PADRAO,
      notas: [],
      // "Parada desde": quando foi criada (➕ do Tasks) ou vista pela primeira vez.
      tocadoEm: new Date(t.criada ? `${t.criada}T12:00` : e.vistaEm ?? agora).toISOString(),
    };
  });
}

/**
 * ctx: `notas()`, `tocados()`, `mtime(nota)`, `projetos()` (texto) e `mudarProjetos(fn)`, `statusTarefa(arquivo)`
 * (status da tarefa do grupo, só das notas vivas), `estado` (arquivo das tarefas), `hoje()`, e as ações do
 * serviço: `abrirGrupo(id, aba)`, `criarGrupo(tarefa, aba)` (a tarefa vira grupo e entra em foco; `aba` é a
 * aba que vira a página da tarefa), `adiarGrupo`, `notaGrupo` e `priorizarGrupos`.
 */
export function criarMissoes(ctx) {
  let estado = lerEstado(ctx.estado);
  const salvar = () => gravar(ctx.estado, JSON.stringify({ tarefas: estado }));
  const mudarTarefa = (tid, campos) => { estado = { ...estado, [tid]: { ...estado[tid], ...campos } }; salvar(); };

  function lista() {
    const { semData, datadas } = projetosJs.missoes(ctx.projetos());
    const agora = Date.now();
    // Tarefa nova ganha "vista em" agora; as que sumiram do Projetos saem do estado.
    const vivas = new Set(semData.map((t) => t.id));
    const novo = Object.fromEntries(Object.entries(estado).filter(([id]) => vivas.has(id)));
    for (const t of semData) novo[t.id] ??= { vistaEm: agora };
    if (JSON.stringify(novo) !== JSON.stringify(estado)) { estado = novo; salvar(); }
    const agendados = new Set(datadas.map((d) => d.grupo).filter(Boolean));
    const notas = ctx.notas();
    // Excluído no Brave e mantido como tarefa (`[ ]`): volta à lista; o grupo nasce de novo ao abrir.
    const mantidos = notas.filter((n) => n.estado === "apagado" && ctx.statusTarefa(n.arquivo) === " ");
    const grupos = [...itensBacklog(notas, ctx.tocados(), ctx.mtime), ...mantidos.map((n) => itemDaNota(n, ctx.tocados(), ctx.mtime))]
      .filter((g) => !agendados.has(g.titulo))
      .map((g) => ({ ...g, tipo: "grupo", epico: null }));
    const excluidos = itensExcluidos(notas, ctx.statusTarefa, ctx.tocados(), ctx.mtime).map((g) => ({ ...g, tipo: "grupo", epico: null }));
    return { grupos, excluidos, tarefas: itensTarefas(semData, estado, agora), semData };
  }

  async function agendar({ id, data }) {
    const nota = !ehTarefa(id) && ctx.notas().find((n) => n.id === id);
    if (!ehTarefa(id) && !nota) return { ok: false, motivo: "nota não encontrada" };
    const ok = await ctx.mudarProjetos((p) => (nota
      ? projetosJs.agendarGrupo(p, nota.arquivo, data)
      : projetosJs.agendarTarefa(p, id.slice(PREFIXO.length), data)));
    return ok ? { ok: true } : { ok: false, motivo: "tarefa não encontrada no Projetos" };
  }

  /** Muda a tarefa de um grupo excluído (nota `apagado`, tarefa `[/]`) com `mudar(projetos, caminho)`. */
  async function excluido(id, mudar) {
    const nota = ctx.notas().find((n) => n.id === id);
    if (!nota || nota.estado !== "apagado") return { ok: false, motivo: "o grupo não está excluído" };
    const ok = await ctx.mudarProjetos((p) => {
      const novo = mudar(p, caminhoNota(nota.arquivo));
      return novo === p ? null : novo;
    });
    return ok ? { ok: true } : { ok: false, motivo: "tarefa do grupo não encontrada no Projetos" };
  }

  return {
    id: "missoes",
    dados() {
      const { grupos, excluidos, tarefas } = lista();
      return { itens: [...excluidos, ...grupos, ...tarefas] };
    },
    acoes: {
      abrir: acao((c) => (idGrupo(c.id) && (c.aba == null || idAba(c.aba) !== null) ? { id: c.id, aba: idAba(c.aba), origem: origemFoco(c.origem) } : null), ({ id, aba, origem }) => {
        if (!ehTarefa(id)) return ctx.abrirGrupo(id, aba, { origem });
        // Sem data (Tarefas) ou agendada (Hoje) sem grupo: a tarefa vira grupo, mantendo ⏳/📅.
        const { semData, datadas } = projetosJs.missoes(ctx.projetos());
        const tarefa = [...semData, ...datadas].find((t) => `${PREFIXO}${t.id}` === id);
        if (!tarefa) return { ok: false, motivo: "tarefa não encontrada no Projetos" };
        // Já é um grupo (aberta pelo calendário, de um dia que a agenda de hoje não lista): abre o grupo dela.
        if (tarefa.grupo) {
          const nota = ctx.notas().find((n) => n.arquivo === tarefa.grupo);
          return nota ? ctx.abrirGrupo(nota.id, aba, { origem }) : { ok: false, motivo: "nota do grupo não encontrada" };
        }
        return ctx.criarGrupo(tarefa, aba, origem);
      }),
      // Grupo excluído no Brave: C conclui (a tarefa vira [x] e o ciclo arquiva a nota, como antes) e
      // Espaço mantém como tarefa comum (volta a [ ]; o grupo nasce de novo no próximo Enter).
      concluir: acao((c) => (idGrupo(c.id) && !ehTarefa(c.id) ? { id: c.id } : null), ({ id }) => excluido(id, (p, caminho) => concluirTarefa(p, caminho, ctx.hoje()))),
      manter: acao((c) => (idGrupo(c.id) && !ehTarefa(c.id) ? { id: c.id } : null), ({ id }) => excluido(id, (p, caminho) => mudarStatus(p, caminho, "/", " "))),
      adiar: acao(
        (c) => (idGrupo(c.id) && REVISAR.test(c.revisar ?? "") && Number.isInteger(c.adiamentos) && c.adiamentos > 0
          ? { id: c.id, revisar: c.revisar, adiamentos: c.adiamentos } : null),
        (p) => {
          if (!ehTarefa(p.id)) return ctx.adiarGrupo(p);
          mudarTarefa(p.id.slice(PREFIXO.length), { revisar: p.revisar, adiamentos: p.adiamentos });
          return { ok: true };
        },
      ),
      // Notas só existem em grupo: a tarefa não tem nota própria até virar grupo.
      nota: acao(
        (c) => (idGrupo(c.id) && !ehTarefa(c.id) && texto(c.texto, 500) ? { id: c.id, texto: c.texto.replace(/\s+/g, " ").trim() } : null),
        (p) => ctx.notaGrupo(p),
      ),
      priorizar: acao(
        (c) => {
          const pares = Object.entries(c.prioridades ?? {});
          const ok = pares.length > 0 && pares.length <= 50
            && pares.every(([k, v]) => idGrupo(k) && Number.isInteger(v) && v >= 0 && v <= 5000);
          return ok ? { prioridades: Object.fromEntries(pares) } : null;
        },
        async ({ prioridades }) => {
          const grupos = Object.fromEntries(Object.entries(prioridades).filter(([id]) => !ehTarefa(id)));
          for (const [id, p] of Object.entries(prioridades)) if (ehTarefa(id)) mudarTarefa(id.slice(PREFIXO.length), { prioridade: p });
          if (Object.keys(grupos).length) return ctx.priorizarGrupos({ prioridades: grupos });
          return { ok: true, avisos: [] };
        },
      ),
      agendar: acao(
        (c) => (idGrupo(c.id) && DATA.test(c.data ?? "") && c.data >= ctx.hoje() ? { id: c.id, data: c.data } : null),
        agendar,
      ),
    },
  };
}
