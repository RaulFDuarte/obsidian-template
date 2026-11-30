#!/usr/bin/env node
// Liga a extensão às notas. Só a extensão (origem fixa) pode conectar: páginas web também alcançam localhost.
import { execFile } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { WebSocketServer } from "ws";
import { lerLoja, pastaPerfil } from "./loja.mjs";
import { SOLTAS, gerenciada, nomeArquivo, planejar } from "./modelo.mjs";
import { acrescentarCaixa, adicionarTarefas, campo, comCampos, comNotaDoGrupo, escreverNota, gravar, lerNota, concluirTarefa, marcarEstados, moverNaTarefa, renomearNaTarefa, statusTarefa } from "./notas.mjs";
import { ativa, gravarConfig, lerConfig, lerConfigEnviada } from "./config.mjs";
import { lerAcao } from "./fontes/base.mjs";
import { criarFoco, rankings } from "./fontes/backlog.mjs";
import { criarAgenda } from "./fontes/agenda.mjs";
import { criarDodia } from "./fontes/dodia.mjs";
import { criarMissoes, projetosJs } from "./fontes/missoes.mjs";
import { criarRotina } from "./fontes/rotina.mjs";
import { criarYoutube } from "./fontes/youtube.mjs";

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const VAULT = process.env.FLOW_BRAVE_VAULT ?? path.resolve(AQUI, "../..");
const PORTA = Number(process.env.FLOW_BRAVE_PORTA ?? 47291);
const PRATICA = path.join(VAULT, "Prática");
const REL = "Prática/Tarefas/Brave";
const PASTA = path.join(VAULT, REL);
// Notas de grupos apagados no navegador saem da pasta viva: ficam como registro, fora da sincronização.
const REL_ARQUIVO = "Arquivo/Brave";
const PASTA_ARQUIVO = path.join(VAULT, REL_ARQUIVO);
const PROJETOS = path.join(PRATICA, "Projetos.md");
const CAIXA = path.join(PRATICA, "Caixa de Entrada.md");
const hashVault = crypto.createHash("sha1").update(VAULT).digest("hex").slice(0, 10);
const WINDOWS = process.platform === "win32";
const BASE_ESTADO = WINDOWS
  ? process.env.LOCALAPPDATA ?? path.join(os.homedir(), "AppData", "Local")
  : process.env.XDG_STATE_HOME ?? path.join(os.homedir(), ".local/state");
const ESTADO = path.join(BASE_ESTADO, "flow-brave", `${hashVault}.json`);
// Fora do ESTADO de propósito: aquele é refeito do zero a cada ciclo pelo planejar.
const TOCADOS = path.join(BASE_ESTADO, "flow-brave", `${hashVault}-tocados.json`);
const FOCO = path.join(BASE_ESTADO, "flow-brave", `${hashVault}-foco.json`);
const YOUTUBE = path.join(BASE_ESTADO, "flow-brave", `${hashVault}-youtube.json`);
const ROTINA = path.join(BASE_ESTADO, "flow-brave", `${hashVault}-rotina.json`);
const MISSOES = path.join(BASE_ESTADO, "flow-brave", `${hashVault}-missoes.json`);
const SEGUIDOS = path.join(BASE_ESTADO, "flow-brave", `${hashVault}-seguidos.json`);
// Endereços das leituras do dia; os testes apontam para um servidor local.
const URLS_DODIA = {
  wikipedia: process.env.FLOW_BRAVE_WIKIPEDIA ?? "https://{idioma}.wikipedia.org/api/rest_v1/feed/featured/{data}",
  leetcode: process.env.FLOW_BRAVE_LEETCODE ?? "https://leetcode.com/graphql",
};
// Removidos do "Assistir mais tarde" pelo Quests: registro só de leitura, fora da pasta sincronizada.
const NOTA_YOUTUBE = path.join(PRATICA, "Tarefas", "YouTube WL.md");
const NOTA_ROTINAS = path.join(PRATICA, "Rotinas.md");
const HISTORICO_ROTINAS = path.join(VAULT, "Recursos", "Rotinas", "historico.csv");
const CONFIG = path.join(VAULT, ".agents", "flow.config.json");
const PERFIL = pastaPerfil();

const manifesto = JSON.parse(fs.readFileSync(path.join(AQUI, "extension/manifest.json"), "utf8"));
const idExtensao = [...crypto.createHash("sha256").update(Buffer.from(manifesto.key, "base64")).digest().subarray(0, 16)]
  .map((b) => String.fromCharCode(97 + (b >> 4)) + String.fromCharCode(97 + (b & 15))).join("");
