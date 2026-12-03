// Fina de propósito: envia o estado do navegador e executa comandos. As decisões ficam no serviço.
import { contexto, extrairInicial, extrairVideos } from "./youtube.js";

const SERVICO = "ws://127.0.0.1:47291";
const BRAINFM = "https://my.brain.fm/";
const YOUTUBE = "https://www.youtube.com/";
const COR_FOCO = "#4fb6a8"; // --accent-side do Quests: o backlog são side quests
const ESPERA_INICIO_MS = 15000; // a restauração de sessão não pode parecer "abas fechadas"

let ws = null;
let aplicando = 0;
let temporizador = null;

chrome.runtime.onStartup.addListener(() =>
  chrome.storage.session.set({ prontoEm: Date.now() + ESPERA_INICIO_MS }));

async function pronto() {
  const { prontoEm = 0 } = await chrome.storage.session.get("prontoEm");
  return Date.now() >= prontoEm;
}

function conectar() {
  if (ws && ws.readyState <= WebSocket.OPEN) return;
  ws = new WebSocket(SERVICO);
  ws.onopen = () => agendar(0);
  ws.onclose = () => { ws = null; };
  ws.onerror = () => {};
  ws.onmessage = async (e) => {
    const m = JSON.parse(e.data);
    if (m.tipo === "pedirEstado") return agendar(0);
    if (m.tipo === "focar") return responder(m, focar(m));
    if (m.tipo === "focarGrupo") return responder(m, focarGrupo(m));
    if (m.tipo === "adotar") return responder(m, adotar(m));
    if (m.tipo === "soltarMissao") return responder(m, soltarMissao(m));
    if (m.tipo === "brainfm") return responder(m, tocarBrainfm());
    if (m.tipo === "brainfmPausar") return responder(m, pausarBrainfm());
    if (m.tipo === "foco") return mostrarFoco(m.foco);
    if (m.tipo === "youtubeLer") return responder(m, lerYoutube());
    if (m.tipo === "youtubeRemover") return responder(m, removerDoYoutube(m.videoId));
    if (m.tipo !== "aplicar") return;
    aplicando++;
    let r;
    try { r = await aplicar(m.comando); } catch (x) { r = { erro: String(x), falhas: [] }; }
    aplicando--;
    enviar({ tipo: "aplicado", id: m.id, ...r });
    agendar(500);
  };
}

// Pedidos do serviço com id esperam {ok, motivo}; o clique em link (sem id) não espera nada.
async function responder(m, trabalho) {
  let r;
  try { r = await trabalho; } catch (x) { r = { ok: false, motivo: String(x?.message ?? x) }; }
  if (m.id != null) enviar({ tipo: "resposta", id: m.id, ...r });
}

function enviar(m) {
  if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(m));
}

function agendar(ms = 1500) {
  clearTimeout(temporizador);
  temporizador = setTimeout(enviarEstado, ms);
}

async function enviarEstado() {
  if (aplicando) return agendar();
  if (!(await pronto())) return agendar(5000);
  const [tabs, groups, devices] = await Promise.all([
    chrome.tabs.query({ windowType: "normal" }),
    chrome.tabGroups.query({}),
    chrome.sessions.getDevices().catch(() => []),
  ]);
  if (!tabs.length) return; // navegador encerrando: não confundir com "fechou tudo"
  enviar({
    tipo: "estado",
    // A nova aba é lida do disco, mas o service worker só muda ao recarregar a extensão: o serviço
    // compara esta versão com a do manifest para avisar em vez de esperar por um pedido que não existe.
    versao: chrome.runtime.getManifest().version,
    tabs: tabs.map((t) => ({
      id: t.id, url: t.pendingUrl || t.url || "", titulo: t.title || "", grupo: t.groupId,
      janela: t.windowId, indice: t.index, fixada: t.pinned,
    })),
    groups: groups.map((g) => ({ id: g.id, titulo: g.title || "", cor: g.color, janela: g.windowId })),
    dispositivos: devices.map((d) => ({
      nome: d.deviceName,
      tabs: d.sessions.flatMap((s) => s.window?.tabs ?? (s.tab ? [s.tab] : []))
        .map((t) => ({ url: t.url, titulo: t.title || "" })),
    })),
  });
}

