import assert from "node:assert/strict";
import test from "node:test";
import { mesclar, nomeArquivo, planejar } from "../modelo.mjs";
import { acrescentarCaixa, adicionarTarefas, campo, comCampos, comNotaDoGrupo, notasDoGrupo, concluirTarefa, escreverNota, lerNota, marcarEstados, moverNaTarefa, renomearNaTarefa, statusTarefa } from "../notas.mjs";
import { itensBacklog, lerAcao } from "../quests.mjs";
import { extrairInicial, extrairVideos } from "../extension/youtube.js";
import { continuacao, paginaInicial } from "./youtube-falso.mjs";

const i = (...u) => u.map((url) => ({ url, titulo: url }));
const urls = (m) => m.itens.map((x) => x.url);

test("adição de cada lado entra nos dois", () => assert.deepEqual(urls(mesclar(i("a"), i("a", "b"), i("a", "c"))), ["a", "b", "c"]));
test("remoção na nota fecha", () => assert.deepEqual(urls(mesclar(i("a", "b"), i("a", "b"), i("a"))), ["a"]));
test("remoção no navegador some da nota", () => assert.deepEqual(urls(mesclar(i("a", "b"), i("a"), i("a", "b"))), ["a"]));
test("sem base é união: nada fecha", () => assert.deepEqual(urls(mesclar([], i("a"), i("b"))), ["a", "b"]));
test("mudou nos dois lados: remoção da nota não fecha", () => {
  const m = mesclar(i("a", "b"), i("a", "b", "c"), i("a"));
  assert.deepEqual(urls(m), ["a", "b", "c"]);
  assert.deepEqual(m.conflitos, ["b"]);
});
test("reordenar na nota vence", () => assert.deepEqual(urls(mesclar(i("a", "b"), i("a", "b"), i("b", "a"))), ["b", "a"]));
test("duplicatas contam por ocorrência", () => assert.deepEqual(urls(mesclar(i("a", "a"), i("a", "a"), i("a"))), ["a"]));
test("título vem do navegador", () => assert.equal(mesclar(i("a"), [{ url: "a", titulo: "novo", tabId: 1 }], i("a")).itens[0].titulo, "novo"));

test("nota: ida e volta com caracteres difíceis", () => {
  const n = { id: "x", cor: "blue", estado: "aberto", resto: "texto livre", itens: [{ titulo: "a [b] c", url: "https://x.y/a_(b)?q=1#f" }] };
  const l = lerNota(escreverNota(n), "N");
  assert.deepEqual(l.itens, n.itens);
  assert.equal(l.resto, "texto livre");
  assert.equal(l.cor, "blue");
});
test("nota: URL nua e seção do celular", () => {
  const l = lerNota(escreverNota({ id: "s", itens: [], resto: "" }, [{ nome: "Tel", tabs: i("https://t") }]) + "\n", "S");
  assert.deepEqual(l.itens, []);
  assert.equal(lerNota("- https://a.b/c\n", "S").itens[0].url, "https://a.b/c");
});
test("nota: URL sem traço", () => {
  const n = lerNota("---\nid: x\n---\nhttps://example.com\ntexto com https://a.b no meio\n", "N");
  assert.deepEqual(n.itens.map((i) => i.url), ["https://example.com"]);
  assert.equal(n.resto, "texto com https://a.b no meio");
});
test("caixa: não repete aviso", () => {
  const c = "## 🗂️ Para categorizar\n- a\n";
  assert.equal(acrescentarCaixa(c, ["a"]), c);
  assert.equal(acrescentarCaixa(c, ["b", "b"]), "## 🗂️ Para categorizar\n- a\n- b\n");
});
test("nome de arquivo seguro e único", () => {
  const u = new Set();
  assert.equal(nomeArquivo("a/b: c", u), "a-b- c");
  assert.equal(nomeArquivo("a/b: c", u), "a-b- c (2)");
  assert.equal(nomeArquivo("_Soltas_", new Set()), "_Soltas_ (2)");
});
test("tarefa: acha em wikilink, com alias e markdown", () => {
  assert.equal(statusTarefa("- [x] [[Prática/Tarefas/Brave/Meu grupo|Meu grupo]]", "Meu grupo"), "x");
  assert.equal(statusTarefa("\t- [ ] [[Meu grupo]] ⏳ 2026-11-02", "Meu grupo"), " ");
  assert.equal(statusTarefa("- [-] [Meu grupo](Prática/Tarefas/Brave/Meu%20grupo.md)", "Meu grupo"), "-");
  assert.equal(statusTarefa("- [ ] [[Meu grupo 2]]\n- nota [[Meu grupo]]", "Meu grupo"), null);
});
test("tarefa: adicionar na seção e renomear", () => {
  const p = adicionarTarefas("### 📋️ Sem Categoria\n- [ ] y\n", "P/B", ["G"]);
  assert.equal(p, "### 📋️ Sem Categoria\n- [ ] [[P/B/G|G]]\n- [ ] y\n");
  assert.equal(renomearNaTarefa(p, "G", "H").split("\n")[1], "- [ ] [[P/B/H|H]]");
});
test("caixa: respeita seção e processamento", () => {
  assert.equal(acrescentarCaixa("---\nprocessar-inbox: idle\n---\n## 🗂️ Para categorizar\n- a\n\n", ["b"]), "---\nprocessar-inbox: idle\n---\n## 🗂️ Para categorizar\n- a\n- b\n\n");
  assert.equal(acrescentarCaixa("---\nprocessar-inbox: rodando\n---\n", ["b"]), null);
});

