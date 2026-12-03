// Fonte `dodia`: as leituras do dia. Nove fontes embutidas (LEITURAS) e os feeds extras, numa lista só na
// config (`leituras`, cada uma desligada, fixa ou em rodízio). Só as ligadas são buscadas, no máximo uma vez
// por dia (e de novo uma hora depois de uma falha), todas em paralelo; uma falha só tira aquela do grupo. A
// resposta traz as ligadas, na ordem da config, marcadas `fixa`: a página mostra as fixas e, das em rodízio,
// as que a config manda (`leiturasEmRodizio`, padrão 1) por nova aba.
import { acao, comCache } from "./base.mjs";
import { buscarTexto, lerFeed, tag, textoDeHtml } from "./rss.mjs";

const HORA = 60 * 60 * 1000;
const DIFICULDADE = { Easy: "Fácil", Medium: "Médio", Hard: "Difícil" };
const RESUMO_FEED = 600;

/** As fontes embutidas, na ordem em que aparecem. `nome` vai para a config; `rotulo`, para o card. */
export const LEITURAS = [
  { id: "wikipedia", nome: "Wikipédia", rotulo: "Wikipédia · artigo em destaque" },
  { id: "leetcode", nome: "LeetCode", rotulo: "LeetCode · desafio do dia" },
  { id: "apod", nome: "NASA APOD", rotulo: "NASA · foto astronômica do dia" },
  { id: "hn", nome: "Hacker News", rotulo: "Hacker News · mais votado em 24 h" },
  { id: "inovacao", nome: "Inovação Tecnológica", rotulo: "Inovação Tecnológica" },
  { id: "fapesp", nome: "Pesquisa FAPESP", rotulo: "Revista Pesquisa FAPESP" },
  { id: "pragmatic", nome: "The Pragmatic Engineer", rotulo: "The Pragmatic Engineer" },
  { id: "dotnet", nome: ".NET Blog", rotulo: ".NET Blog" },
  { id: "quanta", nome: "Quanta", rotulo: "Quanta Magazine" },
];
export const IDS_LEITURAS = LEITURAS.map((l) => l.id);
/** Sem a chave na config: as duas da recomendação do deck (o resto em rodízio). */
export const FIXAS_PADRAO = ["wikipedia", "leetcode"];
export const MAX_FIXAS = 9;
/** Estados de uma leitura na config: nem busca, sempre à mostra, ou uma de vez em quando. */
export const ESTADOS_LEITURA = ["desligada", "fixa", "rodizio"];
/** Quantas leituras em rodízio a página mostra ao mesmo tempo, no máximo. */
export const MAX_RODIZIO = 5;

/** Endereços reais; o serviço troca cada um por `FLOW_BRAVE_<ID>` (os testes apontam para um servidor local).
 * No do HN, `{desde}` vira o instante de 24 h atrás, em segundos. */
export const URLS_PADRAO = {
  wikipedia: "https://pt.wikipedia.org/w/api.php?action=parse&page=Wikip%C3%A9dia:P%C3%A1gina_principal&prop=text&format=json&formatversion=2",
  leetcode: "https://leetcode.com/graphql",
  apod: "https://science.nasa.gov/feed/apod-basic/",
  hn: "https://hn.algolia.com/api/v1/search?tags=story&numericFilters=created_at_i%3E{desde}&hitsPerPage=30",
  inovacao: "https://www.inovacaotecnologica.com.br/boletim/rss.xml",
  fapesp: "https://revistapesquisa.fapesp.br/feed/",
  pragmatic: "https://newsletter.pragmaticengineer.com/feed",
  dotnet: "https://devblogs.microsoft.com/dotnet/feed/",
  quanta: "https://www.quantamagazine.org/feed/",
};

/** O "Artigo em destaque" da página principal da pt.wikipedia (resposta da API de parse): o resumo inteiro,
 * a imagem (960 px quando o original é grande) e o link do artigo. `base`: a origem dos links relativos. */