async function janelaAlvo() {
  const j = await chrome.windows.getLastFocused({ windowTypes: ["normal"] }).catch(() => null);
  if (j) return j.id;
  return (await chrome.windows.create({ focused: false })).id;
}

async function aplicar({ grupos = [], soltas = { soltar: [], criar: [] }, fechar = [] }) {
  const falhas = [];
  const criar = async (url, janela) => {
    try { return (await chrome.tabs.create({ url, active: false, windowId: janela })).id; }
    catch { falhas.push(url); return null; }
  };

  for (const g of grupos) {
    const janela = g.groupId != null ? (await chrome.tabGroups.get(g.groupId)).windowId : await janelaAlvo();
    const ids = [];
    for (const it of g.itens) {
      const id = it.tabId ?? await criar(it.url, janela);
      if (id != null) ids.push(id);
    }
    if (!ids.length) continue;
    const gid = await chrome.tabs.group(g.groupId != null
      ? { tabIds: ids, groupId: g.groupId }
      : { tabIds: ids, createProperties: { windowId: janela } });
    await chrome.tabGroups.update(gid, { title: g.titulo, ...(g.cor ? { color: g.cor } : {}) });
    const atuais = (await chrome.tabs.query({ groupId: gid })).sort((a, b) => a.index - b.index);
    const inicio = atuais[0].index;
    for (let i = 0; i < ids.length; i++) await chrome.tabs.move(ids[i], { index: inicio + i });
  }

  if (soltas.soltar.length) await chrome.tabs.ungroup(soltas.soltar);
  if (soltas.criar.length) {
    const janela = await janelaAlvo();
    for (const url of soltas.criar) await criar(url, janela);
  }

  if (fechar.length) {
    // Fechar a última aba de uma janela encerraria o navegador.
    const alvo = new Set(fechar);
    const todas = await chrome.tabs.query({});
    for (const janela of new Set(todas.filter((t) => alvo.has(t.id)).map((t) => t.windowId))) {
      if (todas.filter((t) => t.windowId === janela).every((t) => alvo.has(t.id)))
        await chrome.tabs.create({ windowId: janela, active: true });
    }
    await chrome.tabs.remove(fechar);
  }
  return { falhas };
}

const SEM_GRUPO = chrome.tabGroups.TAB_GROUP_ID_NONE;
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));

async function irPara(alvo, nova) {
  if (alvo.groupId !== SEM_GRUPO) await chrome.tabGroups.update(alvo.groupId, { collapsed: false });
  await chrome.tabs.update(alvo.id, { active: true });
  await chrome.windows.update(alvo.windowId, { focused: true });
  if (nova != null) await chrome.tabs.remove(nova);
}

// Nova aba (Ctrl+T, "+"): o navegador dá o teclado à barra de endereço, não à página. Trocar a aba, ainda
// em branco, pela página da extensão (a mesma que o override já servia) leva o teclado à página, onde o
// Quests tem a própria barra de endereço. A URL da extensão fica visível na barra do navegador.
const NOVA_ABA = /^(chrome|brave):\/\/newtab\/?$/;
chrome.tabs.onCreated.addListener((nova) => {
  if (nova.incognito || !NOVA_ABA.test(nova.pendingUrl || nova.url || "")) return;
  chrome.tabs.update(nova.id, { url: chrome.runtime.getURL("quests/index.html") }).catch(() => {});
});