const ORIGEM = `chrome-extension://${idExtensao}`;

fs.mkdirSync(PASTA, { recursive: true });
fs.mkdirSync(path.dirname(ESTADO), { recursive: true });

const ler = (f, d = "") => { try { return fs.readFileSync(f, "utf8"); } catch { return d; } };
const lerEstado = () => { try { return JSON.parse(fs.readFileSync(ESTADO, "utf8")); } catch { return { grupos: {}, soltas: { itens: [] }, avisos: [] }; } };
const novoId = () => crypto.randomUUID().slice(0, 8);


const esperaAbrir = new Map(); // título > quando pode tentar de novo
const fechadoHaPouco = new Map(); // título > até quando um pedido de fechar é repetido

// Mesmo contrato nos dois sistemas: argumentos `abrir|fechar <título>`, resposta JSON {ok, motivo}.
const [EXEC_INTERFACE, ARGS_INTERFACE] = WINDOWS
  ? ["powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", path.join(AQUI, "interface.ps1")]]
  : ["python3", ["-W", "ignore", path.join(AQUI, "interface.py")]];

function interface_(acao, titulo) {
  return new Promise((ok) => {
    execFile(EXEC_INTERFACE, [...ARGS_INTERFACE, acao, titulo], { timeout: 90000, windowsHide: true }, (erro, saida) => {
      try { ok(JSON.parse(saida)); } catch { ok({ ok: false, motivo: erro?.message ?? "sem resposta" }); }
    });
  });
}

async function acionarInterface(plano) {
  // No Windows, fechar depende de clicar no cabeçalho do grupo, que costuma estar fora da tela:
  // o grupo editado fica aberto, sem aviso.
  for (const titulo of WINDOWS ? [] : plano.fecharUi) {
    await new Promise((r) => setTimeout(r, 5000)); // a aba criada precisa chegar a carregar para entrar no grupo salvo
    const r = await interface_("fechar", titulo);
    if (r.ok) fechadoHaPouco.set(titulo, Date.now() + 60000);
    // Um ciclo que rodou durante a espera pede o mesmo fechamento de novo: sem cabeçalho, é que já fechou.
    else if (Date.now() >= (fechadoHaPouco.get(titulo) ?? 0)) console.warn(`Brave: não consegui fechar o grupo "${titulo}" depois de editá-lo (${r.motivo}).`);
  }
  const titulo = plano.abrir[0]; // um por vez, para mexer o mínimo na janela
  if (!titulo) return;
  const r = await interface_("abrir", titulo);
  esperaAbrir.set(titulo, Date.now() + (r.ok ? 15000 : 600000));
  if (!r.ok) console.warn(`Brave: edição do grupo fechado "${titulo}" continua pendente (${r.motivo}).`);
}

/** Link clicado cuja URL está num grupo fechado: abre o grupo e leva até a aba. Sem grupo, a aba nova fica como está. */
async function abrirPorLink({ tabId, url }) {
  const { notas } = lerNotas();
  const bases = lerEstado().grupos ?? {};
  const fechados = Object.values(bases).filter((b) => b.estado === "fechado");
  const nota = notas.find((n) => n.estado === "fechado" && n.itens.some((i) => i.url === url));
  const titulo = nota && (bases[nota.id]?.titulo ?? nota.arquivo);
  console.log(`link: ${titulo ? `grupo fechado "${titulo}"` : "fora de grupo fechado"} (${url})`);
  if (!titulo || fechados.filter((b) => b.titulo === titulo).length > 1) return;
  const r = await interface_("abrir", titulo);
  if (!r.ok) return console.error(`link não abriu "${titulo}": ${r.motivo}`);
  esperaAbrir.set(titulo, Date.now() + 15000);
  conexao?.send(JSON.stringify({ tipo: "focar", tabId, url }));
}

// "Última vez tocado" por id de nota: o mtime não serve sozinho porque o serviço reescreve notas sem o usuário mexer.
let tocados = (() => { try { return JSON.parse(fs.readFileSync(TOCADOS, "utf8")); } catch { return {}; } })();
function tocar(id, forcar = false, agora = Date.now()) {
  if (!forcar && agora - (tocados[id] ?? 0) < 60000) return; // ativar abas é frequente; um registro por minuto basta
  tocados = { ...tocados, [id]: agora };
  try { gravar(TOCADOS, JSON.stringify(tocados)); } catch (e) { console.error("tocados:", e.message); }
}
const idDoGrupo = (groupId) => Object.entries(lerEstado().grupos ?? {}).find(([, b]) => b.groupId === groupId)?.[0];

