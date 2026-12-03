// Formato em disco: notas de grupo, Projetos e Caixa de Entrada.
import fs from "node:fs";
import path from "node:path";
import { escreveu } from "./escritas.mjs";

export const MARCA_CELULAR = "<!--celular-->";
const LINK = /^\s*[-*]\s+\[((?:\\.|[^\]\\])*)\]\(<?((?:\\.|[^)\\])*?)>?\)\s*$/;
const NUA = /^\s*(?:[-*]\s+)?(?:<)?([a-z][a-z0-9+.-]*:\/\/\S+?)(?:>)?\s*$/i;

const des = (s) => s.replace(/\\(.)/g, "$1");
const titulo = (s) => (s || "").replace(/\s+/g, " ").replace(/([\\[\]])/g, "\\$1").trim();
const url = (s) => s.replace(/([\\()])/g, "\\$1").replace(/ /g, "%20");

// Campos do serviço; o resto do frontmatter (categoria, revisar, motivo, tags do Obsidian...) é do usuário
// e volta intacto, na ordem original, em toda reescrita.
const DO_SERVICO = /^(id|cor|estado):\s*(.*)$/;

export function lerNota(texto, arquivo) {
  const nota = { arquivo, id: null, cor: "", estado: "", itens: [], resto: "", extras: [], conflito: /^(<{7}|>{7}) /m.test(texto) };
  let corpo = texto;
  const fm = texto.match(/^---\n([\s\S]*?)\n?---\n?/);
  if (fm) {
    corpo = texto.slice(fm[0].length);
    for (const l of fm[1].split("\n")) {
      const m = l.match(DO_SERVICO);
      if (m) nota[m[1]] = m[2].trim();
      else if (l.trim()) nota.extras.push(l);
    }
  }
  corpo = corpo.split(MARCA_CELULAR)[0];
  const resto = [];
  for (const linha of corpo.split("\n")) {
    if (/^> \[!\w+\] Grupo fechado/.test(linha)) continue;
    const m = linha.match(LINK);
    if (m) { nota.itens.push({ titulo: des(m[1]), url: des(m[2]) }); continue; }
    const n = linha.match(NUA);
    if (n) { nota.itens.push({ titulo: "", url: n[1] }); continue; }
    if (linha.trim()) resto.push(linha);
  }
  nota.resto = resto.join("\n");
  return nota;
}

export function escreverNota(n, celular = []) {
  const fm = [`id: ${n.id}`];
  if (n.cor) fm.push(`cor: ${n.cor}`);
  if (n.estado) fm.push(`estado: ${n.estado}`);
  fm.push(...(n.extras ?? []));
  const partes = [`---\n${fm.join("\n")}\n---`];
  // No Windows o grupo aberto para receber a edição continua aberto (ver servico.mjs).
  if (n.estado === "fechado") partes.push(process.platform === "win32"
    ? "> [!info] Grupo fechado neste PC. Edições aqui abrem o grupo e são aplicadas; ele continua aberto."
    : "> [!info] Grupo fechado neste PC. Edições aqui abrem o grupo, são aplicadas e ele fecha de novo.");
  if (n.itens.length) partes.push(n.itens.map(linha).join("\n"));
  if (n.resto) partes.push(n.resto);
  if (celular.length) {
    partes.push(MARCA_CELULAR);
    for (const d of celular) partes.push(`## 📱 ${d.nome}\n${d.tabs.map(linha).join("\n")}`);
  }
  return partes.join("\n\n") + "\n";
}

/** Valor de um campo simples (`chave: valor`) do frontmatter do usuário, ou "" se ausente. */
export function campo(nota, chave) {
  const l = (nota.extras ?? []).find((x) => x.startsWith(`${chave}:`));
  return l ? l.slice(chave.length + 1).trim() : "";
}

/** Nota com campos simples trocados no lugar (ou acrescentados no fim); valor null remove o campo. */
export function comCampos(nota, campos) {
  const extras = [...(nota.extras ?? [])];
  for (const [chave, valor] of Object.entries(campos)) {
    const i = extras.findIndex((x) => x.startsWith(`${chave}:`));
    if (valor == null) { if (i >= 0) extras.splice(i, 1); continue; }
    if (i >= 0) extras[i] = `${chave}: ${valor}`;
    else extras.push(`${chave}: ${valor}`);
  }
  return { ...nota, extras };
}

