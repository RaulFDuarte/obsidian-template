// Fonte `rotina`: os blocos da rotina diária vêm de `Prática/Rotinas.md`, e o serviço marca as tarefas
// nela. Na virada do dia, o dia anterior vai para um histórico em CSV e os checkboxes voltam a vazio.
//
// Formato da nota:
//   ## Almoço 12:00                  um bloco: título e horário de início
//   - [ ] Beber água ⭐               tarefa (⭐ = principal); a ordem da lista é a ordem do bloco
//   - [ ] Alongar (motivo:: Corpo solto = mais energia)   o motivo aparece quando a tarefa fica esquecida
//   ### Curto (reunião)              variante opcional: um subconjunto, em ordem, pelos títulos
//   - Beber água
// Estados: [ ] pendente, [x] feita, [-] pulada, [>] adiada, [?] aguardando (sobrevive à virada do dia).
import fs from "node:fs";
import path from "node:path";
import { gravar } from "../notas.mjs";
import { acao } from "./base.mjs";

export const VARIANTE_COMPLETA = "completa";
const STATUS = { " ": "pendente", x: "feita", X: "feita", "-": "pulada", ">": "adiada", "?": "aguardando" };
const MARCA = { pendente: " ", feita: "x", pulada: "-", adiada: ">", aguardando: "?" };
const TAREFA = /^(\s*[-*] \[)(.)(\] )(.*)$/;
const BLOCO = /^## (.+?)\s+(\d{1,2}:\d{2})\s*$/;
const MOTIVO = /\s*\(motivo::\s*([^)]*)\)/;
// Marcar pelo Obsidian, com o plugin Tasks, acrescenta "✅ AAAA-MM-DD" (ou ❌ ao cancelar): não faz parte do
// título, e sai quando o estado muda, para a data não mentir.
const DATA_TASKS = /\s*[✅❌]\uFE0F? ?\d{4}-\d{2}-\d{2}/gu;
export const CABECALHO_HISTORICO = "data,bloco,variante,tarefa,concluida,hora";

/** Id estável a partir de um título: minúsculas, sem acento, só letras, números e hífen. */
export const slug = (t) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()
  .replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "x";

/**
 * Blocos da nota, na ordem: `{ id, titulo, horario, tarefas: [{ id, titulo, principal, motivo, status,
 * linha }], variantes: [{ id, titulo, tarefas: [id] }] }`. A primeira variante é a lista inteira.
 * Só linhas de tarefa dentro de um bloco contam: texto de introdução, inclusive checkboxes de exemplo
 * antes do primeiro `##`, fica de fora. Título de tarefa repetido no bloco vale uma vez.
 */