function pedirExtensao(m, ms = 30000) {
  if (!conexao) return Promise.resolve({ ok: false, motivo: "extensão desconectada" });
  return new Promise((ok) => {
    const id = ++seq;
    const t = setTimeout(() => { esperando.delete(id); ok({ ok: false, motivo: "sem resposta da extensão" }); }, ms);
    esperando.set(id, (r) => { clearTimeout(t); ok(r); });
    conexao.send(JSON.stringify({ ...m, id }));
  });
}

/** Leva até o grupo: foca se aberto; se fechado, abre pelo botão do Brave (como o clique em link) e foca. */
async function irAoGrupo(id) {
  const base = lerEstado().grupos?.[id];
  if (!base) return { ok: false, motivo: "grupo ainda não sincronizado" };
  if (base.estado === "aberto" && base.groupId != null) return pedirExtensao({ tipo: "focarGrupo", groupId: base.groupId });
  if (base.estado !== "fechado") return { ok: false, motivo: `grupo ${base.estado}` };
  const repetidos = Object.values(lerEstado().grupos ?? {}).filter((b) => b.estado === "fechado" && b.titulo === base.titulo);
  if (repetidos.length > 1) return { ok: false, motivo: `há mais de um grupo "${base.titulo}"` };
  const r = await interface_("abrir", base.titulo);
  if (!r.ok) return { ok: false, motivo: r.motivo };
  esperaAbrir.set(base.titulo, Date.now() + 15000);
  const url = base.itens[0]?.url;
  return url ? pedirExtensao({ tipo: "focar", url }) : { ok: true };
}

/**
 * Lê, muda e grava a nota numa só fatia síncrona, fora do ciclo: o ciclo lê as notas antes de esperar o
 * navegador e grava depois, então uma escrita no meio seria sobrescrita. Devolve false se a nota sumiu.
 */
async function mudarNotas(mudancas) {
  while (rodando) await new Promise((r) => setTimeout(r, 100));
  const notas = lerNotas().notas;
  let feitas = 0;
  for (const [id, mudar] of Object.entries(mudancas)) {
    const nota = notas.find((n) => n.id === id);
    if (!nota || nota.conflito) continue;
    gravar(path.join(PASTA, `${nota.arquivo}.md`), escreverNota(mudar(nota)));
    feitas++;
  }
  return feitas;
}
const mudarNota = async (id, campos) => (await mudarNotas({ [id]: (n) => comCampos(n, campos) })) === 1;

// --- Foco: um grupo por vez, com timer. Fica aqui (e não na página) porque o badge, o popup e todas as
// novas abas precisam concordar, e só o ciclo vê o grupo ser fechado à mão.
let foco = (() => { try { return JSON.parse(fs.readFileSync(FOCO, "utf8")); } catch { return null; } })();
const focoPublico = () => foco && { id: foco.id, titulo: foco.titulo, desde: foco.desde };
function mudarFoco(novo) {
  foco = novo;
  try { novo ? gravar(FOCO, JSON.stringify(novo)) : fs.rmSync(FOCO, { force: true }); } catch (e) { console.error("foco:", e.message); }
  conexao?.send(JSON.stringify({ tipo: "foco", foco: focoPublico() }));
}

/** Encerra o foco: brain.fm pausa e o grupo fecha salvo (nunca apagado). `fechar` = false quando ele já fechou. */
async function encerrarFoco(fechar) {
  const atual = foco;
  if (!atual) return { ok: true, avisos: [] };
  mudarFoco(null);
  console.log(`foco encerrado: "${atual.titulo}"${fechar ? "" : " (grupo fechado no Brave)"}`);
  const avisos = [];
  const base = lerEstado().grupos?.[atual.id];
  const [som, grupo] = await Promise.all([
    pedirExtensao({ tipo: "brainfmPausar" }),
    fechar && base?.estado === "aberto" ? fecharGrupo(base.titulo) : { ok: true },
  ]);
  if (!som.ok) avisos.push(`brain.fm: ${som.motivo}.`);
  if (!grupo.ok) avisos.push(`Não consegui fechar o grupo (${grupo.motivo}).`);
  return { ok: true, avisos };
}

async function fecharGrupo(titulo) {
  if (WINDOWS) return { ok: false, motivo: "no Windows o grupo só fecha pelo cabeçalho; feche à mão" };
  const r = await interface_("fechar", titulo);
  // Fechar salvo não é apagar: o ciclo lê o grupo como "fechado" e mantém nota e tarefa.
  if (r.ok) esperaAbrir.set(titulo, Date.now() + 15000);
  return r;
}