// Notas do usuário sobre o grupo (Quests > foco), numa seção própria. Cada linha tem data na frente, então
// nunca casa com LINK nem NUA: o ciclo a trata como texto livre (`resto`) e a preserva.
const SECAO_NOTAS = "## Notas";
const LINHA_NOTA = /^- (\d{4}-\d{2}-\d{2} \d{2}:\d{2}) (.+)$/;

/** Notas da seção "## Notas", na ordem do arquivo. */
export function notasDoGrupo(nota) {
  const ls = nota.resto.split("\n");
  const i = ls.indexOf(SECAO_NOTAS);
  if (i < 0) return [];
  const notas = [];
  for (const l of ls.slice(i + 1)) {
    if (l.startsWith("#")) break;
    const m = l.match(LINHA_NOTA);
    if (m) notas.push({ quando: m[1], texto: m[2] });
  }
  return notas;
}

/** Nota com mais uma linha `- AAAA-MM-DD HH:mm texto` no fim da seção "## Notas" (criada se faltar). */
export function comNotaDoGrupo(nota, texto, quando) {
  const linhaNova = `- ${quando} ${texto.replace(/\s+/g, " ").trim()}`;
  const ls = nota.resto ? nota.resto.split("\n") : [];
  const i = ls.indexOf(SECAO_NOTAS);
  if (i < 0) return { ...nota, resto: [...ls, SECAO_NOTAS, linhaNova].join("\n") };
  let fim = i + 1;
  while (fim < ls.length && !ls[fim].startsWith("#")) fim++;
  ls.splice(fim, 0, linhaNova);
  return { ...nota, resto: ls.join("\n") };
}

const linha = (i) => `- [${titulo(i.titulo) || titulo(i.url)}](${url(i.url)})`;

// No Windows, trocar um arquivo aberto por outro processo (Obsidian, antivírus, indexador) falha por alguns
// instantes com EPERM/EBUSY/EACCES. Tenta de novo e, se continuar preso, escreve direto no arquivo.
const PRESO = new Set(["EPERM", "EBUSY", "EACCES"]);
const pausa = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

export function gravar(arquivo, texto) {
  try { if (fs.readFileSync(arquivo, "utf8") === texto) return false; } catch {}
  const tmp = path.join(path.dirname(arquivo), `.${path.basename(arquivo)}.tmp`);
  fs.writeFileSync(tmp, texto);
  for (let tentativa = 0; ; tentativa++) {
    try { fs.renameSync(tmp, arquivo); escreveu(arquivo); return true; } catch (e) {
      if (!PRESO.has(e.code)) throw e;
      if (tentativa < 10) { pausa(100); continue; }
      fs.writeFileSync(arquivo, texto);
      fs.rmSync(tmp, { force: true });
      escreveu(arquivo);
      return true;
    }
  }
}

// Projetos: a tarefa é a linha com checkbox que aponta para a nota, em qualquer forma de link.
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const refere = (nome) => {
  const alt = [esc(nome), esc(encodeURI(nome))].join("|");
  return new RegExp(`(?:\\[\\[|/|\\]\\()(?:${alt})(?:\\.md)?(?:\\]\\]|\\||\\))`);
};

export function statusTarefa(projetos, nome) {
  const r = refere(nome);
  for (const l of projetos.split("\n")) {
    const m = l.match(/^\s*- \[(.)\]/);
    if (m && r.test(l)) return m[1];
  }
  return null;
}

export const linkNota = (pasta, nome) => `[[${pasta}/${nome}|${nome}]]`;

// Marcador antes do link da tarefa: mostra no Obsidian o que o serviço viu no navegador no último ciclo.
export const MARCA_ESTADO = { aberto: "🟢", fechado: "⚪" };
// Posição no ranking de prioridade. Não é "#3": o plugin Tasks leria como tag, e as tags do vault
// identificam épicos (as skills escolhem épico por tag).
export const MARCA_RANKING = "🏅";
const MARCAS = new RegExp(`(?:${Object.values(MARCA_ESTADO).join("|")}|${MARCA_RANKING}\\d+)\\s*`, "gu");