const fechado = (over = {}) => {
  const b = { arquivo: "G", titulo: "G", cor: "red", estado: "fechado", itens: i("a"), groupId: null, guid: "g1" };
  return planejar({
    snap: { tabs: [{ id: 1, url: "x", titulo: "x", grupo: -1, janela: 1, indice: 0, fixada: false }], groups: [] },
    loja: [{ guid: "g1", titulo: "G", cor: "red", itens: i("a") }],
    notas: [{ id: "n", arquivo: "G", cor: "red", estado: "fechado", itens: i("a"), resto: "" }],
    soltas: { itens: i("x"), resto: "" }, estado: { grupos: { n: b }, soltas: { itens: i("x") } },
    statusTarefa: () => " ", novoId: () => "z", ...over,
  });
};
test("grupo fechado sem mudança não abre", () => assert.deepEqual(fechado().abrir, []));
test("linha nova em nota fechada abre", () => {
  const r = fechado({ notas: [{ id: "n", arquivo: "G", cor: "red", estado: "fechado", itens: i("a", "b"), resto: "" }] });
  assert.deepEqual(r.abrir, ["G"]);
  assert.equal(r.novoEstado.grupos.n.fecharDepois, true);
  assert.deepEqual(r.novoEstado.grupos.n.itens.map((x) => x.url), ["a"]);
  assert.deepEqual(r.grava[0].itens.map((x) => x.url), ["a", "b"]);
});
test("nomes repetidos não abrem e avisam", () => {
  const l = { guid: "g2", titulo: "G", cor: "", itens: i("q") };
  const r = fechado({ loja: [{ guid: "g1", titulo: "G", cor: "red", itens: i("a") }, l], notas: [{ id: "n", arquivo: "G", cor: "red", estado: "fechado", itens: i("a", "b"), resto: "" }] });
  assert.deepEqual(r.abrir, []);
  assert.ok(r.avisos.some((a) => a.includes("mais de um grupo")));
});
test("em espera não abre, mas mantém a nota", () => {
  const r = fechado({ podeAbrir: () => false, notas: [{ id: "n", arquivo: "G", cor: "red", estado: "fechado", itens: i("a", "b"), resto: "" }] });
  assert.deepEqual(r.abrir, []);
  assert.deepEqual(r.grava[0].itens.map((x) => x.url), ["a", "b"]);
});
test("nota renomeada e fechada preserva a diferença até aplicar", () => {
  const r = fechado({ notas: [{ id: "n", arquivo: "H", cor: "red", estado: "fechado", itens: i("a"), resto: "" }] });
  assert.deepEqual(r.abrir, ["G"]);
  assert.equal(r.novoEstado.grupos.n.arquivo, "G");
  assert.equal(r.grava[0].arquivo, "H");
});
test("sem estado, nota com nome limpo casa com o grupo em vez de criar outro", () => {
  const r = planejar({
    snap: { tabs: [{ id: 1, url: "a", titulo: "a", grupo: 7, janela: 1, indice: 0, fixada: false }], groups: [{ id: 7, titulo: "TDD?", cor: "red" }] },
    loja: [{ guid: "g1", titulo: "TDD?", cor: "red", itens: i("a") }],
    notas: [{ id: "n", arquivo: "TDD-", cor: "red", estado: "aberto", itens: i("a"), resto: "" }],
    soltas: { itens: [], resto: "" }, estado: { grupos: {}, soltas: { itens: [] } },
    statusTarefa: () => " ", novoId: () => "z",
  });
  assert.equal(r.novoEstado.grupos.n.groupId, 7);
  assert.equal(Object.keys(r.novoEstado.grupos).length, 1);
  assert.deepEqual(r.novasTarefas, []);
});

