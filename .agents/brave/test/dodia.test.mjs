// Do dia: os parsers contra respostas reais (fixtures gravadas em 2026-12-01 e cortadas) e a fonte inteira
// contra um servidor local, como o serviço faz com FLOW_BRAVE_<ID>.
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import test from "node:test";
import { criarDodia, enunciadoLeetcode, itemDoFeed, LEITURAS, lerApod, lerHn, lerWikipedia, URLS_PADRAO } from "../fontes/dodia.mjs";
import { buscarTexto, textoDeHtml } from "../fontes/rss.mjs";
import { lerConfigEnviada, normalizar } from "../config.mjs";

const FIX = new URL("./fixtures/dodia/", import.meta.url);
const ler = (nome) => fs.readFileSync(new URL(nome, FIX), "utf8");
const json = (nome) => JSON.parse(ler(nome));

test("wikipedia: artigo em destaque da página principal, resumo inteiro, imagem grande e link", () => {
  const w = lerWikipedia(json("wikipedia.json"), "https://pt.wikipedia.org");
  assert.equal(w.titulo, "Courbet (couraçado de 1911)");
  assert.equal(w.url, "https://pt.wikipedia.org/wiki/Courbet_(coura%C3%A7ado_de_1911)");
  assert.match(w.imagem, /^https:\/\/thumb\.wikimedia\.org\/.*\/960px-Courbet-Marius_Bar-img_3152\.jpg/);
  const paragrafos = w.resumo.split("\n\n");
  assert.equal(paragrafos.length, 2);
  assert.match(paragrafos[0], /^O Courbet foi um couraçado/);
  assert.match(paragrafos[1], /nunca entrou em ação\.$/); // sem o "(Artigo completo...)"
  assert.doesNotMatch(w.resumo, /Destacados recentemente|Carlos Gomes/);
  assert.throws(() => lerWikipedia({ parse: { text: "<p>sem destaque</p>" } }, "https://pt.wikipedia.org"), /sem artigo em destaque/);
});

test("leetcode: enunciado até antes do primeiro exemplo", () => {
  const q = json("leetcode.json").data.activeDailyCodingChallengeQuestion.question;
  assert.equal(enunciadoLeetcode(q.content), "An ugly number is a positive integer that is divisible by a, b, or c.\n\nGiven four integers n, a, b, and c, return the nth ugly number.");
  assert.equal(enunciadoLeetcode("<p>Só texto.</p><p><strong>Constraints:</strong></p><ul><li>x</li></ul>"), "Só texto.");
});

test("hn: o mais votado, com o link dos comentários", () => {
  const h = lerHn(json("hn.json"));
  assert.equal(h.titulo, "People report Claude sabotages any ML-related projects/tasks");
  assert.equal(h.comentarios, "https://news.ycombinator.com/item?id=50698797");
  assert.equal(h.detalhe, "1044 pontos · 350 comentários");
  assert.equal(h.resumo, "reddit.com");
  const ask = lerHn({ hits: [{ objectID: "1", title: "Ask HN: x", url: null, points: 3, num_comments: 1, story_text: "Oi<p>tudo &amp; nada" }] });
  assert.deepEqual([ask.url, ask.resumo], ["https://news.ycombinator.com/item?id=1", "Oi\n\ntudo & nada"]);
  assert.throws(() => lerHn({ hits: [] }));
});

test("apod: imagem limitada a 1280 px, explicação limpa e crédito", () => {
  const a = lerApod(ler("apod.xml"));
  assert.equal(a.titulo, "Supermoon Before Star Cluster");
  assert.equal(a.url, "https://science.nasa.gov/image-article/apod-2026-november-30-supermoon-before-star-cluster/");
  assert.equal(a.imagem, "https://assets.science.nasa.gov/dynamicimage/assets/science/cds/apod/apod/2026/november/BeaverMoon_Keolin_3200.jpg?w=1280&h=1280&fit=clip");
  assert.match(a.resumo, /^Sometimes, the Moon visits the Pleiades\./);
  assert.match(a.resumo, /known as a supermoon\.$/);
  assert.equal(a.detalhe, "Crédito: Zubuyer Kaolin");
});

