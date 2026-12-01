// Armazém das missões em Prática/Projetos.md: cada missão é uma linha de tarefa do Tasks (área `##` >
// épico > tarefa), com 🆔 como id estável. Só este arquivo conhece o formato: a fonte `projetos` e os
// clientes falam de missões (id, texto, hora, datas, área, épico), então trocar o armazém (uma nota por
// missão, por exemplo) é escrever outro módulo com a mesma interface (veja `criarArmazemProjetosMd`).
// Toda escrita muda só as linhas da missão (o resto do arquivo volta byte a byte), põe 🆔 na linha e passa
// por `mudarProjetos` (gravação atômica que refaz a mudança se o Obsidian gravou no meio). A `versao` de uma
// missão é o hash da linha: se ela mudou desde a leitura do cliente, nada é gravado (conflito).
// O leitor do Projetos é o mesmo do plugin flow-inbox e das fontes `missoes` e `agenda` (scripts/projetos.js).
import crypto from "node:crypto";
import { createRequire } from "node:module";
import { horaDoTitulo } from "../fontes/agenda.mjs";

const require = createRequire(import.meta.url);
const pj = require("../../scripts/projetos.js");

const RE_ID = /🆔\s*([\w-]+)/u;
const SEM_CATEGORIA = "### 📋️ Sem Categoria";

// --- Linha de tarefa: prefixo, marcas do serviço, descrição e campos do Tasks no fim ------------------
const RE_PREFIXO = /^(\s*[-*+] \[(.)\] )/;
const RE_MARCAS = /^(?:(?:🟢|⚪|🏅\d+)\s+)*/u;
// O Tasks só lê campos no fim da linha; o que vem depois de texto é descrição.
const RE_CAMPO_FIM = /\s+(?:[⏳📅🛫➕✅❌]️?\s*\d{4}-\d{2}-\d{2}|🆔\s*[\w-]+|⛔\s*[\w,-]+|[🔺⏫🔼🔽⏬]️?)$/u;

/** `{ prefixo, status, marcas, descricao, fim }`: a concatenação devolve a linha exata. */
export function partes(linha) {
  const p = linha.match(RE_PREFIXO);
  if (!p) return null;
  let resto = linha.slice(p[1].length);
  const marcas = resto.match(RE_MARCAS)[0];
  resto = resto.slice(marcas.length);
  let fim = resto.match(/\s*$/)[0];
  resto = resto.slice(0, resto.length - fim.length);
  for (let m; (m = resto.match(RE_CAMPO_FIM));) { fim = m[0] + fim; resto = resto.slice(0, -m[0].length); }
  const branco = resto.match(/\s*$/)[0];
  return { prefixo: p[1], status: p[2], marcas, descricao: resto.slice(0, resto.length - branco.length), fim: branco + fim };
}

const juntar = (p) => p.prefixo + p.marcas + p.descricao + p.fim;
const reCampo = (emoji) => new RegExp(`(\\s+)${emoji}\\uFE0F?\\s*(${emoji === "🆔" ? "[\\w-]+" : "\\d{4}-\\d{2}-\\d{2}"})`, "u");

/** Valor de um campo do Tasks no fim da linha (⏳, 📅, ✅, ➕, 🆔...), ou null. */
export const campoDe = (linha, emoji) => partes(linha)?.fim.match(reCampo(emoji))?.[2] ?? null;

/** Troca o campo no lugar, acrescenta no fim ou (valor null) remove. O resto da linha fica igual. */
export function comCampo(linha, emoji, valor) {
  const p = partes(linha);
  const re = reCampo(emoji);
  if (re.test(p.fim)) p.fim = valor === null ? p.fim.replace(re, "") : p.fim.replace(re, `$1${emoji} ${valor}`);
  else if (valor !== null) p.fim = `${p.fim.replace(/\s+$/, "")} ${emoji} ${valor}`;
  return juntar(p);
}