test("marca o estado do grupo antes do link e troca o marcador antigo", () => {
  const p = [
    "- [ ] [[P/B/Kiro|Kiro]] ⏫",
    "\t- [ ] ⚪ [[P/B/Delta|Delta]]",
    "- [x] 🟢 [[P/B/Feito|Feito]]",
    "- [ ] [[Outra nota]]",
  ].join("\n");
  const r = marcarEstados(p, "P/B", { Kiro: "aberto", Delta: "aberto", Feito: "concluido" });
  assert.equal(r, [
    "- [ ] 🟢 [[P/B/Kiro|Kiro]] ⏫",
    "\t- [ ] 🟢 [[P/B/Delta|Delta]]",
    "- [x] [[P/B/Feito|Feito]]",
    "- [ ] [[Outra nota]]",
  ].join("\n"));
  assert.equal(statusTarefa(r, "Kiro"), " ");
  assert.equal(marcarEstados(r, "P/B", { Kiro: "aberto", Delta: "aberto", Feito: "concluido" }), r);
});

test("nota arquivada: o link da tarefa segue o novo caminho", () => {
  const p = "- [ ] [[P/B/windsurf configs|windsurf configs]]\n- [ ] [[P/B/windsurf configs 2|x]]\n- [ ] [link](P/B/windsurf%20configs.md)";
  assert.equal(moverNaTarefa(p, "P/B/windsurf configs", "A/B/windsurf configs"),
    "- [ ] [[A/B/windsurf configs|windsurf configs]]\n- [ ] [[P/B/windsurf configs 2|x]]\n- [ ] [link](A/B/windsurf%20configs.md)");
});

test("grupo apagado no navegador conclui a tarefa com data", () => {
  const p = "\t- [ ] [[A/B/X|X]] ⏫\n- [ ] [[A/B/X (2)|X (2)]]\n- [x] [[A/B/Y|Y]] ✅ 2026-01-01";
  assert.equal(concluirTarefa(p, "A/B/X", "2026-11-09"),
    "\t- [x] [[A/B/X|X]] ⏫ ✅ 2026-11-09\n- [ ] [[A/B/X (2)|X (2)]]\n- [x] [[A/B/Y|Y]] ✅ 2026-01-01");
});
test("tarefa concluída só libera o arquivamento quando o grupo já não existe", () => {
  const nota = { id: "n1", arquivo: "G", cor: "red", estado: "aberto", itens: i("a"), resto: "" };
  const base = { arquivo: "G", titulo: "G", cor: "red", estado: "aberto", itens: i("a"), groupId: 7 };
  const ent = (tabs, groups, loja) => planejar({
    snap: { tabs, groups }, loja, notas: [nota], soltas: null, estado: { grupos: { n1: base } },
    statusTarefa: () => "x", novoId: () => "z",
  }).grava.find((g) => g.id === "n1");
  const aba = [{ id: 1, url: "a", titulo: "a", grupo: 7, janela: 1, indice: 0, fixada: false }];
  assert.equal(ent(aba, [{ id: 7, titulo: "G", cor: "red" }], []).semGrupo, false);
  assert.equal(ent([], [], []).semGrupo, true);
  assert.equal(ent([], [], null).semGrupo, false); // Sync ilegível: não arquiva
});