/** Põe 🟢/⚪ antes do link de cada tarefa de grupo; `estados` mapeia nome da nota → "aberto" | "fechado". */
/** `estados` e `ranking` por nome de nota; marca só quem tem estado (🟢/⚪) e posição (🏅3). */
export function marcarEstados(projetos, pasta, estados, ranking = {}) {
  const alvo = new RegExp(`^(\\s*- \\[.\\] )(.*?)(\\[\\[${esc(pasta)}/([^|\\]]+?)(?:\\.md)?(?:\\|[^\\]]*)?\\]\\].*)$`);
  return projetos.split("\n").map((l) => {
    const m = l.match(alvo);
    if (!m) return l;
    const marcas = [MARCA_ESTADO[estados[m[4]]], ranking[m[4]] && `${MARCA_RANKING}${ranking[m[4]]}`].filter(Boolean);
    const antes = m[2].replace(MARCAS, "");
    return `${m[1]}${antes}${marcas.map((x) => `${x} `).join("")}${m[3]}`;
  }).join("\n");
}

export function adicionarTarefas(projetos, pasta, nomes, secao = "### 📋️ Sem Categoria") {
  if (!nomes.length) return projetos;
  const novas = nomes.map((n) => `- [ ] ${linkNota(pasta, n)}`).join("\n");
  const ls = projetos.split("\n");
  const i = ls.findIndex((l) => l.trim() === secao);
  if (i < 0) return `${projetos.replace(/\n*$/, "")}\n${novas}\n`;
  ls.splice(i + 1, 0, novas);
  return ls.join("\n");
}

export function renomearNaTarefa(projetos, de, para) {
  let s = projetos;
  for (const [a, b] of [[de, para], [encodeURI(de), encodeURI(para)]]) {
    s = s.replace(new RegExp(`(\\[\\[|/|\\]\\()${esc(a)}(\\.md)?(\\]\\]|\\||\\))`, "g"), `$1${b}$2$3`)
      .replace(new RegExp(`\\|${esc(a)}\\]\\]`, "g"), `|${b}]]`);
  }
  return s;
}

/** Troca o caminho da nota nos links de Projetos (`de` e `para` relativos ao vault, sem `.md`). */
export function moverNaTarefa(projetos, de, para) {
  let s = projetos;
  for (const [a, b] of [[de, para], [encodeURI(de), encodeURI(para)]]) {
    s = s.replace(new RegExp(`(\\[\\[|\\]\\()${esc(a)}(\\.md)?(\\]\\]|\\||#|\\))`, "g"), `$1${b}$2$3`);
  }
  return s;
}

/** Marca como concluída (com ✅ data) a tarefa aberta que aponta para `caminho` (relativo ao vault, sem `.md`). */
export function concluirTarefa(projetos, caminho, data) {
  const r = new RegExp(`\\[\\[${esc(caminho)}(?:\\.md)?(?:\\]\\]|\\|)`);
  return projetos.split("\n").map((l) => {
    const m = l.match(/^(\s*- \[)[ /](\].*?)\s*$/);
    return m && r.test(l) ? `${m[1]}x${m[2]} ✅ ${data}` : l;
  }).join("\n");
}

/**
 * Troca o status `de` (ex.: " ") por `para` (ex.: "/") na tarefa que aponta para `caminho` (relativo ao vault,
 * sem `.md`). Grupo excluído no Brave vira `[/]` (espera a confirmação na nova aba); "manter" volta a `[ ]`.
 */
export function mudarStatus(projetos, caminho, de, para) {
  const r = new RegExp(`\\[\\[${esc(caminho)}(?:\\.md)?(?:\\]\\]|\\|)`);
  return projetos.split("\n").map((l) => {
    const m = l.match(/^(\s*- \[)(.)(\].*)$/);
    return m && m[2] === de && r.test(l) ? `${m[1]}${para}${m[3]}` : l;
  }).join("\n");
}

/** Acrescenta avisos em "Para categorizar"; devolve null se o processar-inbox estiver rodando. */
export function acrescentarCaixa(caixa, avisos) {
  const fase = caixa.match(/^processar-inbox:\s*(\S+)/m)?.[1] ?? "idle";
  if (fase !== "idle") return null;
  const ls = caixa.split("\n");
  const novas = [...new Set(avisos.map((a) => `- ${a}`))].filter((a) => !ls.includes(a)).join("\n");
  if (!novas) return caixa;
  const i = ls.findIndex((l) => l.startsWith("## 🗂️ Para categorizar"));
  if (i < 0) return `${caixa.replace(/\n*$/, "")}\n${novas}\n`;
  let j = i + 1;
  while (j < ls.length && !/^(## |```)/.test(ls[j])) j++;
  while (j > i + 1 && !ls[j - 1].trim()) j--;
  ls.splice(j, 0, novas);
  return ls.join("\n");
}
