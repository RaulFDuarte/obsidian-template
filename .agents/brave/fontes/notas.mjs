// Notas e recursos do vault para o app (rotas /vault/…): árvore de pastas, ler e gravar notas com detecção
// de conflito, criar, renomear (atualizando os links que apontam para a nota, como o Obsidian), buscar por
// nome e conteúdo, resolver [[wikilink]], ![[embed]] e links Markdown, e servir anexos (imagens, PDF, áudio,
// vídeo). Pastas e arquivos ocultos (.obsidian, .git, .agents...) ficam de fora. A regra de origem é a do
// serviço: só a extensão chama estas rotas.
import fs from "node:fs";
import path from "node:path";
import { CaminhoInvalido, Conflito, mudarArquivo } from "../vault.mjs";

export const MIME = {
  png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", svg: "image/svg+xml",
  bmp: "image/bmp", avif: "image/avif", pdf: "application/pdf", mp3: "audio/mpeg", wav: "audio/wav", ogg: "audio/ogg",
  m4a: "audio/mp4", flac: "audio/flac", mp4: "video/mp4", webm: "video/webm", mov: "video/quicktime",
};
const extensao = (nome) => nome.match(/\.([^./]+)$/)?.[1].toLowerCase() ?? "";
/** "nota" (.md), "anexo" (imagem, PDF, áudio, vídeo) ou "outro". */
export const tipoDe = (nome) => (extensao(nome) === "md" ? "nota" : Object.hasOwn(MIME, extensao(nome)) ? "anexo" : "outro");
const ehNota = (rel) => tipoDe(rel) === "nota";
const MAX_NOTA = 5 * 1024 * 1024;
const MAX_TEXTO = 2 * 1024 * 1024;
// A ordem livre das notas e pastas (o Obsidian ignora arquivos ocultos): { "pasta": ["nome", ...] }, "" é a raiz.
const ARQUIVO_ORDEM = "Recursos/.ordem-notas.json";
const nomeValido = (n) => typeof n === "string" && n && !n.includes("/") && !n.includes("\\") && !n.startsWith(".") && !/\0/.test(n);

// Busca sem acento e sem caixa: "acao" acha "Ação".
const normalizar = (s) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
const base = (rel) => path.posix.basename(rel);
const semMd = (s) => s.replace(/\.md$/i, "");
const pasta = (rel) => (rel.includes("/") ? path.posix.dirname(rel) : "");

/**
 * Arquivo para onde `alvo` aponta, visto de `de`, na lista `todos` (como o Obsidian, sem diferenciar
 * maiúsculas): caminho a partir da raiz, depois relativo à pasta da nota, depois pelo nome (de preferência na
 * mesma pasta, senão o caminho mais curto). Sem extensão conhecida, tenta também com ".md".
 */
export function acharArquivo(todos, alvo, de = "") {
  const porChave = new Map();
  for (const f of todos) if (!porChave.has(f.toLowerCase())) porChave.set(f.toLowerCase(), f);
  const formas = [alvo, `${alvo}.md`].filter((x, i) => i === 0 || extensao(alvo) !== "md");
  for (const forma of formas) {
    const direto = porChave.get(forma.replace(/^\/+/, "").toLowerCase());
    if (direto) return direto;
    const rel = path.posix.normalize(path.posix.join(pasta(de), forma));
    if (!rel.startsWith("..") && porChave.has(rel.toLowerCase())) return porChave.get(rel.toLowerCase());
  }
  for (const forma of formas) {
    const k = forma.replace(/^(\.\.?\/)+/, "").toLowerCase();
    const candidatos = todos.filter((f) => { const l = f.toLowerCase(); return l === k || l.endsWith(`/${k}`); });
    if (!candidatos.length) continue;
    const mesma = candidatos.find((f) => pasta(f) === pasta(de));
    if (mesma) return mesma;
    return candidatos.sort((a, b) => a.split("/").length - b.split("/").length || a.length - b.length || a.localeCompare(b))[0];
  }
  return null;
}

