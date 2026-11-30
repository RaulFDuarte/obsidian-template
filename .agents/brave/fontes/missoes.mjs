// Fonte `missoes`: uma lista só com os grupos de abas do Brave (notas em Prática/Tarefas/Brave) e as tarefas
// sem data do Projetos. As duas se ordenam (Elo do box de comparação), se adiam e se agendam (⏳) igual.
// Grupo com tarefa datada sai daqui: está na agenda (fonte `agenda`, coluna Hoje).
// Só dados e validação: qual card mostrar, quanto adiar e como a prioridade muda são regras do Quests
// (quests/src/backlog.ts). O que mexe no Brave e nas notas fica no serviço e chega aqui em `ctx`.
import { createRequire } from "node:module";
import fs from "node:fs";
import { gravar } from "../notas.mjs";
import { acao } from "./base.mjs";
import { PRIORIDADE_PADRAO, itensBacklog } from "./backlog.mjs";

const require = createRequire(import.meta.url);
// O mesmo leitor do Projetos que o plugin flow-inbox usa (arquivar, contar atrasadas).
export const projetosJs = require("../../scripts/projetos.js");

const DATA = /^\d{4}-\d{2}-\d{2}$/;
const PREFIXO = "t-"; // id de tarefa na nova aba; o resto é o 🆔 (ou o id derivado) do Projetos
const idGrupo = (v) => typeof v === "string" && /^[\w-]{1,40}$/.test(v);
const texto = (v, max) => typeof v === "string" && v.trim() && v.length <= max;
export const ehTarefa = (id) => id.startsWith(PREFIXO);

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
      revisar: DATA.test(e.revisar ?? "") ? e.revisar : null,
      adiamentos: Number.isInteger(e.adiamentos) ? e.adiamentos : 0,
      prioridade: Number.isInteger(e.prioridade) ? e.prioridade : PRIORIDADE_PADRAO,
      notas: [],
      // "Parada desde": quando foi criada (➕ do Tasks) ou vista pela primeira vez.
      tocadoEm: new Date(t.criada ? `${t.criada}T12:00` : e.vistaEm ?? agora).toISOString(),
    };
  });
}

/**
 * ctx: `notas()`, `tocados()`, `mtime(nota)`, `projetos()` (texto) e `mudarProjetos(fn)`, `estado`
 * (arquivo das tarefas), `hoje()`, e as ações do serviço: `abrirGrupo(id)`, `criarGrupo(tarefa)` (a tarefa
 * vira grupo e entra em foco), `adiarGrupo`, `notaGrupo`, `priorizarGrupos` e `mudouProjetos()`.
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
    const grupos = itensBacklog(ctx.notas().filter((n) => !agendados.has(n.arquivo)), ctx.tocados(), ctx.mtime)
      .map((g) => ({ ...g, tipo: "grupo", epico: null }));
    return { grupos, tarefas: itensTarefas(semData, estado, agora), semData };
  }

  async function agendar({ id, data }) {
    const nota = !ehTarefa(id) && ctx.notas().find((n) => n.id === id);
    if (!ehTarefa(id) && !nota) return { ok: false, motivo: "nota não encontrada" };
    const ok = await ctx.mudarProjetos((p) => (nota
      ? projetosJs.agendarGrupo(p, nota.arquivo, data)
      : projetosJs.agendarTarefa(p, id.slice(PREFIXO.length), data)));
    return ok ? { ok: true } : { ok: false, motivo: "tarefa não encontrada no Projetos" };
  }

  return {
    id: "missoes",
    dados() {
      const { grupos, tarefas } = lista();
      return { itens: [...grupos, ...tarefas] };
    },
    acoes: {
      abrir: acao((c) => (idGrupo(c.id) ? { id: c.id } : null), ({ id }) => {
        if (!ehTarefa(id)) return ctx.abrirGrupo(id);
        const tarefa = lista().semData.find((t) => `${PREFIXO}${t.id}` === id);
        return tarefa ? ctx.criarGrupo(tarefa) : { ok: false, motivo: "tarefa não encontrada no Projetos" };
      }),
      adiar: acao(
        (c) => (idGrupo(c.id) && DATA.test(c.revisar ?? "") && Number.isInteger(c.adiamentos) && c.adiamentos > 0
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