// Link aberto de fora (ex.: Obsidian): vai até a aba em vez de duplicar. Sem aba aberta, o serviço
// procura a URL nos grupos fechados.
chrome.tabs.onCreated.addListener(async (nova) => {
  // Nova aba (Ctrl+T) não é link: sem isso, ela pularia para outra nova aba já aberta e fecharia a si mesma.
  if (aplicando || !nova.active || !nova.pendingUrl || /^(chrome|brave|chrome-extension|about):/.test(nova.pendingUrl) || !(await pronto())) return;
  // Abrir um grupo salvo também cria abas ativas, que só entram no grupo logo depois.
  await dormir(500);
  const atual = await chrome.tabs.get(nova.id).catch(() => null);
  if (!atual || atual.groupId !== SEM_GRUPO || aplicando) return;
  const url = nova.pendingUrl;
  const iguais = (await chrome.tabs.query({})).filter((t) => t.id !== nova.id && (t.url === url || t.pendingUrl === url));
  const alvo = iguais.find((t) => t.groupId !== SEM_GRUPO) ?? iguais[0];
  if (alvo) await irPara(alvo, nova.id);
  else enviar({ tipo: "link", tabId: nova.id, url });
});

// O serviço abriu o grupo fechado que contém o link: a aba surge em instantes.
async function focar({ url, tabId }) {
  for (let i = 0; i < 40; i++) {
    const alvo = (await chrome.tabs.query({})).find((t) => t.id !== tabId && t.groupId !== SEM_GRUPO && (t.url === url || t.pendingUrl === url));
    if (alvo) { await irPara(alvo, tabId); return { ok: true }; }
    await dormir(250);
  }
  return { ok: false, motivo: "a aba do grupo não apareceu" };
}

// Quests > "Abrir agora" com o grupo aberto: vai até a primeira aba dele.
async function focarGrupo({ groupId }) {
  const [primeira] = (await chrome.tabs.query({ groupId }).catch(() => [])).sort((a, b) => a.index - b.index);
  if (!primeira) return { ok: false, motivo: "o grupo não está aberto" };
  await irPara(primeira, null);
  return { ok: true };
}

// Quests > abrir uma tarefa: a aba de onde ela foi aberta (a nova aba, já em modo D) vira a primeira do
// grupo, como a página da tarefa. `grupo`: {id} (aberto), {titulo, esperar} (fechado, o serviço acabou de
// abri-lo pelo botão do Brave) ou {titulo, cor} (não existe: nasce desta aba). Entra no grupo antes de
// navegar: até virar a página da tarefa, a nova aba não é gerenciada e o ciclo não a vê pela metade.
async function adotar({ tabId, url, grupo }) {
  const aba = await chrome.tabs.get(tabId).catch(() => null);
  if (!aba) return { ok: false, motivo: "a aba da tarefa fechou" };
  let gid = grupo.id ?? null;
  for (let i = 0; gid == null && grupo.esperar && i < 40; i++) {
    gid = (await chrome.tabGroups.query({ title: grupo.titulo }))[0]?.id ?? null;
    if (gid == null) await dormir(250);
  }
  if (gid == null && grupo.esperar) return { ok: false, motivo: "o grupo não abriu" };
  const novo = gid == null;
  if (novo) {
    gid = await chrome.tabs.group({ tabIds: [tabId], createProperties: { windowId: aba.windowId } });
    await chrome.tabGroups.update(gid, { title: grupo.titulo, ...(grupo.cor ? { color: grupo.cor } : {}) });
  } else {
    // Grupo fechado com a página da tarefa dentro: ela volta junto, e esta aba toma o lugar dela.
    const velhas = (await chrome.tabs.query({ groupId: gid })).filter((t) => t.id !== tabId && (t.url === url || t.pendingUrl === url));
    if (velhas.length) await chrome.tabs.remove(velhas.map((t) => t.id));
    await chrome.tabs.group({ tabIds: [tabId], groupId: gid });
    const [primeira] = (await chrome.tabs.query({ groupId: gid })).sort((a, b) => a.index - b.index);
    if (primeira.id !== tabId) await chrome.tabs.move(tabId, { index: primeira.index });
    if ((await chrome.tabs.get(tabId)).groupId !== gid) await chrome.tabs.group({ tabIds: [tabId], groupId: gid });
  }
  if ((aba.pendingUrl || aba.url) !== url) await chrome.tabs.update(tabId, { url });
  const atual = await chrome.tabs.get(tabId);
  await irPara(atual, null);
  return { ok: true, groupId: gid };
}