const comExtras = "---\nid: x\ncategoria: Estudos\ncor: red\ntags:\n  - a\nestado: fechado\nrevisar: 2026-12-02\n---\n\n- [a](https://a)\n";
test("nota: frontmatter do usuário sobrevive à reescrita, na ordem", () => {
  const n = lerNota(comExtras, "N");
  assert.deepEqual(n.extras, ["categoria: Estudos", "tags:", "  - a", "revisar: 2026-12-02"]);
  assert.equal(n.cor, "red");
  const texto = escreverNota(n);
  assert.ok(texto.startsWith("---\nid: x\ncor: red\nestado: fechado\ncategoria: Estudos\ntags:\n  - a\nrevisar: 2026-12-02\n---\n"));
  assert.equal(escreverNota(lerNota(texto, "N")), texto); // estável: reescrever de novo não muda nada (sem laço)
});
test("nota: trocar, acrescentar e remover campos do usuário", () => {
  const n = comCampos(lerNota(comExtras, "N"), { revisar: "2026-12-06", adiamentos: 2, motivo: null });
  assert.equal(campo(n, "revisar"), "2026-12-06");
  assert.equal(campo(n, "adiamentos"), "2");
  const sem = comCampos(n, { revisar: null, adiamentos: null });
  assert.equal(campo(sem, "revisar"), "");
  assert.deepEqual(sem.extras, ["categoria: Estudos", "tags:", "  - a"]);
});
test("planejar passa os campos do usuário adiante", () => {
  const r = fechado({ notas: [{ ...lerNota(comExtras, "G"), id: "n", arquivo: "G", itens: i("a") }] });
  assert.ok(r.grava[0].extras.includes("categoria: Estudos"));
  assert.ok(escreverNota(r.grava[0]).includes("revisar: 2026-12-02"));
});

test("backlog: só notas vivas, campos do frontmatter e tocado com recuo para o mtime", () => {
  const notas = [
    { ...lerNota(comExtras, "Estudar"), id: "x" },
    { ...lerNota("---\nid: y\nestado: aberto\nadiamentos: lixo\nrevisar: amanhã\nmotivo: porque sim\n---\n", "Outro"), id: "y" },
    { ...lerNota("---\nid: z\nestado: concluido\n---\n", "Feito"), id: "z" },
  ];
  const r = itensBacklog(notas, { x: Date.UTC(2026, 10, 20) }, () => Date.UTC(2026, 10, 1));
  assert.deepEqual(r, [
    { id: "x", titulo: "Estudar", categoria: "Estudos", motivo: null, revisar: "2026-12-02", adiamentos: 0, prioridade: 1500, notas: [], tocadoEm: "2026-11-20T00:00:00.000Z" },
    { id: "y", titulo: "Outro", categoria: null, motivo: "porque sim", revisar: null, adiamentos: 0, prioridade: 1500, notas: [], tocadoEm: "2026-11-01T00:00:00.000Z" },
  ]);
});
test("ação: só formatos válidos passam", () => {
  assert.deepEqual(lerAcao({ acao: "abrir", id: "x" }), { acao: "abrir", id: "x" });
  assert.deepEqual(lerAcao({ acao: "adiar", id: "x", revisar: "2026-12-02", adiamentos: 1 }), { acao: "adiar", id: "x", revisar: "2026-12-02", adiamentos: 1 });
  assert.equal(lerAcao({ acao: "adiar", id: "x", revisar: "2026-12-02\nestado: apagado", adiamentos: 1 }), null);
  assert.equal(lerAcao({ acao: "adiar", id: "x", revisar: "2026-12-02", adiamentos: 0 }), null);
  assert.equal(lerAcao({ acao: "arquivar", id: "x" }), null);
  assert.deepEqual(lerAcao({ acao: "nota", id: "x", texto: " linha 1\nlinha 2 " }), { acao: "nota", id: "x", texto: "linha 1 linha 2" });
  assert.equal(lerAcao({ acao: "nota", id: "x", texto: "   " }), null);
  assert.deepEqual(lerAcao({ acao: "priorizar", prioridades: { a: 1516, b: 1484 } }), { acao: "priorizar", prioridades: { a: 1516, b: 1484 } });
  assert.equal(lerAcao({ acao: "priorizar", prioridades: { a: "1516\nestado: apagado" } }), null);
  assert.equal(lerAcao({ acao: "priorizar", prioridades: { "a\nb": 1 } }), null);
  assert.deepEqual(lerAcao({ acao: "youtubeRemover", videoId: "fOT0BUpITw8" }), { acao: "youtubeRemover", videoId: "fOT0BUpITw8" });
  assert.equal(lerAcao({ acao: "youtubeRemover", videoId: "../x" }), null);
  assert.deepEqual(lerAcao({ acao: "encerrar" }), { acao: "encerrar" });
  assert.equal(lerAcao(null), null);
});