test("feeds: item mais novo, imagem do corpo sem faixa, sem o trailer do WordPress", () => {
  const titulos = {
    fapesp: ["Leitura da Fuvest, Sophia de Mello Breyner cantou o Brasil", /RPF-poeta-sophia-paginas-2026-11-1140-1\.webp$/],
    pragmatic: ["How Anthropic builds software in 2026 with Katelyn Lesse", /e18955d2-25dd-431b-a5b9-55727dc8789f_1374x860\.png$/], // a faixa 1600x140 fica de fora
    dotnet: ["Introducing DocumentExtractionClient (preview): Extract documents in .NET", /document-extraction-ai-stack\.webp$/],
    quanta: ["Does Behavior Emerge From Beyond the Physical World?", /Qualia_PlatonicSpaces-crInbarKranz-Default\.webp$/],
  };
  for (const [nome, [titulo, imagem]] of Object.entries(titulos)) {
    const i = itemDoFeed(ler(`${nome}.xml`));
    assert.equal(i.titulo, titulo, nome);
    assert.match(i.imagem, imagem, nome);
    assert.doesNotMatch(i.resumo, /The post|appeared on|<|&#/, nome);
    assert.ok(i.resumo.length > 40, nome);
  }
});

test("inovação: ISO-8859-1 decodificado, item aleatório e a imagem grande no lugar da miniatura", async () => {
  const srv = http.createServer((q, r) => { r.writeHead(200, { "content-type": "application/xml" }); r.end(fs.readFileSync(new URL("inovacao.xml", FIX))); });
  await new Promise((ok) => srv.listen(0, "127.0.0.1", ok));
  try {
    const xml = await buscarTexto(`http://127.0.0.1:${srv.address().port}/rss.xml`);
    const i = itemDoFeed(xml, (n) => n - 1);
    assert.equal(i.titulo, "Físicos acessam magnetismo do núcleo de um único átomo");
    assert.equal(i.imagem, "https://www.inovacaotecnologica.com.br/noticias/imagens/010110261130-controle-spin-atomico.jpg");
    assert.equal(itemDoFeed(xml).titulo, "Borra de café vira biodiesel com alto rendimento");
    assert.match(itemDoFeed(xml).resumo, /^Cientistas descobriram uma maneira surpreendentemente simples/);
  } finally { srv.close(); }
});

test("texto de HTML: parágrafos, listas, expoentes e HTML escapado", () => {
  assert.equal(textoDeHtml("<p>a <b>b</b></p><ul><li>x</li><li>y</li></ul>"), "a b\n\n• x\n• y");
  assert.equal(textoDeHtml("&lt;p&gt;Oi&lt;/p&gt;"), "Oi");
  assert.equal(textoDeHtml("10<sup>9</sup> e n<sup>th</sup>"), "10^9 e nth");
});

test("fonte: todas as leituras em paralelo, fixas marcadas, feed extra sem repetir embutida, falha isolada", async () => {
  const rotas = {
    "/wikipedia": ["application/json", "wikipedia.json"], "/leetcode": ["application/json", "leetcode.json"],
    "/apod": ["application/rss+xml", "apod.xml"], "/inovacao": ["application/xml", "inovacao.xml"],
    "/fapesp": ["application/rss+xml", "fapesp.xml"], "/pragmatic": ["application/rss+xml", "pragmatic.xml"],
    "/dotnet": ["application/rss+xml", "dotnet.xml"], "/quanta": ["application/rss+xml", "quanta.xml"],
  };
  let desde = null;
  const srv = http.createServer((q, r) => {
    const u = new URL(q.url, "http://x");
    if (u.pathname === "/hn") { desde = u.searchParams.get("desde"); r.writeHead(200, { "content-type": "application/json" }); return r.end(ler("hn.json")); }
    const rota = rotas[u.pathname];
    if (!rota) { r.writeHead(404); return r.end(); }
    r.writeHead(200, { "content-type": rota[0] });
    r.end(fs.readFileSync(new URL(rota[1], FIX)));
  });
  await new Promise((ok) => srv.listen(0, "127.0.0.1", ok));
  const base = `http://127.0.0.1:${srv.address().port}`;
  const urls = Object.fromEntries(Object.keys(URLS_PADRAO).map((id) => [id, `${base}/${id}`]));
  urls.hn = `${base}/hn?desde={desde}`;
  const estado = (fixas) => (chave) => (fixas.includes(chave) ? "fixa" : "rodizio");
  const comFixas = (fixas, extra = {}) => ({
    leituras: [
      ...LEITURAS.map((l) => ({ id: l.id, estado: extra[l.id] ?? estado(fixas)(l.id) })),
      { nome: "Quebrado", url: `${base}/nada`, estado: estado(fixas)(`${base}/nada`) },
      { nome: "Quanta de novo", url: urls.quanta, estado: "rodizio" },
    ],
  });
  let config = comFixas(["wikipedia", "hn", `${base}/nada`]);
  try {
    const f = criarDodia({ hoje: () => "2026-12-01", config: () => config, urls, aleatorio: () => 0.99, agora: () => 1_764_590_000_000 });
    const { itens, erros } = await f.dados();
    assert.deepEqual(itens.map((i) => i.fonte), LEITURAS.map((l) => l.id)); // o feed repetido não entra
    assert.deepEqual(itens.filter((i) => i.fixa).map((i) => i.fonte), ["wikipedia", "hn"]);
    assert.equal(desde, String(1_764_590_000 - 86400));
    assert.equal(itens.find((i) => i.fonte === "inovacao").titulo, "Físicos acessam magnetismo do núcleo de um único átomo");
    assert.equal(itens.find((i) => i.fonte === "wikipedia").url, `${base}/wiki/Courbet_(coura%C3%A7ado_de_1911)`);
    assert.equal(itens.find((i) => i.fonte === "leetcode").url, `${base}/problems/ugly-number-iii/`);
    assert.equal(itens.find((i) => i.fonte === "hn").comentarios, "https://news.ycombinator.com/item?id=50698797");
    assert.equal(erros.length, 1);
    assert.match(erros[0], /^Quebrado: .*404/);
    config = comFixas([]);
    assert.ok((await f.dados()).itens.every((i) => !i.fixa)); // a marca vem da config de agora, sem buscar de novo
    config = comFixas([], { apod: "desligada", quanta: "desligada" });
    const ligadas = (await f.dados()).itens.map((i) => i.fonte);
    assert.ok(!ligadas.includes("apod") && !ligadas.includes("quanta")); // desligada não aparece (nem é buscada)
    config = { leituras: [{ id: "hn", estado: "fixa" }, { id: "wikipedia", estado: "rodizio" }] };
    assert.deepEqual((await f.dados()).itens.map((i) => i.fonte), ["hn", "wikipedia"]); // só as da lista, na ordem dela (as excluídas somem)
  } finally { srv.close(); }
});

test("config: lista única de leituras, migra o formato antigo sem perder a escolha", () => {
  const embutidas = (fixas) => LEITURAS.map((l) => ({ id: l.id, estado: fixas.includes(l.id) ? "fixa" : "rodizio" }));
  const feed = { nome: "F", url: "https://f.org/feed" };
  // sem nada: as duas fixas da recomendação, o resto em rodízio, uma leitura de cada vez
  assert.deepEqual(normalizar({}).leituras, embutidas(["wikipedia", "leetcode"]));
  assert.equal(normalizar({}).leiturasEmRodizio, 1);
  // formato antigo (feeds + leiturasFixas): cada fonte fica como estava
  const antiga = normalizar({ feeds: [feed], leiturasFixas: ["hn", "x", "hn", "https://f.org/feed"] });
  assert.deepEqual(antiga.leituras, [...embutidas(["hn"]), { ...feed, estado: "fixa" }]);
  assert.equal("feeds" in antiga || "leiturasFixas" in antiga, false);
  assert.deepEqual(normalizar({ leiturasFixas: [] }).leituras, embutidas([]));
  // formato novo: o que está lá vale (excluir uma embutida a tira), inválidas e repetidas saem, no máximo 9 fixas
  const nova = normalizar({ leituras: [{ id: "hn", estado: "desligada" }, { id: "hn", estado: "fixa" }, { id: "nao", estado: "fixa" }, { id: "apod", estado: "x" }, { ...feed, estado: "rodizio" }] });
  assert.deepEqual(nova.leituras, [{ id: "hn", estado: "desligada" }, { ...feed, estado: "rodizio" }]);
  assert.deepEqual(normalizar({ leituras: [] }).leituras, []);
  const dez = normalizar({ leituras: [...LEITURAS.map((l) => ({ id: l.id, estado: "fixa" })), { ...feed, estado: "fixa" }] }).leituras;
  assert.equal(dez.filter((l) => l.estado === "fixa").length, 9);
  assert.equal(dez.at(-1).estado, "rodizio");
  // quantas em rodízio ao mesmo tempo
  assert.equal(normalizar({ leiturasEmRodizio: 3 }).leiturasEmRodizio, 3);
  assert.equal(normalizar({ leiturasEmRodizio: 0 }).leiturasEmRodizio, 1);
  assert.equal(normalizar({ leiturasEmRodizio: 99 }).leiturasEmRodizio, 1);
});

test("config: POST valida a lista de leituras", () => {
  const feed = { nome: "F", url: "https://f.org/feed" };
  const ok = { ...normalizar({}), leituras: [{ id: "hn", estado: "fixa" }, { ...feed, estado: "desligada" }], leiturasEmRodizio: 2 };
  assert.deepEqual(lerConfigEnviada(ok), ok);
  assert.deepEqual(lerConfigEnviada({ ...ok, leituras: [] }).leituras, []); // excluir todas é válido
  assert.equal(lerConfigEnviada({ ...ok, leituras: undefined }), null);
  assert.equal(lerConfigEnviada({ ...ok, leiturasEmRodizio: undefined }), null);
  assert.equal(lerConfigEnviada({ ...ok, leiturasEmRodizio: 0 }), null);
  assert.equal(lerConfigEnviada({ ...ok, leituras: [{ id: "hn", estado: "fixa" }, { id: "hn", estado: "rodizio" }] }), null);
  assert.equal(lerConfigEnviada({ ...ok, leituras: [{ id: "nao-existe", estado: "fixa" }] }), null);
  assert.equal(lerConfigEnviada({ ...ok, leituras: [{ id: "hn", estado: "ligada" }] }), null);
  assert.equal(lerConfigEnviada({ ...ok, leituras: [{ nome: "G", url: "ftp://g", estado: "fixa" }] }), null);
  assert.equal(lerConfigEnviada({ ...ok, leituras: [...LEITURAS.map((l) => ({ id: l.id, estado: "fixa" })), { ...feed, estado: "fixa" }] }), null); // 10 fixas
});