/** `{ alvo, secao, wiki }` de um link: "[[a#b|c]]", "![[a]]", "a#b" (wikilink sem colchetes) ou href Markdown. */
export function lerLink(link) {
  let s = link.trim();
  const w = s.match(/^!?\[\[([\s\S]*)\]\]$/);
  const md = !w && s.match(/^!?\[[^\]]*\]\((.*)\)$/);
  let wiki = !md;
  if (w) s = w[1];
  if (md) s = md[1];
  if (wiki) s = s.split("|")[0];
  else {
    s = s.replace(/^<([\s\S]*)>$/, "$1");
    try { s = decodeURIComponent(s); } catch {}
  }
  const i = s.indexOf("#");
  return { alvo: (i < 0 ? s : s.slice(0, i)).trim(), secao: i < 0 ? null : s.slice(i + 1).trim() || null, wiki };
}

// Wikilinks e embeds ([[...]], ![[...]]) e links Markdown ([x](y), ![x](<y z>)), para reescrever ao renomear.
const RE_LINKS = /\[\[([^\]\n]+)\]\]|(\[[^\]\n]*\]\()(<[^>\n]+>|[^)\s]+)\)/g;
const externo = (href) => /^[a-z][\w+.-]*:/i.test(href);

/**
 * Reescreve os links de `texto` (a nota estava em `fonteAntes` e fica em `fonteDepois`) cujo alvo era
 * `de`, para `para`, no mesmo estilo (nome ou caminho; relativo ou da raiz; com ou sem .md; com %20 ou <>).
 * Links Markdown relativos são refeitos também quando a própria nota mudou de pasta.
 */
export function reescreverLinks(texto, { todos, de, para, fonteAntes, fonteDepois }) {
  const depois = [...todos.filter((f) => f !== de), para];
  const unico = (rel) => depois.filter((f) => base(f).toLowerCase() === base(rel).toLowerCase()).length === 1;
  let n = 0;
  const novo = texto.replace(RE_LINKS, (m, interno, abre, href) => {
    if (interno !== undefined) {
      const [cheio, ...alias] = interno.split("|");
      const i = cheio.indexOf("#");
      const alvo = (i < 0 ? cheio : cheio.slice(0, i)).trim();
      if (!alvo || acharArquivo(todos, alvo, fonteAntes) !== de) return m;
      const comMd = /\.md$/i.test(alvo) || !ehNota(para);
      const caminho = alvo.includes("/") || !unico(para) ? para : base(para);
      n++;
      return `[[${comMd ? caminho : semMd(caminho)}${i < 0 ? "" : cheio.slice(i)}${alias.length ? `|${alias.join("|")}` : ""}]]`;
    }
    const angular = href.startsWith("<");
    const cru = angular ? href.slice(1, -1) : href;
    if (externo(cru)) return m;
    const i = cru.indexOf("#");
    let alvo = i < 0 ? cru : cru.slice(0, i);
    try { alvo = decodeURIComponent(alvo); } catch {}
    if (!alvo) return m;
    const antes = acharArquivo(todos, alvo, fonteAntes);
    if (!antes) return m;
    const destino = antes === de ? para : antes;
    const relativo = alvo.startsWith("./") || alvo.startsWith("../") || (!alvo.includes("/") && pasta(fonteAntes) !== "" && antes === path.posix.join(pasta(fonteAntes), alvo));
    if (destino === antes && (!relativo || pasta(fonteAntes) === pasta(fonteDepois))) return m;
    let novoAlvo = relativo ? path.posix.relative(pasta(fonteDepois) || ".", destino) : destino;
    if (relativo && alvo.startsWith("./") && !novoAlvo.startsWith(".")) novoAlvo = `./${novoAlvo}`;
    if (!/\.md$/i.test(alvo) && ehNota(destino)) novoAlvo = semMd(novoAlvo);
    const escrito = angular ? `<${novoAlvo}>` : novoAlvo.replace(/ /g, "%20");
    n++;
    return `${abre}${escrito}${i < 0 ? "" : cru.slice(i)})`;
  });
  return { texto: novo, links: n };
}

/** Configuração do Obsidian que decide onde nasce a nota de um link sem destino. */
function lerApp(raiz) {
  try { return JSON.parse(fs.readFileSync(path.join(raiz, ".obsidian", "app.json"), "utf8")); } catch { return {}; }
}

/**
 * `vault` de criarVault. `tarefas()` (opcional) devolve as tarefas do Projetos como
 * `[{ id, texto, titulo, feita, area }]` (o texto com os links crus), para achar quem linka uma nota.
 */
