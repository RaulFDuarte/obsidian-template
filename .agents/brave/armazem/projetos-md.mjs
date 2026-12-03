// Armazém das tarefas em Prática/Projetos.md: cada tarefa é uma linha de tarefa do Tasks (área `##` >
// épico > tarefa), com 🆔 como id estável. Só este arquivo conhece o formato: a fonte `projetos` e os
// clientes falam de tarefas (id, texto, hora, datas, área, épico), então trocar o armazém (uma nota por
// tarefa, por exemplo) é escrever outro módulo com a mesma interface (veja `criarArmazemProjetosMd`).
// Toda escrita muda só as linhas da tarefa (o resto do arquivo volta byte a byte), põe 🆔 na linha e passa
// por `mudarProjetos` (gravação atômica que refaz a mudança se o Obsidian gravou no meio). A `versao` de uma
// tarefa é o hash da linha: se ela mudou desde a leitura do cliente, nada é gravado (conflito).
// O Arquivo (Recursos/Arquivo.md, o mesmo formato) recebe os projetos arquivados; as ações que mexem em
// mais de um arquivo ou na estrutura (áreas, agrupar, promover, arquivar, mover, excluir) devolvem um `desfazer`
// (veja desfazer.mjs) para o Ctrl+Z da nova aba.
// O leitor do Projetos é o mesmo do plugin flow-inbox e das fontes `missoes` e `agenda` (scripts/projetos.js).
import crypto from "node:crypto";
import { createRequire } from "node:module";
import { horaDoTitulo } from "../fontes/agenda.mjs";
import { criarDesfazer, merge3 } from "./desfazer.mjs";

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
  const d = f.tarefa ? { total: 1, feitas: f.feita ? 1 : 0, abertas: f.aberta ? 1 : 0, canceladas: f.status === "-" ? 1 : 0 } : { total: 0, feitas: 0, abertas: 0, canceladas: 0 };
  const sub = contar(f.filhos);
  return { total: c.total + d.total + sub.total, feitas: c.feitas + d.feitas + sub.feitas, abertas: c.abertas + d.abertas + sub.abertas, canceladas: c.canceladas + d.canceladas + sub.canceladas };
}, { total: 0, feitas: 0, abertas: 0, canceladas: 0 });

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

/** Áreas (títulos do Projetos, na ordem do arquivo) com as tarefas em árvore. */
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

/**
 * Progresso de cada projeto: as tarefas concluídas do Arquivo com o mesmo título mais as concluídas que ainda
 * estão no Projetos, sobre o total das duas. Só aqui se conta, o app lê `progresso` pronto.
 */