export function lerWikipedia(json, base) {
  const html = typeof json.parse?.text === "string" ? json.parse.text : json.parse?.text?.["*"] ?? "";
  const inicio = html.search(/>\s*Artigo em destaque\s*</);
  if (inicio < 0) throw new Error("página principal sem artigo em destaque");
  const resto = html.slice(inicio);
  const fim = resto.search(/class="tfa-recent"|main-page-block-heading/);
  const bloco = fim > 0 ? resto.slice(0, fim) : resto;
  const paragrafos = [...bloco.matchAll(/<p[\s>][\s\S]*?<\/p>/g)].map((m) => textoDeHtml(m[0])).filter(Boolean);
  if (!paragrafos.length) throw new Error("artigo em destaque vazio");
  const completo = bloco.match(/<a[^>]*href="([^"]+)"[^>]*title="([^"]+)"[^>]*>\s*Artigo completo/);
  const negrito = bloco.match(/<b>\s*(?:<i>)?\s*<a[^>]*href="([^"]+)"[^>]*title="([^"]+)"/);
  const [, href, titulo] = completo ?? negrito ?? [null, null, null];
  const img = bloco.match(/<img[^>]*>/)?.[0];
  const src = img?.match(/\ssrc="([^"]+)"/)?.[1].replace(/&amp;/g, "&");
  const largura = Number(img?.match(/data-file-width="(\d+)"/)?.[1] ?? 0);
  const imagem = src ? new URL(largura >= 960 ? src.replace(/\/\d+px-/, "/960px-") : src, base).href : null;
  return {
    titulo: titulo ? textoDeHtml(titulo) : paragrafos[0].split(/[.,]/)[0],
    resumo: paragrafos.join("\n\n").replace(/\s*\(Artigo completo\.*\)\s*$/, ""),
    imagem,
    url: href ? new URL(href.replace(/&amp;/g, "&"), base).href : null,
  };
}

/** Enunciado de um problema do LeetCode, do começo até antes do primeiro exemplo (sem exemplos nem constraints). */
export function enunciadoLeetcode(html) {
  const corte = html.search(/<p>\s*<strong[^>]*class="example"|<strong[^>]*class="example"|<p>\s*<strong>\s*(Example\s*1|Constraints)/i);
  return textoDeHtml(corte >= 0 ? html.slice(0, corte) : html);
}

/** O post mais votado da busca do HN (Algolia), com o link dos comentários. */
export function lerHn(json) {
  const [h] = [...(json.hits ?? [])].sort((a, b) => (b.points ?? 0) - (a.points ?? 0));
  if (!h) throw new Error("nenhum post nas últimas 24 h");
  const comentarios = `https://news.ycombinator.com/item?id=${h.objectID}`;
  return {
    titulo: h.title,
    resumo: h.story_text ? textoDeHtml(h.story_text) : h.url ? new URL(h.url).host.replace(/^www\./, "") : "",
    detalhe: `${h.points} pontos · ${h.num_comments ?? 0} comentários`,
    url: h.url ?? comentarios,
    comentarios,
  };
}

/** A foto mais recente do feed da APOD: imagem (até 1280 px), explicação sem o "Explanation:" e sem o
 * "Tomorrow's picture", e os créditos. */
