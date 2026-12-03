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
import { acrescentarCaixa, adicionarTarefas, campo, comCampos, comNotaDoGrupo, escreverNota, gravar, lerNota, marcarEstados, moverNaTarefa, mudarStatus, renomearNaTarefa, statusTarefa } from "./notas.mjs";
import { ativa, gravarConfig, inicioDaSemana, lerConfig, lerConfigEnviada } from "./config.mjs";
import { lerAcao } from "./fontes/base.mjs";
import { criarFoco, rankings } from "./fontes/backlog.mjs";
import { criarAgenda } from "./fontes/agenda.mjs";
import { criarDodia, URLS_PADRAO as URLS_DODIA_PADRAO } from "./fontes/dodia.mjs";
import { criarMissoes, projetosJs } from "./fontes/missoes.mjs";
import { criarRotina } from "./fontes/rotina.mjs";
import { criarTempo } from "./fontes/tempo.mjs";
import { criarYoutube } from "./fontes/youtube.mjs";
import { criarProjetos } from "./fontes/projetos.mjs";
import { criarArmazemProjetosMd } from "./armazem/projetos-md.mjs";
import { criarNotas } from "./fontes/notas.mjs";
import { criarVault, mudarArquivo } from "./vault.mjs";
import { aoEscrever } from "./escritas.mjs";
import { criarSincronia } from "./sincronia.mjs";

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
// Projetos concluídos e arquivados (o "Arquivo" da nova aba), no mesmo formato do Projetos.
const ARQUIVO_PROJETOS = path.join(VAULT, "Recursos", "Arquivo.md");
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
// Endereços das leituras do dia (`FLOW_BRAVE_WIKIPEDIA`, `FLOW_BRAVE_HN`...); os testes apontam para um servidor local.
const URLS_DODIA = Object.fromEntries(Object.entries(URLS_DODIA_PADRAO).map(([id, url]) => [id, process.env[`FLOW_BRAVE_${id.toUpperCase()}`] ?? url]));
const URLS_TEMPO = {
  previsao: process.env.FLOW_BRAVE_OPENMETEO ?? "https://api.open-meteo.com/v1/forecast",
  geocoding: process.env.FLOW_BRAVE_GEOCODING ?? "https://geocoding-api.open-meteo.com/v1/search",
};
// Removidos do "Assistir mais tarde" pelo Quests: registro só de leitura, fora da pasta sincronizada.
const NOTA_YOUTUBE = path.join(PRATICA, "Tarefas", "YouTube WL.md");
const NOTA_ROTINAS = path.join(PRATICA, "Rotinas.md");
const HISTORICO_ROTINAS = path.join(VAULT, "Recursos", "Rotinas", "historico.csv");
const CONFIG = path.join(VAULT, ".agents", "flow.config.json");
// Ordem manual das tarefas em cada dia, por 🆔: a mesma do calendário do Painel no Obsidian.
const ORDEM_DO_DIA = path.join(PRATICA, ".ordem-do-dia.json");
// Segredos do projeto (token do git), fora do git: o `.gitignore` do vault os lista.
const SEGREDOS = path.join(VAULT, ".agents", "flow.secrets.json");
const PERFIL = pastaPerfil();

const manifesto = JSON.parse(fs.readFileSync(path.join(AQUI, "extension/manifest.json"), "utf8"));
const idExtensao = [...crypto.createHash("sha256").update(Buffer.from(manifesto.key, "base64")).digest().subarray(0, 16)]
  .map((b) => String.fromCharCode(97 + (b >> 4)) + String.fromCharCode(97 + (b & 15))).join("");
const ORIGEM = `chrome-extension://${idExtensao}`;
// A página de uma tarefa: a própria nova aba, que entra no grupo como a primeira aba dele (modelo.mjs).
const paginaMissao = (id) => `${ORIGEM}/quests/index.html?missao=${id}`;

fs.mkdirSync(PASTA, { recursive: true });
fs.mkdirSync(path.dirname(ESTADO), { recursive: true });