export function comProgresso(arvore, arquivo) {
  const noArquivo = new Map(arquivo.areas.map((a) => [a.titulo, a.contagens]));
  return {
    ...arvore,
    areas: arvore.areas.map((a) => {
      const antigo = noArquivo.get(a.titulo) ?? { total: 0, feitas: 0, canceladas: 0 };
      // Cancelada (`[-]`) não é trabalho a fazer: fora do total.
      const canceladas = a.contagens.canceladas + antigo.canceladas;
      return { ...a, progresso: { feitas: a.contagens.feitas + antigo.feitas, total: a.contagens.total + antigo.total - canceladas } };
    }),
  };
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

// --- Projetos (áreas): ordem, criar, agrupar, promover, arquivar -----------------------------------------
// As áreas são as seções `##`. Os `---` entre elas ficam presos à posição (não à seção): mover uma área não
// leva o separador junto, e tirar ou pôr uma não deixa separador sobrando nem faltando.

const RE_SEP = /^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/;
const ehSobra = (n) => n.tipo === "texto" && (n.linha.trim() === "" || RE_SEP.test(n.linha));
const ultimoCorpo = (s) => (s.secoes.length ? ultimoCorpo(s.secoes.at(-1)) : s.corpo);
const tituloLimpo = (s) => s.titulo.replace(/^#+\s*/, "").trim();
const paiDe = (raiz, s) => secoes(raiz).find((x) => x.secoes.includes(s)) ?? null;
const caudaPadrao = () => [{ tipo: "texto", linha: "" }, { tipo: "texto", linha: "---" }];

function tirarCauda(s) {
  const corpo = ultimoCorpo(s);
  let k = corpo.length;
  while (k > 0 && ehSobra(corpo[k - 1])) k--;
  return corpo.splice(k);
}

/** Roda `mexer(lista, caudas)` nas seções filhas de `pai` (as caudas andam em paralelo, por posição). */
function mexerSecoes(pai, mexer) {
  const lista = pai.secoes;
  const caudas = lista.map(tirarCauda);
  const r = mexer(lista, caudas);
  lista.forEach((s, i) => ultimoCorpo(s).push(...caudas[i]));
  return r;
}

function inserirSecao(lista, caudas, k, s) {
  lista.splice(k, 0, s);
  const n = lista.length;
  // No fim, a nova herda a cauda da última e a anterior ganha o separador.
  caudas.splice(n === 1 ? 0 : k === n - 1 ? k - 1 : k, 0, n === 1 ? [] : caudaPadrao());
}

function retirarSecao(lista, caudas, k) {
  const ultima = k === lista.length - 1 && lista.length > 1;
  lista.splice(k, 1);
  caudas.splice(ultima ? k - 1 : k, 1);
}

const todas = (nos) => nos.flatMap((n) => (n.tipo === "item" ? [n, ...todas(n.filhos)] : []));
const tarefasDe = (nos) => todas(nos).filter((n) => partes(n.linhas[0]));
const emAberto = (n) => /^\s*[-*+] \[[ /]\]/.test(n.linhas[0]);

function novosIds(texto, quantos) {
  const usados = new Set();
  return Array.from({ length: quantos }, () => { let id; do id = novoId(texto); while (usados.has(id)); usados.add(id); return id; });
}

function reindentarFilhos(nos, para) {
  for (const f of nos) reindentar(f, indentacao(f.linhas[0]), para);
}

/** Acrescenta a área arquivada ao Arquivo (no mesmo título, ou numa seção nova no fim), como o botão do plugin. */
function juntarNoArquivo(texto, colhido) {
  const raiz = pj.analisar(texto.replace(/\s+$/, ""));
  const destino = acharArea(raiz, tituloLimpo(colhido));
  if (destino) destino.corpo.splice(pj.posicaoFinal(destino.corpo), 0, ...colhido.corpo);
  else {
    const nova = { titulo: colhido.titulo, nivel: colhido.nivel, corpo: [...colhido.corpo], secoes: [] };
    mexerSecoes(raiz, (l, c) => inserirSecao(l, c, l.length, nova));
  }
  return `${pj.serializar(raiz).replace(/^\n+/, "").replace(/\s+$/, "")}\n`;
}

// Mudanças em áreas e subárvores inteiras no texto do Projetos. `ix` é a leitura; devolvem null (ok) ou o motivo.
const OPS_PROJETOS = {
  criarArea(ix, { titulo }) {
    if (acharArea(ix.raiz, titulo)) return "já existe um projeto com esse nome";
    const nivel = ix.raiz.secoes.at(-1)?.nivel ?? 2;
    const nova = { titulo: `${"#".repeat(nivel)} ${titulo}`, nivel, corpo: [], secoes: [] };
    mexerSecoes(ix.raiz, (l, c) => inserirSecao(l, c, l.length, nova));
    return null;
  },

  ordenarArea(ix, { area, antes, depois }) {
    const s = acharArea(ix.raiz, area), ref = acharArea(ix.raiz, antes ?? depois);
    if (!s || !ref) return "projeto não encontrado";
    const pai = paiDe(ix.raiz, s);
    if (paiDe(ix.raiz, ref) !== pai) return "projetos de níveis diferentes";
    if (s === ref) return null;
    mexerSecoes(pai, (l) => {
      l.splice(l.indexOf(s), 1);
      l.splice(l.indexOf(ref) + (depois ? 1 : 0), 0, s);
    });
    return null;
  },

  /** Cria um projeto cujas tarefas são os projetos escolhidos, com as tarefas deles como subtarefas. */
  agrupar(ix, { areas, titulo }, c, hoje) {
    const secs = areas.map((a) => acharArea(ix.raiz, a));
    if (secs.some((s) => !s)) return "projeto não encontrado";
    if (new Set(secs).size !== secs.length) return "projetos repetidos";
    const pai = paiDe(ix.raiz, secs[0]);
    if (secs.some((s) => paiDe(ix.raiz, s) !== pai || s.secoes.length)) return "só projetos do mesmo nível e sem subseções";
    const solto = secs.find((s) => s.corpo.some((n) => n.tipo === "texto" && !ehSobra(n)));
    if (solto) return `o projeto "${tituloLimpo(solto)}" tem texto solto: mova-o antes`;
    const existente = acharArea(ix.raiz, titulo);
    if (existente && !secs.includes(existente)) return "já existe um projeto com esse nome";
    secs.sort((a, b) => pai.secoes.indexOf(a) - pai.secoes.indexOf(b));
    const ids = novosIds(c.texto, secs.length);
    const tarefas = secs.map((s, i) => {
      const itens = s.corpo.filter((n) => n.tipo === "item");
      reindentarFilhos(itens, "\t");
      const completa = !tarefasDe(itens).some(emAberto);
      let linha = `- [${completa ? "x" : " "}] ${tituloLimpo(s)} ➕ ${hoje} 🆔 ${ids[i]}`;
      if (completa) linha = comCampo(linha, "✅", hoje);
      return { tipo: "item", linhas: [linha], recuo: 0, filhos: itens };
    });
    const nova = { titulo: `${"#".repeat(secs[0].nivel)} ${titulo}`, nivel: secs[0].nivel, corpo: tarefas, secoes: [] };
    mexerSecoes(pai, (l, caudas) => {
      const k = l.indexOf(secs[0]);
      for (const s of [...secs].reverse()) retirarSecao(l, caudas, l.indexOf(s));
      inserirSecao(l, caudas, k, nova);
    });
    return null;
  },

  /** O contrário: a tarefa vira um projeto (depois do dela) e as subtarefas viram tarefas dele. */
  promover(ix, { id }) {
    const a = ix.porId.get(id);
    if (!a) return "tarefa não encontrada";
    if (ehGrupo(a.n.linhas[0])) return "tarefa de grupo não vira projeto";
    const dono = secoes(ix.raiz).find((s) => s.titulo !== null && contemNo(s.corpo, a.n));
    if (!dono) return "a tarefa não está num projeto";
    const titulo = partes(a.n.linhas[0]).descricao.replace(/\s+/g, " ").trim();
    if (!titulo) return "a tarefa não tem texto";
    if (acharArea(ix.raiz, titulo)) return "já existe um projeto com esse nome";
    a.lista.splice(a.lista.indexOf(a.n), 1);
    reindentarFilhos(a.n.filhos, "");
    const soltas = a.n.linhas.slice(1).filter((l) => l.trim()).map((l) => ({ tipo: "texto", linha: l.trim() }));
    const nova = { titulo: `${"#".repeat(dono.nivel)} ${titulo}`, nivel: dono.nivel, corpo: [...soltas, ...a.n.filhos], secoes: [] };
    const pai = paiDe(ix.raiz, dono);
    mexerSecoes(pai, (l, caudas) => inserirSecao(l, caudas, l.indexOf(dono) + 1, nova));
    return null;
  },

  /** Tira a área do Projetos e deixa o que vai para o Arquivo em `c.colhido`. */
  arquivarArea(ix, { area }, c) {
    const s = acharArea(ix.raiz, area);
    if (!s) return "projeto não encontrado";
    if (s.secoes.length) return "o projeto tem subseções";
    const tarefas = tarefasDe(s.corpo.filter((n) => n.tipo === "item"));
    if (!tarefas.length) return "o projeto não tem tarefas";
    if (tarefas.some(emAberto)) return "ainda há tarefas abertas neste projeto";
    if (tarefas.some((n) => /\[\[Prática\/Tarefas\/Brave\//.test(n.linhas[0]))) return "há grupos do Brave ainda abertos neste projeto";
    mexerSecoes(paiDe(ix.raiz, s), (l, caudas) => {
      retirarSecao(l, caudas, l.indexOf(s));
      c.colhido = { titulo: s.titulo, nivel: s.nivel, corpo: s.corpo };
    });
    return null;
  },
};

const contemNo = (nos, alvo) => nos.some((n) => n.tipo === "item" && (n === alvo || contemNo(n.filhos, alvo)));

/** Mudanças numa tarefa que o Ctrl+Z da nova aba desfaz (as outras, como concluir, o usuário desfaz na hora). */
const DESFAZIVEIS = new Set(["mover", "excluir"]);

/**
 * Interface de um armazém de tarefas (o que a fonte `projetos` usa; outro armazém implementa a mesma):
 * - `arvore()` > `{ versao, areas }`; `missao(id)` > a tarefa ou null.
 * - `criar({ texto, area?, epico?, agendada?, prazo?, hora? }, hoje)` > `{ ok, id, motivo? }`.
 * - `mudar(id, versao|null, mudanca, hoje)` > `{ ok, id, conflito?, missao?, motivo? }`, com `mudanca` uma de
 *   `{ tipo: "editar", texto }`, `{ tipo: "concluir" }`, `{ tipo: "reabrir" }`, `{ tipo: "excluir" }`,
 *   `{ tipo: "agendar", data?, prazo?, hora? }` (null apaga) e `{ tipo: "mover", destino }` (destino com um
 *   de `area`, `epico`, `antes`, `depois`).
 * - `fixarIds(ids)` > `{ ids, faltando }`: os ids definitivos (provisórios viram estáveis).
 * - Projetos (áreas): `criarArea(titulo, hoje)`, `ordenarArea({ area, antes|depois }, hoje)`, `agrupar({ areas, titulo }, hoje)`,
 *   `promover({ id, versao? }, hoje)`, `arquivarArea({ area })` (para o Arquivo), `apagarArquivo({ id|area, versao? })`.
 *   `arquivo()` é a árvore do Arquivo (a mesma forma de `arvore()`).
 * - Toda mudança estrutural (mover, excluir e as de áreas) devolve `desfazer: { token, rotulo }`; `desfazer(token)` > `{ ok, motivo? }`.
 *
 * ctx: `projetos()` (texto) e `mudarProjetos(fn)` (`fn(texto)` devolve o texto novo ou null), `resolver(link)`, e,
 * para o Arquivo, `historico()` e `mudarHistorico(fn)` (o mesmo formato).
 */
export function criarArmazemProjetosMd(ctx) {
  const resolver = ctx.resolver ?? null;
  const ler = () => ctx.projetos();
  const desfazer = criarDesfazer({
    projetos: { ler: ctx.projetos, mudar: ctx.mudarProjetos },
    historico: { ler: () => ctx.historico?.() ?? "", mudar: (fn) => ctx.mudarHistorico(fn) },
  });
  const SEM_ARQUIVO = { ok: false, motivo: "o Arquivo não está disponível" };

  /** Grava `fn(texto)` num dos arquivos e devolve o passo para o desfazer (null se nada mudou). */
  async function gravarPasso(nome, mudar, fn) {
    let passo = null;
    await mudar((texto) => {
      const depois = fn(texto);
      passo = depois === null ? null : { nome, antes: texto, depois };
      return depois;
    });
    return passo;
  }

  async function mudar(id, versao, mudanca, hoje) {
    let r = null, antes = null, depois = null;
    await ctx.mudarProjetos((texto) => {
      const ix = indexar(texto);
      const achado = ix.porId.get(id);
      if (!achado) { r = { ok: false, motivo: "tarefa não encontrada" }; return null; }
      if (versao && versaoLinha(achado.n.linhas[0]) !== versao) {
        r = { ok: false, conflito: true, motivo: "a tarefa mudou desde a última leitura", missao: tarefaPorId(texto, id, resolver) };
        return null;
      }
      // O 🆔 do Tasks não aceita o sufixo de repetidos: grava o id sem hífen.
      const final = achado.n.linhas[0].match(RE_ID)?.[1] ?? id.replace("-", "");
      if (!RE_ID.test(achado.n.linhas[0])) achado.n.linhas[0] = comCampo(achado.n.linhas[0], "🆔", final);
      const motivo = MUDANCAS[mudanca.tipo](achado, mudanca, { hoje: () => hoje }, ix);
      if (motivo) { r = { ok: false, motivo }; return null; }
      r = { ok: true, id: final };
      depois = pj.serializar(ix.raiz);
      antes = texto;
      return depois;
    });
    if (r?.ok && DESFAZIVEIS.has(mudanca.tipo)) r.desfazer = desfazer.registrar(mudanca.tipo, [{ nome: "projetos", antes, depois }]);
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

  /** Mudança estrutural no Projetos (áreas, subárvores): `OPS_PROJETOS[nome]`, com o desfazer da última. */
  async function estrutural(nome, params, hoje, rotulo = nome) {
    let r = null;
    const passo = await gravarPasso("projetos", ctx.mudarProjetos, (texto) => {
      const ix = indexar(texto);
      if (params.id !== undefined) {
        const achado = ix.porId.get(params.id);
        if (achado && params.versao && versaoLinha(achado.n.linhas[0]) !== params.versao) {
          r = { ok: false, conflito: true, motivo: "a tarefa mudou desde a última leitura" };
          return null;
        }
      }
      const motivo = OPS_PROJETOS[nome](ix, params, { texto }, hoje);
      if (motivo) { r = { ok: false, motivo }; return null; }
      r = { ok: true };
      return pj.serializar(ix.raiz);
    });
    if (r?.ok) r.desfazer = desfazer.registrar(rotulo, passo ? [passo] : []);
    return r;
  }

  /** Projeto concluído: sai do Projetos e entra no Arquivo, com o mesmo título. */
  async function arquivarArea(params) {
    if (!ctx.mudarHistorico) return SEM_ARQUIVO;
    const c = {};
    let r = null;
    const passo1 = await gravarPasso("projetos", ctx.mudarProjetos, (texto) => {
      const ix = indexar(texto);
      const motivo = OPS_PROJETOS.arquivarArea(ix, params, c);
      if (motivo) { r = { ok: false, motivo }; return null; }
      r = { ok: true };
      return pj.serializar(ix.raiz);
    });
    if (!r.ok) return r;
    try {
      const passo2 = await gravarPasso("historico", ctx.mudarHistorico, (texto) => juntarNoArquivo(texto, c.colhido));
      r.desfazer = desfazer.registrar("arquivar", [passo1, passo2]);
    } catch (e) {
      console.error("arquivar: não gravou o Arquivo:", e.message);
      await ctx.mudarProjetos((atual) => { const m = merge3(passo1.depois, passo1.antes, atual); return m.limpo ? m.texto : null; });
      return { ok: false, motivo: "não consegui gravar o Arquivo" };
    }
    return r;
  }

  /** Apaga de vez do Arquivo uma tarefa (`id`) ou um projeto inteiro (`area`). */
  async function apagarArquivo({ id, area, versao }) {
    if (!ctx.mudarHistorico) return SEM_ARQUIVO;
    let r = null;
    const passo = await gravarPasso("historico", ctx.mudarHistorico, (texto) => {
      const ix = indexar(texto);
      if (area !== undefined) {
        const s = area ? acharArea(ix.raiz, area) : null;
        if (!s) { r = { ok: false, motivo: "projeto não encontrado" }; return null; }
        mexerSecoes(paiDe(ix.raiz, s), (l, caudas) => retirarSecao(l, caudas, l.indexOf(s)));
      } else {
        const a = ix.porId.get(id);
        if (!a) { r = { ok: false, motivo: "tarefa não encontrada" }; return null; }
        if (versao && versaoLinha(a.n.linhas[0]) !== versao) { r = { ok: false, conflito: true, motivo: "a tarefa mudou desde a última leitura" }; return null; }
        a.lista.splice(a.lista.indexOf(a.n), 1);
      }
      r = { ok: true };
      return `${pj.serializar(ix.raiz).replace(/\s+$/, "")}\n`;
    });
    if (r?.ok) r.desfazer = desfazer.registrar("apagar", passo ? [passo] : []);
    return r;
  }

  return {
    arvore: () => comProgresso(arvoreProjetos(ler(), resolver), arvoreProjetos(ctx.historico?.() ?? "", resolver)),
    arquivo: () => arvoreProjetos(ctx.historico?.() ?? "", resolver),
    missao: (id) => tarefaPorId(ler(), id, resolver),
    criar,
    mudar,
    fixarIds,
    criarArea: (titulo, hoje) => estrutural("criarArea", { titulo }, hoje, "criar projeto"),
    ordenarArea: (p, hoje) => estrutural("ordenarArea", p, hoje, "mover"),
    agrupar: (p, hoje) => estrutural("agrupar", p, hoje),
    promover: (p, hoje) => estrutural("promover", p, hoje),
    arquivarArea,
    apagarArquivo,
    desfazer: (token) => desfazer.desfazer(token),
  };
}