export function lerApod(xml) {
  const b = xml.match(/<item>([\s\S]*?)<\/item>/)?.[1];
  if (!b) throw new Error("APOD sem itens");
  const [item] = lerFeed(`<rss>${xml.match(/<item>[\s\S]*?<\/item>/)[0]}</rss>`);
  let imagem = tag(b, "apod:hdurl")?.trim().replace(/&#0?38;|&amp;/g, "&") ?? null;
  if (imagem) {
    const u = new URL(imagem);
    if (u.searchParams.has("w")) { u.searchParams.set("w", "1280"); u.searchParams.set("h", "1280"); }
    imagem = u.href;
  }
  const explicacao = textoDeHtml(tag(b, "apod:explanation") ?? tag(b, "description") ?? "")
    .replace(/^Explanation:\s*/, "").replace(/\s*Tomorrow's picture:[\s\S]*$/, "");
  const credito = textoDeHtml(tag(b, "apod:credit") ?? "");
  return { titulo: item.titulo, resumo: explicacao, detalhe: credito ? `Crédito: ${credito}` : null, imagem, url: item.url };
}

/** O trailer do WordPress ("The post X appeared first on Y") não é resumo. */
const semTrailer = (t) => t.replace(/\s*The post .{0,300}? (first )?appeared (first )?on .*$/s, "").trim();

/** Um item de um feed: o mais novo, ou um aleatório (`escolher`). A Inovação Tecnológica põe no feed só a
 * miniatura; a imagem grande é o mesmo nome em `imagens/` sem o `-mini`. */
export function itemDoFeed(xml, escolher = () => 0) {
  const itens = lerFeed(xml, { limite: RESUMO_FEED });
  if (!itens.length) throw new Error("feed sem itens");
  const i = itens[Math.min(itens.length - 1, Math.max(0, escolher(itens.length)))];
  const imagem = i.imagem?.replace(/\/noticias\/mini\/(\d+)-mini-/, "/noticias/imagens/$1-") ?? null;
  return { titulo: i.titulo, resumo: semTrailer(i.resumo), imagem, url: i.url };
}

async function buscarLeetcode(url) {
  const corpo = JSON.stringify({ query: "query{activeDailyCodingChallengeQuestion{link question{title difficulty acRate topicTags{name} content}}}" });
  const j = JSON.parse(await buscarTexto(url, { method: "POST", body: corpo, headers: { "content-type": "application/json" } }));
  const d = j.data?.activeDailyCodingChallengeQuestion;
  if (!d?.question) throw new Error("sem desafio hoje");
  const q = d.question;
  return {
    titulo: q.title,
    resumo: enunciadoLeetcode(q.content ?? ""),
    detalhe: [DIFICULDADE[q.difficulty] ?? q.difficulty, q.topicTags.slice(0, 3).map((t) => t.name).join(", "), `${Math.round(q.acRate)}% de aceitação`].filter(Boolean).join(" · "),
    url: new URL(d.link, url.includes("leetcode.com") ? "https://leetcode.com" : url).href,
  };
}

/** Como buscar cada fonte embutida; as que não estão aqui são feeds comuns (o item mais novo). */
function buscadores(urls, aleatorio, agora) {
  return {
    wikipedia: async () => lerWikipedia(JSON.parse(await buscarTexto(urls.wikipedia)), new URL(urls.wikipedia).origin),
    leetcode: () => buscarLeetcode(urls.leetcode),
    apod: async () => lerApod(await buscarTexto(urls.apod)),
    hn: async () => lerHn(JSON.parse(await buscarTexto(urls.hn.replace("{desde}", String(Math.floor(agora() / 1000) - 86400))))),
    inovacao: async () => itemDoFeed(await buscarTexto(urls.inovacao), (n) => Math.floor(aleatorio() * n)),
  };
}

/** ctx: `hoje()`, `config()` (`leituras`, de config.mjs), `urls` (URLS_PADRAO com os trocados),
 * `aleatorio` e `agora` (para os testes). */
export function criarDodia({ hoje, config, urls = URLS_PADRAO, aleatorio = Math.random, agora = Date.now }) {
  const especiais = buscadores(urls, aleatorio, agora);
  const caches = new Map();
  const cacheDe = (chave, buscar) => {
    if (!caches.has(chave)) {
      caches.set(chave, comCache({ validade: HORA, esperaErro: HORA, vazio: null, buscar: async () => ({ dia: hoje(), item: await buscar() }) }));
    }
    return caches.get(chave);
  };

  /** As fontes ligadas de agora, na ordem da config: embutidas e feeds extras (sem repetir o endereço de uma embutida). */
  function fontes() {
    const embutidas = new Set(Object.values(urls));
    return config().leituras.flatMap((l) => {
      if (l.estado === "desligada") return [];
      const fixa = l.estado === "fixa";
      if (l.id) {
        const { rotulo } = LEITURAS.find((x) => x.id === l.id);
        return [{ chave: l.id, tipo: l.id, rotulo, fixa, buscar: especiais[l.id] ?? (async () => itemDoFeed(await buscarTexto(urls[l.id]))) }];
      }
      return embutidas.has(l.url) ? [] : [{ chave: l.url, tipo: "feed", rotulo: l.nome, fixa, buscar: async () => itemDoFeed(await buscarTexto(l.url)) }];
    });
  }

  async function ler(forcar = false) {
    const lidas = await Promise.all(fontes().map(async (f) => {
      const c = cacheDe(f.chave, f.buscar);
      if (forcar || (c.atual() && c.atual().dia !== hoje())) await c.atualizar();
      let r = c.ler();
      if (r.valor === null && r.atualizando) { await c.atualizar(); r = c.ler(); } // primeira busca: espera
      if (r.valor?.item && r.valor.dia === hoje()) {
        const { titulo, resumo, detalhe, imagem, url, comentarios } = r.valor.item;
        return { item: { fonte: f.chave, tipo: f.tipo, rotulo: f.rotulo, titulo, resumo: resumo ?? "", detalhe: detalhe ?? null, imagem: imagem ?? null, url: url ?? null, comentarios: comentarios ?? null, fixa: f.fixa } };
      }
      return r.erro ? { erro: `${f.rotulo}: ${r.erro}` } : {};
    }));
    return { itens: lidas.flatMap((l) => (l.item ? [l.item] : [])), erros: lidas.flatMap((l) => (l.erro ? [l.erro] : [])) };
  }

  return {
    id: "dodia",
    dados: () => ler(),
    acoes: { atualizar: acao(() => ({}), async () => { const r = await ler(true); return { ok: true, avisos: r.erros }; }) },
  };
}