// Quests > encerrar: a página da tarefa sai do grupo e volta a ser uma nova aba comum, para o grupo fechar
// sem ela. Se ela é a única aba, sair desfaz o grupo: só com `desfazer` (o serviço sabe se a nota guarda algo);
// sem, o grupo fecha com ela dentro ("sozinha"), e uma nova aba comum já fica no lugar dela.
async function soltarMissao({ groupId, url, desfazer }) {
  const membros = await chrome.tabs.query({ groupId }).catch(() => []);
  const missao = membros.filter((t) => t.url === url || t.pendingUrl === url);
  const outras = membros.length - missao.length;
  if (!missao.length) return { ok: true, resultado: "sem-aba" };
  if (!outras && !desfazer) {
    // O grupo vai fechar com a página da tarefa dentro (a nota guarda algo, então ele fica salvo). Fechar a única
    // aba da janela leva o navegador a cair numa aba qualquer: uma nova aba comum já fica no lugar, logo depois do grupo.
    const [ultima] = missao;
    const nova = await chrome.tabs.create({ windowId: ultima.windowId, index: ultima.index + 1, active: true });
    if (nova.groupId !== SEM_GRUPO) await chrome.tabs.ungroup(nova.id);
    return { ok: true, resultado: "sozinha" };
  }
  for (const t of missao) {
    await chrome.tabs.update(t.id, { url: chrome.runtime.getURL("quests/index.html") });
  }
  await chrome.tabs.ungroup(missao.map((t) => t.id));
  return { ok: true, resultado: outras ? "solta" : "desfeito" };
}

// Quests > "Abrir agora": dá play no brain.fm. A aba fica fixada (fora da sincronização) e é reaproveitada.
async function tocarBrainfm() {
  let [aba] = await chrome.tabs.query({ url: `${BRAINFM}*` });
  if (!aba) aba = await chrome.tabs.create({ url: BRAINFM, pinned: true, active: false });
  // A página é um app que monta o player depois de carregar: tenta por alguns segundos.
  for (let i = 0; i < 30; i++) {
    const atual = await chrome.tabs.get(aba.id).catch(() => null);
    if (!atual) return { ok: false, motivo: "a aba fechou" };
    if (atual.status === "complete") {
      const [r] = await chrome.scripting.executeScript({ target: { tabId: aba.id }, func: clicarPlay }).catch(() => []);
      if (r?.result === "tocando" || r?.result === "clicado") return { ok: true };
    }
    await dormir(1000);
  }
  return { ok: false, motivo: "não achei o botão de play" };
}

// Encerrar foco: pausa, mas só se estiver tocando (clicar no play daria o efeito contrário). Sem aba, nada toca.
async function pausarBrainfm() {
  const [aba] = await chrome.tabs.query({ url: `${BRAINFM}*` });
  if (!aba) return { ok: true };
  const [r] = await chrome.scripting.executeScript({ target: { tabId: aba.id }, func: clicarPausa }).catch(() => []);
  if (r?.result === "pausado" || r?.result === "parado") return { ok: true };
  return { ok: false, motivo: "não achei o botão de pausa" };
}

// As duas rodam dentro da página do brain.fm (executeScript serializa a função: nada de fora entra nela).
// Botão de pausa visível = está tocando; de play visível = está parado.
function clicarPlay() {
  const rotulo = (b) => [b.getAttribute("aria-label"), b.getAttribute("title"), b.dataset.testid, b.textContent].join(" ");
  const botoes = [...document.querySelectorAll("button, [role=button]")].filter((b) => b.offsetParent !== null);
  if (botoes.some((b) => /\bpause\b|pausar/i.test(rotulo(b)))) return "tocando";
  const play = botoes.find((b) => /\bplay\b|tocar|reproduzir/i.test(rotulo(b)));
  if (!play) return "sem-botao";
  play.click();
  return "clicado";
}

