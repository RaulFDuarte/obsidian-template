// Fonte `dodia`: leituras do dia num grupo só. O artigo destacado da Wikipedia (em português quando houver;
// a pt.wikipedia não tem um por dia, então costuma vir o da inglesa), o desafio do dia do LeetCode e a
// newsletter do dia (o item mais recente de um dos feeds da config, um feed por dia, em rodízio).
// Cada uma é buscada no máximo uma vez por dia (e de novo uma hora depois de uma falha); uma falha só
// tira aquela do grupo.
import { acao, comCache } from "./base.mjs";
import { buscarTexto, lerFeed } from "./rss.mjs";

const HORA = 60 * 60 * 1000;
const DIFICULDADE = { Easy: "Fácil", Medium: "Médio", Hard: "Difícil" };

export async function buscarWikipedia(url, data) {
  const [a, m, d] = data.split("-");
  for (const idioma of ["pt", "en"]) {
    const j = JSON.parse(await buscarTexto(url.replace("{idioma}", idioma).replace("{data}", `${a}/${m}/${d}`)));
    const t = j.tfa;
    if (t?.titles) {
      return {
        tipo: "wikipedia", rotulo: "Wikipedia", idioma,
        titulo: t.titles.normalized, resumo: (t.extract ?? "").slice(0, 400), url: t.content_urls?.desktop?.page ?? null,
      };
    }
  }
  throw new Error("sem artigo destacado hoje");
}

export async function buscarLeetcode(url) {
  const corpo = JSON.stringify({ query: "query{activeDailyCodingChallengeQuestion{link question{title difficulty acRate topicTags{name}}}}" });
  const j = JSON.parse(await buscarTexto(url, { method: "POST", body: corpo, headers: { "content-type": "application/json" } }));
  const d = j.data?.activeDailyCodingChallengeQuestion;
  if (!d?.question) throw new Error("sem desafio hoje");
  const q = d.question;
  return {
    tipo: "leetcode", rotulo: "LeetCode", titulo: q.title,
    resumo: [DIFICULDADE[q.difficulty] ?? q.difficulty, q.topicTags.slice(0, 3).map((t) => t.name).join(", "), `${Math.round(q.acRate)}% de aceitação`].filter(Boolean).join(" · "),
    url: new URL(d.link, url.includes("leetcode.com") ? "https://leetcode.com" : url).href,
  };
}

/** O feed do dia (rodízio pelo número do dia) e o item mais recente dele. */
export async function buscarNewsletter(feeds, data) {
  if (!feeds.length) return null;
  const dia = Math.floor(Date.parse(`${data}T12:00Z`) / (24 * HORA));
  const feed = feeds[dia % feeds.length];
  const [item] = lerFeed(await buscarTexto(feed.url));
  if (!item) throw new Error(`${feed.nome} sem itens`);
  return { tipo: "newsletter", rotulo: feed.nome, titulo: item.titulo, resumo: item.resumo, url: item.url };
}

/** ctx: `hoje()`, `feeds()` (da config), `urls: { wikipedia, leetcode }`. */
export function criarDodia(ctx) {
  const doDia = (buscar) => comCache({ validade: HORA, esperaErro: HORA, vazio: null, buscar: async () => ({ dia: ctx.hoje(), item: await buscar() }) });
  const fontes = {
    wikipedia: doDia(() => buscarWikipedia(ctx.urls.wikipedia, ctx.hoje())),
    leetcode: doDia(() => buscarLeetcode(ctx.urls.leetcode)),
    newsletter: doDia(() => buscarNewsletter(ctx.feeds(), ctx.hoje())),
  };
  let feedsVistos = JSON.stringify(ctx.feeds());

  async function ler(forcar = false) {
    const feeds = JSON.stringify(ctx.feeds());
    if (feeds !== feedsVistos) { feedsVistos = feeds; forcar = true; }
    const itens = [], erros = [];
    for (const [nome, c] of Object.entries(fontes)) {
      if (forcar || (c.atual() && c.atual().dia !== ctx.hoje())) await c.atualizar();
      let r = c.ler();
      if (r.valor === null && r.atualizando) { await c.atualizar(); r = c.ler(); } // primeira busca: espera
      if (r.valor?.item && r.valor.dia === ctx.hoje()) itens.push(r.valor.item);
      else if (r.erro && !(nome === "newsletter" && !ctx.feeds().length)) erros.push(`${nome}: ${r.erro}`);
    }
    return { itens, erros };
  }

  return {
    id: "dodia",
    dados: () => ler(),
    acoes: { atualizar: acao(() => ({}), async () => { const r = await ler(true); return { ok: true, avisos: r.erros }; }) },
  };
}