/** Depois do ciclo: o grupo em foco já apareceu aberto e agora não está mais, então foi fechado à mão. */
function conferirFoco(grupos) {
  if (!foco) return;
  const aberto = grupos[foco.id]?.estado === "aberto";
  if (aberto && !foco.visto) mudarFoco({ ...foco, visto: true });
  else if (!aberto && foco.visto) encerrarFoco(false).catch((e) => console.error("foco:", e));
}

/** Extensão que ainda roda um service worker antigo: ela ignora os pedidos novos, sem erro nenhum. */
function extensaoDesatualizada() {
  if (!conexao || versaoExtensao === null || versaoExtensao === manifesto.version) return null;
  return `A extensão no Brave está desatualizada (${versaoExtensao}; a atual é ${manifesto.version}). Recarregue-a em brave://extensions.`;
}

const agoraLocal = () => { const d = new Date(); return `${hoje()} ${d.toTimeString().slice(0, 5)}`; };

// --- Fontes da nova aba (Quests): uma por seção, mais o foco. O que mexe no Brave fica aqui e chega a elas
// como funções; os dados e a validação das ações ficam em fontes/.

/** Abrir é o contrário de fugir da tarefa: zera a escada de adiamentos, inicia o foco e o brain.fm. */
async function abrirItem(id) {
  tocar(id, true);
  await mudarNota(id, { revisar: null, adiamentos: null });
  const nota = lerNotas().notas.find((n) => n.id === id);
  mudarFoco({ id, titulo: nota?.arquivo ?? id, desde: new Date().toISOString(), visto: false });
  const [grupo, som] = await Promise.all([irAoGrupo(id), pedirExtensao({ tipo: "brainfm" }, 40000)]);
  const avisos = [];
  if (!grupo.ok) avisos.push(`Não consegui abrir o grupo (${grupo.motivo}).`);
  if (!som.ok) avisos.push(`brain.fm: ${som.motivo}.`);
  return { ok: true, avisos };
}

/**
 * Muda Projetos numa só fatia, fora do ciclo (como mudarNotas): `mudar(texto)` devolve o texto novo, ou
 * null quando não achou o que mudar. Devolve se gravou.
 */
async function mudarProjetos(mudar) {
  while (rodando) await new Promise((r) => setTimeout(r, 100));
  const novo = mudar(ler(PROJETOS));
  if (novo === null) return false;
  gravar(PROJETOS, novo);
  agendar(1000);
  return true;
}

/**
 * Tarefa sem data que vira grupo: a linha do Projetos passa a ser a do grupo (o texto vai para a nota), a
 * nota nasce com uma aba só, a página da missão (a nova aba em foco nela), e o grupo entra em foco quando o
 * ciclo terminar de criá-lo.
 */
async function criarGrupoDaTarefa(tarefa) {
  const usados = new Set(lerNotas().notas.map((n) => n.arquivo.toLowerCase()));
  const nome = nomeArquivo(tarefa.titulo.length > 60 ? `${tarefa.titulo.slice(0, 60).replace(/\s+\S*$/, "")}…` : tarefa.titulo, usados);
  const id = novoId();
  const mudou = await mudarProjetos((p) => projetosJs.tarefaParaGrupo(p, tarefa.id, REL, nome));
  if (!mudou) return { ok: false, motivo: "tarefa não encontrada no Projetos" };
  const extras = tarefa.categoria ? [`categoria: ${tarefa.categoria}`] : [];
  gravar(path.join(PASTA, `${nome}.md`), escreverNota({
    id, cor: "", estado: "", extras,
    itens: [{ titulo: "Missão", url: `${ORIGEM}/quests/index.html?missao=${id}` }],
    resto: tarefa.titulo === nome ? "" : tarefa.titulo,
  }));
  console.log(`missão: tarefa "${tarefa.titulo}" virou o grupo "${nome}"`);
  agendar(0);
  // Pronto quando o Brave já o tem: fechado, ou aberto com o groupId conhecido (antes disso, focar falha).
  const pronto = () => { const g = lerEstado().grupos?.[id]; return g && (g.estado === "fechado" || g.groupId != null); };
  for (let i = 0; i < 60 && !pronto(); i++) await new Promise((r) => setTimeout(r, 500));
  if (!pronto()) return { ok: false, motivo: "o grupo novo não apareceu no Brave" };
  return abrirItem(id);
}