const ler = (f, d = "") => { try { return fs.readFileSync(f, "utf8"); } catch { return d; } };
const lerEstado = () => { try { return JSON.parse(fs.readFileSync(ESTADO, "utf8")); } catch { return { grupos: {}, soltas: { itens: [] }, avisos: [] }; } };
const novoId = () => crypto.randomUUID().slice(0, 8);
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));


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

/** Abre um grupo fechado pelo botão do Brave (como o clique em link). */
async function abrirFechado(base) {
  const repetidos = Object.values(lerEstado().grupos ?? {}).filter((b) => b.estado === "fechado" && b.titulo === base.titulo);
  if (repetidos.length > 1) return { ok: false, motivo: `há mais de um grupo "${base.titulo}"` };
  const r = await interface_("abrir", base.titulo);
  if (!r.ok) return { ok: false, motivo: r.motivo };
  esperaAbrir.set(base.titulo, Date.now() + 15000);
  return { ok: true };
}

/** Leva até o grupo: foca se aberto; se fechado, abre pelo botão do Brave e foca. */
async function irAoGrupo(id) {
  const base = lerEstado().grupos?.[id];
  if (!base) return { ok: false, motivo: "grupo ainda não sincronizado" };
  if (base.estado === "aberto" && base.groupId != null) return pedirExtensao({ tipo: "focarGrupo", groupId: base.groupId });
  if (base.estado !== "fechado") return { ok: false, motivo: `grupo ${base.estado}` };
  const r = await abrirFechado(base);
  if (!r.ok) return r;
  const url = base.itens[0]?.url;
  return url ? pedirExtensao({ tipo: "focar", url }) : { ok: true };
}

/**
 * Segura o ciclo enquanto `fn` muda o navegador e o vault juntos: um ciclo no meio veria só metade (um grupo
 * sem nota viraria nota nova; uma nota sem grupo, um grupo com aba extra). Ao soltar, o ciclo roda.
 */
let segurando = 0;
async function segurar(fn) {
  while (rodando) await esperar(100);
  segurando++;
  try { return await fn(); } finally { if (--segurando === 0) agendar(0); }
}

/** Espera o estado do navegador (o snap que o ciclo usa) cumprir `cond`, pedindo um novo a cada segundo. */
async function esperarSnap(cond, ms = 8000) {
  for (let fim = Date.now() + ms, i = 0; Date.now() < fim; i++) {
    if (snap && cond(snap)) return true;
    if (i % 10 === 0) conexao?.send(JSON.stringify({ tipo: "pedirEstado" }));
    await esperar(100);
  }
  return false;
}

/**
 * A aba que pede para abrir a tarefa `id`, se ela pode virar a página dela. Se já é a página de outra tarefa,
 * dentro do grupo daquela, tirá-la de lá desmancharia o outro grupo: a tarefa abre sem ela (null).
 */
function abaLivre(aba, id) {
  const t = aba == null ? null : snap?.tabs.find((x) => x.id === aba);
  return t && t.grupo !== -1 && /[?&]missao=/.test(t.url) && t.url !== paginaMissao(id) ? null : aba;
}

/** A aba `aba` já está no grupo `groupId` como a página da tarefa `id`, no estado que o ciclo vai ler. */
const adotadaNoSnap = (aba, groupId, id) => (s) => s.tabs.some((t) => t.id === aba && t.grupo === groupId && t.url === paginaMissao(id));

/**
 * A aba em que se está (a nova aba, já em modo D) vira a primeira do grupo, como a página da tarefa: nenhuma
 * aba extra é criada. Aberto, ela entra nele; fechado, o botão do Brave o abre e ela entra; excluído no Brave,
 * o grupo nasce dela de novo. Sem a aba (pedido de fora de uma aba), só leva até o grupo.
 */