export function lerRotinas(texto) {
  const blocos = [];
  let bloco = null, variante = null;
  texto.split("\n").forEach((l, linha) => {
    const b = l.match(BLOCO);
    if (b) {
      bloco = { id: slug(b[1]), titulo: b[1].trim(), horario: b[2].padStart(5, "0"), tarefas: [], variantes: [] };
      bloco.variantes.push({ id: VARIANTE_COMPLETA, titulo: "Completa", tarefas: [] });
      if (!blocos.some((x) => x.id === bloco.id)) blocos.push(bloco);
      variante = null;
      return;
    }
    if (/^#{1,2} /.test(l)) { bloco = null; return; } // outro título de mesmo nível ou acima encerra o bloco
    if (!bloco) return;
    const v = l.match(/^### (.+?)\s*$/);
    if (v) {
      variante = { id: slug(v[1]), titulo: v[1], tarefas: [] };
      if (variante.id !== VARIANTE_COMPLETA && !bloco.variantes.some((x) => x.id === variante.id)) bloco.variantes.push(variante);
      return;
    }
    if (variante) {
      const ref = l.match(/^\s*[-*] (?:\[.\] )?(.+?)\s*$/);
      const t = ref && bloco.tarefas.find((x) => x.titulo === limparTitulo(ref[1]).titulo);
      if (t && !variante.tarefas.includes(t.id)) variante.tarefas.push(t.id);
      return;
    }
    const m = l.match(TAREFA);
    if (!m || !(m[2] in STATUS)) return;
    const { titulo, principal, motivo } = limparTitulo(m[4]);
    const id = slug(titulo);
    if (!titulo || bloco.tarefas.some((x) => x.id === id)) return;
    bloco.tarefas.push({ id, titulo, principal, motivo, status: STATUS[m[2]], linha });
    bloco.variantes[0].tarefas.push(id);
  });
  return blocos;
}

function limparTitulo(bruto) {
  const motivo = bruto.match(MOTIVO)?.[1].trim() || null;
  let titulo = bruto.replace(DATA_TASKS, "").replace(MOTIVO, "").trim();
  const principal = /\s*⭐$/.test(titulo);
  titulo = titulo.replace(/\s*⭐$/, "").trim();
  return { titulo, principal, motivo };
}

/** Nota com a tarefa no novo status, ou null se o bloco ou a tarefa não existem. */
export function marcarNaRotina(texto, blocoId, tarefaId, status) {
  const t = lerRotinas(texto).find((b) => b.id === blocoId)?.tarefas.find((x) => x.id === tarefaId);
  if (!t) return null;
  const linhas = texto.split("\n");
  if (t.status === status) return texto;
  linhas[t.linha] = linhas[t.linha].replace(TAREFA, (_, a, _c, b, resto) => `${a}${MARCA[status]}${b}${resto.replace(DATA_TASKS, "")}`);
  return linhas.join("\n");
}

/** Nota para um dia novo: toda tarefa volta a pendente, menos as que aguardam alguém. */
export function zerarRotina(texto) {
  const linhas = texto.split("\n");
  for (const b of lerRotinas(texto)) {
    for (const t of b.tarefas) {
      if (t.status === "aguardando" || t.status === "pendente") continue;
      linhas[t.linha] = linhas[t.linha].replace(TAREFA, (_, a, _c, d, resto) => `${a} ${d}${resto.replace(DATA_TASKS, "")}`);
    }
  }
  return linhas.join("\n");
}

const csv = (v) => (/[",\n]/.test(v) ? `"${v.replaceAll('"', '""')}"` : v);

/**
 * Linhas do histórico de um dia: as tarefas da variante que estava ativa em cada bloco, mais as feitas
 * fora dela. `variantes` (bloco > variante) e `horas` ("bloco/tarefa" > "HH:mm") vêm do estado do serviço;
 * marcada no Obsidian, a tarefa não tem hora.
 */
export function linhasHistorico(blocos, dia, variantes = {}, horas = {}) {
  const linhas = [];
  for (const b of blocos) {
    const v = b.variantes.find((x) => x.id === variantes[b.id]) ?? b.variantes[0];
    for (const t of b.tarefas) {
      const feita = t.status === "feita";
      if (!v.tarefas.includes(t.id) && !feita) continue;
      linhas.push([dia, b.titulo, v.titulo, t.titulo, feita ? "1" : "0", feita ? horas[`${b.id}/${t.id}`] ?? "" : ""].map(csv).join(","));
    }
  }
  return linhas;
}

/** Último dia (AAAA-MM-DD) em que cada tarefa foi feita, por "título do bloco/título da tarefa". */
export function ultimasVezes(historico) {
  const r = {};
  for (const l of historico.split("\n").slice(1)) {
    const c = lerCsv(l);
    if (c.length < 6 || c[4] !== "1") continue;
    const k = `${c[1]}/${c[3]}`;
    if (!r[k] || r[k] < c[0]) r[k] = c[0];
  }
  return r;
}

function lerCsv(linha) {
  const campos = [];
  let atual = "", aspas = false;
  for (let i = 0; i < linha.length; i++) {
    const ch = linha[i];
    if (aspas) {
      if (ch === '"' && linha[i + 1] === '"') { atual += '"'; i++; }
      else if (ch === '"') aspas = false;
      else atual += ch;
    } else if (ch === '"') aspas = true;
    else if (ch === ",") { campos.push(atual); atual = ""; }
    else atual += ch;
  }
  campos.push(atual);
  return campos;
}

const ler = (f) => { try { return fs.readFileSync(f, "utf8"); } catch { return null; } };

/**
 * ctx: `nota` (Rotinas.md), `historico` (CSV), `estado` (JSON local: dia, variante de cada bloco, horário
 * de cada bloco adiado hoje e hora em que cada tarefa foi feita), `hoje()` ("AAAA-MM-DD") e `hora()` ("HH:mm").
 */
export function criarRotina(ctx) {
  const lerEstado = () => { try { return JSON.parse(fs.readFileSync(ctx.estado, "utf8")); } catch { return {}; } };
  const salvarEstado = (e) => gravar(ctx.estado, JSON.stringify(e));

  /**
   * Fecha o dia anterior se o dia mudou: grava as linhas dele no histórico e zera a nota. Roda a cada
   * minuto e antes de cada leitura, então o PC desligado à meia-noite só adia a virada. Sem estado
   * (primeira vez), só registra o dia: as marcas que já estão na nota não têm data para o histórico.
   */
  function virarDia() {
    const hoje = ctx.hoje();
    const estado = lerEstado();
    if (estado.dia === hoje) return;
    const texto = ler(ctx.nota);
    if (estado.dia && texto !== null) {
      const linhas = linhasHistorico(lerRotinas(texto), estado.dia, estado.variantes, estado.horas);
      if (linhas.length) {
        fs.mkdirSync(path.dirname(ctx.historico), { recursive: true });
        const atual = ler(ctx.historico) ?? `${CABECALHO_HISTORICO}\n`;
        gravar(ctx.historico, `${atual.replace(/\n*$/, "\n")}${linhas.join("\n")}\n`);
      }
      gravar(ctx.nota, zerarRotina(texto));
      console.log(`rotina: dia ${estado.dia} no histórico (${linhas.length} linhas), nota zerada`);
    }
    salvarEstado({ dia: hoje, variantes: {}, horas: {} });
  }

  function dados() {
    virarDia();
    const texto = ler(ctx.nota);
    if (texto === null) return { existe: false, blocos: [] };
    const { variantes = {}, horarios = {} } = lerEstado();
    const ultimas = ultimasVezes(ler(ctx.historico) ?? "");
    const hoje = ctx.hoje();
    return {
      existe: true,
      blocos: lerRotinas(texto).filter((b) => b.tarefas.length).map((b) => ({
        id: b.id,
        titulo: b.titulo,
        // Adiado pela nova aba (só hoje): o horário novo, e o da nota em `horarioOriginal`.
        horario: horarios[b.id] ?? b.horario,
        horarioOriginal: horarios[b.id] && horarios[b.id] !== b.horario ? b.horario : null,
        variante: b.variantes.some((v) => v.id === variantes[b.id]) ? variantes[b.id] : VARIANTE_COMPLETA,
        variantes: b.variantes.filter((v) => v.tarefas.length),
        tarefas: b.tarefas.map((t) => ({
          id: t.id,
          titulo: t.titulo,
          principal: t.principal,
          motivo: t.motivo,
          status: t.status,
          ultimaVez: t.status === "feita" ? hoje : ultimas[`${b.titulo}/${t.titulo}`] ?? null,
        })),
      })),
    };
  }

  function marcar({ bloco, tarefa, status }) {
    virarDia();
    const texto = ler(ctx.nota);
    const novo = texto === null ? null : marcarNaRotina(texto, bloco, tarefa, status);
    if (novo === null) return { ok: false, motivo: "tarefa não está em Prática/Rotinas.md" };
    gravar(ctx.nota, novo);
    const estado = lerEstado();
    const horas = { ...estado.horas };
    if (status === "feita") horas[`${bloco}/${tarefa}`] = ctx.hora();
    else delete horas[`${bloco}/${tarefa}`];
    salvarEstado({ ...estado, horas });
    return { ok: true };
  }

  function variante({ bloco, variante: v }) {
    virarDia();
    const b = lerRotinas(ler(ctx.nota) ?? "").find((x) => x.id === bloco);
    if (!b?.variantes.some((x) => x.id === v)) return { ok: false, motivo: "variante não está em Prática/Rotinas.md" };
    const estado = lerEstado();
    salvarEstado({ ...estado, variantes: { ...estado.variantes, [bloco]: v } });
    return { ok: true };
  }

  /** Adia o bloco só hoje: o horário fica no estado (a virada do dia o esquece); null volta ao da nota. */
  function adiar({ bloco, horario }) {
    virarDia();
    const b = lerRotinas(ler(ctx.nota) ?? "").find((x) => x.id === bloco);
    if (!b) return { ok: false, motivo: "bloco não está em Prática/Rotinas.md" };
    const estado = lerEstado();
    const horarios = { ...estado.horarios };
    if (horario === null || horario === b.horario) delete horarios[bloco];
    else horarios[bloco] = horario;
    salvarEstado({ ...estado, horarios });
    return { ok: true };
  }

  const ident = (v) => typeof v === "string" && /^[a-z0-9-]{1,60}$/.test(v);
  return {
    id: "rotina",
    dados,
    virarDia,
    acoes: {
      marcar: acao(
        (c) => (ident(c.bloco) && ident(c.tarefa) && Object.hasOwn(MARCA, c.status) ? { bloco: c.bloco, tarefa: c.tarefa, status: c.status } : null),
        marcar,
      ),
      variante: acao((c) => (ident(c.bloco) && ident(c.variante) ? { bloco: c.bloco, variante: c.variante } : null), variante),
      adiar: acao(
        (c) => (ident(c.bloco) && (c.horario === null || (typeof c.horario === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(c.horario)))
          ? { bloco: c.bloco, horario: c.horario } : null),
        adiar,
      ),
    },
  };
}