const FONTES = Object.fromEntries([
  criarFoco({
    foco: focoPublico,
    encerrar: () => encerrarFoco(true),
    async irAoGrupo(id) {
      const r = await irAoGrupo(id);
      return { ok: true, avisos: r.ok ? [] : [`Não consegui abrir o grupo (${r.motivo}).`] };
    },
  }),
  criarMissoes({
    notas: () => lerNotas().notas,
    tocados: () => tocados,
    mtime: (n) => { try { return fs.statSync(path.join(PASTA, `${n.arquivo}.md`)).mtimeMs; } catch { return Date.now(); } },
    projetos: () => ler(PROJETOS),
    mudarProjetos,
    estado: MISSOES,
    hoje: () => hoje(),
    abrirGrupo: abrirItem,
    criarGrupo: criarGrupoDaTarefa,
    async adiarGrupo({ id, revisar, adiamentos }) {
      // Adiar não é mexer: sem registro, guarda o mtime de antes, senão a escrita da nota zeraria o "parado há".
      const nota = tocados[id] == null && lerNotas().notas.find((n) => n.id === id);
      if (nota) tocar(id, true, fs.statSync(path.join(PASTA, `${nota.arquivo}.md`)).mtimeMs);
      const ok = await mudarNota(id, { revisar, adiamentos });
      return ok ? { ok: true } : { ok: false, motivo: "nota não encontrada" };
    },
    async notaGrupo({ id, texto }) {
      const ok = (await mudarNotas({ [id]: (n) => comNotaDoGrupo(n, texto, agoraLocal()) })) === 1;
      return ok ? { ok: true } : { ok: false, motivo: "nota não encontrada" };
    },
    async priorizarGrupos({ prioridades }) {
      const feitas = await mudarNotas(Object.fromEntries(Object.entries(prioridades).map(([id, p]) => [id, (n) => comCampos(n, { prioridade: p })])));
      agendar(0); // o ciclo atualiza `ranking:` e o 🏅 de Projetos agora, não em até um minuto
      return { ok: feitas > 0, avisos: [] };
    },
  }),
  criarAgenda({ projetos: () => ler(PROJETOS), mudarProjetos, notas: () => lerNotas().notas, hoje: () => hoje() }),
  criarYoutube({
    pedirExtensao: (m, ms) => pedirExtensao(m, ms),
    conectado: () => !!conexao,
    desatualizada: extensaoDesatualizada,
    cache: YOUTUBE,
    registro: NOTA_YOUTUBE,
    agoraLocal,
    canais: () => lerConfig(CONFIG).canais,
    cacheSeguidos: SEGUIDOS,
  }),
  criarRotina({
    nota: NOTA_ROTINAS,
    historico: HISTORICO_ROTINAS,
    estado: ROTINA,
    hoje: () => hoje(),
    hora: () => new Date().toTimeString().slice(0, 5),
  }),
  criarDodia({ hoje: () => hoje(), feeds: () => lerConfig(CONFIG).feeds, urls: URLS_DODIA }),
].map((f) => [f.id, f]));

// Seção da nova aba (a que se liga e desliga na config) de cada fonte. O foco não se desliga.
const SECAO_DA_FONTE = { rotina: "hoje", agenda: "hoje", missoes: "missoes", youtube: "youtube", dodia: "dodia" };

/** Fonte de uma rota, se existe e não foi desligada na config. O foco não se desliga. */
function fonteAtiva(id) {
  const f = Object.hasOwn(FONTES, id) ? FONTES[id] : null;
  return f && (id === "foco" || ativa(lerConfig(CONFIG), SECAO_DA_FONTE[id])) ? f : null;
}

/** Nome livre em `pasta`: o próprio, ou com sufixo " (2)", " (3)"... */
function nomeLivre(pasta, nome) {
  let n = nome;
  for (let i = 2; fs.existsSync(path.join(pasta, `${n}.md`)); i++) n = `${nome} (${i})`;
  return n;
}

const hoje = () => new Date().toLocaleDateString("sv-SE"); // YYYY-MM-DD local

/**
 * A nota acompanha o status da tarefa. Vai para Arquivo/Brave quando o grupo foi apagado no navegador
 * (a tarefa é concluída) ou quando a tarefa foi concluída e o grupo já não existe. O grupo é esquecido
 * no estado: fora da pasta, o próximo ciclo não vê nada a fazer. Devolve Projetos com os links no novo lugar.
 */