async function levarAoGrupo(nota, aba) {
  if (nota.estado === "apagado") return recriarGrupo(nota, aba);
  if (aba == null) return irAoGrupo(nota.id);
  const base = lerEstado().grupos?.[nota.id];
  const url = paginaMissao(nota.id);
  if (base?.estado === "aberto" && base.groupId != null) return pedirExtensao({ tipo: "adotar", tabId: aba, url, grupo: { id: base.groupId } });
  if (base?.estado !== "fechado") return irAoGrupo(nota.id);
  const r = await abrirFechado(base);
  return r.ok ? pedirExtensao({ tipo: "adotar", tabId: aba, url, grupo: { titulo: base.titulo, esperar: true } }) : r;
}

/**
 * Grupo excluído no Brave (nota `apagado`): a nota deixa de estar apagada e a tarefa volta a `[ ]`; o ciclo
 * recria o grupo com as abas da nota, depois da aba da tarefa.
 */
async function recriarGrupo(nota, aba) {
  const titulo = lerEstado().grupos?.[nota.id]?.titulo ?? nota.arquivo;
  const reabrir = async () => {
    const atual = lerNotas().notas.find((n) => n.id === nota.id) ?? nota;
    gravar(path.join(PASTA, `${atual.arquivo}.md`), escreverNota({ ...comCampos(atual, { excluido: null }), estado: "" }));
    await mudarProjetos((p) => { const novo = mudarStatus(p, `${REL}/${atual.arquivo}`, "/", " "); return novo === p ? null : novo; });
    console.log(`tarefa: grupo excluído "${atual.arquivo}" reaberto`);
  };
  if (aba == null) {
    await segurar(reabrir);
    for (let i = 0; i < 60 && lerEstado().grupos?.[nota.id]?.groupId == null; i++) await esperar(500);
    return irAoGrupo(nota.id);
  }
  return segurar(async () => {
    const r = await pedirExtensao({ tipo: "adotar", tabId: aba, url: paginaMissao(nota.id), grupo: { titulo, cor: nota.cor || null } });
    if (!r.ok) return r;
    await reabrir();
    await esperarSnap(adotadaNoSnap(aba, r.groupId, nota.id));
    return r;
  });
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
const focoPublico = () => foco && { id: foco.id, titulo: foco.titulo, desde: foco.desde, avisos: foco.avisos ?? [] };
// De onde o foco começou (hoje só "projetos", com a tarefa): ao encerrar, a primeira nova aba volta para lá.
// Fica na memória e vale por pouco tempo: é só a ponte entre a página que encerrou e a nova aba que a substitui.
const VALE_RETORNO_MS = 20000;
let retorno = null;
const retornoPublico = () => (retorno && Date.now() < retorno.ate ? { origem: retorno.origem, titulo: retorno.titulo } : null);
function mudarFoco(novo) {
  foco = novo;
  try { novo ? gravar(FOCO, JSON.stringify(novo)) : fs.rmSync(FOCO, { force: true }); } catch (e) { console.error("foco:", e.message); }
  conexao?.send(JSON.stringify({ tipo: "foco", foco: focoPublico() }));
}

/** Encerra o foco: brain.fm pausa e o grupo fecha salvo (nunca apagado). `fechar` = false quando ele já fechou. */
async function encerrarFoco(fechar) {
  const atual = foco;
  if (!atual) return { ok: true, avisos: [] };
  retorno = atual.origem ? { origem: atual.origem, titulo: atual.titulo, ate: Date.now() + VALE_RETORNO_MS } : null;
  mudarFoco(null);
  console.log(`foco encerrado: "${atual.titulo}"${fechar ? "" : " (grupo fechado no Brave)"}`);
  const avisos = [];
  const base = fechar ? await grupoEmFoco(atual.id) : null;
  const [som, grupo] = await Promise.all([
    pedirExtensao({ tipo: "brainfmPausar" }),
    base ? encerrarGrupo(atual.id, base) : { ok: true },
  ]);
  if (!som.ok) avisos.push(`brain.fm: ${som.motivo}.`);
  if (!grupo.ok) avisos.push(`Não consegui fechar o grupo (${grupo.motivo}).`);
  return { ok: true, avisos };
}

/**
 * A base do grupo em foco, se ele está aberto no Brave (senão, null). O estado do ciclo pode estar atrasado:
 * focar um grupo fechado e encerrar logo em seguida o mostra ainda fechado, com o grupo já aberto. Então confere
 * com o navegador, que é a fonte, antes de concluir que não há o que fechar.
 */
async function grupoEmFoco(id) {
  const base = lerEstado().grupos?.[id];
  if (!base) return null;
  if (base.estado === "aberto" && base.groupId != null) return base;
  const achar = (s) => s.groups.find((g) => g.titulo === base.titulo);
  await esperarSnap((s) => !!achar(s), 3000);
  const g = snap && achar(snap);
  return g ? { ...base, estado: "aberto", groupId: g.id } : null;
}

/**
 * Encerrar: a página da tarefa sai do grupo (volta a ser uma nova aba comum) e o grupo fecha salvo. Se ela era
 * a única aba e a nota não guarda mais nada (nem nota escrita nem adiamento), desfaz tudo: o grupo some, a nota
 * é apagada (não tem conteúdo) e a linha do Projetos volta a ser a tarefa de antes. Se guarda algo, o grupo fecha
 * salvo com a página da tarefa dentro, e uma nova aba comum fica no lugar dela.
 */
async function encerrarGrupo(id, base) {
  if (base.groupId == null) return fecharGrupo(base.titulo);
  const nota = lerNotas().notas.find((n) => n.id === id);
  const url = paginaMissao(id);
  // Adiado (Adiar no foco grava o dia na nota): a nota fica, senão o adiamento sumiria junto com ela.
  const desfazer = !!nota && !nota.conflito && !nota.resto.trim() && nota.itens.every((i) => i.url === url) && !campo(nota, "revisar");
  const soltar = () => pedirExtensao({ tipo: "soltarMissao", groupId: base.groupId, url, desfazer });
  const r = !desfazer ? await soltar() : await segurar(async () => {
    const s = await soltar();
    if (s.ok && s.resultado === "desfeito") {
      desfazerGrupo(nota);
      // O ciclo não pode ver a nota sumida com o grupo ainda no snap: fecharia as abas dele.
      await esperarSnap((x) => !x.groups.some((g) => g.id === base.groupId));
    }
    return s;
  });
  if (!r.ok) return r;
  return r.resultado === "desfeito" ? { ok: true } : fecharGrupo(base.titulo);
}

/** A nota sai da pasta (apagada) e a linha do grupo no Projetos volta a ser a tarefa guardada em `tarefa:`. */
function desfazerGrupo(nota) {
  let texto = null;
  try { texto = JSON.parse(campo(nota, "tarefa") || "null"); } catch {}
  const p = projetosJs.grupoParaTarefa(ler(PROJETOS), nota.arquivo, typeof texto === "string" ? texto : null);
  if (p !== null) gravar(PROJETOS, p);
  fs.rmSync(path.join(PASTA, `${nota.arquivo}.md`), { force: true });
  console.log(`tarefa: "${nota.arquivo}" encerrada só com a própria aba; grupo e nota desfeitos`);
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

/**
 * Abrir é o contrário de fugir da tarefa: zera a escada de adiamentos, inicia o foco (antes de tudo: toda
 * nova aba que perguntar já o vê) e o brain.fm, e a aba `aba` vira a página da tarefa no grupo. `noGrupo`:
 * a aba já entrou (a tarefa acabou de virar grupo).
 */
async function abrirItem(id, aba = null, { noGrupo = false, origem = null } = {}) {
  const nota = lerNotas().notas.find((n) => n.id === id);
  if (!nota) return { ok: false, motivo: "nota não encontrada" };
  tocar(id, true);
  if (!noGrupo) mudarFoco({ id, titulo: nota.arquivo, desde: new Date().toISOString(), visto: false, ...(origem ? { origem } : {}) });
  await mudarNota(id, { revisar: null, adiamentos: null });
  const [grupo, som] = await Promise.all([noGrupo ? { ok: true } : levarAoGrupo(nota, abaLivre(aba, id)), pedirExtensao({ tipo: "brainfm" }, 40000)]);
  const avisos = [];
  if (!grupo.ok) avisos.push(`Não consegui abrir o grupo (${grupo.motivo}).`);
  if (!som.ok) avisos.push(`brain.fm: ${som.motivo}.`);
  // A aba que pediu já recarregou como página da tarefa e não recebe esta resposta: os avisos vão no foco.
  if (avisos.length && foco?.id === id) mudarFoco({ ...foco, avisos });
  return { ok: true, avisos };
}

/**
 * Muda Projetos numa só fatia, fora do ciclo (como mudarNotas): `mudar(texto)` devolve o texto novo, ou
 * null quando não achou o que mudar. Devolve se gravou.
 */
async function mudarProjetos(mudar) {
  while (rodando) await new Promise((r) => setTimeout(r, 100));
  // Atômica e sem perder escrita do Obsidian: se o arquivo mudou no meio, refaz a mudança no texto novo.
  if (!mudarArquivo(PROJETOS, mudar)) return false;
  agendar(1000);
  return true;
}

/**
 * Tarefa que vira grupo: a linha do Projetos passa a ser a do grupo (o texto de antes fica na nota, em
 * `tarefa:`, para o encerrar desfazer), e o grupo nasce da aba `aba` (a nova aba, já em foco), que vira a
 * página da tarefa. Tudo com o ciclo segurado: ele só vê nota e grupo juntos. Sem `aba`, o ciclo cria o grupo
 * com uma aba nova da página da tarefa.
 */
async function criarGrupoDaTarefa(tarefa, aba = null, origem = null) {
  const usados = new Set(lerNotas().notas.map((n) => n.arquivo.toLowerCase()));
  const nome = nomeArquivo(tarefa.titulo.length > 60 ? `${tarefa.titulo.slice(0, 60).replace(/\s+\S*$/, "")}…` : tarefa.titulo, usados);
  const id = novoId();
  const url = paginaMissao(id);
  aba = abaLivre(aba, id);
  const antes = foco;
  mudarFoco({ id, titulo: nome, desde: new Date().toISOString(), visto: false, ...(origem ? { origem } : {}) });
  const r = await segurar(async () => {
    let texto = null;
    const mudou = await mudarProjetos((p) => {
      texto = projetosJs.textoTarefa(p, tarefa.id);
      return projetosJs.tarefaParaGrupo(p, tarefa.id, REL, nome);
    });
    if (!mudou) return { ok: false, motivo: "tarefa não encontrada no Projetos" };
    const extras = [...(tarefa.categoria ? [`categoria: ${tarefa.categoria}`] : []), ...(texto ? [`tarefa: ${JSON.stringify(texto)}`] : [])];
    gravar(path.join(PASTA, `${nome}.md`), escreverNota({ id, cor: "", estado: "", extras, itens: [{ titulo: "Tarefa", url }], resto: "" }));
    console.log(`tarefa: tarefa "${tarefa.titulo}" virou o grupo "${nome}"`);
    if (aba == null) return { ok: true, noGrupo: false };
    const a = await pedirExtensao({ tipo: "adotar", tabId: aba, url, grupo: { titulo: nome } });
    if (!a.ok) { console.warn(`tarefa: a aba não entrou no grupo (${a.motivo}); o ciclo cria uma`); return { ok: true, noGrupo: false }; }
    await esperarSnap(adotadaNoSnap(aba, a.groupId, id));
    return { ok: true, noGrupo: true };
  });
  if (!r.ok) {
    if (foco?.id === id) mudarFoco(antes);
    return r;
  }
  if (!r.noGrupo) {
    // Pronto quando o Brave já o tem: fechado, ou aberto com o groupId conhecido (antes disso, focar falha).
    const pronto = () => { const g = lerEstado().grupos?.[id]; return g && (g.estado === "fechado" || g.groupId != null); };
    for (let i = 0; i < 60 && !pronto(); i++) await esperar(500);
    if (!pronto()) return { ok: false, motivo: "o grupo novo não apareceu no Brave" };
  }
  return abrirItem(id, null, { noGrupo: r.noGrupo, origem });
}

const vault = criarVault(VAULT);
const notasVault = criarNotas({
  vault,
  // As tarefas do Projetos (com o texto cru dos links), para saber quem linka cada nota.
  tarefas: async () => {
    const lista = [];
    const visita = (filhos, area) => { for (const f of filhos ?? []) { if (f.tarefa) lista.push({ id: f.id, texto: f.texto, titulo: f.titulo, feita: f.feita, area }); visita(f.filhos, area); } };
    for (const a of (await FONTES.projetos.dados(new URLSearchParams())).areas ?? []) visita(a.tarefas, a.nome || a.titulo);
    return lista;
  },
});

const FONTES = Object.fromEntries([
  criarFoco({
    foco: focoPublico,
    retorno: retornoPublico,
    consumirRetorno: () => { retorno = null; },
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
    statusTarefa: (arquivo) => statusTarefa(linhasArquivo(ler(PROJETOS), false), arquivo),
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
  criarDodia({ hoje: () => hoje(), config: () => lerConfig(CONFIG), urls: URLS_DODIA }),
  criarTempo({ cidade: () => lerConfig(CONFIG).cidade, hoje: () => hoje(), urls: URLS_TEMPO }),
  criarProjetos({
    armazem: criarArmazemProjetosMd({
      projetos: () => ler(PROJETOS),
      mudarProjetos,
      historico: () => ler(ARQUIVO_PROJETOS),
      mudarHistorico: async (mudar) => mudarArquivo(ARQUIVO_PROJETOS, mudar),
      resolver: (link) => notasVault.resolver(link, "Prática/Projetos.md").caminho,
    }),
    hoje: () => hoje(),
    ordem: ORDEM_DO_DIA,
  }),
].map((f) => [f.id, f]));

// Seção da nova aba (a que se liga e desliga na config) de cada fonte. As de SEMPRE não se desligam: o
// foco, o tempo (topo) e o Projetos, que é o banco das telas de projetos, do criador e do calendário.
const SECAO_DA_FONTE = { rotina: "hoje", agenda: "hoje", missoes: "missoes", youtube: "youtube", dodia: "dodia" };
const SEMPRE = new Set(["foco", "tempo", "projetos"]);

/** Fonte de uma rota, se existe e não foi desligada na config. */
function fonteAtiva(id) {
  const f = Object.hasOwn(FONTES, id) ? FONTES[id] : null;
  return f && (SEMPRE.has(id) || ativa(lerConfig(CONFIG), SECAO_DA_FONTE[id])) ? f : null;
}

/** Nome livre em `pasta`: o próprio, ou com sufixo " (2)", " (3)"... */
function nomeLivre(pasta, nome) {
  let n = nome;
  for (let i = 2; fs.existsSync(path.join(pasta, `${n}.md`)); i++) n = `${nome} (${i})`;
  return n;
}

const hoje = () => new Date().toLocaleDateString("sv-SE"); // YYYY-MM-DD local

/**
 * A nota acompanha o status da tarefa. Vai para Arquivo/Brave quando a tarefa foi concluída e o grupo já
 * não existe (grupo excluído no navegador só vai depois que a nova aba confirma, com C). O grupo é esquecido
 * no estado: fora da pasta, o próximo ciclo não vê nada a fazer. Devolve Projetos com os links no novo lugar.
 */
function arquivar(plano, projetos) {
  let p = projetos;
  for (const n of plano.grava.filter((x) => x.estado === "concluido" && x.semGrupo)) {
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
  if (rodando || segurando) { pendente = true; return; }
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
    // Grupo excluído no navegador: a nota fica (com a hora da exclusão) e a tarefa vira [/], à espera da
    // confirmação na nova aba (concluir, reabrir ou manter como tarefa).
    const excluidos = plano.grava.filter((n) => n.estado === "apagado" && !campo(n, "excluido"));
    for (const n of excluidos) n.extras = comCampos(n, { excluido: agoraLocal() }).extras;
    for (const n of plano.grava) gravar(path.join(PASTA, `${n.arquivo}.md`), escreverNota(n));
    const urlsLoja = new Set((loja ?? []).flatMap((g) => g.itens.map((i) => i.url)));
    const celular = (snap.dispositivos ?? []).map((d) => ({ nome: d.nome, tabs: d.tabs.filter((t) => gerenciada(t.url) && !urlsLoja.has(t.url)) })).filter((d) => d.tabs.length);
    gravar(path.join(PASTA, `${SOLTAS}.md`), escreverNota({ ...plano.soltas, id: "soltas", estado: "" }, celular));

    let p = projetos;
    for (const { de, para } of plano.renomeios) p = renomearNaTarefa(p, de, para);
    p = adicionarTarefas(p, REL, plano.novasTarefas);
    p = arquivar(plano, p);
    for (const n of excluidos) p = mudarStatus(p, `${REL}/${n.arquivo}`, " ", "/");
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
function responder(res, status, corpo, tipo = "application/json; charset=utf-8", pagina = false) {
  const arquivo = Buffer.isBuffer(corpo);
  res.writeHead(status, {
    "content-type": tipo,
    // Anexo do vault (um SVG, por exemplo) nunca roda como página. O PDF aberto numa aba precisa do
    // visualizador (sem sandbox), mas nunca entra em frame de outra página.
    ...(arquivo ? (pagina
      ? { "content-security-policy": "frame-ancestors 'none'", "x-frame-options": "DENY", "x-content-type-options": "nosniff", "content-disposition": "inline" }
      : { "content-security-policy": "sandbox", "x-content-type-options": "nosniff" }) : {}),
    "access-control-allow-origin": ORIGEM,
    "access-control-allow-methods": "GET, POST",
    "access-control-allow-headers": "content-type",
    "access-control-allow-private-network": "true",
    vary: "origin",
  });
  res.end(arquivo ? corpo : corpo === undefined ? "" : JSON.stringify(corpo));
}

class CorpoGrande extends Error {}

/** Corpo JSON do pedido, ou null se não for JSON. Acima de `max` caracteres, recusa (413). */
async function lerCorpo(req, max = 20000) {
  let texto = "";
  for await (const parte of req) { texto += parte; if (texto.length > max) throw new CorpoGrande(); }
  try { return JSON.parse(texto); } catch { return null; }
}

/**
 * O PDF do vault aberto numa aba (o endereço colado na barra) é a única rota sem Origin: uma navegação não
 * manda. Só GET, só /vault/pdf, só pelo nome local do serviço (a barreira contra DNS rebinding) e a resposta
 * nunca vai a frame nem tem CORS, então outra página não consegue ler o conteúdo.
 */
const ehPdfDaBarra = (req) => req.method === "GET" && req.headers.origin === undefined && req.url.startsWith("/vault/pdf?")
  && new RegExp(`^(127\\.0\\.0\\.1|localhost):${PORTA}$`).test(req.headers.host ?? "");

/** Estado (GET) e ações (POST) da sincronia. Nunca devolve o token; o QR é a única saída que o contém, e só sob pedido. */
async function atenderSincronia(req, res) {
  if (req.method === "GET") return responder(res, 200, await sincronia.status());
  if (req.method !== "POST") return responder(res, 404, { ok: false });
  const c = await lerCorpo(req, 2000);
  if (!c || typeof c.acao !== "string") return responder(res, 400, { ok: false, motivo: "pedido inválido" });
  if (c.acao === "salvar") {
    const r = sincronia.salvarCredenciais({ usuario: c.usuario, token: c.token });
    if (r.ok) console.log("sincronia: credenciais salvas");
    return responder(res, r.ok ? 200 : 400, r);
  }
  if (c.acao === "remover") return responder(res, 200, sincronia.removerToken());
  if (c.acao === "agora") { void sincronia.sincronizar(); return responder(res, 200, { ok: true }); }
  if (c.acao === "qr") {
    const svg = await sincronia.qr();
    return svg ? responder(res, 200, { ok: true, svg }) : responder(res, 409, { ok: false, motivo: "falta o token ou o remote do repositório não tem endereço https" });
  }
  responder(res, 400, { ok: false, motivo: "ação desconhecida" });
}

const servidor = http.createServer(async (req, res) => {
  if (req.headers.origin !== ORIGEM && !ehPdfDaBarra(req)) return responder(res, 403, { ok: false, motivo: "origem recusada" });
  if (req.method === "OPTIONS") return responder(res, 204);
  try {
    if (req.url.startsWith("/vault/")) {
      // Notas do vault: corpo maior (a nota inteira), resposta JSON ou o anexo.
      const r = await notasVault.atender(req.method, req.url, () => lerCorpo(req, 6 * 1024 * 1024));
      if (req.method === "POST" && r.status === 200) console.log(`nova aba: vault ${req.url.slice(7)} ${r.corpo.caminho}`);
      return r.arquivo ? responder(res, r.status, r.arquivo, r.tipo, r.pagina) : responder(res, r.status, r.corpo);
    }
    const url = new URL(req.url, "http://localhost");
    const [, rota, id] = url.pathname.match(/^\/(secao|acao|config)(?:\/([\w-]+))?$/) ?? [];
    if (url.pathname === "/sincronia") return await atenderSincronia(req, res);
    if (rota === "config" && id === undefined) {
      if (req.method === "GET") sincronia.aoAbrirAba(); // a página pede a config ao abrir
      if (req.method === "GET") return responder(res, 200, { ...lerConfig(CONFIG), inicioSemana: inicioDaSemana(CONFIG) });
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
    if (rota === "secao" && req.method === "GET") return responder(res, 200, await fonte.dados(url.searchParams));
    if (rota === "acao" && req.method === "POST") {
      const a = lerAcao(fonte, await lerCorpo(req));
      if (!a) return responder(res, 400, { ok: false, motivo: "ação inválida" });
      console.log(`nova aba: ${fonte.id} ${a.nome}${a.parametros.id ? ` ${a.parametros.id}` : ""}`);
      const r = await a.fazer(a.parametros);
      return responder(res, r?.conflito ? 409 : 200, r);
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

// Sincronia git: só age com token em SEGREDOS. Cada escrita no vault (do serviço ou da nova aba) agenda um ciclo
// com debounce; há também um periódico e um a cada nova aba aberta.
const sincronia = criarSincronia({
  raiz: VAULT,
  segredos: SEGREDOS,
  estadoArquivo: path.join(BASE_ESTADO, "flow-brave", `${hashVault}-sincronia.json`),
  ocupado: () => rodando,
});
aoEscrever((arquivo) => { if (typeof arquivo === "string" && arquivo.startsWith(VAULT + path.sep)) sincronia.agendar(); });
sincronia.iniciar();

// Editar nota ou Projetos dispara um ciclo; escritas do próprio serviço terminam em plano vazio.
// Pastas observadas sem `recursive`: no Linux esse modo perde arquivos trocados por escrita atômica.
const interessa = (f) => f?.endsWith(".md") && !f.startsWith(".");
fs.watch(PASTA, (_, f) => { if (interessa(f)) agendar(3000); });
fs.watch(PRATICA, (_, f) => { if (f === "Projetos.md") agendar(3000); });

// Virada do dia da rotina mesmo sem nova aba aberta: o histórico não depende de usar o Brave no dia seguinte.
const virarDia = () => { try { FONTES.rotina.virarDia(); } catch (e) { console.error("rotina:", e.message); } };
virarDia();
setInterval(virarDia, 60000);