test("notas do grupo: seção própria, preservada e nunca lida como aba", () => {
  const base = lerNota("---\nid: x\nestado: aberto\nprioridade: 1530\n---\n\n- [a](https://a)\ntexto livre\n", "G");
  const n1 = comNotaDoGrupo(base, "ver o cap. 3\nhttps://b.c", "2026-11-30 10:05");
  const n2 = comNotaDoGrupo(lerNota(escreverNota(n1), "G"), "[link](https://c.d) feito", "2026-11-30 11:00");
  const texto = escreverNota(n2);
  const relida = lerNota(texto, "G");
  assert.deepEqual(relida.itens.map((i) => i.url), ["https://a"]); // notas não viram abas
  assert.deepEqual(notasDoGrupo(relida), [
    { quando: "2026-11-30 10:05", texto: "ver o cap. 3 https://b.c" },
    { quando: "2026-11-30 11:00", texto: "[link](https://c.d) feito" },
  ]);
  assert.equal(escreverNota(lerNota(texto, "G")), texto); // ciclo estável
  assert.ok(texto.includes("texto livre\n## Notas\n- 2026-11-30 10:05 ver o cap. 3 https://b.c\n- 2026-11-30 11:00"));
  assert.equal(itensBacklog([{ ...relida, id: "x" }], {}, () => 0)[0].prioridade, 1530);
});
test("notas do grupo: nova linha entra no fim da seção, antes do próximo título", () => {
  const n = comNotaDoGrupo({ resto: "## Notas\n- 2026-11-01 09:00 a\n## Outra\nb" }, "c", "2026-11-02 10:00");
  assert.equal(n.resto, "## Notas\n- 2026-11-01 09:00 a\n- 2026-11-02 10:00 c\n## Outra\nb");
});

const thumb = (id) => `https://i.ytimg.com/vi/${id}/hq.jpg`;
test("youtube: página inicial, continuação certa e campos do vídeo", () => {
  const { dados, cfg } = extrairInicial(paginaInicial(["aaaaaa1", "bbbbbb2"], "T1", thumb));
  assert.equal(cfg.logado, true);
  assert.equal(cfg.versao, "2.20261125.00.00");
  const p1 = extrairVideos(dados, "https://www.youtube.com/");
  assert.equal(p1.continuacao, "T1"); // não o token da seção seguinte
  assert.deepEqual(p1.videos[0], {
    id: "aaaaaa1", titulo: "Vídeo aaaaaa1", canal: "Canal aaaaaa1", duracao: "7:07",
    thumb: "https://i.ytimg.com/vi/aaaaaa1/hq.jpg?w=246", url: "https://www.youtube.com/watch?v=aaaaaa1",
  });
  const p2 = extrairVideos(continuacao(["cccccc3"], null, thumb), "https://www.youtube.com/");
  assert.deepEqual(p2.videos.map((v) => v.id), ["cccccc3"]);
  assert.equal(p2.continuacao, null);
  assert.equal(extrairInicial(paginaInicial([], null, thumb, false)).cfg.logado, false);
});