function arquivar(plano, projetos) {
  let p = projetos;
  for (const n of plano.grava.filter((x) => x.estado === "apagado" || (x.estado === "concluido" && x.semGrupo))) {
    const origem = path.join(PASTA, `${n.arquivo}.md`);
    if (!fs.existsSync(origem)) continue;
    fs.mkdirSync(PASTA_ARQUIVO, { recursive: true });
    const nome = nomeLivre(PASTA_ARQUIVO, n.arquivo);
    try { fs.renameSync(origem, path.join(PASTA_ARQUIVO, `${nome}.md`)); } catch (e) {
      console.error(`não consegui arquivar "${n.arquivo}": ${e.message}`);
      continue;
    }
    delete plano.novoEstado.grupos[n.id];
    p = moverNaTarefa(p, `${REL}/${n.arquivo}`, `${REL_ARQUIVO}/${nome}`);
    if (n.estado === "apagado") p = concluirTarefa(p, `${REL_ARQUIVO}/${nome}`, hoje());
    console.log(`arquivada: "${n.arquivo}" -> ${REL_ARQUIVO}/${nome}`);
  }
  return p;
}

/** Linhas de Projetos que apontam para o arquivo; o resto não deve decidir o status das notas vivas. */
const linhasArquivo = (projetos, sim) =>
  projetos.split("\n").filter((l) => l.includes(`[[${REL_ARQUIVO}/`) === sim).join("\n");

/**
 * Tarefa reaberta de nota arquivada: a nota volta para a pasta como nota nova (sem `estado`),
 * e o ciclo cria o grupo a partir dela. Grava Projetos com o link de volta.
 */
function restaurarArquivados(projetos) {
  let p = projetos;
  const arquivo = linhasArquivo(projetos, true);
  let arquivos = [];
  try { arquivos = fs.readdirSync(PASTA_ARQUIVO).filter((f) => f.endsWith(".md") && !f.startsWith(".")); } catch { return p; }
  for (const f of arquivos) {
    const nome = f.slice(0, -3);
    const st = statusTarefa(arquivo, nome);
    if (st !== " " && st !== "/") continue;
    const origem = path.join(PASTA_ARQUIVO, f);
    const nota = lerNota(ler(origem), nome);
    if (nota.conflito) continue;
    const destino = nomeLivre(PASTA, nome);
    try {
      gravar(path.join(PASTA, `${destino}.md`), escreverNota({ ...nota, id: nota.id || novoId(), estado: "" }));
      fs.rmSync(origem);
    } catch (e) {
      console.error(`não consegui restaurar "${nome}": ${e.message}`);
      continue;
    }
    p = moverNaTarefa(p, `${REL_ARQUIVO}/${nome}`, `${REL}/${destino}`);
    console.log(`restaurada: "${nome}" -> ${REL}/${destino}`);
  }
  if (p !== projetos) gravar(PROJETOS, p);
  return p;
}

// Versão do service worker conectado: null até o primeiro estado (desconhecida, então não bloqueia nada).
let versaoExtensao = null;
let conexao = null, snap = null, rodando = false, pendente = false, seq = 0;
const esperando = new Map();

/**
 * Mantém `ranking:` nas notas comparadas (a fonte de verdade é `prioridade:`, o Elo) e devolve a posição
 * por nome de nota, para o 🏅 de Projetos. Só grava as notas cuja posição mudou: cada gravação vira um
 * commit do obsidian-git. Roda dentro do ciclo, depois das gravações dele.
 */
function sincronizarRankings() {
  const { notas } = lerNotas();
  const posicao = rankings(notas);
  const porArquivo = {};
  for (const n of notas) {
    if (n.conflito) continue;
    const r = posicao.get(n.id);
    if (r) porArquivo[n.arquivo] = r;
    const atual = campo(n, "ranking");
    if (atual === (r ? String(r) : "")) continue;
    gravar(path.join(PASTA, `${n.arquivo}.md`), escreverNota(comCampos(n, { ranking: r ?? null })));
  }
  return porArquivo;
}

function lerNotas() {
  const notas = [];
  let soltas = null, conflito = false;
  for (const f of fs.readdirSync(PASTA)) {
    if (!f.endsWith(".md") || f.startsWith(".")) continue;
    const nome = f.slice(0, -3), n = lerNota(ler(path.join(PASTA, f)), nome);
    conflito ||= n.conflito; // merge do git em andamento: esperar resolver
    if (nome === SOLTAS) soltas = n;
    else { n.id ||= novoId(); notas.push(n); }
  }
  return { notas, soltas, conflito };
}

function enviarComando(comando) {
  return new Promise((ok, erro) => {
    const id = ++seq;
    const t = setTimeout(() => { esperando.delete(id); erro(new Error("sem resposta da extensão")); }, 120000);
    esperando.set(id, (r) => { clearTimeout(t); ok(r); });
    conexao.send(JSON.stringify({ tipo: "aplicar", id, comando }));
  });
}

