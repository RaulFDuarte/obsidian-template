// Brave real em perfil isolado + serviço real + vault temporário. Abre janelas; não toca no perfil do usuário.
import { spawn, execFileSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import WebSocket from "ws";
import { continuacao, duracoes, paginaInicial } from "./youtube-falso.mjs";
import { lerLoja } from "../loja.mjs";
import { LEITURAS } from "../fontes/dodia.mjs";

const AQUI = path.dirname(fileURLToPath(import.meta.url)), RAIZ = path.resolve(AQUI, "..");
const BASE = fs.mkdtempSync(`${os.homedir()}/snap/brave/current/flowe2e-`);
// FLOW_BRAVE_E2E_PORTAS desloca as portas (de 10 em 10 por número), para dois e2e rodarem ao mesmo tempo (worktrees diferentes).
const DESLOCA = Number(process.env.FLOW_BRAVE_E2E_PORTAS ?? 0) * 10;
const PORTA = 47399 + DESLOCA, CDP = 9344 + DESLOCA, WEB = 47400 + DESLOCA;
const EXT = `${BASE}/ext`, PROF = `${BASE}/prof`, VAULT = `${BASE}/vault`;
fs.cpSync(`${RAIZ}/extension`, EXT, { recursive: true });
// Porta de teste no service worker e no Quests compilado; brain.fm e YouTube falsos no servidor local abaixo.
fs.writeFileSync(`${EXT}/sw.js`, fs.readFileSync(`${EXT}/sw.js`, "utf8").replace("47291", PORTA)
  .replace('"https://my.brain.fm/"', `"http://127.0.0.1:${WEB}/brainfm/"`)
  .replace('"https://www.youtube.com/"', `"http://127.0.0.1:${WEB}/yt/"`));
for (const f of fs.readdirSync(`${EXT}/quests/assets`).filter((x) => x.endsWith(".js"))) {
  fs.writeFileSync(`${EXT}/quests/assets/${f}`, fs.readFileSync(`${EXT}/quests/assets/${f}`, "utf8").replaceAll("47291", PORTA));
}
const man = JSON.parse(fs.readFileSync(`${EXT}/manifest.json`, "utf8"));
man.host_permissions.push(`http://127.0.0.1:${WEB}/*`);
fs.writeFileSync(`${EXT}/manifest.json`, JSON.stringify(man));
// Screenshots da nova aba ficam fora da pasta temporária, que é apagada no fim.
const FOTOS = process.env.FLOW_BRAVE_FOTOS ?? path.join(os.tmpdir(), "flow-brave-e2e");
fs.mkdirSync(FOTOS, { recursive: true });
const NOTAS = `${VAULT}/Prática/Tarefas/Brave`, PROJ = `${VAULT}/Prática/Projetos.md`, CAIXA = `${VAULT}/Prática/Caixa de Entrada.md`;
fs.mkdirSync(NOTAS, { recursive: true });
const HOJE = new Date().toLocaleDateString("sv-SE");
// Na agenda de hoje: uma com hora no texto (entra no horário) e uma sem (entra no "agora").
fs.writeFileSync(PROJ, `### 📋️ Sem Categoria\n- [ ] existente ⏳ ${HOJE}\n- [ ] Dentista 9h ⏳ ${HOJE}\n`);
fs.writeFileSync(CAIXA, "---\nprocessar-inbox: idle\n---\n## 🗂️ Para categorizar\n");
// Config com outra chave (das skills): o serviço tem de preservá-la ao gravar a da nova aba.
const CONFIG = `${VAULT}/.agents/flow.config.json`;
fs.mkdirSync(path.dirname(CONFIG), { recursive: true });
fs.writeFileSync(CONFIG, JSON.stringify({ weekStart: "mon" }));
// Rotinas.md só entra depois de conferir a dica de quando ela não existe.
const ROTINAS = `${VAULT}/Prática/Rotinas.md`, HISTORICO = `${VAULT}/Recursos/Rotinas/historico.csv`;
const TEXTO_ROTINAS = "# Rotinas\n\n## Almoço 12:00\n- [ ] Beber água ⭐\n- [ ] Arrumar a cama\n- [ ] Duolingo\n- [ ] Alongar por 5 minutos (motivo:: Corpo solto agora = mais energia.)\n\n### Almoço curto (reunião)\n- Beber água\n";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const U = (p) => `http://127.0.0.1:${WEB}/${p}`;
// YouTube falso: 3 vídeos na página, 4 na continuação; guarda cada pedido de remoção para conferir o corpo.
// 3 curtos, 3 médios, 3 longos e um ao vivo (sem duração), espalhados entre página e continuação.
const VIDEOS = ["video001", "video004", "video007", "video010"], VIDEOS2 = ["video002", "video005", "video008", "video003", "video006", "video009"];
Object.assign(duracoes, { video001: "3:10", video002: "9:59", video003: "5:00", video004: "12:00", video005: "24:59", video006: "15:00", video007: "31:00", video008: "1:05:00", video009: "45:00", video010: "" });
const segundos = (d) => d.split(":").reduce((t, x) => t * 60 + Number(x), 0);
const removidosYt = [];
let ytLogado = false; // começa deslogado: a coluna precisa explicar o que fazer, não ficar carregando
const CORES = ["#e8b84b", "#4fb6a8", "#8b8fa8", "#c4706a", "#6a8fc4", "#9a6ac4", "#6ac48f"];
const web = http.createServer(async (q, r) => {
  if (q.url === "/redir") { r.writeHead(302, { location: "/destino" }); return r.end(); }
  if (q.url.startsWith("/brainfm/")) { // monta o botão depois de carregar, como o app de verdade; alterna play/pausa
    r.writeHead(200, { "content-type": "text/html" });
    return r.end(`<title>brain.fm</title><script>setTimeout(()=>{const b=document.createElement("button");b.setAttribute("aria-label","Play");b.textContent="▶";b.onclick=()=>{const t=b.getAttribute("aria-label")==="Play";b.setAttribute("aria-label",t?"Pause":"Play");document.title=t?"tocando":"pausado"};document.body.append(b)},1500)</script>`);
  }
  // Leituras do dia: o "Artigo em destaque" da página principal (API de parse), com imagem.
  if (q.url === "/wiki") {
    r.writeHead(200, { "content-type": "application/json" });
    const artigo = '<a href="/artigo" title="Pontes de Königsberg">';
    return r.end(JSON.stringify({ parse: { text: `<div class="main-page-block-heading">Artigo em destaque</div><div class="main-page-block-contents"><figure><img src="/yt/thumb/3.svg" data-file-width="320"></figure><p>As <b>${artigo}sete pontes de Königsberg</a></b> são um problema de 1736 sobre atravessar a cidade cruzando cada ponte uma vez só.</p><p>Euler provou que era impossível e fundou a teoria dos grafos. <i>(<b>${artigo}Artigo completo...</a></b>)</i></p><div class="tfa-recent">Destacados recentemente</div></div>` } }));
  }
  // Open-Meteo: previsão de hoje com chuva de 60% o dia todo, e uma cidade na busca.
  if (q.url.startsWith("/openmeteo/forecast")) {
    const dia = new Date().toLocaleDateString("sv-SE");
    r.writeHead(200, { "content-type": "application/json" });
    return r.end(JSON.stringify({ daily: { time: [dia], weather_code: [2], temperature_2m_max: [27.2], temperature_2m_min: [18.4] }, hourly: { time: Array.from({ length: 24 }, (_, h) => `${dia}T${String(h).padStart(2, "0")}:00`), precipitation_probability: Array(24).fill(60) } }));
  }
  if (q.url.startsWith("/openmeteo/search")) {
    r.writeHead(200, { "content-type": "application/json" });
    return r.end(JSON.stringify({ results: [{ name: "Santo André", admin1: "São Paulo", country: "Brasil", latitude: -23.66, longitude: -46.53 }] }));
  }
  if (q.url === "/leetcode") {
    r.writeHead(200, { "content-type": "application/json" });
    return r.end(JSON.stringify({ data: { activeDailyCodingChallengeQuestion: { link: "/problems/merge-intervals/", question: { title: "Merge Intervals", difficulty: "Medium", acRate: 49.6, topicTags: [{ name: "Array" }, { name: "Sorting" }], content: '<p>Given an array of <code>intervals</code>, merge all overlapping intervals.</p><p><strong class="example">Example 1:</strong></p><pre>x</pre>' } } } }));
  }
  if (q.url.startsWith("/hn")) {
    r.writeHead(200, { "content-type": "application/json" });
    return r.end(JSON.stringify({ hits: [{ objectID: "42", title: "Show HN: um grafo por dia", url: U("hn-post"), points: 512, num_comments: 87 }] }));
  }
  if (q.url === "/feed.xml") {
    r.writeHead(200, { "content-type": "application/rss+xml" });
    return r.end(`<rss><channel><title>Boletim</title><item><title>O que é um primo &quot;regular&quot;?</title><link>${U("boletim/1")}</link><description><![CDATA[<p>Uma ideia de Kummer que ainda rende.</p>]]></description></item></channel></rss>`);
  }
  if (q.url.startsWith("/yt/feeds/videos.xml")) { // canal seguido: um vídeo de ontem
    r.writeHead(200, { "content-type": "application/atom+xml" });
    return r.end(`<feed><title>Two Minute Papers</title><entry><yt:videoId>seguido01</yt:videoId><title>Nova técnica de renderização</title><link rel="alternate" href="${U("yt/watch?v=seguido01")}"/><author><name>Two Minute Papers</name></author><published>${new Date(Date.now() - 86400000).toISOString()}</published><media:group><media:thumbnail url="${U("yt/thumb/5.svg")}" width="480" height="360"/></media:group></entry></feed>`);
  }
  if (q.url.startsWith("/yt/")) {
    const thumb = (id) => U(`yt/thumb/${id}.svg`);
    if (q.url.startsWith("/yt/thumb/")) {
      const i = Number(q.url.match(/(\d+)\.svg/)?.[1] ?? 0);
      r.writeHead(200, { "content-type": "image/svg+xml" });
      return r.end(`<svg xmlns="http://www.w3.org/2000/svg" width="320" height="180"><rect width="320" height="180" fill="${CORES[i % CORES.length]}"/><circle cx="160" cy="90" r="34" fill="#12141f" opacity=".35"/></svg>`);
    }
    if (q.url === "/yt/playlist?list=WL") { r.writeHead(200, { "content-type": "text/html" }); return r.end(paginaInicial(VIDEOS, "T1", thumb, ytLogado)); }
    if (q.url.startsWith("/yt/watch")) { r.writeHead(200, { "content-type": "text/html" }); return r.end("<title>assistindo</title>"); }
    let corpo = ""; for await (const c of q) corpo += c;
    r.writeHead(200, { "content-type": "application/json" });
    if (q.url.startsWith("/yt/youtubei/v1/browse/edit_playlist")) { removidosYt.push(JSON.parse(corpo)); return r.end(JSON.stringify({ status: "STATUS_SUCCEEDED" })); }
    if (q.url.startsWith("/yt/youtubei/v1/browse")) return r.end(JSON.stringify(continuacao(VIDEOS2, null, thumb)));
  }
  r.writeHead(200, { "content-type": "text/html" });
  r.end(`<title>pg ${q.url}</title>`);
}).listen(WEB, "127.0.0.1");

const pg2Videos = (p) => p.ev(`document.querySelectorAll(".watch-later__video").length`);

let srv = null;
function ligarServico() {
  srv = spawn("node", [`${RAIZ}/servico.mjs`], {
    env: {
      ...process.env, FLOW_BRAVE_VAULT: VAULT, FLOW_BRAVE_PORTA: PORTA, FLOW_BRAVE_PERFIL: `${PROF}/Default`, XDG_STATE_HOME: `${BASE}/state`,
      // Leituras do dia: as embutidas que não têm rota aqui respondem uma página qualquer e saem do grupo.
      FLOW_BRAVE_WIKIPEDIA: U("wiki"), FLOW_BRAVE_LEETCODE: U("leetcode"), FLOW_BRAVE_HN: U("hn?desde={desde}"),
      ...Object.fromEntries(["APOD", "INOVACAO", "FAPESP", "PRAGMATIC", "DOTNET", "QUANTA"].map((id) => [`FLOW_BRAVE_${id}`, U(`sem-feed/${id}`)])),
      FLOW_BRAVE_OPENMETEO: U("openmeteo/forecast"), FLOW_BRAVE_GEOCODING: U("openmeteo/search"),
    },
    stdio: ["ignore", fs.openSync(`${BASE}/srv.log`, "a"), fs.openSync(`${BASE}/srv.log`, "a")],
  });
}
const desligarServico = async () => { srv.kill(); await sleep(500); };

let ev = null;
async function abrir(restaurar, comInterface = true) {
  const pref = `${PROF}/Default/Preferences`;
  if (fs.existsSync(pref)) {
    const j = JSON.parse(fs.readFileSync(pref, "utf8"));
    j.session = { ...j.session, restore_on_startup: restaurar ? 1 : 5 };
    fs.writeFileSync(pref, JSON.stringify(j));
  }
  spawn("/snap/bin/brave", [`--user-data-dir=${PROF}`, `--load-extension=${EXT}`, `--disable-extensions-except=${EXT}`, `--remote-debugging-port=${CDP}`, "--no-first-run", "--disable-session-crashed-bubble", ...(comInterface ? ["--force-renderer-accessibility=form-controls"] : [])], { stdio: "ignore", detached: true }).unref();
  let sw;
  for (let i = 0; i < 60 && !sw; i++) {
    await sleep(1000);
    try { sw = (await (await fetch(`http://127.0.0.1:${CDP}/json/list`)).json()).find((t) => t.url.endsWith("/sw.js")); } catch {}
  }
  if (!sw) throw new Error("service worker não apareceu");
  const ws = new WebSocket(sw.webSocketDebuggerUrl);
  await new Promise((r) => ws.on("open", r));
  let id = 0; const w = new Map();
  ws.on("message", (d) => { const m = JSON.parse(d); w.get(m.id)?.(m); });
  ev = (x) => new Promise((r, e) => {
    const i = ++id;
    w.set(i, (m) => (m.result?.exceptionDetails ? e(new Error(m.result.exceptionDetails.exception?.description)) : r(m.result?.result?.value)));
    ws.send(JSON.stringify({ id: i, method: "Runtime.evaluate", params: { expression: x, awaitPromise: true, returnByValue: true } }));
  });
}
async function fechar() {
  const v = await (await fetch(`http://127.0.0.1:${CDP}/json/version`)).json();
  const w = new WebSocket(v.webSocketDebuggerUrl);
  await new Promise((r) => w.on("open", r));
  w.send(JSON.stringify({ id: 1, method: "Browser.close" }));
  for (let i = 0; i < 25; i++) { await sleep(1000); try { await fetch(`http://127.0.0.1:${CDP}/json/version`); } catch { break; } }
  await sleep(2000);
}

const estado = () => ev(`(async()=>({grupos:(await chrome.tabGroups.query({})).map(g=>({id:g.id,t:g.title,c:g.color,col:g.collapsed})),tabs:(await chrome.tabs.query({})).sort((a,b)=>a.index-b.index).map(t=>({id:t.id,u:t.pendingUrl||t.url,g:t.groupId,a:t.active}))}))()`);
const noGrupo = async (titulo) => { const e = await estado(); const g = e.grupos.find((x) => x.t === titulo); return g ? e.tabs.filter((t) => t.g === g.id).map((t) => t.u) : null; };
const criarGrupo = (titulo, urls, cor = "blue") => ev(`(async()=>{const w=(await chrome.windows.getAll())[0].id;const ids=[];for(const url of ${JSON.stringify(urls)})ids.push((await chrome.tabs.create({url,active:false,windowId:w})).id);const g=await chrome.tabs.group({tabIds:ids,createProperties:{windowId:w}});await chrome.tabGroups.update(g,{title:${JSON.stringify(titulo)},color:${JSON.stringify(cor)}});return g})()`);
const nota = (n) => { try { return fs.readFileSync(`${NOTAS}/${n}.md`, "utf8"); } catch { return null; } };
const editar = (n, f) => fs.writeFileSync(`${NOTAS}/${n}.md`, f(nota(n)));

// Hora da aba por fuso (o relógio da página, não o do serviço).
const fusoPara = (hora) => { let x = hora - new Date().getUTCHours(); if (x < -12) x += 24; if (x > 14) x -= 24; return x === 0 ? "Etc/GMT" : `Etc/GMT${x > 0 ? "-" : "+"}${Math.abs(x)}`; };
// O fuso emulado vale para o processo inteiro, não só para a aba: um segundo override é recusado ("already in
// effect") enquanto outra aba ainda tem o dela. Antes de trocar, desfaz o das abas que ainda o têm.
const comFuso = new Set();
async function fuso(pg, timezoneId) {
  for (const p of comFuso) await p.cdp("Emulation.setTimezoneOverride", { timezoneId: "" });
  comFuso.clear();
  await pg.cdp("Emulation.setTimezoneOverride", { timezoneId });
  comFuso.add(pg);
}
// Nova aba como o Ctrl+T: abre a página e devolve um controle por CDP dela. Se o teste roda na janela do
// bloco do almoço (12:00), a aba vai para as 17h: o modo padrão (mosaico) não pode depender da hora do teste.
async function novaAba() {
  const pg = await abrirPagina("chrome://newtab/");
  const h = new Date().getHours();
  if (h >= 11 && h < 15) {
    await fuso(pg, fusoPara(17));
    await pg.cdp("Page.reload");
  }
  // Espera a página (e o reload, se houve): senão a primeira tecla se perde no meio do carregamento.
  for (let i = 0; i < 40 && !(await pg.ev(`!!document.querySelector(".home__keys")`).catch(() => false)); i++) await sleep(250);
  return sairDaBarra(pg);
}
// A nova aba nasce com o teclado na barra de endereço (F8): os cenários do mosaico a deixam com Esc.
async function sairDaBarra(pg) {
  // A troca da aba em branco pela página da extensão recarrega a página: espera o teclado estar fora da barra por 1,2 s seguidos.
  let calmo = 0;
  for (let i = 0; i < 60 && calmo < 6; i++) {
    if (await pg.ev(`document.activeElement?.classList.contains("address__input") ?? false`).catch(() => false)) { await pg.tecla("Escape"); calmo = 0; } else calmo++;
    await sleep(200);
  }
  return pg;
}
async function abrirPagina(url) {
  const t = await (await fetch(`http://127.0.0.1:${CDP}/json/new?${url}`, { method: "PUT" })).json();
  const ws = new WebSocket(t.webSocketDebuggerUrl);
  await new Promise((r) => ws.on("open", r));
  let id = 0; const w = new Map();
  ws.on("message", (d) => { const m = JSON.parse(d); w.get(m.id)?.(m); });
  const cdp = (method, params = {}) => new Promise((r) => { const i = ++id; w.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
  const pg = {
    id: t.id,
    cdp,
    ev: async (x) => (await cdp("Runtime.evaluate", { expression: x, awaitPromise: true, returnByValue: true })).result?.result?.value,
    // Tecla de verdade (CDP Input), com Shift/Alt quando pedido.
    tecla: async (key, { shift = false, alt = false, ctrl = false } = {}) => {
      const letra = key.length === 1 && key !== " ";
      const vk = letra ? key.toUpperCase().charCodeAt(0) : { " ": 32, Enter: 13, Tab: 9, ArrowDown: 40, ArrowUp: 38, ArrowLeft: 37, ArrowRight: 39, Escape: 27 }[key];
      const code = /^\d$/.test(key) ? `Digit${key}` : letra ? `Key${key.toUpperCase()}` : key === " " ? "Space" : key;
      const modifiers = (alt ? 1 : 0) | (ctrl ? 2 : 0) | (shift ? 8 : 0);
      for (const type of ["keyDown", "keyUp"]) await cdp("Input.dispatchKeyEvent", { type, key, code, modifiers, windowsVirtualKeyCode: vk, ...(type === "keyDown" && !alt && !ctrl ? (letra ? { text: key } : key === "Enter" ? { text: "\r" } : {}) : {}) });
    },
    digitar: (text) => cdp("Input.insertText", { text }),
    foto: async (nome, seletor) => {
      await cdp("Page.bringToFront"); // aba em segundo plano não pinta
      await sleep(500);
      const caixa = seletor && await pg.ev(`(()=>{const r=document.querySelector(${JSON.stringify(seletor)}).getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height,scale:1}})()`);
      const r = await cdp("Page.captureScreenshot", { format: "png", ...(caixa ? { clip: caixa } : {}) });
      const f = path.join(FOTOS, `${nome}.png`);
      fs.writeFileSync(f, Buffer.from(r.result.data, "base64"));
      console.log(`foto ${f}`);
    },
    secao: () => pg.ev(`document.querySelector(".mosaic__cell--active")?.dataset.section ?? null`),
    cards: () => pg.ev(`[...document.querySelectorAll(".backlog__card")].map(c=>({t:c.querySelector(".backlog__title").textContent,meta:c.querySelector(".backlog__meta").textContent,sel:c.classList.contains("backlog__card--selected")}))`),
    videos: () => pg.ev(`[...document.querySelectorAll(".watch-later__video")].map(c=>({t:c.querySelector(".watch-later__title").textContent,sel:c.classList.contains("watch-later__video--selected")}))`),
    texto: (sel) => pg.ev(`document.querySelector(${JSON.stringify(sel)})?.textContent ?? null`),
    fechar: async () => { comFuso.delete(pg); ws.close(); await fetch(`http://127.0.0.1:${CDP}/json/close/${t.id}`); },
  };
  return pg;
}
/** Leva o teclado até a seção (← e → no mosaico). */
async function irPara(pg, secao) {
  for (let i = 0; i < 6; i++) {
    const ordem = await pg.ev(`[...document.querySelectorAll(".mosaic__cell")].map(c=>c.dataset.section)`);
    const atual = await pg.secao();
    if (atual === secao) return true;
    if (!ordem?.includes(secao)) return false;
    await pg.tecla(ordem.indexOf(secao) > ordem.indexOf(atual) ? "ArrowRight" : "ArrowLeft");
    await sleep(100);
  }
  return false;
}
/** Leva a seleção até o card de Tarefas com o título, pelo teclado. */
async function selecionar(pg, titulo) {
  await irPara(pg, "missoes");
  for (let i = 0; i < 8; i++) {
    const c = await pg.cards();
    if (c?.find((x) => x.sel)?.t === titulo) return true;
    if (!c?.some((x) => x.t === titulo)) return false;
    await pg.tecla("ArrowDown");
    await sleep(100);
  }
  return false;
}
/** Abre novas abas até a rotação mostrar o card (cada vista anda uma janela do backlog). */
async function abaCom(titulo) {
  for (let i = 0; i < 8; i++) {
    const pg = await novaAba();
    await espera(`nova aba ${i} carrega as tarefas`, async () => (await pg.cards())?.length > 0 || (await pg.ev(`!!document.querySelector(".backlog--empty")`)), 15000);
    if ((await pg.cards())?.some((c) => c.t === titulo)) return pg;
    if (!(await pg.cards())?.length) console.log(`      a aba mostra: ${JSON.stringify((await pg.ev("document.body.innerText"))?.slice(0, 300))}`);
    await pg.fechar();
  }
  return null;
}
const campoNota = (n, k) => nota(n)?.match(new RegExp(`^${k}: (.*)$`, "m"))?.[1];
const semCampos = (t, ...ks) => ks.reduce((x, k) => x.replace(new RegExp(`^${k}: .*\\n`, "m"), ""), t);
const badge = () => ev(`chrome.action.getBadgeText({})`);
const brainfm = () => ev(`chrome.tabs.query({}).then(ts=>ts.find(t=>t.url.includes("/brainfm/"))?.title ?? null)`);
const servico = (rota, corpo) => fetch(`http://127.0.0.1:${PORTA}${rota}`, {
  headers: { origin: ORIGEM_EXT, "content-type": "application/json" },
  ...(corpo ? { method: "POST", body: JSON.stringify(corpo) } : {}),
});
const focoAtual = async () => (await (await servico("/secao/foco")).json()).foco;
let ORIGEM_EXT = "";
const hojeMais = (dias) => { const d = new Date(); d.setDate(d.getDate() + dias); return d.toLocaleDateString("sv-SE"); };

let falhas = 0;
async function espera(desc, cond, ms = 20000) {
  const fim = Date.now() + ms; let ult;
  while (Date.now() < fim) { try { ult = await cond(); if (ult) { console.log(`ok   ${desc}`); return ult; } } catch (e) { ult = e.message; } await sleep(400); }
  falhas++; console.log(`FALHA ${desc} (último: ${JSON.stringify(ult)})`);
  try { console.log(`      grupos abertos: ${JSON.stringify((await estado()).grupos.map((g) => g.t))}`); } catch {}
}
const igual = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const estavel = async (desc, cond, ms = 8000) => { // a condição precisa continuar valendo
  const fim = Date.now() + ms;
  while (Date.now() < fim) { if (!(await cond())) { falhas++; console.log(`FALHA ${desc}`); return; } await sleep(500); }
  console.log(`ok   ${desc}`);
};

// --- Ciclo do foco (rodada 2026-12-02, F2). `FLOW_BRAVE_E2E_SO=foco` roda só isto, sem o resto do e2e. ---
const SO = process.env.FLOW_BRAVE_E2E_SO ?? "";
const abaAtiva = () => ev(`chrome.tabs.query({active:true,lastFocusedWindow:true}).then(ts=>ts[0]?{id:ts[0].id,url:ts[0].url||ts[0].pendingUrl,g:ts[0].groupId}:null)`);
const ehNovaAba = (t) => !!t && t.g === -1 && /^(chrome:\/\/newtab|chrome-extension:\/\/[^/]+\/quests\/index\.html$)/.test(t.url) && !t.url.includes("missao=");
const grupoAberto = async (titulo) => !!(await estado()).grupos.find((g) => g.t === titulo);
// Esc (com o campo de nota fora de foco) encerra: a mesma tecla do dia a dia, não o botão.
const encerrarPelaPagina = async (pg) => { await pg.ev(`document.activeElement?.blur()`); await pg.tecla("Escape"); };
const maiorIdDeAba = async () => Math.max(...(await estado()).tabs.map((t) => t.id));
const abaExiste = (id) => ev(`chrome.tabs.get(${id}).then(()=>true,()=>false)`);
// `FLOW_BRAVE_E2E_SO=projetos`: só a tela de Projetos, com tarefas feitas no Arquivo e no Projetos (barra de progresso).
async function cenariosProjetos() {
  fs.writeFileSync(PROJ, ["### 📋️ Sem Categoria", "- [ ] existente", "", "---", "## 🏠 Casa", "- [x] lavar ✅ 2026-11-01", "- [x] pai ✅ 2026-11-01", "- [ ] pintar", "", "---", "## 🖥️ Escritório", "- [ ] a", "- [ ] b", "", "---", "## 💰 Finanças", "- [x] pagar ✅ 2026-11-01", ""].join("\n"));
  fs.mkdirSync(`${VAULT}/Recursos`, { recursive: true });
  fs.writeFileSync(`${VAULT}/Recursos/Arquivo.md`, ["## 🖥️ Escritório", "- [x] velha ✅ 2026-10-01", "- [x] outra ✅ 2026-10-02", "- [x] mais ✅ 2026-10-03", ""].join("\n"));
  await sleep(1500);
  const pg = await novaAba();
  await espera("nova aba pronta", () => pg.ev(`!!document.querySelector(".home__keys")`), 15000);
  await pg.cdp("Page.bringToFront");
  await pg.tecla("p");
  await espera("Projetos abre com as áreas", () => pg.ev(`document.querySelectorAll(".projects__area").length > 0`));
  await espera("cada projeto tem a barra de progresso", () => pg.ev(`document.querySelectorAll(".projects__area-bar").length >= 4`));
  await espera("Escritório: 3 do Arquivo sobre 5", () => pg.ev(`[...document.querySelectorAll(".projects__area")].some(e => e.textContent.includes("Escritório") && e.querySelector('[role=progressbar]')?.getAttribute("aria-valuenow") === "3" && e.querySelector('[role=progressbar]')?.getAttribute("aria-valuemax") === "5")`));
  await pg.foto("f9-01-projetos");
  await espera("projeto com tudo concluído fica verde", () => pg.ev(`[...document.querySelectorAll(".projects__area--done")].some(e => e.textContent.includes("Finanças"))`));
  await pg.foto("f4-01-projeto-concluido-verde");
  await pg.tecla("ArrowDown"); await pg.tecla("ArrowDown");
  await sleep(500);
  await pg.foto("f9-02-selecao");
  // Del num projeto concluído o arquiva, com o snackbar do Ctrl+Z.
  for (let i = 0; i < 6 && !(await pg.ev(`document.querySelector(".projects__area--current")?.textContent.includes("Finanças") ?? false`)); i++) { await pg.tecla("ArrowDown"); await sleep(150); }
  await pg.tecla("Delete");
  await espera("Del arquiva o projeto concluído e mostra o snackbar", () => pg.ev(`!!document.querySelector(".snackbar") && ![...document.querySelectorAll(".projects__area")].some(e => e.textContent.includes("Finanças"))`));
  await pg.foto("f4-02-snackbar-desfazer");
  await pg.tecla("z", { ctrl: true });
  await espera("Ctrl+Z desfaz o arquivamento", () => pg.ev(`[...document.querySelectorAll(".projects__area")].some(e => e.textContent.includes("Finanças"))`));
  await pg.fechar();
}

// --- Barra de endereço da nova aba (rodada 2026-12-02, F8). `FLOW_BRAVE_E2E_SO=endereco` roda só isto. ---
async function cenariosEndereco() {
  ORIGEM_EXT = `chrome-extension://${await ev("chrome.runtime.id")}`;
  await sleep(3000);
  const foco = (pg) => pg.ev(`document.activeElement?.classList.contains("address__input") ?? false`);
  const urlDaAba = (pg) => ev(`chrome.tabs.query({}).then(ts=>ts.find(t=>t.id===${pg.tabId})?.url ?? null)`);

  // Nova aba: o service worker a troca pela página da extensão e o teclado nasce na barra.
  const pg = await abrirPagina("chrome://newtab/");
  pg.tabId = Math.max(...(await estado()).tabs.map((t) => t.id));
  await espera("a nova aba vira a página da extensão", async () => /\/quests\/index\.html$/.test((await urlDaAba(pg)) ?? ""), 15000);
  await espera("a barra de endereço nasce com o teclado", () => foco(pg), 15000);
  console.log(`      document.hasFocus() na nova aba: ${await pg.ev("document.hasFocus()")}`);
  await pg.foto("f8-01-barra-focada");

  // Sugestões: uma aba aberta aparece como "Mudar para a aba", e a primeira linha é a ação de Enter.
  const alvo = await ev(`chrome.tabs.create({url:${JSON.stringify(U("zeta-pagina"))},active:false}).then(t=>t.id)`);
  await sleep(1500);
  await pg.digitar("zeta");
  await espera("digitar mostra a pesquisa e a aba aberta", () => pg.ev(`document.querySelector(".address__rows")?.textContent.includes("Pesquisar zeta") && document.querySelector(".address__rows")?.textContent.includes("Mudar para a aba")`));
  await pg.foto("f8-02-sugestoes");
  await pg.tecla("Escape");
  await espera("Esc com sugestões só as fecha", async () => !(await pg.ev(`!!document.querySelector(".address__rows")`)) && (await foco(pg)));
  await pg.tecla("Escape");
  await espera("Esc sem sugestões sai da barra", async () => !(await foco(pg)));
  await pg.tecla("l", { ctrl: true });
  await espera("Ctrl+L volta à barra", () => foco(pg));
  await pg.tecla("Escape"); // texto vazio: sai
  await pg.tecla("F6");
  await espera("F6 volta à barra", () => foco(pg));
  await pg.tecla("ArrowDown");
  await espera("↓ sem sugestões sai da barra", async () => !(await foco(pg)));
  await pg.tecla("d", { alt: true });
  await espera("Alt+D volta à barra", () => foco(pg));

  // Enter numa aba sugerida troca para ela e fecha a nova aba em branco.
  await pg.digitar("zeta");
  await espera("sugestão da aba", () => pg.ev(`document.querySelector(".address__rows")?.textContent.includes("Mudar para a aba")`));
  await pg.tecla("ArrowDown"); await pg.tecla("ArrowDown");
  await pg.tecla("Enter");
  await espera("Enter na aba aberta muda para ela", async () => (await abaAtiva())?.id === alvo, 15000);
  await espera("e a nova aba em branco fecha", async () => !(await abaExiste(pg.tabId)), 10000);

  // Endereço: Enter navega na própria aba; texto solto pesquisa; Alt+Enter abre em nova aba.
  const pg2 = await abrirPagina("chrome://newtab/");
  pg2.tabId = Math.max(...(await estado()).tabs.map((t) => t.id));
  await espera("outra nova aba com a barra focada", () => foco(pg2), 15000);
  await pg2.digitar(`127.0.0.1:${WEB}/destino`);
  await pg2.tecla("Enter");
  await espera("endereço navega na própria aba", async () => (await urlDaAba(pg2)) === U("destino"), 15000);
  const pg3 = await abrirPagina("chrome://newtab/");
  pg3.tabId = Math.max(...(await estado()).tabs.map((t) => t.id));
  await espera("terceira nova aba com a barra focada", () => foco(pg3), 15000);
  await pg3.digitar(`127.0.0.1:${WEB}/outra`);
  await pg3.tecla("Enter", { alt: true });
  await espera("Alt+Enter abre em nova aba", async () => (await estado()).tabs.some((t) => t.u === U("outra")), 15000);
  await espera("e a nova aba continua com a página da extensão", async () => /quests\/index\.html$/.test((await urlDaAba(pg3)) ?? ""));
  await pg3.digitar("receita de pao");
  await pg3.tecla("Enter");
  await espera("texto solto vai para a pesquisa do navegador", async () => !/quests\/index\.html$/.test((await urlDaAba(pg3)) ?? "x"), 15000);
}
async function cenariosFoco() {
  ORIGEM_EXT = `chrome-extension://${await ev("chrome.runtime.id")}`;
  await sleep(3000);

  // Bug: tarefa vira grupo (Enter), ganha nota (N), encerra (Esc). O grupo some, mas a aba tem de voltar a ser uma nova aba comum.
  fs.appendFileSync(PROJ, "- [ ] TONE ➕ 2026-10-03\n");
  const pgT = await abaCom("TONE");
  if (pgT && (await selecionar(pgT, "TONE"))) {
    await pgT.tecla("Enter");
    await espera("TONE: Enter cria o grupo e o foco", async () => (await noGrupo("TONE"))?.length === 1 && (await focoAtual())?.titulo === "TONE", 30000);
    await espera("TONE: modo foco na página", () => pgT.ev(`document.querySelector(".quest-screen__title")?.textContent === "TONE"`), 15000);
    await espera("TONE: os botões são Encerrar, Adiar e Ir ao grupo", async () => igual(await pgT.ev(`[...document.querySelectorAll(".quest-screen__button")].map(b=>b.querySelector("span").textContent)`), ["Encerrar", "Adiar", "Ir ao grupo"]), 5000);
    await espera("TONE: a legenda diz Esc encerrar", async () => /Esc\s*encerrar.*A\s*adiar.*G\s*ir ao grupo/.test(await pgT.texto(".home__keys")), 5000);
    await pgT.cdp("Page.bringToFront");
    await pgT.foto("f2-01-foco");
    await pgT.tecla("i");
    await pgT.digitar("ajustar o timbre");
    await pgT.tecla("Enter");
    await espera("TONE: a nota é gravada", () => /## Notas\n- .* ajustar o timbre/.test(nota("TONE") ?? ""), 15000);
    const abaDaMissao = await abaAtiva();
    const maiorAntes = await maiorIdDeAba();
    await pgT.tecla("Escape"); // 1º Esc: sai do campo de nota
    await sleep(500);
    if (await focoAtual()) console.log("ok   Esc no campo de nota só sai do campo, o foco continua"); else { falhas++; console.log("FALHA Esc no campo de nota encerrou o foco"); }
    await pgT.tecla("Escape"); // 2º: encerra
    await espera("TONE: o foco encerra e o grupo fecha, salvo", async () => !(await focoAtual()) && !(await grupoAberto("TONE")) && /estado: fechado/.test(nota("TONE") ?? ""), 40000);
    await espera("TONE: o navegador fica numa nova aba comum, ativa e fora do grupo, em vez de cair em outra aba", async () => { const a = await abaAtiva(); return ehNovaAba(a) && (a.id === abaDaMissao?.id || a.id > maiorAntes); }, 15000);
  } else { falhas++; console.log("FALHA TONE não apareceu em Tarefas"); }
  await pgT?.fechar().catch(() => {});

  // Bug: Projetos > grupo fechado > Enter foca (abre o grupo) > encerrar: o grupo tem de fechar de novo. E, como o foco
  // começou em Projetos, encerrar volta para lá, com a mesma tarefa selecionada.
  await criarGrupo("Grupo de Projetos", [U("gp1"), U("gp2")]);
  await espera("GP: o grupo vira nota e tarefa", () => /estado: aberto/.test(nota("Grupo de Projetos") ?? "") && fs.readFileSync(PROJ, "utf8").includes("Grupo de Projetos|"), 20000);
  await sleep(6000);
  execFileSync("python3", ["-W", "ignore", `${RAIZ}/interface.py`, "fechar", "Grupo de Projetos"], { env: { ...process.env, FLOW_BRAVE_PERFIL: `${PROF}/Default` }, timeout: 90000 });
  await espera("GP: fechado à mão, a nota guarda o grupo salvo", async () => !(await grupoAberto("Grupo de Projetos")) && /estado: fechado/.test(nota("Grupo de Projetos") ?? ""), 60000);
  const pgP = await novaAba();
  await espera("GP: nova aba pronta", () => pgP.ev(`!!document.querySelector(".home__keys")`), 15000);
  await pgP.cdp("Page.bringToFront");
  await pgP.tecla("p");
  await espera("GP: Projetos abre", () => pgP.ev(`document.querySelectorAll(".projects__area").length > 0`));
  await pgP.tecla("Enter");
  let achou = false;
  for (let i = 0; i < 30 && !achou; i++) {
    achou = await pgP.ev(`document.querySelector(".mission-row--selected .mission-row__title")?.textContent.includes("Grupo de Projetos") ?? false`);
    if (!achou) await pgP.tecla("ArrowDown");
  }
  if (achou) {
    await pgP.tecla("Enter");
    await espera("GP: Enter abre o grupo, com a aba em foco", async () => (await grupoAberto("Grupo de Projetos")) && (await focoAtual())?.titulo === "Grupo de Projetos", 40000);
    await espera("GP: a página mostra o foco", () => pgP.ev(`document.querySelector(".quest-screen__title")?.textContent === "Grupo de Projetos"`), 20000);
    await encerrarPelaPagina(pgP); // logo em seguida: o ciclo ainda pode ver o grupo como fechado
    await espera("GP: encerrar fecha o grupo (salvo, não apagado)", async () => !(await focoAtual()) && !(await grupoAberto("Grupo de Projetos")) && /estado: fechado/.test(nota("Grupo de Projetos") ?? ""), 40000);
    await espera("GP: e volta para Projetos, com a mesma tarefa selecionada", () => pgP.ev(`document.querySelector(".mission-row--selected .mission-row__title")?.textContent.includes("Grupo de Projetos") ?? false`), 20000);
    await pgP.cdp("Page.bringToFront");
    await pgP.foto("f2-02-volta-ao-projetos");
    await pgP.tecla("Escape"); await pgP.tecla("Escape");
    await pgP.fechar().catch(() => {});
    const pgOutra = await novaAba();
    await espera("GP: a próxima nova aba abre na tela de sempre, sem voltar a Projetos", async () => (await pgOutra.cards())?.length > 0 || (await pgOutra.ev(`!!document.querySelector(".home__keys")`)), 15000);
    if (await pgOutra.ev(`!!document.querySelector(".projects__area")`)) { falhas++; console.log("FALHA a volta a Projetos se repetiu"); } else console.log("ok   a volta a Projetos vale uma vez só");
    await pgOutra.fechar().catch(() => {});
  } else { falhas++; console.log("FALHA GP: a linha do grupo não apareceu em Projetos"); await pgP.fechar().catch(() => {}); }

  // Adiar no foco: abre o seletor de dia e só depois grava, encerra e fecha. Esc no seletor cancela e o foco continua.
  fs.appendFileSync(PROJ, "- [ ] Adiar pelo foco ➕ 2026-10-04\n");
  const pgA = await abaCom("Adiar pelo foco");
  if (pgA && (await selecionar(pgA, "Adiar pelo foco"))) {
    await pgA.tecla("Enter");
    await espera("ADI: Enter cria o grupo e o foco", async () => (await noGrupo("Adiar pelo foco"))?.length === 1 && (await focoAtual())?.titulo === "Adiar pelo foco", 30000);
    await espera("ADI: modo foco na página", () => pgA.ev(`document.querySelector(".quest-screen__title")?.textContent === "Adiar pelo foco"`), 15000);
    await pgA.cdp("Page.bringToFront");
    await pgA.ev(`document.activeElement?.blur()`);
    await pgA.tecla("a");
    await espera("ADI: A abre o seletor de dia, sem gravar nada ainda", async () => (await pgA.ev(`!!document.querySelector(".sheet .day-strip")`)) && !!(await focoAtual()) && !/revisar:/.test(nota("Adiar pelo foco") ?? ""), 5000);
    await sleep(600);
    await pgA.foto("f2-03-adiar-seletor", ".sheet__panel");
    await pgA.tecla("Escape");
    await espera("ADI: Esc cancela o seletor e o foco continua", async () => !(await pgA.ev(`!!document.querySelector(".sheet")`)) && !!(await focoAtual()), 5000);
    await pgA.tecla("a");
    await espera("ADI: A abre de novo", () => pgA.ev(`!!document.querySelector(".sheet .day-strip")`), 5000);
    await pgA.tecla("ArrowRight");
    await pgA.tecla("ArrowRight");
    await pgA.tecla("Enter");
    await espera("ADI: Enter grava o dia, encerra o foco e fecha o grupo", async () => !(await focoAtual()) && !(await grupoAberto("Adiar pelo foco")), 40000);
    const dia = campoNota("Adiar pelo foco", "revisar");
    if (dia && dia > HOJE && campoNota("Adiar pelo foco", "adiamentos") === "1") console.log(`ok   a nota guarda o dia escolhido (${dia}) e o adiamento`); else { falhas++; console.log(`FALHA adiar: revisar=${dia}, nota=${nota("Adiar pelo foco")}`); }
    await espera("ADI: o grupo adiado fica salvo, com a nota", () => /estado: fechado/.test(nota("Adiar pelo foco") ?? ""), 30000);
    await espera("ADI: a aba é uma nova aba comum", async () => ehNovaAba(await abaAtiva()), 15000);
  } else { falhas++; console.log("FALHA ADI: tarefa não apareceu em Tarefas"); }
  await pgA?.fechar().catch(() => {});

  // Popup (o atalho Alt+Q abre este endereço). Sem foco: o criador de tarefa, com o teclado desde o início.
  const pop = await abrirPagina(`${ORIGEM_EXT}/quests/index.html?popup`);
  await pop.cdp("Page.bringToFront");
  await espera("POPUP: sem foco abre o criador de tarefa, com o cursor na linha", () => pop.ev(`document.activeElement?.classList.contains("creator__input")`), 10000);
  await pop.foto("f2-04-popup-criador");
  await pop.digitar("Tarefa do popup amanhã");
  await pop.tecla("Enter");
  await espera("POPUP: Enter cria a tarefa no Projetos, com a data", () => new RegExp(`^- \\[ \\] Tarefa do popup .*⏳ ${hojeMais(1)}`, "m").test(fs.readFileSync(PROJ, "utf8")), 15000);
  await espera("POPUP: e o popup se fecha sozinho", async () => !(await (await fetch(`http://127.0.0.1:${CDP}/json/list`)).json()).some((t) => t.id === pop.id), 10000);

  // Com foco: Encerrar, Adiar e Ir ao grupo; Esc encerra; Alt+A abre o seletor, Esc volta.
  await criarGrupo("Foco do popup", [U("fp1"), U("fp2")]);
  await espera("POPUP: o grupo vira nota", () => /estado: aberto/.test(nota("Foco do popup") ?? ""), 20000);
  const idFoco = campoNota("Foco do popup", "id");
  await servico("/acao/missoes", { acao: "abrir", id: idFoco });
  await espera("POPUP: o foco começa", async () => (await focoAtual())?.titulo === "Foco do popup", 40000);
  const pop2 = await abrirPagina(`${ORIGEM_EXT}/quests/index.html?popup`);
  await pop2.cdp("Page.bringToFront");
  await espera("POPUP: com foco mostra Encerrar, Adiar e Ir ao grupo", async () => igual(await pop2.ev(`[...document.querySelectorAll(".focus-popup__button")].map(b=>b.textContent)`), ["Encerrar", "Adiar", "Ir ao grupo"]), 10000);
  await pop2.foto("f2-05-popup-foco", ".focus-popup");
  await pop2.tecla("a", { alt: true });
  await espera("POPUP: Alt+A abre o seletor de dia", () => pop2.ev(`!!document.querySelector(".sheet .day-strip")`), 5000);
  await sleep(500);
  await pop2.foto("f2-06-popup-adiar", ".sheet__panel");
  await pop2.tecla("Escape");
  await espera("POPUP: Esc volta ao foco, que continua", async () => (await pop2.ev(`!!document.querySelector(".focus-popup__title")`)) && !!(await focoAtual()), 5000);
  await pop2.digitar("rascunho");
  await pop2.tecla("Escape");
  await espera("POPUP: Esc com rascunho só limpa o campo", async () => (await pop2.ev(`document.querySelector(".note-input__field").value === ""`)) && !!(await focoAtual()), 5000);
  await pop2.tecla("Escape");
  await espera("POPUP: Esc encerra o foco", async () => !(await focoAtual()), 20000);
  await espera("POPUP: e o popup se fecha", async () => !(await (await fetch(`http://127.0.0.1:${CDP}/json/list`)).json()).some((t) => t.id === pop2.id), 10000);
}

// --- Tema (rodada 2026-12-02, F10). `FLOW_BRAVE_E2E_SO=tema` roda só isto. Só teclado: a linha Tema da config troca o preset
// com prévia ao vivo, e a tela de ajustes muda o destaque, o fundo e o desfoque, sempre gravando em `brave.tema`. ---
async function cenarioTema() {
  const brave = () => JSON.parse(fs.readFileSync(CONFIG, "utf8")).brave;
  const abrirTema = async (pg) => {
    await pg.tecla(",");
    await espera("a config abre", () => pg.ev(`!!document.querySelector(".config")`));
    for (let i = 0; i < 6; i++) await pg.tecla("ArrowDown"); // 4 seções, favoritos, cidade: a próxima é o Tema
    await espera("a linha Tema está selecionada, com a legenda do preset", async () => /Tema/.test(await pg.texto(".config__rows")) && /preset/.test((await pg.texto(".config__keys")) ?? ""));
  };
  const cor = (pg, nome) => pg.ev(`getComputedStyle(document.documentElement).getPropertyValue("--${nome}").trim()`);
  const pg = await novaAba();
  await espera("a nova aba carrega", () => pg.ev(`!!document.querySelector(".mosaic__cell")`), 15000);
  if ((await cor(pg, "bg")) === "#12141f" && (await cor(pg, "color-accent")) === "#4fb6a8") console.log("ok   sem tema salvo, o padrão Quests"); else { falhas++; console.log("FALHA o padrão não é o Quests"); }
  // Cada preset com a config aberta (prévia ao vivo) e depois no mosaico, sem o painel.
  const presets = ["quests", "claro", "grafite", "contraste", "aurora"];
  await abrirTema(pg);
  await pg.foto("f10-01-config-tema", ".config__panel");
  for (const id of presets.slice(1)) {
    await pg.tecla("ArrowRight");
    await espera(`→ troca para ${id}: grava e aplica na hora`, async () => brave().tema?.preset === id && (await cor(pg, "bg")) !== "#12141f");
    await pg.tecla("Escape");
    await espera("Esc fecha a config", () => pg.ev(`!document.querySelector(".config")`));
    await pg.foto(`f10-02-preset-${id}`);
    await abrirTema(pg);
  }
  await pg.tecla("ArrowRight");
  await espera("depois do último preset volta ao Quests", () => brave().tema?.preset === "quests");
  await pg.tecla("ArrowLeft");
  await espera("← volta ao último", () => brave().tema?.preset === "aurora");
  await pg.tecla("ArrowRight");
  // Ajustes: destaque, fundo, desfoque e restaurar.
  await pg.tecla("Enter");
  await espera("Enter abre os ajustes do tema", async () => /Cor de destaque/.test(await pg.texto(".config__rows")) && /Desfoque/.test(await pg.texto(".config__rows")));
  await pg.foto("f10-03-ajustes", ".config__panel");
  await pg.tecla("ArrowDown"); await pg.tecla("Enter");
  await espera("Enter na cor abre o formulário", () => pg.ev(`document.activeElement?.closest(".config__form") !== null`));
  await pg.ev(`document.activeElement.select()`); await pg.digitar("#202020"); await pg.tecla("Enter");
  await espera("uma cor sem contraste é recusada, com o motivo", async () => /difícil de ler/.test((await pg.texto(".config__form")) ?? "") && brave().tema?.acento === undefined);
  await pg.ev(`document.activeElement.select()`); await pg.digitar("#ff8800"); await pg.tecla("Enter");
  await espera("a cor boa grava e aplica", async () => brave().tema?.acento === "#ff8800" && (await cor(pg, "color-accent")) === "#ff8800");
  await pg.tecla("ArrowDown"); await pg.tecla("Enter");
  await espera("Enter no fundo abre o formulário", () => pg.ev(`document.activeElement?.closest(".config__form") !== null`));
  await pg.ev(`document.activeElement.select()`); await pg.digitar("#001a33"); await pg.tecla("Tab");
  await pg.ev(`document.activeElement.select()`); await pg.digitar("#4a1a5c"); await pg.tecla("Enter");
  await espera("o degradê grava e aplica", async () => brave().tema?.fundo?.tipo === "degrade" && brave().tema.fundo.de === "#001a33" && (await cor(pg, "page-grad-0")) === "#001a33");
  await pg.tecla("ArrowDown"); await pg.tecla("ArrowRight");
  await espera("→ no desfoque grava 125%", async () => brave().tema?.desfoque === 125 && (await cor(pg, "blur-scale")) === "1.25");
  await pg.foto("f10-04-ajustes-aplicados", ".config__panel");
  await pg.tecla("Escape"); await pg.tecla("Escape");
  await pg.foto("f10-05-mosaico-personalizado");
  await pg.fechar();
  // Antes do primeiro paint: a aba nova já nasce com o tema, sem esperar a config.
  const pg2 = await novaAba();
  await espera("a nova aba nasce com o tema (cache)", async () => (await cor(pg2, "color-accent")) === "#ff8800" && (await cor(pg2, "page-grad-0")) === "#001a33");
  await pg2.tecla(",");
  for (let i = 0; i < 6; i++) await pg2.tecla("ArrowDown");
  await pg2.tecla("Enter");
  for (let i = 0; i < 4; i++) await pg2.tecla("ArrowDown");
  await pg2.tecla("Enter");
  await espera("Restaurar o preset remove os ajustes", () => { const t = brave().tema; return t?.acento === undefined && t?.fundo === undefined && t?.desfoque === undefined; });
  await pg2.tecla("Escape"); await pg2.tecla("Escape");
  await pg2.fechar();
}

// --- Sincronia git (rodada 2026-12-02, F11). `FLOW_BRAVE_E2E_SO=sincronia` roda só isto. O vault vira um repositório
// com um remote bare local (o endereço https é só o nome, redirecionado por insteadOf): nunca toca o remoto real. ---
async function cenarioSincronia() {
  ORIGEM_EXT = `chrome-extension://${await ev("chrome.runtime.id")}`;
  const g = (cwd, ...a) => execFileSync("git", a, { cwd, encoding: "utf8" });
  const remoto = `${BASE}/remoto.git`;
  g(BASE, "init", "-q", "--bare", "-b", "main", remoto);
  g(VAULT, "init", "-q", "-b", "main");
  for (const [k, v] of [["user.name", "e2e"], ["user.email", "e2e@t"], [`url.${remoto}.insteadOf`, "https://exemplo.invalid/raul/flow.git"]]) g(VAULT, "config", k, v);
  g(VAULT, "remote", "add", "origin", "https://exemplo.invalid/raul/flow.git");
  fs.writeFileSync(`${VAULT}/.gitignore`, ".agents/flow.secrets.json\n");
  g(VAULT, "add", "-A");
  g(VAULT, "commit", "-q", "-m", "início");
  g(VAULT, "push", "-q", "origin", "HEAD:main");
  const TOKEN = "github_pat_E2E1234567890";
  const estadoSinc = async () => (await servico("/sincronia")).json();

  const pg = await novaAba();
  await espera("a nova aba carrega", () => pg.ev(`!!document.querySelector(".mosaic__cell")`), 15000);
  await pg.tecla(",");
  await espera("vírgula abre a config", () => pg.ev(`!!document.querySelector(".config")`));
  for (let i = 0; i < 7; i++) await pg.tecla("ArrowDown");
  await espera("a última linha é a Sincronia, sem token", async () => /Sincronia git[\s\S]*sem token/.test(await pg.texto(".config__rows")));
  await pg.foto("f11-01-config-sincronia", ".config__panel");
  await pg.tecla("Enter");
  await espera("Enter abre a tela de sincronia, com o foco no usuário", () => pg.ev(`document.activeElement?.closest(".config__sync") !== null`));
  const alturaPainel = () => pg.ev(`document.querySelector(".config__panel").getBoundingClientRect().height`);
  const antes = await alturaPainel();
  await pg.digitar("raul");
  await pg.tecla("Tab");
  await pg.digitar(TOKEN);
  await pg.tecla("Enter");
  await espera("Enter salva: token configurado e sem eco do token", async () => { const e = await estadoSinc(); return e.token === true && e.usuario === "raul" && !JSON.stringify(e).includes(TOKEN); });
  await espera("o campo do token esvazia", () => pg.ev(`document.querySelector('.config__field input[type=password]').value === ""`));
  const segredos = fs.readFileSync(`${VAULT}/.agents/flow.secrets.json`, "utf8");
  if (!segredos.includes(TOKEN)) { falhas++; console.log("FALHA o token não foi para o arquivo de segredos"); }
  await pg.foto("f11-02-sincronia-token", ".config__panel");
  await espera("o QR não aparece antes do pedido", () => pg.ev(`!document.querySelector(".config__qr img")`));

  fs.writeFileSync(`${VAULT}/Prática/e2e-sincronia.md`, "nota do e2e\n");
  await servico("/sincronia", { acao: "agora" });
  await espera("o serviço commita e publica a nota", () => /Sincronia/.test(g(remoto, "log", "-1", "--format=%s", "main")) && g(remoto, "ls-tree", "-r", "--name-only", "main").includes("e2e-sincronia.md"), 60000);
  await espera("o estado mostra o último sync, sem erro", async () => { const e = await estadoSinc(); return !!e.ultimoSync && e.erro === null; }, 20000);
  if (g(VAULT, "log", "-p", "--all").includes(TOKEN) || fs.readFileSync(`${VAULT}/.git/config`, "utf8").includes(TOKEN)) { falhas++; console.log("FALHA o token vazou para o git"); }

  await pg.ev(`[...document.querySelectorAll(".config__secondary")].find((b) => /QR/.test(b.textContent)).click()`);
  await espera("Mostrar QR Code mostra a imagem", () => pg.ev(`document.querySelector(".config__qr img")?.naturalWidth > 0`));
  await espera("o painel não mudou de tamanho", async () => Math.abs((await alturaPainel()) - antes) < 1);
  await pg.foto("f11-03-sincronia-qr", ".config__panel");
  await pg.tecla("Escape");
  await espera("Esc esconde o QR e continua na tela", () => pg.ev(`!document.querySelector(".config__qr img") && !!document.querySelector(".config__sync")`));
  await pg.tecla("Escape");
  await espera("Esc volta à lista", () => pg.ev(`!document.querySelector(".config__sync") && !!document.querySelector(".config__rows")`));
  await pg.foto("f11-04-config-sincronia-ligada", ".config__panel");
}

try {
  ligarServico();
  await abrir(false);
  // O bloco abaixo (o e2e inteiro) não é indentado de propósito: só abre este `if` para o atalho do foco.
  if (SO === "foco") { await cenariosFoco(); await fechar(); } else if (SO === "projetos") { await cenariosProjetos(); await fechar(); } else if (SO === "sincronia") { await cenarioSincronia(); await fechar(); } else if (SO === "endereco") { await cenariosEndereco(); await fechar(); } else if (SO === "tema") { await cenarioTema(); await fechar(); } else {

  // Nascimento e sentido navegador > nota
  await criarGrupo("Pesquisa", [U("a"), U("b")]);
  await espera("grupo vira nota", () => nota("Pesquisa")?.includes(U("b")));
  await espera("título da página na nota", () => nota("Pesquisa")?.includes("[pg /a]"));
  await espera("grupo vira tarefa", () => /- \[ \] (?:🟢 |⚪ )?\[\[Prática\/Tarefas\/Brave\/Pesquisa\|Pesquisa\]\]/.test(fs.readFileSync(PROJ, "utf8")));

  // Nota > navegador
  editar("Pesquisa", (t) => t + `- [novo](${U("c")})\n`);
  await espera("linha nova abre aba no grupo", async () => (await noGrupo("Pesquisa"))?.includes(U("c")));
  editar("Pesquisa", (t) => t.split("\n").filter((l) => !l.includes(`${U("a")})`)).join("\n"));
  await espera("linha apagada fecha aba", async () => { const g = await noGrupo("Pesquisa"); return g && !g.includes(U("a")); });
  editar("Pesquisa", (t) => { const l = t.split("\n"); const i = l.findIndex((x) => x.includes(`${U("b")})`)), j = l.findIndex((x) => x.includes(`${U("c")})`)); [l[i], l[j]] = [l[j], l[i]]; return l.join("\n"); });
  await espera("reordenar na nota reordena abas", async () => igual(await noGrupo("Pesquisa"), [U("c"), U("b")]));
  editar("Pesquisa", (t) => t.replace("cor: blue", "cor: red"));
  await espera("cor na nota muda o grupo", async () => (await estado()).grupos.find((g) => g.t === "Pesquisa")?.c === "red");

  // Navegador > nota
  await ev(`chrome.tabs.query({}).then(ts=>chrome.tabs.update(ts.find(t=>t.url===${JSON.stringify(U("b"))}).id,{url:${JSON.stringify(U("b2"))}}))`);
  await espera("navegar atualiza a nota", () => nota("Pesquisa")?.includes(U("b2")) && !nota("Pesquisa").includes(`${U("b")})`));

  // Quests na nova aba: duas colunas, prioridade, adiar, YouTube, foco com badge, popup, notas
  ORIGEM_EXT = `chrome-extension://${await ev("chrome.runtime.id")}`;
  fs.writeFileSync(`${NOTAS}/Estudar grafos.md`, `---\ncategoria: Estudos\nmotivo: base para a prova\n---\n- [g](${U("g1")})\n- [g2](${U("g2")})\n`);
  await espera("nota com campos do usuário vira grupo", async () => (await noGrupo("Estudar grafos"))?.length === 2);
  await espera("títulos das abas chegam à nota", () => nota("Estudar grafos")?.includes("[pg /g2]"));
  await espera("e o serviço preserva categoria e motivo", () => /estado: aberto/.test(nota("Estudar grafos") ?? "") && nota("Estudar grafos").includes("categoria: Estudos") && nota("Estudar grafos").includes("motivo: base para a prova"));
  const recusaHttp = await fetch(`http://127.0.0.1:${PORTA}/secao/missoes`, { headers: { origin: "https://site-malicioso.example" } }).then((r) => r.status);
  if (recusaHttp === 403) console.log("ok   página web não lê as tarefas"); else { falhas++; console.log(`FALHA tarefas abertas a outra origem (${recusaHttp})`); }

  // 7 grupos no backlog: Pesquisa, Estudar grafos e estes 5 (os 3 primeiros vão ao box de comparação).
  const PARA_COMPARAR = ["Ler artigo", "Planejar viagem", "Revisar contrato"];
  [...PARA_COMPARAR, "Ler livro", "Treinar escalas"].forEach((t, i) => fs.writeFileSync(`${NOTAS}/${t}.md`, `- [c${i}](${U(`cmp${i}`)})\n`));
  for (const t of [...PARA_COMPARAR, "Ler livro", "Treinar escalas"]) await espera(`"${t}" vira grupo`, async () => (await noGrupo(t))?.length === 1);

  let pg = await novaAba();
  await espera("nova aba mostra os cards", async () => (await pg.cards())?.some((c) => c.t === "Estudar grafos"), 15000);
  await espera("YouTube sem login: mensagem com o que fazer, não carregando eterno", async () => (await pg.texto(".watch-later"))?.includes("Entre na sua conta em youtube.com") && (await pg.texto(".watch-later__retry"))?.includes("tentar de novo"), 30000);
  await pg.foto("00-youtube-sem-login");
  ytLogado = true;
  await pg.tecla("u"); // de qualquer seção: Hoje não tem o que atualizar, então atualiza as que têm
  await espera("U tenta de novo e traz 6 vídeos (página + continuação)", async () => (await pg.videos())?.length === 6, 30000);
  const duracoesVistas = await pg.ev(`[...document.querySelectorAll(".watch-later__duration")].map(d=>d.textContent)`);
  const faixas = duracoesVistas.map((d) => (segundos(d) <= 600 ? "c" : segundos(d) <= 1500 ? "m" : "l")).join("");
  if (faixas === "ccmmll" && duracoesVistas.every((d, i) => i === 0 || segundos(d) >= segundos(duracoesVistas[i - 1]))) console.log(`ok   vídeos: 2 curtos, 2 médios, 2 longos, do mais curto ao mais longo (${duracoesVistas.join(" ")})`);
  else { falhas++; console.log(`FALHA faixas de duração: ${duracoesVistas.join(" ")}`); }
  await espera("7 cards em Tarefas", async () => (await pg.cards()).length === 7);
  await espera("sem Rotinas.md, Hoje diz como começar", async () => (await pg.texto(".today"))?.includes("Crie Prática/Rotinas.md"));
  const linhasHoje = () => pg.ev(`[...document.querySelectorAll(".today__row")].map(r=>r.querySelector(".today__title").textContent)`);
  await espera("Hoje tem a agenda do Projetos, com a hora do texto", async () => { const l = await linhasHoje(); return l?.length === 2 && l.includes("Dentista 9h") && l.includes("existente"); }); // a ordem depende da hora: sem horário, "existente" fica no agora
  await espera("Do dia: artigo em destaque da pt.wikipedia e desafio do LeetCode", async () => /Pontes de Königsberg/.test(await pg.texto(".daily")) && /Merge Intervals/.test(await pg.texto(".daily")) && !(await pg.ev(`!!document.querySelector(".daily__read--newsletter")`)));
  if ((await pg.ev(`document.querySelectorAll(".daily__read--expanded").length`)) === 1) console.log("ok   uma leitura do dia expandida, as outras recolhidas"); else { falhas++; console.log("FALHA leituras expandidas"); }
  // Hoje abre no dia (a vista fica guardada por aba nova): D garante.
  await pg.tecla("d");
  const larguras = await pg.ev(`[...document.querySelectorAll(".mosaic__cell")].map(c=>c.dataset.section+":"+c.dataset.width)`);
  if (igual(larguras, ["hoje:3", "missoes:4", "youtube:3", "dodia:2"])) console.log("ok   mosaico com as larguras padrão"); else { falhas++; console.log(`FALHA mosaico: ${JSON.stringify(larguras)}`); }
  await pg.foto("01-mosaico");
  fs.writeFileSync(ROTINAS, TEXTO_ROTINAS);
  const pgT = await novaAba();
  // Sem rolagem: a nova aba inteira cabe no monitor ultrawide baixo do usuário e num 1920x1080, no mosaico (3h)
  // e no modo "uma coisa agora" (meio-dia, bloco do almoço em andamento).
  for (const [hora, comBloco] of [[12, true], [3, false]]) {
    await fuso(pgT, fusoPara(hora));
    await pgT.cdp("Page.reload"); await sairDaBarra(pgT);
    await espera(`nova aba carregada ${comBloco ? "no modo D" : "no mosaico"}`, () => pgT.ev(comBloco ? `document.querySelectorAll(".one-thing .dashboard__quest").length === 4 && document.querySelectorAll(".summary").length === 4` : `document.querySelectorAll(".backlog__card").length === 7 && document.querySelectorAll(".watch-later__video").length === 6 && !document.querySelector(".dashboard")`), 15000);
    for (const [width, height] of [[3442, 1196], [1920, 1080]]) {
      await pgT.cdp("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false });
      await sleep(400);
      const m = await pgT.ev(`({rola: document.scrollingElement.scrollHeight, tela: innerHeight})`);
      if (m.rola <= m.tela) console.log(`ok   sem rolagem ${comBloco ? "com" : "sem"} bloco em ${width}x${height} (${m.rola} <= ${m.tela})`);
      else { falhas++; console.log(`FALHA rolagem ${comBloco ? "com" : "sem"} bloco em ${width}x${height}: ${m.rola} > ${m.tela}`); }
      await pgT.foto(`11-tela-${width}-${comBloco ? "modo-d" : "mosaico"}`);
    }
    await pgT.cdp("Emulation.clearDeviceMetricsOverride");
  }
  await pgT.fechar();
  const card = (await pg.cards()).find((c) => c.t === "Estudar grafos");
  if (/ESTUDOS|Estudos/.test(card.meta) && /mexido hoje|parado/.test(card.meta) && !/\d+ abas?/.test(card.meta)) console.log(`ok   card com categoria e tempo parado (${card.meta})`); else { falhas++; console.log(`FALHA card: ${JSON.stringify(card)}`); }
  await irPara(pg, "missoes");
  if ((await pg.texto(".home__keys"))?.includes("comparar") && (await pg.texto(".home__keys"))?.includes("levar ao calendário")) console.log("ok   legenda de teclas visível"); else { falhas++; console.log("FALHA legenda"); }

  // Box de comparação, só teclado: nada é gravado antes de confirmar; Enter confirma e grava Elo de todos os pares
  const [A, B, C] = PARA_COMPARAR;
  const box = () => pg.ev(`[...document.querySelectorAll(".backlog__box .backlog__title")].map(t=>t.textContent)`);
  const semPrioridade = () => PARA_COMPARAR.every((t) => campoNota(t, "prioridade") === undefined);
  await espera("os 3 cards a comparar na tela", async () => (await pg.cards()).filter((c) => PARA_COMPARAR.includes(c.t)).length === 3);
  await selecionar(pg, A); await pg.tecla("ArrowDown", { shift: true });
  await espera("Shift+↓ põe o card no box", async () => JSON.stringify(await box()) === JSON.stringify([A]));
  await espera("legenda do box (reordenar, confirmar, tirar)", async () => /reordenar.*confirmar ordem.*tirar do box/.test(await pg.texto(".home__keys")));
  await pg.tecla("Enter");
  await espera("box com 1 card não confirma", async () => (await pg.texto(".home__notice"))?.includes("pelo menos 2") && semPrioridade());
  await selecionar(pg, B); await pg.tecla("ArrowDown", { shift: true });
  await selecionar(pg, C); await pg.tecla("ArrowUp", { shift: true });
  await espera("outros cards entram no box", async () => JSON.stringify(await box()) === JSON.stringify([A, B, C]));
  await pg.tecla("ArrowUp", { shift: true }); await pg.tecla("ArrowUp", { shift: true });
  await espera("Shift+↑ reordena dentro do box", async () => JSON.stringify(await box()) === JSON.stringify([C, A, B]));
  await selecionar(pg, B); await pg.tecla("Escape");
  await espera("Esc tira do box", async () => JSON.stringify(await box()) === JSON.stringify([C, A]) && (await pg.cards()).some((c) => c.t === B));
  await selecionar(pg, B); await pg.tecla("ArrowDown", { shift: true });
  await espera("e volta ao fim do box", async () => JSON.stringify(await box()) === JSON.stringify([C, A, B]));
  await sleep(2500);
  if (semPrioridade()) console.log("ok   nada gravado antes de confirmar"); else { falhas++; console.log("FALHA prioridade gravada antes da confirmação"); }
  const selecoes = () => pg.ev(`document.querySelectorAll(".backlog__card--selected, .watch-later__video--selected, .dashboard__quest--selected").length`);
  const contornos = await pg.ev(`[...document.querySelectorAll(".backlog__card")].filter(c=>getComputedStyle(c).outlineStyle!=="none").length`);
  if ((await selecoes()) === 1 && contornos === 1) console.log("ok   um só indicador de seleção, separado da marca do box"); else { falhas++; console.log(`FALHA indicadores de seleção: ${await selecoes()} selecionados, ${contornos} contornos`); }
  await pg.foto("07-box-antes");
  await pg.tecla("Enter");
  await espera("Enter confirma: variação e posição em cada card", async () => /▲ 31/.test(await pg.texto(".backlog__box")) && /▼ 31/.test(await pg.texto(".backlog__box")) && /#1 de \d+/.test(await pg.texto(".backlog__box")), 1000);
  await pg.foto("08-box-confirmado", ".backlog");
  await espera("Elo de todos os pares gravado nas notas", () => campoNota(C, "prioridade") === "1531" && campoNota(A, "prioridade") === "1500" && campoNota(B, "prioridade") === "1469", 10000);
  await espera("o box sai e os cards comparados saem da tela de hoje", async () => !(await box()).length && !(await pg.cards()).some((c) => PARA_COMPARAR.includes(c.t)), 5000);
  if (PARA_COMPARAR.every((t) => nota(t)?.includes("estado: aberto"))) console.log("ok   comparar não fecha nem arquiva nada"); else { falhas++; console.log("FALHA comparar mexeu no grupo"); }
  // C (1531) é o 1º; B (1469) fica atrás de todos os vivos em 1500 ou mais. Quem não foi comparado não ganha posição.
  await espera("ranking: no frontmatter dos comparados", () => campoNota(C, "ranking") === "1" && Number(campoNota(B, "ranking")) > Number(campoNota(A, "ranking")) && campoNota("Pesquisa", "ranking") === undefined, 15000);
  await espera("e o 🏅 na tarefa de Projetos, só dos comparados", () => { const p = fs.readFileSync(PROJ, "utf8"); return /🏅1 \[\[[^\]]*Revisar contrato/.test(p) && new RegExp(`🏅${campoNota(B, "ranking")} \\[\\[[^\\]]*Planejar viagem`).test(p) && !/🏅\d+ \[\[[^\]]*Pesquisa/.test(p); }, 15000);
  const notaC = nota(C), proj = fs.readFileSync(PROJ, "utf8");
  await estavel("prioridade e ranking estáveis com o ciclo", () => nota(C) === notaC && fs.readFileSync(PROJ, "utf8") === proj, 5000);

  // Bloco de rotina em andamento: modo D ("uma coisa agora"). O relógio da aba vai para o meio-dia (fuso).
  const pgB = await sairDaBarra(await abrirPagina("chrome://newtab/"));
  const meioDia = fusoPara(12);
  await fuso(pgB, meioDia);
  await pgB.cdp("Page.reload"); await sairDaBarra(pgB);
  await espera("ao meio-dia o bloco do Almoço vai ao centro, com um resumo por seção embaixo", () => pgB.ev(`document.querySelectorAll(".one-thing__center .dashboard__quest").length === 4 && document.querySelectorAll(".summary").length === 4 && !document.querySelector(".mosaic__cell")`), 15000);
  const questSel = () => pgB.ev(`document.querySelector(".dashboard__quest--selected")?.textContent ?? null`);
  const feitas = () => pgB.ev(`document.querySelectorAll(".dashboard__quest--done").length`);
  for (let i = 0; i < 3; i++) await pgB.tecla("ArrowDown");
  await espera("↓ escolhe a tarefa do bloco", async () => (await questSel())?.includes("Alongar") && /concluir.*iniciar bloco/.test(await pgB.texto(".home__keys")));
  await pgB.tecla("c");
  await espera("C conclui a tarefa na tela inicial", async () => (await feitas()) === 1 && (await pgB.ev(`document.querySelector(".dashboard__quest--selected").classList.contains("dashboard__quest--done")`)));
  await espera("e marca o checkbox em Rotinas.md", () => fs.readFileSync(ROTINAS, "utf8").includes("- [x] Alongar por 5 minutos (motivo::"));
  await pgB.tecla(" ");
  await espera("Espaço desmarca", async () => (await feitas()) === 0 && fs.readFileSync(ROTINAS, "utf8").includes("- [ ] Alongar"));
  await pgB.tecla("ArrowUp"); await pgB.tecla("c");
  await espera("↑ escolhe outra e C conclui", async () => (await feitas()) === 1 && (await questSel())?.includes("Duolingo"));
  await pgB.foto("10-modo-d-rotina");
  await pgB.ev(`document.querySelector(".dashboard__quest-toggle").click()`);
  await espera("clique também conclui", async () => (await feitas()) === 2);
  await pgB.tecla("ArrowDown"); await pgB.tecla("ArrowDown");
  const expandido = () => pgB.ev(`document.querySelector(".one-thing__expanded")?.closest(".one-thing__slot")?.dataset.section ?? null`);
  await espera("↓ na última tarefa foca o primeiro resumo, que se expande com o resto em blur, sem Enter", async () => (await expandido()) === "hoje" && (await pgB.ev(`!!document.querySelector(".home__veil")`)) && (await questSel()) === null);
  await pgB.tecla("ArrowRight");
  await espera("→ passa ao próximo resumo, expandido", async () => (await expandido()) === "missoes" && (await pgB.cards()).length > 0);
  await pgB.foto("15-modo-d-missoes-expandida");
  await pgB.tecla("Escape");
  await espera("Esc recolhe e volta ao centro", async () => (await expandido()) === null && !(await pgB.ev(`!!document.querySelector(".home__veil")`)));
  await pgB.fechar();
  const pgB2 = await sairDaBarra(await abrirPagina("chrome://newtab/"));
  await fuso(pgB2, meioDia);
  await pgB2.cdp("Page.reload"); await sairDaBarra(pgB2);
  await espera("o que foi concluído continua concluído no mesmo dia", () => pgB2.ev(`document.querySelectorAll(".dashboard__quest--done").length === 2`), 15000);
  await pgB2.fechar();
  fs.writeFileSync(ROTINAS, fs.readFileSync(ROTINAS, "utf8").replace("- [ ] Arrumar a cama", "- [x] Arrumar a cama ✅ 2026-11-29"));
  const pgB3 = await sairDaBarra(await abrirPagina("chrome://newtab/"));
  await fuso(pgB3, meioDia);
  await pgB3.cdp("Page.reload"); await sairDaBarra(pgB3);
  await espera("marcar no Obsidian (com a data do Tasks) também vale", () => pgB3.ev(`document.querySelectorAll(".dashboard__quest--done").length === 3`), 15000);
  await pgB3.fechar();

  // Virada do dia: o estado da rotina passa a ser de ontem, como se o serviço tivesse dormido à meia-noite.
  const estRotina = `${BASE}/state/flow-brave/${fs.readdirSync(`${BASE}/state/flow-brave`).find((x) => x.endsWith("-rotina.json"))}`;
  const ontem = hojeMais(-1);
  fs.writeFileSync(estRotina, JSON.stringify({ ...JSON.parse(fs.readFileSync(estRotina, "utf8")), dia: ontem }));
  const rotinaHoje = await (await servico("/secao/rotina")).json();
  const csv = fs.existsSync(HISTORICO) ? fs.readFileSync(HISTORICO, "utf8") : "";
  if (csv.startsWith("data,bloco,variante,tarefa,concluida,hora\n") && new RegExp(`${ontem},Almoço,Completa,Duolingo,1,\\d\\d:\\d\\d`).test(csv) && csv.includes(`${ontem},Almoço,Completa,Arrumar a cama,1,\n`) && csv.includes(`${ontem},Almoço,Completa,Alongar por 5 minutos,0,\n`)) console.log("ok   virada do dia grava o dia anterior no histórico");
  else { falhas++; console.log(`FALHA histórico da rotina: ${JSON.stringify(csv)}`); }
  if (!/\[x\]/.test(fs.readFileSync(ROTINAS, "utf8")) && !fs.readFileSync(ROTINAS, "utf8").includes("✅") && rotinaHoje.blocos[0].tarefas.every((t) => t.status === "pendente") && rotinaHoje.blocos[0].tarefas.find((t) => t.titulo === "Duolingo").ultimaVez === ontem) console.log("ok   e zera os checkboxes, com a última vez vinda do histórico");
  else { falhas++; console.log(`FALHA rotina depois da virada: ${fs.readFileSync(ROTINAS, "utf8")}`); }

  // Config: validação no serviço, gravação preservando o resto do arquivo, seção desligada para de responder.
  const sec = (id, ativa, largura) => ({ id, ativa, largura });
  // As leituras do Do dia: uma lista só (embutidas e feeds), cada uma desligada, fixa ou em rodízio.
  const leituras = (fixas, feeds = []) => [
    ...LEITURAS.map((l) => ({ id: l.id, estado: fixas.includes(l.id) ? "fixa" : "rodizio" })),
    ...feeds.map((f) => ({ ...f, estado: fixas.includes(f.url) ? "fixa" : "rodizio" })),
  ];
  const todas = { secoes: [sec("hoje", true, 3), sec("missoes", true, 4), sec("youtube", true, 3), sec("dodia", true, 2)], favoritosNoTopo: 10, cidade: null, canais: [], leituras: leituras(["wikipedia", "leetcode"]), leiturasEmRodizio: 1, semanaGrade: false };
  const semYoutube = { ...todas, secoes: todas.secoes.map((x) => (x.id === "youtube" ? { ...x, ativa: false } : x)) };
  if ((await servico("/config", { ...semYoutube, secoes: semYoutube.secoes.slice(1) })).status === 400) console.log("ok   config incompleta é recusada"); else { falhas++; console.log("FALHA config incompleta aceita"); }
  await servico("/config", semYoutube);
  const gravada = JSON.parse(fs.readFileSync(CONFIG, "utf8"));
  if (gravada.weekStart === "mon" && igual(gravada.brave, { ...semYoutube, tema: { preset: "quests" } })) console.log("ok   config gravada no flow.config.json, preservando as outras chaves"); else { falhas++; console.log(`FALHA config gravada: ${JSON.stringify(gravada)}`); }
  if ((await servico("/secao/youtube")).status === 404) console.log("ok   seção desligada não responde"); else { falhas++; console.log("FALHA seção desligada respondeu"); }
  const pgC = await novaAba();
  await espera("sem a seção do YouTube, o mosaico fica sem a coluna", () => pgC.ev(`document.querySelectorAll(".backlog__card").length > 0 && !document.querySelector(".watch-later") && !document.querySelector('[data-section="youtube"]')`), 15000);
  await pgC.foto("12-config-sem-youtube");

  // Config pela página, só teclado: vírgula abre; Espaço liga/desliga; Enter abre as opções (largura); topo e canais.
  const brave = () => JSON.parse(fs.readFileSync(CONFIG, "utf8")).brave;
  await pgC.tecla(",");
  await espera("vírgula abre a config, com a legenda", async () => /liga\/desliga.*ordem.*opções/.test((await pgC.texto(".config__keys")) ?? ""));
  await pgC.tecla("ArrowDown"); await pgC.tecla("ArrowDown"); await pgC.tecla(" ");
  await espera("Espaço religa o YouTube e grava", () => brave().secoes.find((x) => x.id === "youtube").ativa === true);
  await pgC.tecla("ArrowDown", { shift: true });
  await espera("Shift+↓ reordena as seções", () => igual(brave().secoes.map((x) => x.id), ["hoje", "missoes", "dodia", "youtube"]));
  await pgC.tecla("ArrowUp", { shift: true });
  await pgC.tecla("ArrowUp"); await pgC.tecla("ArrowUp"); await pgC.tecla("Enter");
  await espera("Enter abre as opções da seção, com a largura", async () => /Largura/.test(await pgC.texto(".config__rows")) && /largura/.test(await pgC.texto(".config__keys")));
  await pgC.tecla("ArrowRight");
  await espera("→ alarga Hoje para 4 colunas", () => brave().secoes.find((x) => x.id === "hoje").largura === 4);
  await pgC.tecla("Escape");
  for (let i = 0; i < 4; i++) await pgC.tecla("ArrowDown");
  await espera("depois das seções, Favoritos no topo", async () => /quantos/.test(await pgC.texto(".config__keys")));
  await pgC.tecla("ArrowRight");
  await espera("→ mostra 11 favoritos no topo", () => brave().favoritosNoTopo === 11);
  await pgC.tecla("ArrowDown"); await pgC.tecla("Enter");
  await espera("Enter na cidade abre a busca", () => pgC.ev(`document.activeElement?.closest(".config__form") !== null`));
  await pgC.digitar("Santo");
  await espera("a busca acha a cidade", async () => /Santo André/.test((await pgC.texto(".config__form")) ?? ""));
  await pgC.tecla("Enter");
  await espera("Enter grava a cidade", () => brave().cidade?.nome === "Santo André" && brave().cidade.lat === -23.66);
  // Os canais seguidos ficam nas opções de Assistir mais tarde (a 3ª seção), não na tela principal.
  for (let i = 0; i < 3; i++) await pgC.tecla("ArrowUp"); // da cidade (depois dos favoritos) à 3ª seção
  await pgC.tecla("Enter");
  await espera("as opções de Assistir mais tarde trazem os canais seguidos", async () => /CANAIS SEGUIDOS/.test(await pgC.texto(".config__rows")) && /Adicionar canal/.test(await pgC.texto(".config__rows")));
  await pgC.tecla("ArrowDown"); await pgC.tecla("Enter");
  await espera("Enter em 'Adicionar canal' abre o formulário", () => pgC.ev(`document.activeElement?.closest(".config__form") !== null`));
  await pgC.digitar(U("yt/feeds/videos.xml?channel_id=UCteste")); await pgC.tecla("Enter");
  await espera("o canal entra na config", () => igual(brave().canais, [{ url: U("yt/feeds/videos.xml?channel_id=UCteste") }]));
  await pgC.foto("16-config");
  await pgC.tecla("Escape");
  await pgC.tecla("Escape");
  await espera("Esc fecha a config", () => pgC.ev(`!document.querySelector(".config")`));
  await espera("o tempo da cidade aparece abaixo da data", async () => /⛅ 18–27° · 🌧 60%/.test((await pgC.texto(".top-bar__weather")) ?? "") && /Santo André/.test(await pgC.texto(".top-bar__place")));
  await espera("e a largura nova no mosaico", () => pgC.ev(`document.querySelector('[data-section="hoje"]').dataset.width === "4"`));
  await pgC.fechar();

  // Opções do Do dia: quantas em rodízio, o ciclo desligada/fixa/rodízio, excluir uma embutida e restaurar.
  const pgD = await novaAba();
  await pgD.tecla(",");
  await espera("a config abre", () => pgD.ev(`!!document.querySelector(".config")`));
  for (let i = 0; i < 3; i++) await pgD.tecla("ArrowDown");
  await pgD.tecla("Enter");
  await espera("as opções do Do dia: rodízio ao mesmo tempo e a lista única de fontes", async () => /Em rodízio ao mesmo tempo/.test(await pgD.texto(".config__rows")) && /FONTES/.test(await pgD.texto(".config__rows")) && /Wikipédia/.test(await pgD.texto(".config__rows")) && /Restaurar fontes padrão/.test(await pgD.texto(".config__rows")));
  const rodape = () => pgD.ev(`Math.round(document.querySelector(".config__footer").getBoundingClientRect().height * 10) / 10`);
  const alturas = [await rodape()];
  await pgD.tecla("ArrowDown"); // a primeira linha é a largura da seção; a seguinte, o rodízio
  await pgD.tecla("ArrowRight");
  await espera("→ põe 2 leituras em rodízio ao mesmo tempo", () => brave().leiturasEmRodizio === 2);
  await pgD.tecla("ArrowLeft");
  await espera("← volta a 1", () => brave().leiturasEmRodizio === 1);
  await pgD.tecla("ArrowDown"); alturas.push(await rodape());
  await pgD.tecla(" ");
  await espera("Espaço: fixa vira rodízio", () => brave().leituras.find((l) => l.id === "wikipedia").estado === "rodizio");
  await pgD.tecla(" ");
  await espera("Espaço: rodízio vira desligada", () => brave().leituras.find((l) => l.id === "wikipedia").estado === "desligada");
  await pgD.tecla(" ");
  await espera("Espaço: desligada vira fixa", () => brave().leituras.find((l) => l.id === "wikipedia").estado === "fixa");
  await pgD.tecla("ArrowDown", { shift: true });
  await espera("Shift+↓ muda a ordem das fontes", () => igual(brave().leituras.slice(0, 2).map((l) => l.id), ["leetcode", "wikipedia"]));
  await pgD.tecla("x");
  await espera("X exclui a fonte embutida da lista", () => !brave().leituras.some((l) => l.id === "wikipedia") && brave().leituras.length === 8);
  for (let i = 0; i < 12; i++) await pgD.tecla("ArrowDown");
  alturas.push(await rodape());
  await pgD.foto("16b-config-do-dia");
  await pgD.tecla("Enter");
  await espera("Restaurar fontes padrão traz a embutida de volta, no estado padrão", () => brave().leituras.length === 9 && brave().leituras.find((l) => l.id === "wikipedia")?.estado === "fixa");
  if (new Set(alturas).size === 1) console.log("ok   a legenda da config reserva sempre as mesmas duas linhas (o painel não muda de tamanho)"); else { falhas++; console.log(`FALHA altura da legenda da config muda: ${alturas}`); }
  await pgD.fechar();
  await servico("/config", todas);

  // Favoritos: os apps antigos da config migram uma vez para a barra de favoritos (sem duplicar URL), e a chave sai.
  await ev(`chrome.bookmarks.create({ parentId: "1", title: "Já na barra", url: ${JSON.stringify(U("ja"))} })`);
  await servico("/config", { ...todas, apps: [{ nome: "Agenda", url: U("agenda") }, { nome: "Repetido", url: U("ja") }] });
  const pgTopo = await novaAba();
  await espera("os apps migram para a barra de favoritos, sem duplicar", async () => igual(await ev(`chrome.bookmarks.getChildren("1").then((c) => c.map((b) => b.title))`), ["Já na barra", "Agenda"]), 15000);
  await espera("e a chave apps sai da config", () => !("apps" in brave()));
  await espera("os favoritos aparecem no topo com as teclas 1 e 2", () => pgTopo.ev(`[...document.querySelectorAll(".top-bar__apps > .top-bar__app .top-bar__key")].map((k) => k.textContent).join() === "1,2"`));
  await pgTopo.tecla("ArrowUp"); await pgTopo.tecla("ArrowUp");
  await espera("↑ no início da seção leva ao topo", () => pgTopo.ev(`!!document.querySelector(".top-bar__app--selected") && /mover/.test(document.querySelector(".home__keys").textContent)`));
  await pgTopo.tecla("ArrowRight", { shift: true });
  await espera("Shift+→ move o favorito na própria barra", async () => igual(await ev(`chrome.bookmarks.getChildren("1").then((c) => c.map((b) => b.title))`), ["Agenda", "Já na barra"]));
  await pgTopo.foto("17-topo-favoritos");
  await pgTopo.tecla("ArrowDown");
  await espera("↓ volta à seção", () => pgTopo.ev(`!document.querySelector(".top-bar__app--selected")`));
  await pgTopo.tecla("1");
  await espera("1 abre o primeiro favorito", async () => (await pgTopo.ev("location.href")) === U("agenda"));
  await pgTopo.fechar();
  await servico("/config", todas);

  // Adiar pelo teclado: o de prioridade alta (topo do backlog, acima de 1500) adia 2 dias em vez de 3
  if (await selecionar(pg, "Pesquisa")) console.log("ok   setas escolhem o card"); else { falhas++; console.log("FALHA seleção por teclado"); }
  const diasPesquisa = Number(campoNota("Pesquisa", "prioridade")) > 1500 ? 2 : 3;
  await pg.tecla("a");
  await espera(`A adia ${diasPesquisa} dias (revisar e adiamentos)`, () => nota("Pesquisa")?.includes(`revisar: ${hojeMais(diasPesquisa)}`) && nota("Pesquisa").includes("adiamentos: 1"));
  await espera("e o card sai da tela", async () => !(await pg.cards()).some((c) => c.t === "Pesquisa"));
  const adiada = nota("Pesquisa");
  await estavel("nota adiada estável, sem laço com o serviço", () => nota("Pesquisa") === adiada, 6000);
  if ((await noGrupo("Pesquisa"))?.length > 0) console.log("ok   adiar não mexe nas abas"); else { falhas++; console.log("FALHA adiar mexeu nas abas"); }

  // Coluna do YouTube pelo teclado: → troca de seção, R remove só aquele vídeo, A pula, Enter assiste
  await irPara(pg, "missoes");
  await pg.tecla("ArrowRight");
  await espera("→ ativa a coluna de vídeos", async () => (await pg.videos()).some((v) => v.sel) && (await pg.texto(".home__keys")).includes("remover"));
  await pg.tecla("ArrowDown");
  const alvoVideo = (await pg.videos()).find((v) => v.sel).t;
  await pg.foto("02-coluna-videos");
  await pg.tecla("r");
  await espera("R pede ao YouTube a remoção só daquele vídeo", () => removidosYt.length === 1 && JSON.stringify(removidosYt[0].actions) === JSON.stringify([{ action: "ACTION_REMOVE_VIDEO_BY_VIDEO_ID", removedVideoId: alvoVideo.replace("Vídeo ", "") }]) && removidosYt[0].playlistId === "WL");
  await espera("e o vídeo sai da coluna", async () => !(await pg.videos()).some((v) => v.t === alvoVideo) && (await pg.videos()).length === 5);
  await espera("removido registrado em YouTube WL.md", () => fs.readFileSync(`${VAULT}/Prática/Tarefas/YouTube WL.md`, "utf8").includes(alvoVideo));
  await pg.tecla("a");
  await espera("A pula o vídeo", async () => (await pg.videos()).length === 4);
  await pg.tecla("Enter");
  await espera("Enter abre o vídeo nesta aba", async () => (await pg.ev("location.href"))?.includes("/yt/watch?v="));
  await pg.fechar();

  // Canal seguido (borda própria, no topo, no lugar de um vídeo comum) e um feed extra fixo no Do dia; Do dia
  // estreito expande com blur, com a imagem no topo.
  await servico("/config", { ...todas, canais: [{ url: U("yt/feeds/videos.xml?channel_id=UCteste") }], leituras: leituras(["wikipedia", "leetcode", U("feed.xml")], [{ nome: "Boletim", url: U("feed.xml") }]) });
  const pgS = await novaAba();
  await espera("o vídeo novo do canal seguido abre a coluna, marcado", () => pgS.ev(`document.querySelector(".watch-later__video")?.classList.contains("watch-later__video--followed") && /seguido/.test(document.querySelector(".watch-later__video").textContent)`), 20000);
  if ((await pg2Videos(pgS)) === 6) console.log("ok   o seguido entra no lugar de um vídeo comum: a coluna fica em 6"); else { falhas++; console.log(`FALHA coluna com ${await pg2Videos(pgS)} vídeos`); }
  await espera("o feed fixo entra no Do dia, com as fixas e o HN em rodízio", async () => /Kummer|primo/.test(await pgS.texto(".daily")) && (await pgS.ev(`document.querySelectorAll(".daily__read").length`)) === 4, 20000);
  const expandidaAqui = await pgS.ev(`document.querySelector(".daily__read--expanded .daily__label").textContent`);
  await pgS.foto("13-mosaico-completo");
  await espera("sem foco na coluna, a leitura expandida troca sozinha (a cada 20 s)", async () => (await pgS.ev(`document.querySelector(".daily__read--expanded .daily__label")?.textContent`)) !== expandidaAqui, 30000);
  // U na coluna de vídeos é tão rápido quanto o F5: a lista continua na tela, sem "lendo o YouTube", e o "ATUALIZANDO" some quando a leitura nova chega.
  await irPara(pgS, "youtube");
  await pgS.tecla("u");
  await espera("U não esconde a lista nem espera o YouTube", () => pgS.ev(`document.querySelectorAll(".watch-later__video").length > 0 && !document.querySelector(".watch-later--empty")`), 1500);
  await espera("e a leitura em segundo plano termina", () => pgS.ev(`!document.querySelector(".watch-later__updating")`), 15000);
  await irPara(pgS, "dodia");
  await espera("Do dia (largura 2) se expande sobre os vizinhos, com o resto em blur", () => pgS.ev(`!!document.querySelector(".mosaic__expanded .daily") && !!document.querySelector(".home__veil")`));
  for (let i = 0; i < 4 && !(await pgS.ev(`/Königsberg/.test(document.querySelector(".daily__read--expanded")?.textContent ?? "")`)); i++) await pgS.tecla("ArrowUp"); // a Wikipedia é a primeira
  await espera("a Wikipedia expandida mostra a imagem no topo e o resumo inteiro", () => pgS.ev(`!!document.querySelector(".daily__read--expanded .daily__image") && /teoria dos grafos/.test(document.querySelector(".daily__read--expanded .daily__summary").textContent)`));
  await pgS.foto("14-do-dia-expandido");
  // O painel expandido fica acima do véu, opaco: no centro dele, o que se vê é ele (não a coluna de vídeos).
  const painel = await pgS.ev(`(()=>{const p=document.querySelector(".mosaic__expanded");const r=p.getBoundingClientRect();const fundo=getComputedStyle(p).backgroundColor;const noMeio=[[.5,.5],[.1,.3],[.9,.8]].every(([x,y])=>p.contains(document.elementFromPoint(r.left+r.width*x,r.top+r.height*y)));return {fundo,noMeio}})()`);
  if (painel.noMeio && /^rgb\(/.test(painel.fundo)) console.log(`ok   Do dia expandido acima do véu e opaco (${painel.fundo})`); else { falhas++; console.log(`FALHA painel expandido: ${JSON.stringify(painel)}`); }
  await pgS.tecla("Escape");
  await espera("Esc recolhe", () => pgS.ev(`!document.querySelector(".mosaic__expanded") && !document.querySelector(".home__veil")`));
  // Foco no Do dia (teclado) e o mouse sai da janela: recolhe (sem mouseleave do painel, que o mouse nunca tocou).
  await irPara(pgS, "youtube"); // a seção ainda é o Do dia depois do Esc: sai e volta para expandir de novo
  await irPara(pgS, "dodia");
  await espera("expande de novo", () => pgS.ev(`!!document.querySelector(".mosaic__expanded .daily")`));
  await pgS.ev(`window.dispatchEvent(new MouseEvent("mousemove"))`);
  await sleep(300); // o React religa o ouvinte do mouseout depois do primeiro movimento
  await pgS.ev(`document.dispatchEvent(new MouseEvent("mouseout", { bubbles: true, relatedTarget: null }))`);
  await espera("o mouse saindo da janela recolhe a leitura expandida", () => pgS.ev(`!document.querySelector(".mosaic__expanded") && !document.querySelector(".home__veil")`));
  await irPara(pgS, "youtube");
  await irPara(pgS, "dodia");
  await espera("expande outra vez", () => pgS.ev(`!!document.querySelector(".mosaic__expanded .daily")`));
  await pgS.ev(`window.dispatchEvent(new Event("blur"))`);
  await espera("perder o foco da janela também recolhe", () => pgS.ev(`!document.querySelector(".mosaic__expanded")`));
  await irPara(pgS, "youtube");
  await pgS.tecla("r");
  await espera("R dispensa o vídeo seguido de vez", async () => !(await pgS.ev(`!!document.querySelector(".watch-later__video--followed")`)));
  const pgS2 = await novaAba();
  await espera("a próxima nova aba expande a próxima leitura do dia", async () => { const l = await pgS2.ev(`document.querySelector(".daily__read--expanded .daily__label")?.textContent ?? null`); return l && l !== expandidaAqui; }, 15000);
  if (!(await pgS2.ev(`!!document.querySelector(".watch-later__video--followed")`))) console.log("ok   e o dispensado não volta"); else { falhas++; console.log("FALHA vídeo dispensado voltou"); }
  await pgS2.fechar(); await pgS.fechar();

  // Mosaico sem o limite de 12 colunas: a soma passa de 12 e a linha rola para o lado, só o necessário
  // para a seção ativa ficar inteira à vista (a primeira continua encostada na borda).
  await servico("/config", { ...todas, secoes: [sec("hoje", true, 3), sec("missoes", true, 6), sec("youtube", true, 5), sec("dodia", true, 4)] });
  const pgR = await novaAba();
  await pgR.cdp("Emulation.setDeviceMetricsOverride", { width: 1920, height: 1080, deviceScaleFactor: 1, mobile: false });
  await espera("a nova aba larga carrega", async () => (await pgR.cards())?.length > 0, 15000);
  await pgR.tecla("d");
  const rola = () => pgR.ev(`(()=>{const m=document.querySelector(".mosaic");const v=m.getBoundingClientRect();const a=document.querySelector(".mosaic__cell--active").getBoundingClientRect();return {sobra:m.scrollWidth-m.clientWidth,esq:m.scrollLeft,inteira:a.left>=v.left-1&&a.right<=v.right+1,doc:document.scrollingElement.scrollWidth<=innerWidth}})()`);
  const r0 = await rola();
  if (r0.sobra > 0 && r0.esq === 0 && r0.doc) console.log(`ok   soma acima de 12: a linha rola (${r0.sobra}px a mais) e a página não`); else { falhas++; console.log(`FALHA mosaico largo: ${JSON.stringify(r0)}`); }
  await irPara(pgR, "youtube");
  await espera("→ numa seção que já cabe não rola nada", async () => { const x = await rola(); return x.inteira && x.esq === 0; });
  await irPara(pgR, "dodia");
  await espera("e a última encosta na borda direita", async () => { const x = await rola(); return x.inteira && Math.abs(x.esq - x.sobra) <= 1; });
  await pgR.foto("21-mosaico-rolando");
  await irPara(pgR, "hoje");
  await espera("← volta ao começo", async () => (await rola()).esq === 0);
  await pgR.tecla("w");
  await espera("W abre a semana, mais larga que o dia", () => pgR.ev(`!!document.querySelector(".week") && document.querySelector('[data-section="hoje"]').dataset.width === "8"`));
  await pgR.foto("22-semana-no-mosaico");
  await pgR.tecla("d");
  await pgR.fechar();
  await servico("/config", todas);
  await servico("/config", todas);
  editar("Pesquisa", (t) => semCampos(t, "revisar", "adiamentos", "prioridade"));

  // Foco: Enter abre o grupo, timer, brain.fm toca, badge com minutos
  pg = await novaAba();
  await espera("nova aba carrega", async () => (await pg.cards())?.length > 0, 15000);
  if (await selecionar(pg, "Estudar grafos")) {
    await pg.tecla("Enter");
    await espera("Enter entra no modo foco com timer", () => pg.ev(`document.querySelector(".quest-screen__title")?.textContent==="Estudar grafos" && /^\\d+:\\d\\d$/.test(document.querySelector(".quest-screen__timer")?.textContent??"")`), 10000);
    // A própria nova aba entra no grupo, em primeiro, como a página da tarefa: nenhuma aba extra.
    await espera("e a própria aba entra no grupo, em primeiro, sem aba extra", async () => { const e = await estado(); const g = e.grupos.find((x) => x.t === "Estudar grafos"); const doGrupo = g && e.tabs.filter((t) => t.g === g.id); return doGrupo?.length === 3 && doGrupo[0].a && doGrupo[0].u.includes("quests/index.html?missao="); }, 15000);
    await espera("e ela continua no modo foco depois de virar a página da tarefa", () => pg.ev(`location.search.startsWith("?missao=") && document.querySelector(".quest-screen__title")?.textContent==="Estudar grafos"`), 10000);
    await espera("brain.fm aberto fixado e tocando", () => ev(`chrome.tabs.query({}).then(ts=>ts.some(t=>t.url.includes("/brainfm/")&&t.pinned&&t.title==="tocando"))`), 20000);
    await espera("badge com os minutos do foco", async () => (await badge()) === "0m", 10000);
    const outra = await novaAba();
    await espera("outra nova aba cai no foco em andamento", () => outra.ev(`document.querySelector(".quest-screen__title")?.textContent==="Estudar grafos"`), 10000);
    await sleep(1200);
    await outra.foto("03-modo-foco");
    await outra.fechar();
  } else { falhas++; console.log("FALHA card Estudar grafos não apareceu"); }
  await pg.fechar();
  // Fechar a página da tarefa a tira do grupo e da nota: espera o ciclo antes de medir a nota.
  await espera("fechar a página da tarefa a tira do grupo e da nota", async () => (await noGrupo("Estudar grafos"))?.length === 2 && !nota("Estudar grafos")?.includes("?missao="), 15000);

  // Popup (Alt+Q abre o mesmo endereço): nota com Enter, Alt+E encerra (pausa brain.fm, fecha o grupo salvo)
  const pop = await abrirPagina(`${ORIGEM_EXT}/quests/index.html?popup`);
  await espera("popup mostra o foco", () => pop.ev(`document.querySelector(".focus-popup__title")?.textContent==="Estudar grafos"`), 10000);
  await pop.digitar("Revisar Dijkstra [cap. 3]");
  await pop.tecla("Enter");
  await espera("Enter salva a nota na seção ## Notas", () => /## Notas\n- \d{4}-\d{2}-\d{2} \d{2}:\d{2} Revisar Dijkstra \[cap\. 3\]/.test(nota("Estudar grafos") ?? ""));
  await espera("e o popup confirma", async () => (await pop.texto(".note-input__status")) === "nota salva");
  await pop.foto("04-popup-foco", ".focus-popup");
  const notaComNota = nota("Estudar grafos");
  await estavel("nota do grupo estável com o ciclo, sem virar aba", async () => nota("Estudar grafos") === notaComNota && (await noGrupo("Estudar grafos"))?.length === 2, 5000);
  await pop.tecla("e", { alt: true });
  await espera("Alt+E encerra o foco", async () => (await focoAtual()) === null);
  await espera("e pausa o brain.fm", async () => (await brainfm()) === "pausado", 15000);
  await espera("e fecha o grupo salvo, sem apagar", async () => (await noGrupo("Estudar grafos")) === null && nota("Estudar grafos")?.includes("estado: fechado"), 40000);
  await espera("e limpa o badge", async () => (await badge()) === "", 10000);
  await pop.fechar();

  // Notas no card (tecla N) e o recíproco: fechar o grupo à mão encerra o foco
  pg = await novaAba();
  await espera("card mostra que tem notas", async () => (await pg.cards())?.find((c) => c.t === "Estudar grafos")?.meta.includes("notas"), 15000);
  await selecionar(pg, "Estudar grafos");
  await pg.tecla("i");
  await espera("I mostra as notas do card", () => pg.ev(`getComputedStyle(document.querySelector(".backlog__card--notes-open .backlog__notes")).display!=="none" && document.querySelector(".backlog__card--notes-open").textContent.includes("Revisar Dijkstra")`));
  await espera("com o campo de nota nova já em foco", () => pg.ev(`document.activeElement === document.querySelector(".backlog__card--notes-open .note-input__field")`));
  await pg.digitar("ver heap de Fibonacci");
  await pg.tecla("Enter");
  await espera("Enter grava a nota nova no grupo fechado e ela aparece no card", async () => /## Notas\n.*Revisar Dijkstra.*\n- \d{4}-\d{2}-\d{2} \d{2}:\d{2} ver heap de Fibonacci/.test(nota("Estudar grafos") ?? "") && (await pg.texto(".backlog__card--notes-open .backlog__notes"))?.includes("ver heap"));
  await pg.foto("05-notas-no-card");
  await pg.tecla("Escape");
  await espera("Esc fecha as notas", () => pg.ev(`!document.querySelector(".backlog__card--notes-open") && document.activeElement === document.body`));
  await pg.tecla("Enter");
  await espera("Enter reabre o grupo fechado com esta aba em primeiro", async () => { const g = await noGrupo("Estudar grafos"); return g?.length === 3 && g[0].includes("?missao="); }, 40000);
  await espera("e o brain.fm volta a tocar", async () => (await brainfm()) === "tocando", 20000);
  await sleep(8000); // o ciclo precisa ver o grupo aberto antes do fechamento à mão
  execFileSync("python3", ["-W", "ignore", `${RAIZ}/interface.py`, "fechar", "Estudar grafos"], { env: { ...process.env, FLOW_BRAVE_PERFIL: `${PROF}/Default` }, timeout: 90000 });
  await espera("fechar o grupo à mão encerra o foco", async () => (await focoAtual()) === null, 90000);
  await espera("e pausa o brain.fm", async () => (await brainfm()) === "pausado", 15000);
  // A aba da tarefa fecha junto com o grupo (fechar é só adiar); uma nova aba já não está em foco.
  await pg.fechar().catch(() => {});
  pg = await novaAba();
  await espera("e a nova aba sai do foco", async () => (await pg.cards())?.length > 0 && (await pg.ev(`!document.querySelector(".quest-screen")`)), 15000);
  await pg.fechar();

  // Tarefa sem grupo: a nova aba vira o grupo (sem aba extra); Esc com o grupo só nela desfaz tudo
  const LINHA_TAREFA = "- [ ] Ler sobre tries #estudo ➕ 2026-11-20";
  fs.writeFileSync(PROJ, `${fs.readFileSync(PROJ, "utf8").replace(/\n*$/, "\n")}${LINHA_TAREFA}\n`);
  pg = await abaCom("Ler sobre tries #estudo");
  if (pg && (await selecionar(pg, "Ler sobre tries #estudo"))) {
    const abasAntes = (await estado()).tabs.length;
    await pg.tecla("Enter");
    await espera("Enter numa tarefa: a própria aba vira o grupo, sozinha", async () => { const g = await noGrupo("Ler sobre tries -estudo"); return g?.length === 1 && g[0].includes("?missao="); }, 20000);
    await espera("e fica no modo foco", () => pg.ev(`document.querySelector(".quest-screen__title")?.textContent?.startsWith("Ler sobre tries")`), 10000);
    await estavel("sem aba extra", async () => (await estado()).tabs.length === abasAntes && (await noGrupo("Ler sobre tries -estudo"))?.length === 1, 5000);
    if (/^tarefa: "Ler sobre tries #estudo ➕ 2026-11-20"$/m.test(nota("Ler sobre tries -estudo") ?? "")) console.log("ok   a nota guarda a tarefa de antes"); else { falhas++; console.log(`FALHA nota da tarefa: ${nota("Ler sobre tries -estudo")}`); }
    await pg.tecla("Escape");
    await espera("Esc com o grupo só nesta aba: o grupo some e a aba volta ao mosaico", async () => (await noGrupo("Ler sobre tries -estudo")) === null && (await pg.ev(`!document.querySelector(".quest-screen") && !location.search.includes("missao")`)), 20000);
    await espera("a nota é apagada e a linha volta a ser a tarefa, com 🆔", () => nota("Ler sobre tries -estudo") === null && /^- \[ \] Ler sobre tries #estudo ➕ 2026-11-20 🆔 \w+$/m.test(fs.readFileSync(PROJ, "utf8")), 15000);
    await pg.fechar();
  } else { falhas++; console.log("FALHA card da tarefa não apareceu"); await pg?.fechar(); }

  // Redirecionamento: sem laço
  editar("Pesquisa", (t) => t + `- ${U("redir")}\n`);
  await espera("redirecionamento converge", () => nota("Pesquisa")?.includes(U("destino")) && !nota("Pesquisa").includes(U("redir")));
  const antes = nota("Pesquisa");
  await estavel("nota estável depois de convergir", () => nota("Pesquisa") === antes);

  // Soltas e criação de grupo a partir de nota, movendo a mesma aba
  const idSolta = await ev(`chrome.tabs.create({url:${JSON.stringify(U("solta"))},active:false}).then(t=>t.id)`);
  await espera("aba solta aparece em _Soltas_", () => nota("_Soltas_")?.includes(U("solta")));
  await espera("_Soltas_ tem id próprio", () => nota("_Soltas_")?.includes("id: soltas"));
  const linhaSolta = nota("_Soltas_").split("\n").find((l) => l.includes(U("solta")));
  editar("_Soltas_", (t) => t.replace(`${linhaSolta}\n`, ""));
  fs.writeFileSync(`${NOTAS}/Criado na nota.md`, `${linhaSolta}\n- [fresca](${U("fresca")})\n`);
  await espera("nota nova cria grupo", async () => (await noGrupo("Criado na nota"))?.length === 2);
  await espera("aba movida, não recriada", async () => (await estado()).tabs.find((t) => t.id === idSolta)?.g > 0);
  await espera("nota nova ganha id", () => /^id: /m.test(nota("Criado na nota") ?? ""));
  await espera("nota nova ganha tarefa", () => fs.readFileSync(PROJ, "utf8").includes("Brave/Criado na nota|"));

  // Nota escrita à mão: URL sem traço, nota vazia, grupo apagado que volta
  fs.writeFileSync(`${NOTAS}/Sem traco.md`, `${U("st")}\n`);
  await espera("URL sem traço cria grupo", async () => (await noGrupo("Sem traco"))?.includes(U("st")));
  fs.writeFileSync(`${NOTAS}/Vazia.md`, "");
  await espera("nota vazia ganha id", () => /^id: /m.test(nota("Vazia") ?? ""));
  await sleep(5000);
  editar("Vazia", (t) => `${t}- ${U("v1")}\n`);
  await espera("nota vazia vira grupo depois", async () => (await noGrupo("Vazia"))?.includes(U("v1")));
  await espera("nota vazia não gera aviso falso", () => !fs.readFileSync(CAIXA, "utf8").includes('"Vazia" não existe mais'));
  await ev(`chrome.tabs.query({}).then(ts=>chrome.tabs.remove(ts.find(t=>t.url===${JSON.stringify(U("st"))}).id))`);
  const ARQ = `${VAULT}/Arquivo/Brave/Sem traco.md`;
  // Grupo excluído: a tarefa vira [/] e espera a decisão na nova aba; C conclui e arquiva.
  await espera("fechar todas as abas deixa a tarefa em [/] e a nota no lugar", () => /- \[\/\] \[\[Prática\/Tarefas\/Brave\/Sem traco\|/.test(fs.readFileSync(PROJ, "utf8")) && /estado: apagado/.test(nota("Sem traco") ?? ""));
  pg = await novaAba();
  await espera("o card âmbar pergunta se concluiu, no topo de Tarefas", async () => /GRUPO EXCLUÍDO · CONCLUIU\?/.test((await pg.texto(".backlog__deleted")) ?? "") && /Sem traco/.test(await pg.texto(".backlog__deleted")) && /1 aba salva na nota/.test(await pg.texto(".backlog__deleted")), 15000);
  await irPara(pg, "missoes"); // só depois de a página montar as seções
  await espera("com a legenda dele", async () => /concluir.*reabrir agora.*manter tarefa/.test(await pg.texto(".home__keys")));
  await pg.foto("06-grupo-excluido", ".backlog");
  await pg.tecla("c");
  await espera("C arquiva a nota", () => fs.existsSync(ARQ) && nota("Sem traco") === null);
  await espera("e conclui a tarefa", () => fs.readFileSync(PROJ, "utf8").includes("- [x] [[Arquivo/Brave/Sem traco|"));
  await pg.fechar();
  fs.writeFileSync(PROJ, fs.readFileSync(PROJ, "utf8").replace("- [x] [[Arquivo/Brave/Sem traco|", "- [ ] [[Arquivo/Brave/Sem traco|"));
  await espera("reabrir a tarefa recria o grupo arquivado", async () => (await noGrupo("Sem traco"))?.includes(U("st")));
  editar("Sem traco", (t) => `${t}- ${U("volta")}\n`);
  await espera("linha nova entra no grupo restaurado", async () => (await noGrupo("Sem traco"))?.includes(U("volta")));
  await espera("nota restaurada fica aberta", () => nota("Sem traco")?.includes("estado: aberto"));

  // Renomear nos dois sentidos
  await ev(`chrome.tabGroups.query({title:"Pesquisa"}).then(([g])=>chrome.tabGroups.update(g.id,{title:"Pesquisa: X/Y"}))`);
  await espera("renomear no Brave renomeia a nota", () => nota("Pesquisa- X-Y") && !nota("Pesquisa"));
  await espera("e o link da tarefa", () => fs.readFileSync(PROJ, "utf8").includes("[[Prática/Tarefas/Brave/Pesquisa- X-Y|Pesquisa- X-Y]]"));
  await estavel("título com caractere especial não é sobrescrito", async () => !!(await noGrupo("Pesquisa: X/Y")), 6000);
  fs.renameSync(`${NOTAS}/Pesquisa- X-Y.md`, `${NOTAS}/Renomeado.md`);
  await espera("renomear a nota renomeia o grupo", async () => !!(await noGrupo("Renomeado")));

  // Clique externo
  await ev(`chrome.tabGroups.query({title:"Renomeado"}).then(([g])=>chrome.tabGroups.update(g.id,{collapsed:true}))`);
  const nAbas = (await estado()).tabs.length;
  const alvo = (await noGrupo("Renomeado"))[0];
  try { execFileSync("/snap/bin/brave", [`--user-data-dir=${PROF}`, alvo], { timeout: 15000, stdio: "ignore" }); } catch {}
  await espera("clique externo não duplica", async () => (await estado()).tabs.length === nAbas);
  await espera("clique externo foca a aba", async () => (await estado()).tabs.find((t) => t.u === alvo)?.a);
  await espera("clique externo expande o grupo", async () => (await estado()).grupos.find((g) => g.t === "Renomeado")?.col === false);
  const urlNova = U("nunca-aberta");
  try { execFileSync("/snap/bin/brave", [`--user-data-dir=${PROF}`, urlNova], { timeout: 15000, stdio: "ignore" }); } catch {}
  await espera("URL não aberta abre normalmente", async () => (await estado()).tabs.some((t) => t.u === urlNova));

  // Conflito de merge: nada acontece
  const lixo = (await noGrupo("Renomeado")).length;
  const salvo = nota("Renomeado");
  fs.writeFileSync(`${NOTAS}/Renomeado.md`, "<<<<<<< HEAD\n=======\n>>>>>>> x\n");
  await sleep(6000);
  if ((await noGrupo("Renomeado"))?.length === lixo) console.log("ok   nota com conflito de merge não fecha abas"); else { falhas++; console.log("FALHA conflito de merge fechou abas"); }
  fs.writeFileSync(`${NOTAS}/Renomeado.md`, salvo);

  // Fechamento em massa
  const muitas = Array.from({ length: 25 }, (_, i) => U(`m${i}`));
  await criarGrupo("Massa", muitas);
  await espera("grupo grande na nota", () => nota("Massa")?.includes(U("m24")));
  const notaMassa = nota("Massa");
  fs.unlinkSync(`${NOTAS}/Massa.md`);
  await espera("apagar nota grande restaura em vez de fechar", () => nota("Massa")?.includes(U("m24")));
  await espera("e avisa na Caixa", () => fs.readFileSync(CAIXA, "utf8").includes("25 abas seriam fechadas"));
  if ((await noGrupo("Massa"))?.length === 25) console.log("ok   abas continuam abertas"); else { falhas++; console.log("FALHA abas fechadas"); }
  void notaMassa;

  // Última aba da janela não encerra o navegador
  await criarGrupo("Curto", [U("c1")]);
  await espera("grupo curto", () => nota("Curto")?.includes(U("c1")));
  fs.unlinkSync(`${NOTAS}/Curto.md`);
  await espera("apagar nota apaga o grupo", async () => (await noGrupo("Curto")) === null);
  await sleep(4000);
  await espera("nota apagada continua apagada", () => nota("Curto") === null);

  // Concluir tarefa
  await criarGrupo("Concluir", [U("k1"), U("k2")], "green");
  await espera("tarefa de Concluir", () => fs.readFileSync(PROJ, "utf8").includes("Brave/Concluir|"));
  fs.writeFileSync(PROJ, fs.readFileSync(PROJ, "utf8").replace(/- \[ \] (?:🟢 |⚪ )?(\[\[Prática\/Tarefas\/Brave\/Concluir\|)/, "- [x] $1"));
  await espera("concluir fecha o grupo", async () => (await noGrupo("Concluir")) === null);
  await espera("nota concluída sem grupo vai para o arquivo", () => fs.existsSync(`${VAULT}/Arquivo/Brave/Concluir.md`));
  fs.writeFileSync(PROJ, fs.readFileSync(PROJ, "utf8").replace("- [x] [[Arquivo/Brave/Concluir|", "- [ ] [[Arquivo/Brave/Concluir|"));
  await espera("reabrir tarefa recria o grupo", async () => (await noGrupo("Concluir"))?.length === 2);
  await espera("nota volta a aberta", () => nota("Concluir")?.includes("estado: aberto"));

  // Serviço fora do ar: fusão ao voltar
  await criarGrupo("Offline", [U("o1"), U("o2")]);
  await espera("grupo Offline", () => nota("Offline")?.includes(U("o2")));
  await sleep(3000);
  await desligarServico();
  await ev(`chrome.tabs.query({}).then(ts=>chrome.tabs.remove(ts.find(t=>t.url===${JSON.stringify(U("o1"))}).id))`);
  editar("Offline", (t) => t + `- ${U("o3")}\n`);
  ligarServico();
  await espera("fusão: fechada no Brave some, nova da nota abre", async () => { const g = await noGrupo("Offline"); return g && !g.includes(U("o1")) && g.includes(U("o2")) && g.includes(U("o3")); }, 90000);
  await espera("nota reflete a fusão", () => !nota("Offline").includes(U("o1")) && nota("Offline").includes(U("o3")));

  // Reinício com restauração: mesmos grupos, sem duplicar
  await sleep(4000);
  const qtd = (await estado()).grupos.length;
  const projAntes = fs.readFileSync(PROJ, "utf8");
  await fechar();
  const lojaAntes = await lerLoja(`${PROF}/Default`);
  await abrir(true);
  await espera("restauração traz os grupos", async () => (await estado()).grupos.length === qtd, 30000);
  await sleep(25000); // passa da espera inicial e roda ciclos
  const lojaDepois = await lerLoja(`${PROF}/Default`);
  if (lojaDepois?.length === lojaAntes?.length) console.log(`ok   restauração não duplica no Sync (${lojaDepois.length})`); else { falhas++; console.log(`FALHA Sync foi de ${lojaAntes?.length} para ${lojaDepois?.length}`); }
  if (fs.readFileSync(PROJ, "utf8") === projAntes) console.log("ok   nenhuma tarefa nova no reinício"); else { falhas++; console.log("FALHA tarefas mudaram no reinício"); }
  if (nota("Offline")?.includes("estado: aberto")) console.log("ok   nota segue aberta"); else { falhas++; console.log("FALHA nota mudou de estado"); }

  // Reinício sem restauração: grupos fechados de verdade
  await fechar();
  await abrir(false);
  await sleep(25000);
  await espera("grupos ficam fechados na API", async () => (await estado()).grupos.length === 0);
  await espera("nota vira fechada", () => nota("Offline")?.includes("estado: fechado"), 30000);
  const lojaF = await lerLoja(`${PROF}/Default`);
  await estavel("não recria grupo fechado", async () => (await estado()).grupos.length === 0, 8000);
  const cor = lojaF.find((g) => g.titulo === "Concluir")?.cor;
  if (cor === "green") console.log("ok   mapa de cores do Sync"); else { falhas++; console.log(`FALHA cor do Sync: ${cor}`); }
  // Editar grupo fechado: abre o original, aplica, fecha, sem duplicar
  const guia = (t) => lojaF.find((g) => g.titulo === t)?.guid;
  const noSync = async (t) => (await lerLoja(`${PROF}/Default`))?.find((g) => g.titulo === t);
  const total = lojaF.length;
  editar("Offline", (t) => t + `- ${U("pendente")}\n`);
  await espera("linha em nota fechada chega ao grupo salvo", async () => (await noSync("Offline"))?.itens.some((i) => i.url === U("pendente")), 60000);
  await espera("grupo volta a fechar", async () => (await estado()).grupos.length === 0, 30000);
  if ((await noSync("Offline"))?.guid === guia("Offline")) console.log("ok   mesma entrada salva"); else { falhas++; console.log("FALHA entrada trocada"); }
  await espera("nota continua fechada", () => nota("Offline")?.includes("estado: fechado"), 30000);
  editar("Offline", (t) => t.split("\n").filter((l) => !l.includes(U("o2"))).join("\n"));
  await espera("remover linha de nota fechada", async () => { const g = await noSync("Offline"); return g && !g.itens.some((i) => i.url === U("o2")); }, 60000);
  await espera("e fecha de novo", async () => (await estado()).grupos.length === 0, 30000);
  await sleep(3000);
  editar("Concluir", (t) => t.replace("cor: green", "cor: red"));
  await espera("cor em nota fechada", async () => (await noSync("Concluir"))?.cor === "red", 60000);
  await espera("fecha depois da cor", async () => (await estado()).grupos.length === 0, 30000);
  await sleep(3000);
  fs.renameSync(`${NOTAS}/Concluir.md`, `${NOTAS}/Concluir novo.md`);
  await espera("renomear nota fechada", async () => !!(await noSync("Concluir novo")), 60000);
  await espera("fecha depois de renomear", async () => (await estado()).grupos.length === 0, 30000);
  await sleep(3000);
  fs.writeFileSync(PROJ, fs.readFileSync(PROJ, "utf8").replace(/- \[ \] (?:🟢 |⚪ )?(\[\[[^\]]*Criado na nota)/, "- [x] $1"));
  if (!fs.readFileSync(PROJ, "utf8").includes("- [x] [[Prática/Tarefas/Brave/Criado na nota")) { falhas++; console.log("FALHA preparar tarefa"); }
  await espera("concluir tarefa apaga grupo fechado", async () => !(await noSync("Criado na nota")), 60000);
  await sleep(3000);
  fs.unlinkSync(`${NOTAS}/Vazia.md`);
  await espera("apagar nota apaga grupo fechado", async () => !(await noSync("Vazia")), 60000);
  await espera("nada ficou aberto", async () => (await estado()).grupos.length === 0, 30000);
  const semDup = (await lerLoja(`${PROF}/Default`)).length;
  if (semDup === total - 2) console.log(`ok   nenhuma duplicata (${semDup})`); else { falhas++; console.log(`FALHA Sync foi de ${total} para ${semDup}`); }

  // Abrir grupo cuja URL também está numa aba solta não pode fechar nenhuma das duas
  await ev(`chrome.tabs.create({url:${JSON.stringify(U("c"))},active:false})`);
  await sleep(3000);
  editar("Renomeado", (t) => t + `- ${U("r-nova")}\n`);
  await espera("grupo com URL repetida recebe a edição", async () => (await noSync("Renomeado"))?.itens.some((i) => i.url === U("r-nova")), 60000);
  await espera("e fecha de novo", async () => (await estado()).grupos.length === 0, 30000);
  await sleep(3000);
  if ((await noSync("Renomeado")).itens.some((i) => i.url === U("c")) && (await estado()).tabs.some((t) => t.u === U("c"))) console.log("ok   URL repetida segue nos dois lugares"); else { falhas++; console.log("FALHA abertura fechou aba de URL repetida"); }

  // Clique em link de grupo fechado
  const linkAlvo = U("volta");
  const salvosAntes = (await lerLoja(`${PROF}/Default`)).length;
  try { execFileSync("/snap/bin/brave", [`--user-data-dir=${PROF}`, linkAlvo], { timeout: 15000, stdio: "ignore" }); } catch {}
  await espera("link abre o grupo fechado", async () => (await noGrupo("Sem traco"))?.includes(linkAlvo), 30000);
  await espera("e foca a aba do grupo", async () => { const e = await estado(); const g = e.grupos.find((x) => x.t === "Sem traco"); return g && e.tabs.find((t) => t.u === linkAlvo && t.g === g.id)?.a; }, 20000);
  await espera("sem aba solta sobrando", async () => (await estado()).tabs.filter((t) => t.u === linkAlvo).length === 1, 20000);
  await sleep(8000);
  if ((await noGrupo("Sem traco"))?.includes(linkAlvo)) console.log("ok   grupo fica aberto depois do clique"); else { falhas++; console.log("FALHA grupo fechou"); }
  if ((await lerLoja(`${PROF}/Default`)).length === salvosAntes) console.log("ok   clique não duplica"); else { falhas++; console.log("FALHA clique duplicou"); }
  await espera("nota do clique vira aberta", () => nota("Sem traco")?.includes("estado: aberto"), 20000);
  const urlFora = U("fora-de-grupo");
  try { execFileSync("/snap/bin/brave", [`--user-data-dir=${PROF}`, urlFora], { timeout: 15000, stdio: "ignore" }); } catch {}
  await espera("link sem grupo segue abrindo solto", async () => (await estado()).tabs.some((t) => t.u === urlFora), 15000);

  // Quests: abrir grupo fechado pela nova aba (a rotação acaba mostrando o card)
  const pgF = await abaCom("Concluir novo");
  if (pgF && await selecionar(pgF, "Concluir novo")) {
    await pgF.foto("06-nova-aba-rotacao");
    await pgF.tecla("Enter");
    await espera("Enter abre o grupo fechado", async () => !!(await noGrupo("Concluir novo")), 40000);
    await espera("e foca a aba dele", async () => { const e = await estado(); const g = e.grupos.find((x) => x.t === "Concluir novo"); return g && e.tabs.find((t) => t.a && t.g === g.id); }, 20000);
    // A aba recarrega como a página da tarefa: espera o botão antes de clicar, e o foco acabar.
    await espera("o foco mostra o botão de encerrar", () => pgF.ev(`[...document.querySelectorAll("button")].some(b=>b.textContent.startsWith("Encerrar"))`), 15000);
    await pgF.ev(`[...document.querySelectorAll("button")].find(b=>b.textContent.startsWith("Encerrar"))?.click()`);
    await espera("Encerrar foco encerra", async () => (await focoAtual()) === null, 15000);
    await pgF.fechar();
  } else { falhas++; console.log("FALHA rotação não mostrou o grupo fechado"); }

  // Tarefa sem data em Tarefas: Shift+→ leva ao calendário (fantasma; ⏳ no Projetos, vai para Hoje, C conclui);
  // Enter vira grupo com foco.
  fs.appendFileSync(PROJ, "- [ ] Trocar filtro do ar ➕ 2026-10-01\n- [ ] Agendar isto ➕ 2026-10-02\n");
  const pgM = await abaCom("Agendar isto");
  if (pgM && (await selecionar(pgM, "Agendar isto"))) {
    if ((await pgM.cards()).find((c) => c.t === "Agendar isto")?.meta.includes("sem grupo")) console.log("ok   tarefa sem data aparece como tarefa sem grupo"); else { falhas++; console.log("FALHA tarefa sem data em Tarefas"); }
    await pgM.tecla("w");
    await selecionar(pgM, "Agendar isto");
    await pgM.tecla("ArrowRight", { shift: true });
    await espera("Shift+→ leva um fantasma ao calendário (semana), com o card esmaecido e as teclas locais", async () => (await pgM.ev(`!!document.querySelector(".week .cal-item--ghost") && !!document.querySelector(".backlog__card--placing") && document.querySelector(".mosaic__cell--active")?.dataset.section === "hoje"`)) && /posição.*Tab.*gravar.*cancelar/.test(await pgM.texto(".home__keys")));
    await pgM.tecla("ArrowRight");
    await espera("→ leva o fantasma ao dia seguinte", () => pgM.ev(`document.querySelector(".cal-item--ghost")?.closest(".week__day")?.querySelector(".week__head")?.textContent.includes("${Number(hojeMais(1).slice(8))}")`));
    await pgM.foto("18-fantasma-semana");
    await pgM.tecla("Tab");
    await espera("Tab troca para prazo", async () => (await pgM.texto(".calendar__ghost-hint"))?.includes("📅 prazo"));
    await pgM.tecla("Tab"); await pgM.tecla("ArrowLeft");
    await pgM.tecla("Enter");
    await espera("Enter grava ⏳ hoje na tarefa, com 🆔", () => new RegExp(`- \\[ \\] Agendar isto ➕ 2026-10-02 🆔 \\w{6} ⏳ ${HOJE}`).test(fs.readFileSync(PROJ, "utf8")));
    const idAgendada = fs.readFileSync(PROJ, "utf8").match(/Agendar isto ➕ 2026-10-02 🆔 (\w{6})/)?.[1];
    await espera("e a ordem do dia, no arquivo do calendário do Painel", () => { try { return JSON.parse(fs.readFileSync(`${VAULT}/Prática/.ordem-do-dia.json`, "utf8"))[HOJE]?.includes(idAgendada); } catch { return false; } });
    await espera("e a tarefa sai da lista e entra na semana, hoje", async () => !(await pgM.cards()).some((c) => c.t === "Agendar isto") && (await pgM.ev(`document.querySelector(".week__day--today")?.textContent.includes("Agendar isto")`)));
    // O mês: grade com o número da semana; S num dia abre a semana dele (Enter foca a tarefa).
    fs.appendFileSync(PROJ, `- [ ] Revisar orçamento ⏳ ${hojeMais(2)}\n- [ ] Matrícula 📅 ${hojeMais(3)}\n- [ ] Ligar para o banco 14h ⏳ ${hojeMais(2)}\n`);
    await pgM.tecla("m");
    await espera("M mostra o mês, com o hoje destacado e os chips de cada dia", () => pgM.ev(`!!document.querySelector(".month__day--today") && document.querySelectorAll(".month__row").length >= 5 && /\\d+/.test(document.querySelector(".month__week:not([aria-hidden])")?.textContent ?? "")`));
    await pgM.ev(`location.reload()`);
    await sairDaBarra(pgM);
    await espera("a nova aba volta sempre à vista Dia (a vista não persiste)", () => pgM.ev(`!!document.querySelector(".today") && !document.querySelector(".month")`), 15000);
    await pgM.tecla("m");
    await espera("o mês recarrega com as tarefas novas (⏳ e 📅)", () => pgM.ev(`/Revisar orçamento/.test(document.querySelector(".month")?.textContent ?? "") && /Matrícula/.test(document.querySelector(".month").textContent)`), 15000);
    await pgM.foto("19-mes");
    await irPara(pgM, "hoje");
    await pgM.tecla("s");
    await espera("S no mês abre a semana, no mesmo dia", () => pgM.ev(`!!document.querySelector(".week") && /Revisar orçamento|Agendar isto/.test(document.querySelector(".week").textContent)`));
    await pgM.foto("20-semana");
    await pgM.tecla("ArrowUp");
    await espera("↑ no primeiro item seleciona o título HOJE", () => pgM.ev(`!!document.querySelector(".mosaic__cell--titled .calendar__header")`));
    await pgM.tecla("ArrowRight", { ctrl: true });
    await espera("Ctrl+→ no título troca a vista (semana → mês)", () => pgM.ev(`!!document.querySelector(".month")`));
    await pgM.tecla("d");
    await espera("D volta ao dia, com a tarefa em Hoje", async () => (await pgM.texto(".today"))?.includes("Agendar isto"));
    await irPara(pgM, "hoje");
    for (let i = 0; i < 5 && !(await pgM.ev(`document.querySelector(".today__row--selected")?.textContent.includes("Agendar isto")`)); i++) await pgM.tecla("ArrowDown");
    // Shift+→ move a tarefa para amanhã (⏳ no Projetos), o dia na tela vira amanhã e a seleção a segue.
    await pgM.tecla("ArrowRight", { shift: true });
    await espera("Shift+→ move a tarefa para amanhã", () => new RegExp(`Agendar isto .*⏳ ${hojeMais(1)}`).test(fs.readFileSync(PROJ, "utf8")));
    await espera("o dia na tela vira amanhã, com a tarefa selecionada", () => pgM.ev(`document.querySelector(".calendar__period")?.textContent === "amanhã" && !!document.querySelector(".today__row--selected")?.textContent.includes("Agendar isto")`));
    await pgM.foto("27-hoje-outro-dia");
    await pgM.tecla("q");
    const dd = hojeMais(1).slice(8) + "/" + hojeMais(1).slice(5, 7) + " ";
    await espera("Q com amanhã selecionado abre o criador com a data no texto", () => pgM.ev(`document.querySelector(".creator__line input")?.value === ${JSON.stringify(dd)}`));
    await pgM.tecla("Escape");
    await pgM.tecla("Escape");
    await pgM.tecla("r");
    await espera("R volta para hoje, sem a tarefa", () => pgM.ev(`!document.querySelector(".calendar__period") && !document.querySelector(".today")?.textContent.includes("Agendar isto")`));
    await pgM.tecla("ArrowRight", { ctrl: true });
    await espera("Ctrl+→ mostra amanhã", () => pgM.ev(`document.querySelector(".calendar__period")?.textContent === "amanhã"`));
    await pgM.tecla("ArrowLeft", { shift: true });
    await espera("Shift+← devolve a tarefa para hoje", () => new RegExp(`Agendar isto .*⏳ ${HOJE}`).test(fs.readFileSync(PROJ, "utf8")));
    await espera("e o dia na tela volta a hoje", () => pgM.ev(`!document.querySelector(".calendar__period") && !!document.querySelector(".today__row--selected")?.textContent.includes("Agendar isto")`));
    await pgM.tecla("c");
    await espera("C em Hoje conclui no Projetos", () => new RegExp(`- \\[x\\] Agendar isto .*✅ ${HOJE}`).test(fs.readFileSync(PROJ, "utf8")));
    await pgM.fechar();
  } else { falhas++; console.log("FALHA tarefa a agendar não apareceu"); }
  const pgG = await abaCom("Trocar filtro do ar");
  if (pgG && (await selecionar(pgG, "Trocar filtro do ar"))) {
    await pgG.tecla("Enter");
    await espera("Enter na tarefa sem grupo cria o grupo, com a página da tarefa como aba", async () => (await noGrupo("Trocar filtro do ar"))?.some((u) => u.includes("/quests/index.html?missao=")), 40000);
    await espera("a linha do Projetos vira a do grupo", () => fs.readFileSync(PROJ, "utf8").includes("- [ ] 🟢 [[Prática/Tarefas/Brave/Trocar filtro do ar|Trocar filtro do ar]]") || fs.readFileSync(PROJ, "utf8").includes("- [ ] [[Prática/Tarefas/Brave/Trocar filtro do ar|Trocar filtro do ar]]"));
    if ((fs.readFileSync(PROJ, "utf8").match(/Trocar filtro do ar/g) ?? []).length === 2) console.log("ok   sem tarefa duplicada"); else { falhas++; console.log(`FALHA Projetos: ${fs.readFileSync(PROJ, "utf8")}`); }
    await espera("e o foco começa nela", async () => (await focoAtual())?.titulo === "Trocar filtro do ar", 20000);
    await espera("a nova aba mostra a tarefa em foco no centro (modo D)", () => pgG.ev(`document.querySelector(".one-thing__center .quest-screen__title")?.textContent === "Trocar filtro do ar"`), 15000);
    await pgG.foto("03-modo-d-foco");
    await servico("/acao/foco", { acao: "encerrar" });
    await pgG.fechar();
  } else { falhas++; console.log("FALHA tarefa sem grupo não apareceu"); }

  // Criar e adiar (L7): o criador (Q), A em Hoje por tipo, a variante pelo teclado e Enter numa tarefa agendada.
  // Encerrar a tarefa de cima reescreve o Projetos depois; a área entra só quando essa escrita já passou.
  await espera("encerrar devolve a linha sem grupo ao Projetos", async () => !(await noGrupo("Trocar filtro do ar")) && !fs.readFileSync(PROJ, "utf8").includes("[[Prática/Tarefas/Brave/Trocar filtro do ar"), 20000);
  fs.appendFileSync(PROJ, "\n## 🩺 Saúde\n");
  const pgQ = await novaAba();
  await espera("nova aba do criador carrega", async () => (await pgQ.cards())?.length > 0, 15000);
  await pgQ.tecla("q");
  await espera("Q abre o criador sobre a página em blur, com a legenda dele", async () => (await pgQ.ev(`document.activeElement?.classList.contains("creator__input")`)) && /criar.*campos.*fechar/.test(await pgQ.texto(".sheet__keys")));
  await pgQ.digitar("Ligar para o dentista amanhã 9h #saú");
  const fichas = () => pgQ.ev(`[...document.querySelectorAll(".creator__chip")].map(c=>c.textContent.trim())`);
  await espera("o parser destaca data, hora e área, e os chips mostram o que entendeu", async () => (await pgQ.ev(`document.querySelectorAll(".creator__token").length`)) === 3 && igual(await fichas(), ["⏳ amanhã", "◷ 09:00", "Saúde"]));
  await pgQ.foto("20-criador");
  await pgQ.tecla("Tab");
  await espera("Tab entra no chip do dia, que vira a faixa de dias", () => pgQ.ev(`!!document.querySelector(".creator .day-strip") && document.querySelector(".creator__chip--on")?.textContent.includes("⏳")`));
  await pgQ.tecla("ArrowRight");
  await pgQ.tecla(" ");
  await espera("→ anda um dia e Espaço troca para prazo", async () => (await fichas())[0].startsWith("📅") && !(await fichas())[0].includes("amanhã"));
  await pgQ.foto("21-criador-dia");
  await pgQ.tecla(" ");
  await pgQ.tecla("Tab");
  await espera("Tab passa à hora, no mostrador", () => pgQ.ev(`!!document.querySelector(".creator .dial")`));
  await pgQ.tecla("ArrowRight"); // a hora vem selecionada: → passa ao minuto
  await pgQ.tecla("ArrowUp");
  await espera("→ e ↑ giram 5 minutos", async () => (await fichas())[1] === "◷ 09:05");
  await pgQ.foto("22-criador-hora");
  await pgQ.tecla("Enter");
  const linhaCriada = () => fs.readFileSync(PROJ, "utf8").split("## 🩺 Saúde")[1]?.split("\n").find((l) => l.includes("Ligar para o dentista")) ?? "";
  await espera("Enter cria na área, com o dia e a hora escolhidos nos chips, ➕ e 🆔", () => { const l = linhaCriada(); return l.startsWith("- [ ] Ligar para o dentista 9h05") && l.includes(`⏳ ${hojeMais(2)}`) && /🆔 \w+/.test(l) && l.includes(`➕ ${HOJE}`); });
  await espera("e o criador fecha", async () => !(await pgQ.ev(`!!document.querySelector(".creator")`)));
  await pgQ.tecla("q");
  await pgQ.digitar("x");
  await pgQ.tecla("Escape");
  await espera("Esc fecha o criador sem criar nada", async () => !(await pgQ.ev(`!!document.querySelector(".creator")`)) && !fs.readFileSync(PROJ, "utf8").includes("- [ ] x"));

  // A em Hoje: a tarefa agendada abre a faixa de dias; ↓ desce à ordem no dia; Enter grava ⏳ e a ordem.
  const linhasDeHoje = () => pgQ.ev(`[...document.querySelectorAll(".today__row")].map(r=>({t:r.querySelector(".today__title").textContent,sel:r.classList.contains("today__row--selected")}))`);
  async function escolherEmHoje(texto) {
    await irPara(pgQ, "hoje");
    for (let i = 0; i < 10; i++) {
      const l = await linhasDeHoje();
      const alvo = l.findIndex((x) => x.t.includes(texto)), atual = l.findIndex((x) => x.sel);
      if (alvo < 0) return false;
      if (alvo === atual) return true;
      await pgQ.tecla(alvo > atual ? "ArrowDown" : "ArrowUp");
      await sleep(100);
    }
    return false;
  }
  if (await escolherEmHoje("Dentista 9h")) {
    await pgQ.tecla("a");
    await espera("A numa tarefa agendada abre a faixa de dias, com a legenda", async () => (await pgQ.ev(`!!document.querySelector(".sheet .day-strip")`)) && /dia.*semana.*ordem e hora/.test(await pgQ.texto(".sheet__keys")));
    await pgQ.tecla("ArrowRight");
    await pgQ.tecla("ArrowDown");
    await espera("↓ desce à ordem no dia, com a rotina", () => pgQ.ev(`!!document.querySelector(".sheet .day-strip--level-1") && document.querySelector(".day-strip__item--slot")?.textContent.includes("Dentista 9h") && !!document.querySelector(".day-strip__item--routine")`));
    await pgQ.foto("23-adiar-tarefa");
    await pgQ.tecla("Enter");
    await espera("Enter grava ⏳ amanhã no Projetos", () => new RegExp(`- \\[ \\] Dentista 9h .*⏳ ${hojeMais(1)}`).test(fs.readFileSync(PROJ, "utf8")));
    const ordem = () => { try { return JSON.parse(fs.readFileSync(`${VAULT}/Prática/.ordem-do-dia.json`, "utf8")); } catch { return {}; } };
    await espera("e a ordem do dia, como a do calendário", () => ordem()[hojeMais(1)]?.length >= 1);
    await espera("e a tarefa sai de Hoje", async () => !(await linhasDeHoje()).some((x) => x.t.includes("Dentista 9h")));
  } else { falhas++; console.log("FALHA Dentista não está em Hoje"); }

  // A num bloco da rotina: o mostrador relativo; Enter sem girar = +30 min, só hoje.
  if (await escolherEmHoje("Almoço")) {
    await pgQ.tecla("a");
    await espera("A no bloco abre o mostrador relativo", async () => (await pgQ.ev(`!!document.querySelector(".sheet .dial")`)) && /adiar.*\+30 min/.test(await pgQ.texto(".sheet__keys")));
    await pgQ.foto("24-adiar-bloco");
    await pgQ.tecla("Enter");
    await espera("Enter adia o bloco só hoje, no estado da rotina", async () => { const b = (await (await servico("/secao/rotina")).json()).blocos[0]; return b.horarioOriginal === "12:00" && b.horario !== "12:00"; });
    await espera("e Hoje mostra de quando foi adiado", async () => (await pgQ.texto(".today"))?.includes("adiado de 12:00"));
    if (fs.readFileSync(ROTINAS, "utf8").includes("## Almoço 12:00")) console.log("ok   a nota da rotina não muda"); else { falhas++; console.log("FALHA Rotinas.md mudou"); }
    await servico("/acao/rotina", { acao: "adiar", bloco: "almoco", horario: null });

    // Variante pelo teclado.
    await escolherEmHoje("Almoço");
    await pgQ.tecla("v", { shift: true });
    await espera("Shift+V abre \"Qual variante?\" com as variantes numeradas", () => pgQ.ev(`document.querySelectorAll(".variant-picker__option").length === 2 && document.querySelector(".variant-picker__option--selected")?.textContent.includes("Completa")`));
    await pgQ.tecla("ArrowDown");
    await espera("↓ escolhe a outra", () => pgQ.ev(`document.querySelector(".variant-picker__option--selected")?.textContent.includes("Almoço curto")`));
    await pgQ.foto("25-variante");
    await pgQ.tecla("Enter");
    await espera("Enter troca: o cabeçalho do bloco mostra a variante e a contagem é a dela", async () => /Almoço · Almoço curto \(reunião\) \d de 1/.test(await pgQ.texto(".today")));
    await espera("e o serviço guarda a escolha do dia", async () => (await (await servico("/secao/rotina")).json()).blocos[0].variante === "almoco-curto-reuniao");
    await pgQ.tecla("v");
    await espera("V passa direto à próxima variante (circular): volta à completa", async () => (await (await servico("/secao/rotina")).json()).blocos[0].variante === "completa");
  } else { falhas++; console.log("FALHA bloco do Almoço não está em Hoje"); }

  // Enter numa tarefa agendada (sem grupo): abre como tarefa, como em Tarefas.
  if (await escolherEmHoje("existente")) {
    await pgQ.tecla("Enter");
    await espera("Enter numa tarefa agendada cria o grupo da tarefa, com a nova aba nele", async () => (await noGrupo("existente"))?.some((u) => u.includes("/quests/index.html?missao=")), 40000);
    await espera("e mantém o ⏳ de hoje na linha do grupo", () => new RegExp(`\\[\\[Prática/Tarefas/Brave/existente\\|existente\\]\\].*⏳ ${HOJE}`).test(fs.readFileSync(PROJ, "utf8")));
    await espera("e o foco começa nela", async () => (await focoAtual())?.titulo === "existente", 20000);
    await servico("/acao/foco", { acao: "encerrar" });
    await espera("encerrar desfaz a tarefa de uma aba só: o grupo sai do Brave", async () => !(await focoAtual()) && !(await noGrupo("existente")), 20000);
  } else { falhas++; console.log("FALHA tarefa existente não está em Hoje"); }
  await pgQ.fechar();

  // Projetos (P), Notas (O) e paleta (/), só teclado e só pela API do serviço
  const pgL = await novaAba();
  await espera("nova aba pronta para os overlays", () => pgL.ev(`!!document.querySelector(".home__keys")`), 15000);
  await pgL.cdp("Page.bringToFront"); // aba em segundo plano congela a animação de entrada
  await pgL.tecla("p");
  await espera("P abre Projetos com as áreas", () => pgL.ev(`document.querySelectorAll(".projects__area").length > 0`));
  await pgL.tecla("q"); await sleep(300);
  await pgL.digitar("Comprar pilhas amanhã"); await pgL.tecla("Enter");
  await espera("Q cria a tarefa no Projetos", () => /^- \[ \] Comprar pilhas .*⏳ /m.test(fs.readFileSync(PROJ, "utf8")));
  await espera("e ela aparece na área", () => pgL.ev(`[...document.querySelectorAll(".mission-row__line")].some(e=>e.textContent.includes("Comprar pilhas"))`));
  await espera("a linha de criação aparece inteira, sem ficar sob a legenda", () => pgL.ev(`(()=>{const l=document.querySelector(".mission-row--create");const d=document.querySelector(".projects__detail");if(!l||!d)return false;const a=l.getBoundingClientRect(),b=d.getBoundingClientRect();return a.bottom<=b.bottom+1&&a.top>=b.top})()`));
  await pgL.foto("20-projetos");
  await pgL.tecla("Escape"); await pgL.tecla("Escape"); // sai da criação e do projeto (volta à lista)
  await espera("Esc com o projeto aberto volta à lista de projetos (Projetos segue aberto)", () => pgL.ev(`!!document.querySelector(".projects__area") && !document.querySelector(".mission-row--create")`));
  // Ctrl+clique marca o projeto (seleção múltipla), sem abrir.
  const centro = await pgL.ev(`(()=>{const r=document.querySelectorAll(".projects__area")[1]?.getBoundingClientRect();return r?{x:r.left+r.width/2,y:r.top+r.height/2}:null})()`);
  if (centro) {
    for (const type of ["mousePressed", "mouseReleased"]) await pgL.cdp("Input.dispatchMouseEvent", { type, x: centro.x, y: centro.y, button: "left", clickCount: 1, modifiers: 2 });
    await espera("Ctrl+clique marca o projeto", () => pgL.ev(`!!document.querySelector(".projects__area--marked")`));
    await pgL.foto("20c-projetos-marcado");
  }
  await pgL.tecla("a");
  await espera("A abre o Arquivo (mesma tela, outra borda)", () => pgL.ev(`!!document.querySelector(".overlay--archive")`));
  await pgL.foto("20b-arquivo");
  await pgL.tecla("Escape");
  await espera("Esc sai do Arquivo e volta aos projetos", () => pgL.ev(`!document.querySelector(".overlay--archive") && !!document.querySelector(".projects__area")`));
  await pgL.tecla("Escape");
  if (await pgL.ev(`!!document.querySelector(".projects__area")`)) await pgL.tecla("Escape"); // com marcas, o primeiro Esc pode só limpá-las
  await espera("Esc fecha Projetos", async () => !(await pgL.ev(`!!document.querySelector(".projects__area")`)));
  // Uma tarefa do Projetos que linka a nota do e2e: a faixa TAREFAS no topo do editor tem o que mostrar.
  fs.appendFileSync(PROJ, "- [ ] Regar a planta do diário [[Diario do e2e]]\n");
  await sleep(1500);
  await pgL.tecla("n");
  await espera("N abre Notas com o cursor na busca", () => pgL.ev(`document.activeElement?.classList.contains("notes__search")`));
  await pgL.digitar("Diario do e2e");
  await espera("nome sem nota oferece criar", () => pgL.ev(`document.querySelector(".notes__list")?.textContent.includes("Criar nota")`));
  await pgL.tecla("Enter");
  await espera("Enter leva o cursor ao editor", () => pgL.ev(`!!document.activeElement?.closest(".cm-editor")`));
  await pgL.digitar("# Diário"); await pgL.tecla("Enter"); await pgL.digitar("- [ ] regar a planta");
  const DIARIO = `${VAULT}/Diario do e2e.md`;
  await espera("a nota nasce no vault e salva sozinha", () => fs.existsSync(DIARIO) && fs.readFileSync(DIARIO, "utf8") === "# Diário\n- [ ] regar a planta");
  fs.writeFileSync(DIARIO, "# Diário\n- [ ] regar a planta\n- [ ] escrito fora\n");
  await espera("mudança feita fora aparece no editor", () => pgL.ev(`document.querySelector(".cm-content")?.textContent.includes("escrito fora")`), 15000);
  await espera("e o preview desenha a caixa da linha fora do cursor", () => pgL.ev(`!!document.querySelector(".cm-editor .cm-lp-checkbox")`));
  await espera("a faixa TAREFAS mostra a tarefa que linka a nota", () => pgL.ev(`document.querySelector(".notes__tasks")?.textContent.includes("Regar a planta")`), 15000);
  await pgL.foto("21b-notas-tarefas");
  await pgL.foto("21-notas");
  await pgL.tecla("Escape"); await pgL.tecla("Escape"); await pgL.tecla("Escape");
  await espera("Esc fecha Notas", async () => !(await pgL.ev(`!!document.querySelector(".notes")`)));
  await pgL.tecla("/");
  await espera("/ abre a paleta", () => pgL.ev(`document.activeElement?.classList.contains("palette__input")`));
  await pgL.digitar("pilhas");
  await espera("a paleta acha a tarefa", () => pgL.ev(`document.querySelector(".palette__list")?.textContent.includes("Comprar pilhas")`));
  await pgL.foto("22-paleta");
  await pgL.tecla("Escape");
  await pgL.fechar();

  await cenariosFoco();
  // O cenário de Projetos reescreve o Projetos.md e o Arquivo: o que o resto do e2e já montou volta depois.
  const arqPath = `${VAULT}/Recursos/Arquivo.md`;
  const projAntesCenario = fs.readFileSync(PROJ, "utf8"), arqAntesCenario = fs.existsSync(arqPath) ? fs.readFileSync(arqPath, "utf8") : null;
  await cenariosProjetos();
  fs.writeFileSync(PROJ, projAntesCenario);
  if (arqAntesCenario === null) fs.rmSync(arqPath, { force: true }); else fs.writeFileSync(arqPath, arqAntesCenario);
  await sleep(1500);
  await cenariosEndereco();
  await cenarioTema();

  // Sem a flag: nada se perde. E a extensão volta "desatualizada" (como no Brave real que não recarregou
  // a extensão depois de um deploy): a nova aba tem de dizer isso na hora, não esperar uma leitura que nunca vem.
  await fechar();
  const manVelho = JSON.parse(fs.readFileSync(`${EXT}/manifest.json`, "utf8"));
  fs.writeFileSync(`${EXT}/manifest.json`, JSON.stringify({ ...manVelho, version: "1.2.9" }));
  await abrir(false, false);
  await sleep(25000);
  const ytVelho = await (await servico("/secao/youtube")).json();
  if (/desatualizada.*1\.2\.9.*Recarregue/.test(ytVelho.erro ?? "") && !ytVelho.atualizando) console.log("ok   extensão desatualizada vira aviso na hora"); else { falhas++; console.log(`FALHA extensão desatualizada: ${JSON.stringify(ytVelho).slice(0, 200)}`); }
  const pgVelha = await novaAba();
  await espera("e a nova aba mostra o aviso com a ação", async () => (await pgVelha.texto(".watch-later"))?.includes("Recarregue-a em brave://extensions"), 15000);
  await pgVelha.foto("09-extensao-desatualizada", ".watch-later");
  await pgVelha.fechar();
  editar("Offline", (t) => t + `- ${U("sem-flag")}\n`);
  await sleep(5000);
  if (nota("Offline").includes(U("sem-flag")) && (await estado()).grupos.length === 0) console.log("ok   sem flag, edição fica na nota"); else { falhas++; console.log("FALHA sem flag"); }

  // Grupo que aparece só no Sync (como os criados no celular)
  srv.kill(); await sleep(500);
  fs.rmSync(`${NOTAS}/Offline.md`);
  const est = `${BASE}/state/flow-brave`; const f = `${est}/${fs.readdirSync(est).find((x) => /^[0-9a-f]+\.json$/.test(x))}`;
  const j = JSON.parse(fs.readFileSync(f, "utf8"));
  for (const [id, b] of Object.entries(j.grupos)) if (b.titulo === "Offline") delete j.grupos[id];
  fs.writeFileSync(f, JSON.stringify(j));
  ligarServico();
  await espera("grupo só do Sync vira nota fechada", () => nota("Offline")?.includes("estado: fechado"), 90000);
  await espera("e ganha tarefa", () => (fs.readFileSync(PROJ, "utf8").match(/Brave\/Offline\|/g) ?? []).length >= 1);

  // Só a extensão conecta
  const recusa = await new Promise((r) => { const w = new WebSocket(`ws://127.0.0.1:${PORTA}`, { origin: "https://site-malicioso.example" }); w.on("open", () => r(false)); w.on("error", () => r(true)); });
  if (recusa) console.log("ok   página web não conecta no serviço"); else { falhas++; console.log("FALHA origem externa aceita"); }

  // Por último: a sincronia transforma o vault num repositório git (com remoto local), o que o resto não espera.
  await cenarioSincronia();
  await fechar();
  }
} catch (e) {
  falhas++; console.error("ERRO", e);
  try { await fechar(); } catch {}
} finally {
  srv?.kill(); web.close();
  const log = fs.readFileSync(`${BASE}/srv.log`, "utf8").split("\n").filter((l) => /falhou|Error|ilegível|link|não consegui|pendente/.test(l));
  fs.copyFileSync(`${BASE}/srv.log`, path.join(FOTOS, "servico.log"));
  if (log.length) console.log("LOG:", log.slice(0, 20).join("\n"));
  fs.rmSync(BASE, { recursive: true, force: true });
  console.log(falhas ? `\n${falhas} falha(s)` : "\ntudo ok");
  process.exit(falhas ? 1 : 0);
}
