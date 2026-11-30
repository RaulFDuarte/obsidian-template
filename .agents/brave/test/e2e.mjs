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

const AQUI = path.dirname(fileURLToPath(import.meta.url)), RAIZ = path.resolve(AQUI, "..");
const BASE = fs.mkdtempSync(`${os.homedir()}/snap/brave/current/flowe2e-`);
const PORTA = 47399, CDP = 9344, WEB = 47400;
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
  // Leituras do dia: a Wikipedia em português não tem artigo destacado (como a de verdade), a inglesa tem.
  if (q.url.startsWith("/wiki/")) {
    r.writeHead(200, { "content-type": "application/json" });
    return r.end(JSON.stringify(q.url.startsWith("/wiki/pt/") ? {} : { tfa: { titles: { normalized: "Ponte de Königsberg" }, extract: "Problema de 1736 sobre atravessar as sete pontes da cidade uma vez só. Euler provou que era impossível e fundou a teoria dos grafos.", content_urls: { desktop: { page: U("artigo") } } } }));
  }
  if (q.url === "/leetcode") {
    r.writeHead(200, { "content-type": "application/json" });
    return r.end(JSON.stringify({ data: { activeDailyCodingChallengeQuestion: { link: "/problems/merge-intervals/", question: { title: "Merge Intervals", difficulty: "Medium", acRate: 49.6, topicTags: [{ name: "Array" }, { name: "Sorting" }] } } } }));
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

let srv = null;
function ligarServico() {
  srv = spawn("node", [`${RAIZ}/servico.mjs`], {
    env: {
      ...process.env, FLOW_BRAVE_VAULT: VAULT, FLOW_BRAVE_PORTA: PORTA, FLOW_BRAVE_PERFIL: `${PROF}/Default`, XDG_STATE_HOME: `${BASE}/state`,
      FLOW_BRAVE_WIKIPEDIA: U("wiki/{idioma}/{data}"), FLOW_BRAVE_LEETCODE: U("leetcode"),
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
// Nova aba como o Ctrl+T: abre a página e devolve um controle por CDP dela. Se o teste roda na janela do
// bloco do almoço (12:00), a aba vai para as 17h: o modo padrão (mosaico) não pode depender da hora do teste.
async function novaAba() {
  const pg = await abrirPagina("chrome://newtab/");
  const h = new Date().getHours();
  if (h >= 11 && h < 15) {
    await pg.cdp("Emulation.setTimezoneOverride", { timezoneId: fusoPara(17) });
    await pg.cdp("Page.reload");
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
    tecla: async (key, { shift = false, alt = false } = {}) => {
      const letra = key.length === 1 && key !== " ";
      const vk = letra ? key.toUpperCase().charCodeAt(0) : { " ": 32, Enter: 13, ArrowDown: 40, ArrowUp: 38, ArrowLeft: 37, ArrowRight: 39, Escape: 27 }[key];
      const code = letra ? `Key${key.toUpperCase()}` : key === " " ? "Space" : key;
      const modifiers = (alt ? 1 : 0) | (shift ? 8 : 0);
      for (const type of ["keyDown", "keyUp"]) await cdp("Input.dispatchKeyEvent", { type, key, code, modifiers, windowsVirtualKeyCode: vk, ...(type === "keyDown" && !alt ? (letra ? { text: key } : key === "Enter" ? { text: "\r" } : {}) : {}) });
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
    fechar: async () => { ws.close(); await fetch(`http://127.0.0.1:${CDP}/json/close/${t.id}`); },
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
/** Leva a seleção até o card de Missões com o título, pelo teclado. */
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
    await espera(`nova aba ${i} carrega as missões`, async () => (await pg.cards())?.length > 0 || (await pg.ev(`!!document.querySelector(".backlog--empty")`)), 15000);
    if ((await pg.cards()).some((c) => c.t === titulo)) return pg;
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

try {
  ligarServico();
  await abrir(false);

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
  if (recusaHttp === 403) console.log("ok   página web não lê as missões"); else { falhas++; console.log(`FALHA missões abertas a outra origem (${recusaHttp})`); }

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
  await espera("7 cards em Missões", async () => (await pg.cards()).length === 7);
  await espera("sem Rotinas.md, Hoje diz como começar", async () => (await pg.texto(".today"))?.includes("Crie Prática/Rotinas.md"));
  const linhasHoje = () => pg.ev(`[...document.querySelectorAll(".today__row")].map(r=>r.querySelector(".today__title").textContent)`);
  await espera("Hoje tem a agenda do Projetos, com a hora do texto", async () => { const l = await linhasHoje(); return l?.length === 2 && l[0] === "Dentista 9h" && l.includes("existente"); });
  await espera("Do dia: artigo da Wikipedia (da inglesa, a portuguesa não tem) e desafio do LeetCode", async () => /Ponte de Königsberg/.test(await pg.texto(".daily")) && /Merge Intervals/.test(await pg.texto(".daily")) && !(await pg.ev(`!!document.querySelector(".daily__read--newsletter")`)));
  if ((await pg.ev(`document.querySelectorAll(".daily__read--expanded").length`)) === 1) console.log("ok   uma leitura do dia expandida, as outras recolhidas"); else { falhas++; console.log("FALHA leituras expandidas"); }
  const larguras = await pg.ev(`[...document.querySelectorAll(".mosaic__cell")].map(c=>c.dataset.section+":"+c.style.gridColumn)`);
  if (igual(larguras, ["hoje:span 3", "missoes:span 4", "youtube:span 3", "dodia:span 2"])) console.log("ok   mosaico de 12 colunas com as larguras padrão"); else { falhas++; console.log(`FALHA mosaico: ${JSON.stringify(larguras)}`); }
  await pg.foto("01-mosaico");
  fs.writeFileSync(ROTINAS, TEXTO_ROTINAS);
  const pgT = await novaAba();
  // Sem rolagem: a nova aba inteira cabe no monitor ultrawide baixo do usuário e num 1920x1080, no mosaico (3h)
  // e no modo "uma coisa agora" (meio-dia, bloco do almoço em andamento).
  for (const [hora, comBloco] of [[12, true], [3, false]]) {
    await pgT.cdp("Emulation.setTimezoneOverride", { timezoneId: fusoPara(hora) });
    await pgT.cdp("Page.reload");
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
  if ((await pg.texto(".home__keys"))?.includes("comparar") && (await pg.texto(".home__keys"))?.includes("agendar")) console.log("ok   legenda de teclas visível"); else { falhas++; console.log("FALHA legenda"); }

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
  const pgB = await abrirPagina("chrome://newtab/");
  const meioDia = fusoPara(12);
  await pgB.cdp("Emulation.setTimezoneOverride", { timezoneId: meioDia });
  await pgB.cdp("Page.reload");
  await espera("ao meio-dia o bloco do Almoço vai ao centro, com um resumo por seção embaixo", () => pgB.ev(`document.querySelectorAll(".one-thing__center .dashboard__quest").length === 4 && document.querySelectorAll(".summary").length === 4 && !document.querySelector(".mosaic")`), 15000);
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
  const pgB2 = await abrirPagina("chrome://newtab/");
  await pgB2.cdp("Emulation.setTimezoneOverride", { timezoneId: meioDia });
  await pgB2.cdp("Page.reload");
  await espera("o que foi concluído continua concluído no mesmo dia", () => pgB2.ev(`document.querySelectorAll(".dashboard__quest--done").length === 2`), 15000);
  await pgB2.fechar();
  fs.writeFileSync(ROTINAS, fs.readFileSync(ROTINAS, "utf8").replace("- [ ] Arrumar a cama", "- [x] Arrumar a cama ✅ 2026-11-29"));
  const pgB3 = await abrirPagina("chrome://newtab/");
  await pgB3.cdp("Emulation.setTimezoneOverride", { timezoneId: meioDia });
  await pgB3.cdp("Page.reload");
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
  const todas = { secoes: [sec("hoje", true, 3), sec("missoes", true, 4), sec("youtube", true, 3), sec("dodia", true, 2)], apps: [], canais: [], feeds: [] };
  const semYoutube = { ...todas, secoes: todas.secoes.map((x) => (x.id === "youtube" ? { ...x, ativa: false } : x)) };
  if ((await servico("/config", { ...semYoutube, secoes: semYoutube.secoes.slice(1) })).status === 400) console.log("ok   config incompleta é recusada"); else { falhas++; console.log("FALHA config incompleta aceita"); }
  await servico("/config", semYoutube);
  const gravada = JSON.parse(fs.readFileSync(CONFIG, "utf8"));
  if (gravada.weekStart === "mon" && igual(gravada.brave, semYoutube)) console.log("ok   config gravada no flow.config.json, preservando as outras chaves"); else { falhas++; console.log(`FALHA config gravada: ${JSON.stringify(gravada)}`); }
  if ((await servico("/secao/youtube")).status === 404) console.log("ok   seção desligada não responde"); else { falhas++; console.log("FALHA seção desligada respondeu"); }
  const pgC = await novaAba();
  await espera("sem a seção do YouTube, o mosaico fica sem a coluna", () => pgC.ev(`document.querySelectorAll(".backlog__card").length > 0 && !document.querySelector(".watch-later") && !document.querySelector('[data-section="youtube"]')`), 15000);
  await pgC.foto("12-config-sem-youtube");

  // Config pela página, só teclado: vírgula abre; Espaço liga/desliga; Enter abre as opções (largura); um app novo.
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
  await pgC.tecla("Enter");
  await espera("Enter em 'Adicionar app' abre o formulário", () => pgC.ev(`document.activeElement?.closest(".config__form") !== null`));
  await pgC.digitar("Agenda"); await pgC.tecla("Tab"); await pgC.digitar(U("agenda")); await pgC.tecla("Enter");
  await espera("o app entra na config", () => igual(brave().apps, [{ nome: "Agenda", url: U("agenda") }]));
  await pgC.foto("16-config");
  await pgC.tecla("Escape");
  await espera("Esc fecha a config", () => pgC.ev(`!document.querySelector(".config")`));
  await espera("o app aparece no topo com a tecla 1, e a largura nova no mosaico", () => pgC.ev(`document.querySelectorAll(".top-bar__app").length === 1 && document.querySelector(".top-bar__key").textContent === "1" && document.querySelector('[data-section="hoje"]').style.gridColumn === "span 4"`));
  await pgC.tecla("1");
  await espera("1 abre o app", async () => (await pgC.ev("location.href")) === U("agenda"));
  await pgC.fechar();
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

  // Coluna do YouTube pelo teclado: → troca de seção, R remove só aquele vídeo, P pula, Enter assiste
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
  await pg.tecla("p");
  await espera("P pula o vídeo", async () => (await pg.videos()).length === 4);
  await pg.tecla("Enter");
  await espera("Enter abre o vídeo nesta aba", async () => (await pg.ev("location.href"))?.includes("/yt/watch?v="));
  await pg.fechar();

  // Canal seguido (borda própria, no topo da coluna) e newsletter no Do dia; Do dia estreito expande com blur.
  await servico("/config", { ...todas, canais: [{ url: U("yt/feeds/videos.xml?channel_id=UCteste") }], feeds: [{ nome: "Boletim", url: U("feed.xml") }] });
  const pgS = await novaAba();
  await espera("o vídeo novo do canal seguido abre a coluna, marcado", () => pgS.ev(`document.querySelector(".watch-later__video")?.classList.contains("watch-later__video--followed") && /seguido/.test(document.querySelector(".watch-later__video").textContent)`), 20000);
  await espera("e a newsletter entra no Do dia", async () => /Kummer|primo/.test(await pgS.texto(".daily")), 20000);
  const expandidaAqui = await pgS.ev(`document.querySelector(".daily__read--expanded .daily__label").textContent`);
  await pgS.foto("13-mosaico-completo");
  await irPara(pgS, "dodia");
  await espera("Do dia (largura 2) se expande sobre os vizinhos, com o resto em blur", () => pgS.ev(`!!document.querySelector(".mosaic__expanded .daily") && !!document.querySelector(".home__veil")`));
  await pgS.foto("14-do-dia-expandido");
  await pgS.tecla("Escape");
  await espera("Esc recolhe", () => pgS.ev(`!document.querySelector(".mosaic__expanded") && !document.querySelector(".home__veil")`));
  await irPara(pgS, "youtube");
  await pgS.tecla("r");
  await espera("R dispensa o vídeo seguido de vez", async () => !(await pgS.ev(`!!document.querySelector(".watch-later__video--followed")`)));
  const pgS2 = await novaAba();
  await espera("a próxima nova aba expande a próxima leitura do dia", async () => { const l = await pgS2.ev(`document.querySelector(".daily__read--expanded .daily__label")?.textContent ?? null`); return l && l !== expandidaAqui; }, 15000);
  if (!(await pgS2.ev(`!!document.querySelector(".watch-later__video--followed")`))) console.log("ok   e o dispensado não volta"); else { falhas++; console.log("FALHA vídeo dispensado voltou"); }
  await pgS2.fechar(); await pgS.fechar();
  await servico("/config", todas);
  editar("Pesquisa", (t) => semCampos(t, "revisar", "adiamentos", "prioridade"));

  // Foco: Enter abre o grupo, timer, brain.fm toca, badge com minutos
  pg = await novaAba();
  await espera("nova aba carrega", async () => (await pg.cards())?.length > 0, 15000);
  if (await selecionar(pg, "Estudar grafos")) {
    await pg.tecla("Enter");
    await espera("Enter entra no modo foco com timer", () => pg.ev(`document.querySelector(".quest-screen__title")?.textContent==="Estudar grafos" && /^\\d+:\\d\\d$/.test(document.querySelector(".quest-screen__timer")?.textContent??"")`), 10000);
    await espera("e vai até a aba do grupo", async () => { const e = await estado(); const g = e.grupos.find((x) => x.t === "Estudar grafos"); return g && e.tabs.find((t) => t.a && t.g === g.id); }, 15000);
    await espera("brain.fm aberto fixado e tocando", () => ev(`chrome.tabs.query({}).then(ts=>ts.some(t=>t.url.includes("/brainfm/")&&t.pinned&&t.title==="tocando"))`), 20000);
    await espera("badge com os minutos do foco", async () => (await badge()) === "0m", 10000);
    const outra = await novaAba();
    await espera("outra nova aba cai no foco em andamento", () => outra.ev(`document.querySelector(".quest-screen__title")?.textContent==="Estudar grafos"`), 10000);
    await sleep(1200);
    await outra.foto("03-modo-foco");
    await outra.fechar();
  } else { falhas++; console.log("FALHA card Estudar grafos não apareceu"); }
  await pg.fechar();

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
  await pg.tecla("n");
  await espera("N mostra as notas do card", () => pg.ev(`getComputedStyle(document.querySelector(".backlog__card--notes-open .backlog__notes")).display!=="none" && document.querySelector(".backlog__card--notes-open").textContent.includes("Revisar Dijkstra")`));
  await pg.foto("05-notas-no-card");
  await pg.tecla("Enter");
  await espera("Enter reabre o grupo fechado em foco", async () => (await noGrupo("Estudar grafos"))?.length === 2, 40000);
  await espera("e o brain.fm volta a tocar", async () => (await brainfm()) === "tocando", 20000);
  await sleep(8000); // o ciclo precisa ver o grupo aberto antes do fechamento à mão
  execFileSync("python3", ["-W", "ignore", `${RAIZ}/interface.py`, "fechar", "Estudar grafos"], { env: { ...process.env, FLOW_BRAVE_PERFIL: `${PROF}/Default` }, timeout: 90000 });
  await espera("fechar o grupo à mão encerra o foco", async () => (await focoAtual()) === null, 90000);
  await espera("e pausa o brain.fm", async () => (await brainfm()) === "pausado", 15000);
  await espera("e a nova aba sai do foco", () => pg.ev(`!document.querySelector(".quest-screen")`), 10000);
  await pg.fechar();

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
  await espera("fechar todas as abas arquiva a nota", () => fs.existsSync(ARQ) && nota("Sem traco") === null);
  await espera("e conclui a tarefa", () => fs.readFileSync(PROJ, "utf8").includes("- [x] [[Arquivo/Brave/Sem traco|"));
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
    await pgF.ev(`[...document.querySelectorAll("button")].find(b=>b.textContent==="Encerrar foco")?.click()`);
    await pgF.fechar();
  } else { falhas++; console.log("FALHA rotação não mostrou o grupo fechado"); }

  // Tarefa sem data em Missões: D agenda (⏳ no Projetos, vai para Hoje, C conclui); Enter vira grupo com foco.
  fs.appendFileSync(PROJ, "- [ ] Trocar filtro do ar ➕ 2026-10-01\n- [ ] Agendar isto ➕ 2026-10-02\n");
  const pgM = await abaCom("Agendar isto");
  if (pgM && (await selecionar(pgM, "Agendar isto"))) {
    if ((await pgM.cards()).find((c) => c.t === "Agendar isto")?.meta.includes("sem grupo")) console.log("ok   tarefa sem data aparece como missão sem grupo"); else { falhas++; console.log("FALHA tarefa sem data em Missões"); }
    await pgM.tecla("d");
    await espera("D abre o seletor de dia (hoje + 6), com a legenda", async () => (await pgM.ev(`document.querySelectorAll(".backlog__day").length`)) === 7 && /dia.*agendar.*cancelar/.test(await pgM.texto(".home__keys")));
    await pgM.foto("17-agendar");
    await pgM.tecla("ArrowRight"); await pgM.tecla("ArrowLeft"); await pgM.tecla("Enter");
    await espera("Enter grava ⏳ hoje na tarefa, com 🆔", () => new RegExp(`- \\[ \\] Agendar isto ➕ 2026-10-02 🆔 \\w{6} ⏳ ${HOJE}`).test(fs.readFileSync(PROJ, "utf8")));
    await espera("e a missão sai da lista e entra em Hoje", async () => !(await pgM.cards()).some((c) => c.t === "Agendar isto") && (await pgM.texto(".today"))?.includes("Agendar isto"));
    await irPara(pgM, "hoje");
    for (let i = 0; i < 5 && !(await pgM.ev(`document.querySelector(".today__row--selected")?.textContent.includes("Agendar isto")`)); i++) await pgM.tecla("ArrowDown");
    await pgM.tecla("c");
    await espera("C em Hoje conclui no Projetos", () => new RegExp(`- \\[x\\] Agendar isto .*✅ ${HOJE}`).test(fs.readFileSync(PROJ, "utf8")));
    await pgM.fechar();
  } else { falhas++; console.log("FALHA tarefa a agendar não apareceu"); }
  const pgG = await abaCom("Trocar filtro do ar");
  if (pgG && (await selecionar(pgG, "Trocar filtro do ar"))) {
    await pgG.tecla("Enter");
    await espera("Enter na tarefa sem grupo cria o grupo, com a página da missão como aba", async () => (await noGrupo("Trocar filtro do ar"))?.some((u) => u.includes("/quests/index.html?missao=")), 40000);
    await espera("a linha do Projetos vira a do grupo", () => fs.readFileSync(PROJ, "utf8").includes("- [ ] 🟢 [[Prática/Tarefas/Brave/Trocar filtro do ar|Trocar filtro do ar]]") || fs.readFileSync(PROJ, "utf8").includes("- [ ] [[Prática/Tarefas/Brave/Trocar filtro do ar|Trocar filtro do ar]]"));
    if ((fs.readFileSync(PROJ, "utf8").match(/Trocar filtro do ar/g) ?? []).length === 2) console.log("ok   sem tarefa duplicada"); else { falhas++; console.log(`FALHA Projetos: ${fs.readFileSync(PROJ, "utf8")}`); }
    await espera("e o foco começa nela", async () => (await focoAtual())?.titulo === "Trocar filtro do ar", 20000);
    await espera("a nova aba mostra a missão em foco no centro (modo D)", () => pgG.ev(`document.querySelector(".one-thing__center .quest-screen__title")?.textContent === "Trocar filtro do ar"`), 15000);
    await pgG.foto("03-modo-d-foco");
    await servico("/acao/foco", { acao: "encerrar" });
    await pgG.fechar();
  } else { falhas++; console.log("FALHA tarefa sem grupo não apareceu"); }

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

  await fechar();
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