async function ciclo() {
  if (rodando) { pendente = true; return; }
  if (!snap || !conexao) return;
  rodando = true;
  try {
    const projetos = restaurarArquivados(ler(PROJETOS));
    const { notas, soltas, conflito } = lerNotas();
    if (conflito) return console.log("notas com conflito de merge: aguardando");
    const estado = lerEstado();
    const loja = await lerLoja(PERFIL);
    const vivas = linhasArquivo(projetos, false);
    const plano = planejar({
      snap, loja, notas, soltas, estado, novoId,
      statusTarefa: (n) => statusTarefa(vivas, n),
      podeAbrir: (t) => Date.now() >= (esperaAbrir.get(t) ?? 0),
    });

    for (const i of plano.informes) console.log(i); // só informa: não exige ação, não vai para a Caixa
    const avisos = [...plano.avisos];
    if (plano.comando) {
      const r = await enviarComando(plano.comando);
      if (r.erro) throw new Error(r.erro);
      for (const u of r.falhas ?? []) {
        console.warn(`Brave: não consegui abrir ${u}.`);
        for (const b of [plano.novoEstado.soltas, ...Object.values(plano.novoEstado.grupos)]) b.itens = b.itens.filter((i) => i.url !== u);
      }
    }

    // Só depois de o navegador confirmar: comando perdido não pode virar estado acordado.
    for (const { de, para } of plano.renomeios) {
      try { fs.renameSync(path.join(PASTA, `${de}.md`), path.join(PASTA, `${para}.md`)); } catch {}
    }
    for (const n of plano.grava) gravar(path.join(PASTA, `${n.arquivo}.md`), escreverNota(n));
    const urlsLoja = new Set((loja ?? []).flatMap((g) => g.itens.map((i) => i.url)));
    const celular = (snap.dispositivos ?? []).map((d) => ({ nome: d.nome, tabs: d.tabs.filter((t) => gerenciada(t.url) && !urlsLoja.has(t.url)) })).filter((d) => d.tabs.length);
    gravar(path.join(PASTA, `${SOLTAS}.md`), escreverNota({ ...plano.soltas, id: "soltas", estado: "" }, celular));

    let p = projetos;
    for (const { de, para } of plano.renomeios) p = renomearNaTarefa(p, de, para);
    p = adicionarTarefas(p, REL, plano.novasTarefas);
    p = arquivar(plano, p);
    const estados = Object.fromEntries(Object.values(plano.novoEstado.grupos ?? {}).map((g) => [g.arquivo, g.estado]));
    p = marcarEstados(p, REL, estados, sincronizarRankings());
    p = marcarEstados(p, REL_ARQUIVO, {}); // nota arquivada não tem grupo: 🟢/⚪ de antes ficaria mentindo
    if (p !== projetos) gravar(PROJETOS, p);

    const fila = [...(estado.avisos ?? []), ...avisos];
    let restantes = fila;
    if (fila.length) {
      const c = acrescentarCaixa(ler(CAIXA), fila);
      if (c !== null) { gravar(CAIXA, c); restantes = []; }
    }
    const novo = { ...plano.novoEstado, avisos: restantes };
    if (JSON.stringify(novo) !== JSON.stringify(estado)) gravar(ESTADO, JSON.stringify(novo));
    conferirFoco(plano.novoEstado.grupos ?? {});
    await acionarInterface(plano);
    console.log(`ciclo: ${snap.tabs.length} abas, ${snap.groups.length} grupos abertos, ${loja?.length ?? "?"} no Sync, comando=${!!plano.comando}, ${plano.grava.length} notas`);
  } catch (e) {
    console.error("ciclo falhou:", e);
  } finally {
    rodando = false;
    if (pendente) { pendente = false; agendar(500); }
  }
}

let timer = null;
function agendar(ms) { clearTimeout(timer); timer = setTimeout(ciclo, ms); }

// HTTP para a página da nova aba (Quests), WebSocket para o service worker, na mesma porta e com a mesma
// regra de origem. O navegador manda Origin em fetch entre origens; sem ela (curl, outro programa), recusa.
function responder(res, status, corpo) {
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "access-control-allow-origin": ORIGEM,
    "access-control-allow-methods": "GET, POST",
    "access-control-allow-headers": "content-type",
    "access-control-allow-private-network": "true",
    vary: "origin",
  });
  res.end(corpo === undefined ? "" : JSON.stringify(corpo));
}