function clicarPausa() {
  const rotulo = (b) => [b.getAttribute("aria-label"), b.getAttribute("title"), b.dataset.testid, b.textContent].join(" ");
  const botoes = [...document.querySelectorAll("button, [role=button]")].filter((b) => b.offsetParent !== null);
  const pausa = botoes.find((b) => /\bpause\b|pausar/i.test(rotulo(b)));
  if (pausa) { pausa.click(); return "pausado"; }
  return botoes.some((b) => /\bplay\b|tocar|reproduzir/i.test(rotulo(b))) ? "parado" : "sem-botao";
}

// --- Foco: badge com os minutos no ícone da extensão, sempre visível na barra -----------------------
// O serviço é a fonte (ele vê o grupo fechar); aqui só se guarda a cópia para o alarme redesenhar.
async function mostrarFoco(foco) {
  if (foco !== undefined) await chrome.storage.session.set({ foco });
  const { foco: atual = null } = await chrome.storage.session.get("foco");
  if (!atual) return chrome.action.setBadgeText({ text: "" });
  const min = Math.max(0, Math.floor((Date.now() - new Date(atual.desde).getTime()) / 60000));
  await chrome.action.setBadgeBackgroundColor({ color: COR_FOCO });
  await chrome.action.setBadgeTextColor?.({ color: "#12141f" });
  // O badge cabe ~4 caracteres: "25m", "1h05", "10h".
  const h = Math.floor(min / 60);
  const texto = min < 60 ? `${min}m` : h < 10 ? `${h}h${String(min % 60).padStart(2, "0")}` : `${h}h`;
  await chrome.action.setBadgeText({ text: texto });
  await chrome.action.setTitle({ title: `Foco: ${atual.titulo} (Alt+Q)` });
}

