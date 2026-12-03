// Fonte `projetos`: as tarefas e os projetos (áreas e épicos) do vault, para as telas de projetos, o
// criador e o calendário. Fala só de tarefas, com id estável: onde cada uma mora (hoje, uma linha de
// Prática/Projetos.md) é assunto do armazém (`armazem/projetos-md.mjs`), trocável sem mudar esta API.
// O cliente pode mandar a `versao` da tarefa que leu: se ela mudou desde então, a ação não grava e responde
// `conflito` (HTTP 409) com a tarefa atual.
import fs from "node:fs";
import { mudarArquivo } from "../vault.mjs";
import { acao } from "./base.mjs";

const DATA = /^\d{4}-\d{2}-\d{2}$/;
const HORA = /^([01]\d|2[0-3]):([0-5]\d)$/;
const ID = /^(?:t-)?([\w-]{1,40})$/; // aceita o "t-" das fontes missoes e agenda
// Marcas do Tasks não entram no texto: seriam lidas como campo.
const PROIBIDO = /[\n\r⏳📅✅❌➕🛫🆔🔁]/u;

const id = (v) => (typeof v === "string" ? v.match(ID)?.[1] ?? null : null);
const dataValida = (v) => typeof v === "string" && DATA.test(v) && new Date(`${v}T12:00:00Z`).toISOString().startsWith(v);
const horaValida = (v) => typeof v === "string" && HORA.test(v);
const textoValido = (v) => (typeof v === "string" && v.trim() && v.length <= 1000 && !PROIBIDO.test(v) ? v.replace(/\s+/g, " ").trim() : null);
// Título de projeto (uma linha, sem # no começo: viraria outro nível).
const tituloValido = (v) => (typeof v === "string" && v.trim() && v.length <= 200 && !/[\n\r]/.test(v) && !/^\s*#/.test(v) ? v.replace(/\s+/g, " ").trim() : null);
const areaValida = (v) => typeof v === "string" && v.trim() && v.length <= 200;
const versao = (c) => (c.versao === undefined || c.versao === null ? null : typeof c.versao === "string" && /^[0-9a-f]{10}$/.test(c.versao) ? c.versao : false);
/** Campo opcional que pode ser apagado: undefined (manter), null (apagar) ou válido. false = inválido. */
const opcional = (v, ok) => (v === undefined || v === null ? v : ok(v) ? v : false);

function comId(c, extra = () => ({})) {
  const i = id(c.id), v = versao(c);
  if (!i || v === false) return null;
  const e = extra(c);
  return e ? { id: i, versao: v, ...e } : null;
}

/** Destino de mover: exatamente um de `area`, `epico`, `antes`, `depois`. */
function destino(c) {
  const d = {};
  if (c.area !== undefined) { if (!areaValida(c.area)) return null; d.area = c.area; }
  for (const k of ["epico", "antes", "depois"]) if (c[k] !== undefined) { if (!id(c[k])) return null; d[k] = id(c[k]); }
  return Object.keys(d).length === 1 ? d : null;
}

/**
 * ctx: `armazem` (interface em armazem/projetos-md.mjs), `hoje()` e `ordem` (arquivo da ordem manual de
 * cada dia, o mesmo do calendário do Painel: `{ "AAAA-MM-DD": [id, ...] }`).
 */
export function criarProjetos(ctx) {
  const { armazem } = ctx;
  const comMissao = (r) => (r.ok && r.id ? { ...r, missao: armazem.missao(r.id) } : r);
  const mudanca = (tipo, extra) => acao((c) => comId(c, extra), async (p) => {
    const { id: i, versao: v, ...resto } = p;
    const r = await armazem.mudar(i, v, { tipo, ...resto }, ctx.hoje());
    return tipo === "excluir" ? r : comMissao(r);
  });
  const lerOrdem = () => { try { return JSON.parse(fs.readFileSync(ctx.ordem, "utf8")); } catch { return {}; } };

  return {
    id: "projetos",
    // `?arquivo=1`: o Arquivo (os projetos concluídos), na mesma forma.
    dados: (params) => (params?.get("arquivo") ? { ...armazem.arquivo(), ordem: {} } : { ...armazem.arvore(), ordem: lerOrdem() }),
    acoes: {
      criar: acao(
        (c) => {
          const texto = textoValido(c.texto);
          const area = c.area === undefined ? undefined : areaValida(c.area) ? c.area : false;
          const epico = c.epico === undefined ? undefined : id(c.epico) ?? false;
          const agendada = opcional(c.agendada, dataValida), prazo = opcional(c.prazo, dataValida), hora = opcional(c.hora, horaValida);
          if (!texto || [area, epico, agendada, prazo, hora].includes(false)) return null;
          return { texto, area, epico, agendada, prazo, hora };
        },
        async (p) => comMissao(await armazem.criar(p, ctx.hoje())),
      ),
      editar: mudanca("editar", (c) => { const texto = textoValido(c.texto); return texto ? { texto } : null; }),
      concluir: mudanca("concluir"),
      reabrir: mudanca("reabrir"),
      agendar: mudanca("agendar", (c) => {
        const r = { data: opcional(c.data, dataValida), prazo: opcional(c.prazo, dataValida), hora: opcional(c.hora, horaValida) };
        const presentes = Object.values(r).filter((v) => v !== undefined);
        if (!presentes.length || presentes.includes(false)) return null;
        return Object.fromEntries(Object.entries(r).filter(([, v]) => v !== undefined));
      }),
      mover: mudanca("mover", (c) => { const d = destino(c); return d ? { destino: d } : null; }),
      // Reordenar é mover para antes ou depois de outra tarefa (ela vira irmã dessa).
      reordenar: mudanca("mover", (c) => { const d = destino(c); return d && (d.antes || d.depois) ? { destino: d } : null; }),
      excluir: mudanca("excluir"),
      // Projetos (as áreas, `##` do Projetos.md). Cada uma devolve `desfazer: { token }` para o Ctrl+Z.
      criarArea: acao(
        (c) => { const titulo = tituloValido(c.titulo); return titulo ? { titulo } : null; },
        ({ titulo }) => armazem.criarArea(titulo, ctx.hoje()),
      ),
      ordenarArea: acao(
        (c) => {
          if (!areaValida(c.area)) return null;
          const lado = ["antes", "depois"].filter((k) => c[k] !== undefined);
          return lado.length === 1 && areaValida(c[lado[0]]) ? { area: c.area, [lado[0]]: c[lado[0]] } : null;
        },
        (p) => armazem.ordenarArea(p, ctx.hoje()),
      ),
      agrupar: acao(
        (c) => {
          const titulo = tituloValido(c.titulo);
          const ok = Array.isArray(c.areas) && c.areas.length >= 1 && c.areas.length <= 50 && c.areas.every(areaValida);
          return titulo && ok ? { titulo, areas: c.areas } : null;
        },
        (p) => armazem.agrupar(p, ctx.hoje()),
      ),
      promover: acao(
        (c) => comId(c),
        (p) => armazem.promover(p, ctx.hoje()),
      ),
      arquivarArea: acao((c) => (areaValida(c.area) ? { area: c.area } : null), (p) => armazem.arquivarArea(p)),
      // Do Arquivo: uma tarefa (`id`) ou um projeto inteiro (`area`).
      apagarArquivo: acao(
        (c) => {
          if (c.area !== undefined) return areaValida(c.area) ? { area: c.area } : null;
          return comId(c);
        },
        (p) => armazem.apagarArquivo(p),
      ),
      desfazer: acao(
        (c) => (typeof c.token === "string" && /^[0-9a-f]{10}$/.test(c.token) ? { token: c.token } : null),
        ({ token }) => armazem.desfazer(token),
      ),
      // Ordem manual do dia (nível 1 do DayStrip): ids provisórios viram estáveis antes de gravar.
      ordem: acao(
        (c) => {
          if (!dataValida(c.data) || !Array.isArray(c.ids) || c.ids.length > 200) return null;
          const ids = c.ids.map(id);
          return ids.every(Boolean) && new Set(ids).size === ids.length ? { data: c.data, ids } : null;
        },
        async ({ data, ids }) => {
          const r = await armazem.fixarIds(ids);
          if (r.faltando.length) return { ok: false, motivo: `tarefa não encontrada: ${r.faltando.join(", ")}` };
          const [a, m, d] = ctx.hoje().split("-").map(Number);
          const limite = new Date(Date.UTC(a, m - 1, d - 30)).toISOString().slice(0, 10);
          mudarArquivo(ctx.ordem, (t) => {
            let o = {};
            try { o = JSON.parse(t || "{}"); } catch {}
            // Como o Painel: dias com mais de 30 dias saem, para o arquivo não crescer para sempre.
            for (const k of Object.keys(o)) if (k < limite) delete o[k];
            o[data] = r.ids;
            return JSON.stringify(o, null, 2);
          });
          return { ok: true, ids: r.ids };
        },
      ),
    },
  };
}