// Hora no texto, na convenção que a agenda lê ("Dentista 9h", "às 14:30").
const RE_HORA_TEXTO = /(^|\s+)(?:[àa]s\s+)?(?:[01]?\d|2[0-3])(?::[0-5]\d|h(?:[0-5]\d)?)(?![\d:])/u;
/** "09:00" > "9h", "14:30" > "14h30". */
export const horaEscrita = (hora) => { const [h, m] = hora.split(":"); return `${Number(h)}h${m === "00" ? "" : m}`; };

/** Descrição com a hora trocada (ou removida, com null). */
export function comHora(descricao, hora) {
  const sem = descricao.replace(RE_HORA_TEXTO, "").trim();
  return hora === null ? sem : `${sem} ${horaEscrita(hora)}`.trim();
}

const versaoLinha = (linha) => crypto.createHash("sha1").update(linha).digest("hex").slice(0, 10);
const indentacao = (linha) => linha.match(/^[ \t]*/)[0];
const ehGrupo = (linha) => /\[\[(?:Prática\/Tarefas\/Brave|Arquivo\/Brave)\//.test(linha);
const normArea = (s) => s.replace(/^#+\s*/, "").normalize("NFC").replace(/️/g, "").replace(/\s+/g, " ").trim().toLowerCase();
const semEmoji = (s) => s.replace(/^[^\p{L}\p{N}]+/u, "").trim();
const RE_LINK = /!?\[\[([^\]|#]+)[^\]]*\]\]|\[[^\]]*\]\(<?([^)>]+?)>?\)/;

// --- Leitura: árvore e índice --------------------------------------------------------------------------

/** Índice de uma leitura: `raiz` (de analisar) e, por id, o nó, a lista que o contém e a seção. */
function indexar(texto) {
  const porId = new Map(), idDoNo = new Map();
  const raiz = pj.cadaTarefa(texto, (n, id, secao, ancestrais, lista) => {
    porId.set(id, { n, lista, secao, ancestrais, id });
    idDoNo.set(n, id);
  });
  return { raiz, porId, idDoNo };
}

const contar = (nos) => nos.reduce((c, f) => {
  const d = f.tarefa ? { total: 1, feitas: f.feita ? 1 : 0, abertas: f.aberta ? 1 : 0 } : { total: 0, feitas: 0, abertas: 0 };
  const sub = contar(f.filhos);
  return { total: c.total + d.total + sub.total, feitas: c.feitas + d.feitas + sub.feitas, abertas: c.abertas + d.abertas + sub.abertas };
}, { total: 0, feitas: 0, abertas: 0 });

function saida(n, idDoNo, resolver) {
  const linha = n.linhas[0];
  const filhos = n.filhos.map((f) => saida(f, idDoNo, resolver));
  const detalhes = n.linhas.slice(1).map((l) => l.trim()).filter(Boolean);
  const p = partes(linha);
  if (!p) return { tarefa: false, texto: linha.replace(/^\s*[-*+] /, ""), detalhes, filhos };
  const tituloComHora = pj.tituloTarefa(linha);
  const titulo = comHora(tituloComHora, null);
  const grupo = linha.match(pj.RE_GRUPO)?.[1] ?? null;
  const link = p.descricao.match(RE_LINK);
  const alvo = link ? (link[1] ?? link[2]).trim() : null;
  const nota = grupo ? `Prática/Tarefas/Brave/${grupo}.md`
    : alvo && !/^[a-z][\w+.-]*:/i.test(alvo) && resolver ? resolver(alvo) : null;
  const tarefasAbaixo = contar(filhos);
  return {
    tarefa: true,
    id: idDoNo.get(n),
    // Sem 🆔 na linha, o id vem do texto e da posição: vale até a primeira escrita, que grava o 🆔.
    provisorio: !RE_ID.test(linha),
    versao: versaoLinha(linha),
    status: p.status,
    aberta: p.status === " " || p.status === "/",
    feita: p.status === "x" || p.status === "X",
    texto: comHora(p.descricao, null),
    titulo,
    hora: horaDoTitulo(tituloComHora),
    agendada: campoDe(linha, "⏳"),
    prazo: campoDe(linha, "📅"),
    criada: campoDe(linha, "➕"),
    concluida: campoDe(linha, "✅"),
    recorrente: /🔁/u.test(linha),
    ranking: Number(p.marcas.match(/🏅(\d+)/u)?.[1]) || null,
    grupo: grupo ? { nome: grupo, estado: p.marcas.includes("🟢") ? "aberto" : p.marcas.includes("⚪") ? "fechado" : null } : null,
    nota,
    epico: tarefasAbaixo.total > 0,
    contagens: tarefasAbaixo.total > 0 ? tarefasAbaixo : null,
    detalhes,
    filhos,
  };
}

/** Áreas (títulos do Projetos, na ordem do arquivo) com as missões em árvore. */
export function arvoreProjetos(texto, resolver = null) {
  const { raiz, idDoNo } = indexar(texto);
  const areas = [];
  const visita = (s) => {
    const itens = s.corpo.filter((n) => n.tipo === "item").map((n) => saida(n, idDoNo, resolver));
    if (s.titulo !== null || itens.length) {
      const titulo = s.titulo === null ? "" : s.titulo.replace(/^#+\s*/, "").trim();
      areas.push({
        id: titulo,
        titulo,
        nome: semEmoji(titulo),
        emoji: titulo.slice(0, titulo.length - semEmoji(titulo).length).trim() || null,
        tarefas: itens,
        contagens: contar(itens),
      });
    }
    s.secoes.forEach(visita);
  };
  visita(raiz);
  return { versao: crypto.createHash("sha1").update(texto).digest("hex").slice(0, 16), areas };
}

/** Uma tarefa da árvore pelo id (para devolver a versão nova depois de gravar). */
export function tarefaPorId(texto, id, resolver = null) {
  const acha = (nos) => { for (const t of nos) { if (t.id === id) return t; const f = acha(t.filhos); if (f) return f; } return null; };
  for (const a of arvoreProjetos(texto, resolver).areas) { const t = acha(a.tarefas); if (t) return t; }
  return null;
}

// --- Escrita ---------------------------------------------------------------------------------------------

const secoes = (s) => [s, ...s.secoes.flatMap(secoes)];
function acharArea(raiz, area) {
  const k = normArea(area);
  return secoes(raiz).find((s) => s.titulo !== null && (normArea(s.titulo) === k || normArea(semEmoji(s.titulo.replace(/^#+\s*/, ""))) === k)) ?? null;
}
function areaPadrao(raiz) {
  const s = secoes(raiz).find((x) => x.titulo !== null && normArea(semEmoji(x.titulo.replace(/^#+\s*/, ""))) === "sem categoria");
  if (s) return s;
  // Sem a seção: nasce no topo, separada das outras como no Projetos.
  const nova = { titulo: SEM_CATEGORIA, nivel: 3, corpo: [{ tipo: "texto", linha: "" }, { tipo: "texto", linha: "---" }], secoes: [] };
  raiz.secoes.unshift(nova);
  return nova;
}

const contem = (n, alvo) => n === alvo || n.filhos.some((f) => contem(f, alvo));
function reindentar(n, de, para) {
  n.linhas = n.linhas.map((l) => (l.startsWith(de) && l.trim() ? para + l.slice(de.length) : l));
  n.filhos.forEach((f) => reindentar(f, de, para));
}
function novoNo(linha) { return { tipo: "item", linhas: [linha], recuo: 0, filhos: [] }; }

/**
 * Onde inserir: `{ lista, indice, recuo }` para `destino` = { area } | { epico } | { antes } | { depois },
 * ou uma string com o motivo. `mover` (o nó que sai) já foi tirado da lista quando isto roda.
 */
function lugar(ix, destino, mover = null) {
  if (destino.antes || destino.depois) {
    const s = ix.porId.get(destino.antes ?? destino.depois);
    if (!s || s.n === mover) return "tarefa de referência não encontrada";
    const i = s.lista.indexOf(s.n);
    return { lista: s.lista, indice: destino.antes ? i : i + 1, recuo: indentacao(s.n.linhas[0]) };
  }
  if (destino.epico) {
    const e = ix.porId.get(destino.epico);
    if (!e) return "épico não encontrado";
    if (mover && contem(mover, e.n)) return "não dá para mover uma tarefa para dentro dela mesma";
    const primeiro = e.n.filhos[0];
    return { lista: e.n.filhos, indice: e.n.filhos.length, recuo: primeiro ? indentacao(primeiro.linhas[0]) : `${indentacao(e.n.linhas[0])}\t` };
  }
  const s = destino.area ? acharArea(ix.raiz, destino.area) : areaPadrao(ix.raiz);
  if (!s) return "área não encontrada";
  return { lista: s.corpo, indice: pj.posicaoFinal(s.corpo), recuo: "" };
}

const novoId = (texto) => {
  for (;;) {
    const id = crypto.randomBytes(6).readUIntBE(0, 6).toString(36).slice(-6).padStart(6, "0");
    if (!texto.includes(`🆔 ${id}`)) return id;
  }
};

/** Linha nova no formato do Tasks: texto (com a hora), ➕ hoje, ⏳, 📅 e 🆔. */
export function linhaNova({ texto, hora, agendada, prazo, id, hoje, recuo = "" }) {
  const desc = hora ? comHora(texto, hora) : texto;
  return `${recuo}- [ ] ${desc} ➕ ${hoje}${agendada ? ` ⏳ ${agendada}` : ""}${prazo ? ` 📅 ${prazo}` : ""} 🆔 ${id}`;
}

// Mudanças numa tarefa achada no índice. Devolvem null (ok) ou o motivo da recusa.
const MUDANCAS = {
  editar: ({ n }, { texto }) => {
    if (ehGrupo(n.linhas[0])) return "tarefa de grupo: renomeie a nota do grupo";
    const p = partes(n.linhas[0]);
    n.linhas[0] = juntar({ ...p, descricao: comHora(texto, horaDoTitulo(pj.tituloTarefa(n.linhas[0]))) });
    return null;
  },
  concluir: ({ n }, _, ctx) => {
    if (/🔁/u.test(n.linhas[0])) return "tarefa recorrente: conclua no Obsidian, que cria a próxima";
    if (/^\s*[-*+] \[[xX]\]/.test(n.linhas[0])) return null;
    n.linhas[0] = comCampo(n.linhas[0].replace(/^(\s*[-*+] )\[.\]/, "$1[x]"), "✅", ctx.hoje());
    return null;
  },
  reabrir: ({ n }) => {
    n.linhas[0] = comCampo(comCampo(n.linhas[0].replace(/^(\s*[-*+] )\[.\]/, "$1[ ]"), "✅", null), "❌", null);
    return null;
  },
  agendar: ({ n }, p) => {
    let l = n.linhas[0];
    if (p.data !== undefined) l = comCampo(l, "⏳", p.data);
    if (p.prazo !== undefined) l = comCampo(l, "📅", p.prazo);
    if (p.hora !== undefined) { const x = partes(l); l = juntar({ ...x, descricao: comHora(x.descricao, p.hora) }); }
    n.linhas[0] = l;
    return null;
  },
  mover: (achado, p, _, ix) => {
    const { n, lista } = achado;
    const de = indentacao(n.linhas[0]);
    const i = lista.indexOf(n);
    lista.splice(i, 1);
    const l = lugar(ix, p.destino, n);
    if (typeof l === "string") { lista.splice(i, 0, n); return l; }
    reindentar(n, de, l.recuo);
    l.lista.splice(l.indice, 0, n);
    return null;
  },
  excluir: ({ n, lista }) => {
    if (ehGrupo(n.linhas[0])) return "tarefa de grupo: conclua a tarefa para arquivar o grupo";
    lista.splice(lista.indexOf(n), 1);
    return null;
  },
};

/**
 * Interface de um armazém de missões (o que a fonte `projetos` usa; outro armazém implementa a mesma):
 * - `arvore()` > `{ versao, areas }`; `missao(id)` > a missão ou null.
 * - `criar({ texto, area?, epico?, agendada?, prazo?, hora? }, hoje)` > `{ ok, id, motivo? }`.
 * - `mudar(id, versao|null, mudanca, hoje)` > `{ ok, id, conflito?, missao?, motivo? }`, com `mudanca` uma de
 *   `{ tipo: "editar", texto }`, `{ tipo: "concluir" }`, `{ tipo: "reabrir" }`, `{ tipo: "excluir" }`,
 *   `{ tipo: "agendar", data?, prazo?, hora? }` (null apaga) e `{ tipo: "mover", destino }` (destino com um
 *   de `area`, `epico`, `antes`, `depois`).
 * - `fixarIds(ids)` > `{ ids, faltando }`: os ids definitivos (provisórios viram estáveis).
 *
 * ctx: `projetos()` (texto) e `mudarProjetos(fn)` (`fn(texto)` devolve o texto novo ou null), `resolver(link)`.
 */
export function criarArmazemProjetosMd(ctx) {
  const resolver = ctx.resolver ?? null;
  const ler = () => ctx.projetos();

  async function mudar(id, versao, mudanca, hoje) {
    let r = null;
    await ctx.mudarProjetos((texto) => {
      const ix = indexar(texto);
      const achado = ix.porId.get(id);
      if (!achado) { r = { ok: false, motivo: "missão não encontrada" }; return null; }
      if (versao && versaoLinha(achado.n.linhas[0]) !== versao) {
        r = { ok: false, conflito: true, motivo: "a missão mudou desde a última leitura", missao: tarefaPorId(texto, id, resolver) };
        return null;
      }
      // O 🆔 do Tasks não aceita o sufixo de repetidos: grava o id sem hífen.
      const final = achado.n.linhas[0].match(RE_ID)?.[1] ?? id.replace("-", "");
      if (!RE_ID.test(achado.n.linhas[0])) achado.n.linhas[0] = comCampo(achado.n.linhas[0], "🆔", final);
      const motivo = MUDANCAS[mudanca.tipo](achado, mudanca, { hoje: () => hoje }, ix);
      if (motivo) { r = { ok: false, motivo }; return null; }
      r = { ok: true, id: final };
      return pj.serializar(ix.raiz);
    });
    return r;
  }

  async function criar(dados, hoje) {
    let r = null;
    await ctx.mudarProjetos((texto) => {
      const ix = indexar(texto);
      const l = lugar(ix, dados.epico ? { epico: dados.epico } : { area: dados.area });
      if (typeof l === "string") { r = { ok: false, motivo: l }; return null; }
      const id = novoId(texto);
      l.lista.splice(l.indice, 0, novoNo(linhaNova({ ...dados, id, hoje, recuo: l.recuo })));
      r = { ok: true, id };
      return pj.serializar(ix.raiz);
    });
    return r;
  }

  async function fixarIds(ids) {
    const finais = new Map();
    let faltando = [];
    await ctx.mudarProjetos((texto) => {
      const ix = indexar(texto);
      faltando = ids.filter((i) => !ix.porId.has(i));
      for (const i of ids) {
        const a = ix.porId.get(i);
        if (!a) continue;
        const proprio = a.n.linhas[0].match(RE_ID)?.[1];
        finais.set(i, proprio ?? i.replace("-", ""));
        if (!proprio) a.n.linhas[0] = comCampo(a.n.linhas[0], "🆔", finais.get(i));
      }
      return pj.serializar(ix.raiz);
    });
    return { ids: ids.map((i) => finais.get(i) ?? null), faltando };
  }

  return {
    arvore: () => arvoreProjetos(ler(), resolver),
    missao: (id) => tarefaPorId(ler(), id, resolver),
    criar,
    mudar,
    fixarIds,
  };
}