// --- YouTube "Assistir mais tarde" -------------------------------------------------------------------
// Pela sessão do usuário: a lista não está na API pública. As chamadas imitam a própria página (mesmo
// endpoint, mesmo corpo, cabeçalho de autenticação derivado do cookie SAPISID, Origin do YouTube).
async function hashSapisid(cookie, ts) {
  const dados = new TextEncoder().encode(`${ts} ${cookie} ${new URL(YOUTUBE).origin}`);
  return [...new Uint8Array(await crypto.subtle.digest("SHA-1", dados))].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function autorizacao() {
  const ts = Math.floor(Date.now() / 1000);
  const partes = [];
  for (const [nome, prefixo] of [["SAPISID", "SAPISIDHASH"], ["__1PSAPISID", "SAPISID1PHASH"], ["__3PSAPISID", "SAPISID3PHASH"]]) {
    const c = await chrome.cookies?.get({ url: YOUTUBE, name: nome }).catch(() => null);
    if (c?.value) partes.push(`${prefixo} ${ts}_${await hashSapisid(c.value, ts)}`);
  }
  return partes.join(" ");
}

// Pedidos da extensão saem com Origin chrome-extension://; a API interna espera a do YouTube.
// Regra de sessão restrita aos pedidos desta extensão para youtubei.
async function origemYoutube() {
  await chrome.declarativeNetRequest.updateSessionRules({
    removeRuleIds: [1],
    addRules: [{
      id: 1, priority: 1,
      action: { type: "modifyHeaders", requestHeaders: [{ header: "origin", operation: "set", value: new URL(YOUTUBE).origin }] },
      condition: { urlFilter: `|${YOUTUBE}youtubei/`, initiatorDomains: [chrome.runtime.id], resourceTypes: ["xmlhttprequest", "other"] },
    }],
  });
}

async function youtubei(caminho, corpo, cfg) {
  await origemYoutube();
  const auth = await autorizacao();
  const r = await fetch(`${YOUTUBE}youtubei/v1/${caminho}?prettyPrint=false`, {
    method: "POST", credentials: "include",
    headers: {
      "content-type": "application/json",
      "x-youtube-client-name": cfg.nomeCliente, "x-youtube-client-version": cfg.versao,
      "x-goog-authuser": "0", "x-origin": new URL(YOUTUBE).origin,
      ...(auth ? { authorization: auth } : {}),
    },
    body: JSON.stringify({ context: contexto(cfg), ...corpo }),
  });
  if (!r.ok) throw new Error(`YouTube respondeu ${r.status}`);
  return r.json();
}

async function paginaWL() {
  const r = await fetch(`${YOUTUBE}playlist?list=WL`, { credentials: "include" });
  if (!r.ok) throw new Error(`YouTube respondeu ${r.status}`);
  const { dados, cfg } = extrairInicial(await r.text());
  if (!cfg.logado) throw new Error("sem login no YouTube neste Brave");
  if (!dados) throw new Error("não reconheci a página da playlist");
  await chrome.storage.session.set({ cfgYoutube: cfg });
  return { dados, cfg };
}

async function lerYoutube() {
  const { dados, cfg } = await paginaWL();
  let { videos, continuacao } = extrairVideos(dados, YOUTUBE);
  const vistos = new Set(videos.map((v) => v.id));
  // Limite folgado (100 por página): uma lista que nunca acaba seria erro de leitura, não 50 mil vídeos.
  for (let pagina = 0; continuacao && pagina < 100; pagina++) {
    const r = extrairVideos(await youtubei("browse", { continuation: continuacao }, cfg), YOUTUBE);
    for (const v of r.videos) if (!vistos.has(v.id)) { vistos.add(v.id); videos.push(v); }
    continuacao = r.continuacao;
  }
  return { ok: true, videos };
}

// Remove só aquele vídeo do "Assistir mais tarde": é a ação do botão "Adicionado" da própria página
// (por id de vídeo; a WL não tem o mesmo vídeo duas vezes).
async function removerDoYoutube(videoId) {
  const { cfgYoutube } = await chrome.storage.session.get("cfgYoutube");
  const cfg = cfgYoutube ?? (await paginaWL()).cfg;
  const r = await youtubei("browse/edit_playlist", {
    playlistId: "WL", actions: [{ action: "ACTION_REMOVE_VIDEO_BY_VIDEO_ID", removedVideoId: videoId }],
  }, cfg);
  return r.status === "STATUS_SUCCEEDED" ? { ok: true } : { ok: false, motivo: "o YouTube não confirmou a remoção" };
}

const mudou = () => agendar();
// "Última vez tocado" do Quests: olhar uma aba do grupo conta como mexer nele.
chrome.tabs.onActivated.addListener(async ({ tabId }) => {
  const t = await chrome.tabs.get(tabId).catch(() => null);
  if (t && t.groupId !== SEM_GRUPO) enviar({ tipo: "ativa", grupo: t.groupId });
});
chrome.tabs.onCreated.addListener(mudou);
chrome.tabs.onRemoved.addListener((_, info) => { if (!info.isWindowClosing) agendar(); });
chrome.tabs.onUpdated.addListener((_, m) => {
  if (m.url || m.title || m.pinned !== undefined || m.groupId !== undefined) agendar();
});
chrome.tabs.onMoved.addListener(mudou);
chrome.tabs.onAttached.addListener(mudou);
chrome.tabs.onDetached.addListener(mudou);
chrome.tabGroups.onCreated.addListener(mudou);
chrome.tabGroups.onUpdated.addListener(mudou);
chrome.tabGroups.onRemoved.addListener(mudou);
chrome.tabGroups.onMoved.addListener(mudou);

// Reconecta se o serviço caiu e cobre o que não gera evento (Sync do celular).
chrome.alarms.create("batida", { periodInMinutes: 1 });
chrome.alarms.onAlarm.addListener(() => { conectar(); agendar(0); mostrarFoco(); });
setInterval(() => enviar({ tipo: "ping" }), 20000); // mantém o service worker vivo
conectar();
mostrarFoco(); // service worker reiniciado: redesenha o badge a partir da cópia da sessão