class CorpoGrande extends Error {}

/** Corpo JSON do pedido, ou null se não for JSON. Acima de 20 KB, recusa (413). */
async function lerCorpo(req) {
  let texto = "";
  for await (const parte of req) { texto += parte; if (texto.length > 20000) throw new CorpoGrande(); }
  try { return JSON.parse(texto); } catch { return null; }
}

const servidor = http.createServer(async (req, res) => {
  if (req.headers.origin !== ORIGEM) return responder(res, 403, { ok: false, motivo: "origem recusada" });
  if (req.method === "OPTIONS") return responder(res, 204);
  try {
    const [, rota, id] = req.url.match(/^\/(secao|acao|config)(?:\/([\w-]+))?$/) ?? [];
    if (rota === "config" && id === undefined) {
      if (req.method === "GET") return responder(res, 200, lerConfig(CONFIG));
      if (req.method === "POST") {
        const config = lerConfigEnviada(await lerCorpo(req));
        if (!config) return responder(res, 400, { ok: false, motivo: "config inválida" });
        gravarConfig(CONFIG, config);
        console.log(`config: ${config.secoes.map((s) => `${s.id}${s.ativa ? "" : " (inativa)"}`).join(", ")}`);
        return responder(res, 200, { ok: true });
      }
    }
    const fonte = id && rota !== "config" ? fonteAtiva(id) : null;
    if (id && !fonte) return responder(res, 404, { ok: false, motivo: "seção inexistente ou desativada" });
    if (rota === "secao" && req.method === "GET") return responder(res, 200, await fonte.dados());
    if (rota === "acao" && req.method === "POST") {
      const a = lerAcao(fonte, await lerCorpo(req));
      if (!a) return responder(res, 400, { ok: false, motivo: "ação inválida" });
      console.log(`nova aba: ${fonte.id} ${a.nome}${a.parametros.id ? ` ${a.parametros.id}` : ""}`);
      return responder(res, 200, await a.fazer(a.parametros));
    }
    responder(res, 404, { ok: false });
  } catch (e) {
    if (e instanceof CorpoGrande) return responder(res, 413, { ok: false });
    console.error("quests falhou:", e);
    responder(res, 500, { ok: false, motivo: "erro no serviço" });
  }
});
const wss = new WebSocketServer({ server: servidor, verifyClient: ({ origin }) => origin === ORIGEM });
servidor.listen(PORTA, "127.0.0.1", () => console.log(`ouvindo em ${PORTA}, extensão ${idExtensao}, vault ${VAULT}, perfil ${PERFIL}`));
wss.on("connection", (ws) => {
  conexao = ws;
  versaoExtensao = null;
  console.log("extensão conectada");
  ws.send(JSON.stringify({ tipo: "foco", foco: focoPublico() }));
  ws.on("close", () => { if (conexao === ws) { conexao = null; snap = null; } });
  ws.on("message", (d) => {
    const m = JSON.parse(d);
    if (m.tipo === "estado") {
      const versao = m.versao ?? "anterior a 1.3.0";
      if (versao !== versaoExtensao && versao !== manifesto.version) console.log(`extensão desatualizada no Brave (${versao}, atual ${manifesto.version}): recarregue em brave://extensions`);
      versaoExtensao = versao;
      if (!rodando) agendar(1000); else pendente = true;
      snap = m;
    } else if (m.tipo === "link") {
      abrirPorLink(m).catch((e) => console.error("link falhou:", e));
    } else if (m.tipo === "ativa") {
      const id = idDoGrupo(m.grupo);
      if (id) tocar(id);
    } else if (m.tipo === "aplicado" || m.tipo === "resposta") {
      esperando.get(m.id)?.(m);
      esperando.delete(m.id);
    }
  });
});

// Editar nota ou Projetos dispara um ciclo; escritas do próprio serviço terminam em plano vazio.
// Pastas observadas sem `recursive`: no Linux esse modo perde arquivos trocados por escrita atômica.
const interessa = (f) => f?.endsWith(".md") && !f.startsWith(".");
fs.watch(PASTA, (_, f) => { if (interessa(f)) agendar(3000); });
fs.watch(PRATICA, (_, f) => { if (f === "Projetos.md") agendar(3000); });

// Virada do dia da rotina mesmo sem nova aba aberta: o histórico não depende de usar o Brave no dia seguinte.
const virarDia = () => { try { FONTES.rotina.virarDia(); } catch (e) { console.error("rotina:", e.message); } };
virarDia();
setInterval(virarDia, 60000);
