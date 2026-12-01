// Leitura mínima de RSS 2.0 e Atom (feeds das leituras do dia e de canais do YouTube), sem dependências:
// só título, link, resumo, data, imagem e, nos do YouTube, o id do vídeo e o canal.

const ENTIDADES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
const desescapar = (t) => t
  .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
  .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
  .replace(/&(\w+);/g, (m, n) => ENTIDADES[n] ?? m);
const semTags = (t) => desescapar(t).replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
export const tag = (xml, nome) => xml.match(new RegExp(`<${nome}(?:\\s[^>]*)?>([\\s\\S]*?)</${nome}>`))?.[1] ?? null;
const atributo = (t, nome) => t.match(new RegExp(`\\s${nome}=["']([^"']*)["']`))?.[1] ?? null;

/**
 * Texto de um trecho de HTML, com os parágrafos separados por linha em branco e listas com "• ". HTML
 * escapado (o `<description>` de muitos feeds) é desescapado antes. Expoente numérico vira `^n`.
 */
export function textoDeHtml(html) {
  let h = html.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1");
  if (!/<[a-z]/i.test(h) && /&lt;[a-z]/i.test(h)) h = desescapar(h);
  return desescapar(h
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, "")
    .replace(/<sup>(\d+)<\/sup>/gi, "^$1")
    .replace(/<li[^>]*>/gi, "\n• ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<p(\s[^>]*)?>/gi, "\n\n")
    .replace(/<\/(p|div|pre|ul|ol|h\d|blockquote|figure)>/gi, "\n\n")
    .replace(/<[^>]*>/g, ""))
    .split("\n").map((l) => l.replace(/[ \t\u00a0]+/g, " ").trim()).join("\n")
    .replace(/\n{3,}/g, "\n\n").trim();
}

/** Primeira imagem de um item: media:content, media:thumbnail, enclosure de imagem ou o primeiro <img> do
 * corpo que não seja uma faixa (mais de 4 vezes mais larga que alta) nem um ícone. */
function imagemDoItem(b) {
  for (const t of b.match(/<media:content[^>]*>/g) ?? []) {
    const tipo = atributo(t, "type") ?? atributo(t, "medium") ?? "";
    if (/image/.test(tipo) || (!tipo && /\.(jpe?g|png|webp|gif)(\?|$)/i.test(atributo(t, "url") ?? ""))) return desescapar(atributo(t, "url"));
  }
  const thumb = b.match(/<media:thumbnail[^>]*>/)?.[0];
  if (thumb && atributo(thumb, "url")) return desescapar(atributo(thumb, "url"));
  const enc = (b.match(/<enclosure[^>]*>/g) ?? []).find((t) => /^image\//.test(atributo(t, "type") ?? ""));
  if (enc) return desescapar(atributo(enc, "url"));
  for (const corpo of [tag(b, "content:encoded"), tag(b, "description"), tag(b, "content")]) {
    if (!corpo) continue;
    const html = desescapar(corpo);
    for (const img of html.match(/<img[^>]*>/gi) ?? []) {
      const src = atributo(img, "src"), w = Number(atributo(img, "width")), h = Number(atributo(img, "height"));
      if (!src || !/^https?:/.test(src) || (w && w < 100) || (w && h && w / h > 4)) continue;
      return src;
    }
  }
  return null;
}

/** Itens do feed, na ordem do feed: `{ titulo, url, resumo, data, imagem, videoId, thumb, canal }`.
 * `limite`: tamanho máximo do resumo. */
export function lerFeed(xml, { limite = 280 } = {}) {
  const canal = semTags(tag(xml.replace(/<(item|entry)[\s>][\s\S]*$/, ""), "title") ?? "");
  const blocos = [...xml.matchAll(/<(item|entry)[\s>]([\s\S]*?)<\/\1>/g)].map((m) => m[2]);
  return blocos.map((b) => {
    const href = b.match(/<link[^>]*rel="alternate"[^>]*href="([^"]+)"/)?.[1] ?? b.match(/<link[^>]*href="([^"]+)"/)?.[1];
    const resumo = tag(b, "description") ?? tag(b, "summary") ?? tag(b, "media:description") ?? tag(b, "content") ?? "";
    return {
      titulo: semTags(tag(b, "title") ?? ""),
      url: desescapar(href ?? tag(b, "link") ?? "").trim(),
      resumo: semTags(resumo).slice(0, limite),
      data: tag(b, "published") ?? tag(b, "pubDate") ?? tag(b, "updated") ?? null,
      imagem: imagemDoItem(b),
      videoId: tag(b, "yt:videoId"),
      thumb: b.match(/<media:thumbnail[^>]*url="([^"]+)"/)?.[1] ?? null,
      canal: semTags(tag(b, "name") ?? "") || canal,
    };
  }).filter((i) => i.titulo && i.url);
}

/** Busca um texto da web com tempo limite; erro com mensagem curta. Decodifica pelo charset do cabeçalho ou,
 * sem ele, pelo `encoding` da declaração XML (o feed da Inovação Tecnológica é ISO-8859-1). */
export async function buscarTexto(url, { ms = 15000, ...opcoes } = {}) {
  const r = await fetch(url, { ...opcoes, headers: { "user-agent": "flow-brave/1.0", ...opcoes.headers }, signal: AbortSignal.timeout(ms) });
  if (!r.ok) throw new Error(`${new URL(url).host} respondeu ${r.status}`);
  const bytes = new Uint8Array(await r.arrayBuffer());
  const charset = r.headers.get("content-type")?.match(/charset=["']?([\w-]+)/i)?.[1]
    ?? new TextDecoder("latin1").decode(bytes.subarray(0, 200)).match(/^<\?xml[^>]*encoding=["']([\w-]+)/)?.[1]
    ?? "utf-8";
  try { return new TextDecoder(charset).decode(bytes); } catch { return new TextDecoder().decode(bytes); }
}
