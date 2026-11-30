// Leitura mínima de RSS 2.0 e Atom (feeds de newsletter e de canais do YouTube), sem dependências:
// só título, link, resumo, data e, nos do YouTube, o id do vídeo e o canal.

const ENTIDADES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
const desescapar = (t) => t
  .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
  .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
  .replace(/&(\w+);/g, (m, n) => ENTIDADES[n] ?? m);
const semTags = (t) => desescapar(t).replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
const tag = (xml, nome) => xml.match(new RegExp(`<${nome}(?:\\s[^>]*)?>([\\s\\S]*?)</${nome}>`))?.[1] ?? null;

/** Itens do feed, na ordem do feed: `{ titulo, url, resumo, data, videoId, thumb, canal }`. */
export function lerFeed(xml) {
  const canal = semTags(tag(xml.replace(/<(item|entry)[\s>][\s\S]*$/, ""), "title") ?? "");
  const blocos = [...xml.matchAll(/<(item|entry)[\s>]([\s\S]*?)<\/\1>/g)].map((m) => m[2]);
  return blocos.map((b) => {
    const href = b.match(/<link[^>]*rel="alternate"[^>]*href="([^"]+)"/)?.[1] ?? b.match(/<link[^>]*href="([^"]+)"/)?.[1];
    const resumo = tag(b, "description") ?? tag(b, "summary") ?? tag(b, "media:description") ?? tag(b, "content") ?? "";
    return {
      titulo: semTags(tag(b, "title") ?? ""),
      url: desescapar(href ?? tag(b, "link") ?? "").trim(),
      resumo: semTags(resumo).slice(0, 280),
      data: tag(b, "published") ?? tag(b, "pubDate") ?? tag(b, "updated") ?? null,
      videoId: tag(b, "yt:videoId"),
      thumb: b.match(/<media:thumbnail[^>]*url="([^"]+)"/)?.[1] ?? null,
      canal: semTags(tag(b, "name") ?? "") || canal,
    };
  }).filter((i) => i.titulo && i.url);
}

/** Busca um texto da web com tempo limite; erro com mensagem curta. */
export async function buscarTexto(url, { ms = 15000, ...opcoes } = {}) {
  const r = await fetch(url, { ...opcoes, headers: { "user-agent": "flow-brave/1.0", ...opcoes.headers }, signal: AbortSignal.timeout(ms) });
  if (!r.ok) throw new Error(`${new URL(url).host} respondeu ${r.status}`);
  return r.text();
}