export function criarNotas({ vault, tarefas = () => [] }) {
  const cache = new Map(); // caminho > { mtime, texto } para a busca não reler o vault inteiro a cada tecla
  // A lista de arquivos vale 2 s: a árvore do Projetos resolve um link por tarefa. Escrita daqui a zera.
  let lista = null, listadaEm = 0;
  const arquivos = () => {
    if (!lista || Date.now() - listadaEm > 2000) { lista = vault.arquivos(); listadaEm = Date.now(); }
    return lista;
  };
  const mudou = () => { lista = null; };

  function conteudo(rel) {
    try {
      const st = fs.statSync(vault.absoluto(rel));
      if (st.size > MAX_NOTA) return "";
      const c = cache.get(rel);
      if (c && c.mtime === st.mtimeMs) return c.texto;
      const texto = fs.readFileSync(vault.absoluto(rel), "utf8");
      cache.set(rel, { mtime: st.mtimeMs, texto });
      return texto;
    } catch { return ""; }
  }

  /** `{ caminho, tipo, existe, secao, novo }`: `novo` é onde o Obsidian criaria a nota, quando não existe. */
  function resolver(link, de = "") {
    const { alvo, secao, wiki } = lerLink(link);
    if (!wiki && externo(alvo)) return { caminho: null, tipo: "externo", existe: false, secao: null, novo: null, url: alvo };
    if (!alvo) return { caminho: de || null, tipo: "nota", existe: !!de, secao, novo: null }; // [[#Seção]] da própria nota
    const caminho = acharArquivo(arquivos(), alvo, de);
    if (caminho) return { caminho, tipo: tipoDe(caminho), existe: true, secao, novo: null };
    const app = lerApp(vault.raiz);
    const nome = extensao(alvo) === "md" ? alvo : `${alvo}.md`;
    const pastaNova = alvo.includes("/") ? ""
      : app.newFileLocation === "current" ? pasta(de)
        : app.newFileLocation === "folder" ? (app.newFileFolderPath ?? "").replace(/^\/+|\/+$/g, "") : "";
    return { caminho: null, tipo: tipoDe(nome), existe: false, secao, novo: pastaNova ? `${pastaNova}/${nome}` : nome };
  }

  function buscar(q, limite) {
    const termos = normalizar(q).split(/\s+/).filter(Boolean);
    if (!termos.length) return [];
    const frase = termos.join(" ");
    const todos = arquivos();
    const pastas = [...new Set(todos.flatMap((f) => f.split("/").slice(0, -1).map((_, i, p) => p.slice(0, i + 1).join("/"))))];
    const achados = [];
    const ehArquivo = new Set(todos);
    for (const rel of [...pastas, ...todos]) {
      const ePasta = !ehArquivo.has(rel);
      const nome = ePasta ? base(rel) : semMd(base(rel));
      const nNome = normalizar(nome), nCaminho = normalizar(rel);
      let pontos = nNome.startsWith(frase) ? 4 : termos.every((t) => nNome.includes(t)) ? 3 : termos.every((t) => nCaminho.includes(t)) ? 2 : 0;
      let trechos = [];
      if (!ePasta && ehNota(rel)) {
        const texto = conteudo(rel);
        const nTexto = normalizar(texto);
        if (!pontos && termos.every((t) => nTexto.includes(t) || nCaminho.includes(t))) pontos = 1;
        if (pontos) {
          const linhas = texto.split("\n");
          for (let i = 0; i < linhas.length && trechos.length < 3; i++) {
            const nl = normalizar(linhas[i]);
            const t = termos.find((x) => nl.includes(x));
            if (!t) continue;
            const p = nl.indexOf(t);
            const ini = Math.max(0, p - 60);
            trechos.push({ linha: i + 1, texto: `${ini ? "…" : ""}${linhas[i].slice(ini, ini + 160).trim()}${linhas[i].length > ini + 160 ? "…" : ""}` });
          }
        }
      }
      if (!pontos) continue;
      let mtime = 0;
      try { mtime = fs.statSync(vault.absoluto(rel)).mtimeMs; } catch {}
      achados.push({ caminho: rel, nome, tipo: ePasta ? "pasta" : tipoDe(rel), porNome: pontos > 1, trechos, pontos, mtime });
    }
    return achados.sort((a, b) => b.pontos - a.pontos || b.mtime - a.mtime).slice(0, limite).map(({ pontos, mtime, ...r }) => r);
  }

  // --- Ordem livre ---------------------------------------------------------------------

  const arquivoOrdem = () => path.join(vault.absoluto("Recursos"), ".ordem-notas.json");
  function lerOrdem() {
    try {
      const o = JSON.parse(fs.readFileSync(arquivoOrdem(), "utf8"));
      return o && typeof o === "object" && !Array.isArray(o) ? o : {};
    } catch { return {}; }
  }
  /** Muda a ordem com `mudar(ordem)` (objeto novo, ou null para não gravar). */
  function mudarOrdem(mudar) {
    let abs;
    try { abs = arquivoOrdem(); } catch { return; } // sem pasta Recursos válida: sem ordem
    mudarArquivo(abs, (texto) => {
      let o = {};
      try { o = JSON.parse(texto || "{}"); } catch {}
      if (!o || typeof o !== "object" || Array.isArray(o)) o = {};
      const novo = mudar(o);
      return novo ? `${JSON.stringify(novo, null, 2)}\n` : null;
    });
  }
  /** Depois de mover `de` para `para` (arquivo ou pasta): tira o nome da lista antiga e leva as listas das subpastas. */
  function acompanharOrdem(de, para, ePasta, listaNova) {
    mudarOrdem((o) => {
      const antiga = pasta(de), nova = pasta(para);
      const novo = {};
      for (const [chave, lista] of Object.entries(o)) {
        const k = ePasta && (chave === de || chave.startsWith(`${de}/`)) ? `${para}${chave.slice(de.length)}` : chave;
        novo[k] = lista;
      }
      if (Array.isArray(novo[antiga])) {
        novo[antiga] = antiga === nova ? novo[antiga].map((n) => (n === base(de) ? base(para) : n)) : novo[antiga].filter((n) => n !== base(de));
      }
      if (listaNova) novo[nova] = listaNova;
      return JSON.stringify(novo) === JSON.stringify(o) ? null : novo;
    });
  }

  function gravarNota(corpo) {
    const { caminho, texto, versao } = corpo ?? {};
    if (typeof caminho !== "string" || !ehNota(caminho) || typeof texto !== "string" || texto.length > MAX_NOTA
      || !(versao === null || (typeof versao === "string" && /^[0-9a-f]{16}$/.test(versao)))) {
      return { status: 400, corpo: { ok: false, motivo: "corpo inválido: { caminho (.md), texto, versao (string, ou null para criar) }" } };
    }
    try {
      const nova = vault.gravar(caminho, texto, versao);
      mudou();
      return { status: 200, corpo: { ok: true, caminho, versao: nova, mtime: fs.statSync(vault.absoluto(caminho)).mtimeMs } };
    } catch (e) {
      if (!(e instanceof Conflito)) throw e;
      return {
        status: 409,
        corpo: { ok: false, conflito: true, motivo: versao === null ? "a nota já existe" : e.atual === null ? "a nota foi apagada ou movida" : "a nota mudou fora daqui", texto: e.atual, versao: e.versao },
      };
    }
  }

  /** Move ou renomeia um arquivo e corrige os links; não mexe na ordem. */
  function renomearArquivo(de, para) {
    const todos = vault.arquivos();
    if (!todos.includes(de)) return { status: 404, corpo: { ok: false, motivo: "arquivo não encontrado" } };
    vault.absoluto(para); // valida antes de mexer
    try { vault.renomear(de, para); mudou(); } catch (e) {
      if (!(e instanceof Conflito)) throw e;
      return { status: 409, corpo: { ok: false, conflito: true, motivo: "já existe um arquivo com esse nome" } };
    }
    // Links para a nota (e os relativos dentro dela, se mudou de pasta), contra a lista de antes da troca.
    let links = 0;
    for (const f of todos.filter(ehNota)) {
      const agora = f === de ? para : f;
      try {
        vault.mudar(agora, (t) => {
          const r = reescreverLinks(t, { todos, de, para, fonteAntes: f, fonteDepois: agora });
          links += r.links;
          return r.links ? r.texto : null;
        });
      } catch (e) { console.error(`renomear: links de ${agora}:`, e.message); }
    }
    return { status: 200, corpo: { ok: true, caminho: para, links } };
  }

  function renomear(corpo) {
    const { de } = corpo ?? {};
    let { para } = corpo ?? {};
    if (typeof de !== "string" || typeof para !== "string" || !de || !para) return { status: 400, corpo: { ok: false, motivo: "corpo inválido: { de, para }" } };
    if (ehNota(de) && !ehNota(para)) para = `${para}.md`;
    const r = renomearArquivo(de, para);
    if (r.status === 200 && de !== para) acompanharOrdem(de, para, false);
    return r;
  }

  /**
   * Põe `de` (arquivo ou pasta) na pasta `pasta` ("" é a raiz) e grava `ordem` (os nomes dessa pasta, já com
   * `de`). Mudar de pasta corrige os links como o renomear. Sem mudar de pasta, só a ordem.
   */
  function mover(corpo) {
    const { de, pasta: destinoPasta, ordem } = corpo ?? {};
    if (typeof de !== "string" || !de || typeof destinoPasta !== "string" || !Array.isArray(ordem) || ordem.length > 5000 || !ordem.every(nomeValido)) {
      return { status: 400, corpo: { ok: false, motivo: "corpo inválido: { de, pasta, ordem: [nomes] }" } };
    }
    vault.absoluto(de);
    if (destinoPasta) vault.absoluto(destinoPasta);
    const ePasta = vault.ehPasta(de);
    if (!ePasta && vault.tamanho(de) === null) return { status: 404, corpo: { ok: false, motivo: "não encontrado" } };
    if (destinoPasta && (destinoPasta === de || destinoPasta.startsWith(`${de}/`))) return { status: 400, corpo: { ok: false, motivo: "não dá para pôr uma pasta dentro dela mesma" } };
    if (destinoPasta && !vault.ehPasta(destinoPasta)) return { status: 404, corpo: { ok: false, motivo: "pasta de destino não encontrada" } };
    const nome = base(de);
    const para = destinoPasta ? `${destinoPasta}/${nome}` : nome;
    let links = 0;
    if (para !== de) {
      if (vault.existe(para)) return { status: 409, corpo: { ok: false, conflito: true, motivo: "já existe um arquivo com esse nome na pasta" } };
      if (!ePasta) {
        const r = renomearArquivo(de, para);
        if (r.status !== 200) return r;
        links = r.corpo.links;
      } else {
        const dentro = vault.arquivos().filter((f) => f.startsWith(`${de}/`));
        try {
          if (!dentro.length) vault.renomearPasta(de, para);
          else {
            for (const f of dentro) {
              const r = renomearArquivo(f, `${para}${f.slice(de.length)}`);
              if (r.status !== 200) return r;
              links += r.corpo.links;
            }
            vault.removerSeVazia(de); // o que sobrou (arquivos ocultos) fica onde está
          }
        } catch (e) {
          if (!(e instanceof Conflito)) throw e;
          return { status: 409, corpo: { ok: false, conflito: true, motivo: "já existe um arquivo com esse nome na pasta" } };
        }
      }
      mudou();
    }
    // `nome` entra onde o cliente o pôs (no fim, se ele não disse).
    const lista = [...new Set(ordem.filter((n) => n !== nome))];
    const at = ordem.indexOf(nome);
    lista.splice(at < 0 ? lista.length : Math.min(at, lista.length), 0, nome);
    acompanharOrdem(de, para, ePasta, lista);
    return { status: 200, corpo: { ok: true, caminho: para, links } };
  }

  /** Tarefas do Projetos cujo texto linka `caminho` (qualquer link: wikilink, embed ou Markdown). */
  async function tarefasQueLinkam(caminho) {
    const achadas = [];
    for (const t of await tarefas()) {
      for (const m of String(t.texto ?? "").matchAll(RE_LINKS)) {
        const link = m[1] !== undefined ? `[[${m[1]}]]` : `${m[2]}${m[3]})`;
        const { alvo } = lerLink(link);
        if (!alvo || externo(alvo)) continue;
        if (resolver(link, "Prática/Projetos.md").caminho === caminho) { achadas.push(t); break; }
      }
    }
    return achadas.map(({ id, titulo, texto, feita, area }) => ({ id, titulo: titulo ?? texto, feita: !!feita, area: area ?? null }));
  }

  /**
   * Atende uma rota /vault/…: devolve `{ status, corpo }` (JSON) ou `{ status, arquivo, tipo }` (anexo).
   * `lerCorpo()` lê o JSON do pedido (só nas rotas POST).
   */
  async function atender(metodo, url, lerCorpo) {
    const u = new URL(url, "http://localhost");
    const rota = `${metodo} ${u.pathname}`;
    const q = (k) => u.searchParams.get(k);
    try {
      switch (rota) {
        case "GET /vault/arvore":
          return { status: 200, corpo: { itens: vault.arvore(tipoDe, lerOrdem()) } };
        case "GET /vault/nota": {
          const caminho = q("caminho");
          if (!ehNota(caminho ?? "")) return { status: 400, corpo: { ok: false, motivo: "só notas .md" } };
          const n = vault.ler(caminho);
          return n ? { status: 200, corpo: { caminho, ...n } } : { status: 404, corpo: { ok: false, motivo: "nota não encontrada" } };
        }
        case "POST /vault/nota":
          return gravarNota(await lerCorpo());
        case "POST /vault/renomear":
          return renomear(await lerCorpo());
        case "POST /vault/mover":
          return mover(await lerCorpo());
        case "GET /vault/texto": {
          // Arquivo que não é Markdown nem anexo (.csv, .json, .txt, código...): o texto cru, só leitura.
          const caminho = q("caminho") ?? "";
          if (tipoDe(caminho) !== "outro") return { status: 400, corpo: { ok: false, motivo: "só arquivos de texto que não são nota nem anexo" } };
          const tamanho = vault.tamanho(caminho);
          if (tamanho === null) return { status: 404, corpo: { ok: false, motivo: "arquivo não encontrado" } };
          if (tamanho > MAX_TEXTO) return { status: 413, corpo: { ok: false, motivo: "arquivo grande demais para abrir aqui" } };
          const bytes = vault.lerBinario(caminho);
          if (bytes.includes(0)) return { status: 415, corpo: { ok: false, motivo: "arquivo binário" } };
          return { status: 200, corpo: { caminho, texto: bytes.toString("utf8") } };
        }
        case "GET /vault/pdf": {
          // Aberto pela barra de endereço do navegador (sem Origin): só PDFs, só leitura, nunca em frame.
          const caminho = q("caminho") ?? "";
          if (extensao(caminho) !== "pdf") return { status: 400, corpo: { ok: false, motivo: "só PDF" } };
          if (!vault.existe(caminho)) return { status: 404, corpo: { ok: false, motivo: "PDF não encontrado" } };
          return { status: 200, arquivo: vault.lerBinario(caminho), tipo: MIME.pdf, pagina: true };
        }
        case "GET /vault/tarefas": {
          const caminho = q("caminho") ?? "";
          if (!caminho) return { status: 400, corpo: { ok: false, motivo: "falta caminho" } };
          vault.absoluto(caminho);
          return { status: 200, corpo: { tarefas: await tarefasQueLinkam(caminho) } };
        }
        case "GET /vault/busca": {
          const limite = Math.min(200, Math.max(1, Number.parseInt(q("limite") ?? "50", 10) || 50));
          return { status: 200, corpo: { resultados: buscar(q("q") ?? "", limite) } };
        }
        case "GET /vault/resolver": {
          const link = q("link"), de = q("de") ?? "";
          if (!link) return { status: 400, corpo: { ok: false, motivo: "falta link" } };
          if (de) vault.absoluto(de);
          return { status: 200, corpo: resolver(link, de) };
        }
        case "GET /vault/anexo": {
          const caminho = q("caminho") ?? "";
          if (tipoDe(caminho) !== "anexo") return { status: 400, corpo: { ok: false, motivo: "tipo de anexo não servido" } };
          if (!vault.existe(caminho)) return { status: 404, corpo: { ok: false, motivo: "anexo não encontrado" } };
          return { status: 200, arquivo: vault.lerBinario(caminho), tipo: MIME[extensao(caminho)] };
        }
        default:
          return { status: 404, corpo: { ok: false, motivo: "rota inexistente" } };
      }
    } catch (e) {
      if (e instanceof CaminhoInvalido) return { status: 400, corpo: { ok: false, motivo: e.message } };
      throw e;
    }
  }

  return { atender, resolver, buscar };
}
