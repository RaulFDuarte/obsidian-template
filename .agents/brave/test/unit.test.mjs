import assert from "node:assert/strict";
import test from "node:test";
import { mesclar, nomeArquivo, planejar } from "../modelo.mjs";
import { acrescentarCaixa, adicionarTarefas, campo, comCampos, comNotaDoGrupo, notasDoGrupo, concluirTarefa, escreverNota, lerNota, marcarEstados, moverNaTarefa, renomearNaTarefa, statusTarefa } from "../notas.mjs";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { lerConfig, lerConfigEnviada, gravarConfig, normalizar } from "../config.mjs";
import { comCache, lerAcao } from "../fontes/base.mjs";
import { criarFoco, itensBacklog, rankings } from "../fontes/backlog.mjs";
import { criarMissoes, itensTarefas } from "../fontes/missoes.mjs";
import { criarAgenda, horaDoTitulo, itensAgenda } from "../fontes/agenda.mjs";
import { buscarNewsletter } from "../fontes/dodia.mjs";
import { lerFeed } from "../fontes/rss.mjs";
import { gerenciada } from "../modelo.mjs";
import { criarRotina, lerRotinas, linhasHistorico, marcarNaRotina, ultimasVezes, zerarRotina } from "../fontes/rotina.mjs";
import { criarYoutube } from "../fontes/youtube.mjs";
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
test("ciclo durante a abertura não esquece de fechar depois", () => {
  const b = { arquivo: "G", titulo: "G", cor: "red", estado: "fechado", itens: i("a"), groupId: null, guid: "g1", fecharDepois: true };
  const r = fechado({ podeAbrir: () => false, estado: { grupos: { n: b }, soltas: { itens: i("x") } }, notas: [{ id: "n", arquivo: "G", cor: "red", estado: "fechado", itens: i("a", "b"), resto: "" }] });
  assert.equal(r.novoEstado.grupos.n.fecharDepois, true);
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
test("ação: cada fonte valida as próprias, só formatos válidos passam", () => {
  const eco = (p) => p;
  const backlog = criarMissoes({ estado: path.join(os.tmpdir(), "nao-existe-missoes.json"), hoje: () => "2026-11-30" });
  const foco = criarFoco({ encerrar: eco, irAoGrupo: eco });
  const youtube = criarYoutube({ cache: null, conectado: () => false, desatualizada: () => null });
  const ler = (fonte, c) => lerAcao(fonte, c)?.parametros ?? null;
  assert.deepEqual(ler(backlog, { acao: "abrir", id: "x" }), { id: "x" });
  assert.deepEqual(ler(backlog, { acao: "adiar", id: "x", revisar: "2026-12-02", adiamentos: 1 }), { id: "x", revisar: "2026-12-02", adiamentos: 1 });
  assert.equal(ler(backlog, { acao: "adiar", id: "x", revisar: "2026-12-02\nestado: apagado", adiamentos: 1 }), null);
  assert.equal(ler(backlog, { acao: "adiar", id: "x", revisar: "2026-12-02", adiamentos: 0 }), null);
  assert.equal(ler(backlog, { acao: "arquivar", id: "x" }), null);
  assert.equal(ler(backlog, { acao: "toString", id: "x" }), null); // nada de herdar do Object
  assert.equal(ler(backlog, { acao: "encerrar" }), null); // ação de outra fonte
  assert.deepEqual(ler(backlog, { acao: "nota", id: "x", texto: " linha 1\nlinha 2 " }), { id: "x", texto: "linha 1 linha 2" });
  assert.equal(ler(backlog, { acao: "nota", id: "x", texto: "   " }), null);
  assert.deepEqual(ler(backlog, { acao: "priorizar", prioridades: { a: 1516, b: 1484 } }), { prioridades: { a: 1516, b: 1484 } });
  assert.equal(ler(backlog, { acao: "priorizar", prioridades: { a: "1516\nestado: apagado" } }), null);
  assert.equal(ler(backlog, { acao: "priorizar", prioridades: { "a\nb": 1 } }), null);
  assert.deepEqual(ler(backlog, { acao: "agendar", id: "t-abc123", data: "2026-12-01" }), { id: "t-abc123", data: "2026-12-01" });
  assert.equal(ler(backlog, { acao: "agendar", id: "x", data: "2026-11-29" }), null); // no passado
  assert.equal(ler(backlog, { acao: "nota", id: "t-abc123", texto: "oi" }), null); // tarefa não tem nota
  assert.deepEqual(ler(youtube, { acao: "remover", videoId: "fOT0BUpITw8" }), { videoId: "fOT0BUpITw8" });
  assert.equal(ler(youtube, { acao: "remover", videoId: "../x" }), null);
  assert.deepEqual(ler(foco, { acao: "encerrar" }), {});
  assert.equal(ler(foco, null), null);
});

test("cache: responde na hora, busca em segundo plano quando velho e espera depois de falhar", async () => {
  let agora = 0, chamadas = 0, falhar = false;
  const c = comCache({
    validade: 100, esperaErro: 50, vazio: { n: 0 }, agora: () => agora,
    buscar: async () => { chamadas++; if (falhar) throw new Error("caiu"); return { n: chamadas }; },
  });
  assert.deepEqual(c.ler(), { valor: { n: 0 }, atualizando: true, erro: null });
  await c.atualizar();
  assert.deepEqual(c.ler(), { valor: { n: 1 }, atualizando: false, erro: null });
  agora = 150; falhar = true;
  c.ler();
  await c.atualizar();
  assert.deepEqual(c.ler(), { valor: { n: 1 }, atualizando: false, erro: "caiu" }); // mantém o último valor
  assert.equal(chamadas, 2); // dentro da espera, não tenta de novo
  agora = 250; falhar = false;
  c.ler();
  await c.atualizar();
  assert.deepEqual(c.ler().valor, { n: 3 });
  c.mudar((v) => ({ n: v.n + 10 }));
  assert.deepEqual(c.atual(), { n: 13 });
});

const ROTINAS = `# Rotinas

Exemplo fora de bloco não conta:
- [x] Nada

## Almoço 12:00
- [ ] Beber água ⭐
- [x] Arrumar a cama
- [?] Duolingo
- [>] Alongar por 5 minutos (motivo:: Corpo solto = mais energia)

### Curto (reunião)
- Beber água
- Inexistente

## Noite 7:30
- [-] Ler, com calma

## Outra seção
- [ ] Também não conta
`;

test("rotina: blocos, tarefas, estados, variantes e motivo", () => {
  const [almoco, noite, ...resto] = lerRotinas(ROTINAS);
  assert.equal(resto.length, 0);
  assert.deepEqual({ ...almoco, tarefas: almoco.tarefas.map(({ linha, ...t }) => t) }, {
    id: "almoco", titulo: "Almoço", horario: "12:00",
    tarefas: [
      { id: "beber-agua", titulo: "Beber água", principal: true, motivo: null, status: "pendente" },
      { id: "arrumar-a-cama", titulo: "Arrumar a cama", principal: false, motivo: null, status: "feita" },
      { id: "duolingo", titulo: "Duolingo", principal: false, motivo: null, status: "aguardando" },
      { id: "alongar-por-5-minutos", titulo: "Alongar por 5 minutos", principal: false, motivo: "Corpo solto = mais energia", status: "adiada" },
    ],
    variantes: [
      { id: "completa", titulo: "Completa", tarefas: ["beber-agua", "arrumar-a-cama", "duolingo", "alongar-por-5-minutos"] },
      { id: "curto-reuniao", titulo: "Curto (reunião)", tarefas: ["beber-agua"] },
    ],
  });
  assert.equal(noite.horario, "07:30");
  assert.equal(noite.tarefas[0].status, "pulada");
});

test("rotina: marcar troca só o estado, zerar mantém quem aguarda", () => {
  const marcado = marcarNaRotina(ROTINAS, "almoco", "beber-agua", "feita");
  assert.ok(marcado.includes("- [x] Beber água ⭐\n"));
  assert.equal(marcarNaRotina(ROTINAS, "almoco", "nada", "feita"), null);
  assert.equal(marcarNaRotina(ROTINAS, "outra-secao", "tambem-nao-conta", "feita"), null);
  const zerado = zerarRotina(marcado);
  assert.deepEqual(lerRotinas(zerado).flatMap((b) => b.tarefas.map((t) => t.status)), ["pendente", "pendente", "aguardando", "pendente", "pendente"]);
  assert.ok(zerado.includes("- [x] Nada")); // fora de bloco, intocado
  assert.equal(zerado.replace(/\[[ x>?-]\]/g, ""), marcado.replace(/\[[ x>?-]\]/g, "")); // o resto da nota não muda

  // Marcada pelo Obsidian com o plugin Tasks: a data de conclusão não entra no título e sai ao zerar.
  const peloTasks = ROTINAS.replace("- [ ] Beber água ⭐", "- [x] Beber água ⭐ ✅ 2026-11-30");
  assert.deepEqual(lerRotinas(peloTasks)[0].tarefas[0], { id: "beber-agua", titulo: "Beber água", principal: true, motivo: null, status: "feita", linha: 6 });
  assert.ok(zerarRotina(peloTasks).includes("- [ ] Beber água ⭐\n"));
  assert.ok(marcarNaRotina(peloTasks, "almoco", "beber-agua", "pendente").includes("- [ ] Beber água ⭐\n"));
  assert.equal(marcarNaRotina(peloTasks, "almoco", "beber-agua", "feita"), peloTasks); // já feita: nada muda
});

test("rotina: histórico da variante ativa, feitas fora dela, CSV escapado e última vez", () => {
  const blocos = lerRotinas(marcarNaRotina(ROTINAS, "noite", "ler-com-calma", "feita"));
  const linhas = linhasHistorico(blocos, "2026-11-30", { almoco: "curto-reuniao" }, { "noite/ler-com-calma": "22:10" });
  assert.deepEqual(linhas, [
    "2026-11-30,Almoço,Curto (reunião),Beber água,0,",
    "2026-11-30,Almoço,Curto (reunião),Arrumar a cama,1,",
    '2026-11-30,Noite,Completa,"Ler, com calma",1,22:10',
  ]);
  const csv = ["data,bloco,variante,tarefa,concluida,hora", ...linhas, '2026-11-28,Noite,Completa,"Ler, com calma",1,', "2026-12-01,Noite,Completa,\"Ler, com calma\",0,"].join("\n");
  assert.deepEqual(ultimasVezes(csv), { "Almoço/Arrumar a cama": "2026-11-30", "Noite/Ler, com calma": "2026-11-30" });
});

test("rotina: virada do dia grava o histórico, zera a nota e só uma vez", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rotina-"));
  const ctx = { nota: `${dir}/Rotinas.md`, historico: `${dir}/R/historico.csv`, estado: `${dir}/estado.json`, hoje: () => dia, hora: () => "12:05" };
  let dia = "2026-11-30";
  const r = criarRotina(ctx);
  assert.deepEqual(r.dados(), { existe: false, blocos: [] });
  fs.writeFileSync(ctx.nota, ROTINAS);
  assert.deepEqual(lerAcao(r, { acao: "marcar", bloco: "almoco", tarefa: "beber-agua", status: "feita" })?.parametros, { bloco: "almoco", tarefa: "beber-agua", status: "feita" });
  assert.equal(lerAcao(r, { acao: "marcar", bloco: "almoco", tarefa: "beber-agua", status: "x" }), null);
  assert.deepEqual(r.acoes.marcar.fazer({ bloco: "almoco", tarefa: "beber-agua", status: "feita" }), { ok: true });
  assert.deepEqual(r.acoes.variante.fazer({ bloco: "almoco", variante: "curto-reuniao" }), { ok: true });
  assert.equal(r.acoes.variante.fazer({ bloco: "almoco", variante: "nenhuma" }).ok, false);
  const hoje = r.dados().blocos[0];
  assert.equal(hoje.variante, "curto-reuniao");
  assert.equal(hoje.tarefas[0].ultimaVez, "2026-11-30");
  dia = "2026-12-01";
  const amanha = r.dados().blocos[0];
  assert.equal(amanha.variante, "completa");
  assert.deepEqual(amanha.tarefas.map((t) => t.status), ["pendente", "pendente", "aguardando", "pendente"]);
  assert.equal(amanha.tarefas[0].ultimaVez, "2026-11-30");
  const historico = fs.readFileSync(ctx.historico, "utf8");
  assert.equal(historico, "data,bloco,variante,tarefa,concluida,hora\n2026-11-30,Almoço,Curto (reunião),Beber água,1,12:05\n2026-11-30,Almoço,Curto (reunião),Arrumar a cama,1,\n2026-11-30,Noite,Completa,\"Ler, com calma\",0,\n");
  r.virarDia();
  assert.equal(fs.readFileSync(ctx.historico, "utf8"), historico);
  fs.rmSync(dir, { recursive: true });
});

const s = (id, ativa, largura) => ({ id, ativa, largura });
test("config: seções conhecidas uma vez, as novas entram ativas no fim, nomes antigos valem, listas validadas", () => {
  const vazia = { apps: [], canais: [], feeds: [] };
  assert.deepEqual(normalizar(), { secoes: [s("hoje", true, 3), s("missoes", true, 4), s("youtube", true, 3), s("dodia", true, 2)], ...vazia });
  assert.deepEqual(normalizar({
    secoes: [{ id: "youtube", ativa: false }, { id: "x" }, { id: "youtube" }, { id: "backlog", largura: 6 }, { id: "rotina", largura: 40 }],
    apps: [{ nome: " A ", url: "https://a.b" }, { nome: "js", url: "javascript:alert(1)" }],
    canais: [{ url: "https://www.youtube.com/@x" }, { url: "ftp://y" }],
  }), {
    secoes: [s("youtube", false, 3), s("missoes", true, 6), s("hoje", true, 3), s("dodia", true, 2)],
    apps: [{ nome: "A", url: "https://a.b" }], canais: [{ url: "https://www.youtube.com/@x" }], feeds: [],
  });
  const ok = { secoes: [s("missoes", true, 4), s("hoje", false, 3), s("youtube", true, 3), s("dodia", true, 2)], apps: [], canais: [], feeds: [{ nome: "Q", url: "https://q.org/feed" }] };
  assert.deepEqual(lerConfigEnviada(ok), ok);
  assert.equal(lerConfigEnviada({ ...ok, secoes: ok.secoes.slice(1) }), null);
  assert.equal(lerConfigEnviada({ ...ok, secoes: [...ok.secoes.slice(1), ok.secoes[1]] }), null);
  assert.equal(lerConfigEnviada({ ...ok, apps: [{ nome: "x", url: "file:///etc/passwd" }] }), null);
  assert.equal(lerConfigEnviada({ ...ok, secoes: [s("missoes", "sim", 4), ...ok.secoes.slice(1)] }), null);
  assert.equal(lerConfigEnviada({ ...ok, secoes: [s("missoes", true, 1), ...ok.secoes.slice(1)] }), null);
  assert.equal(lerConfigEnviada({ ...ok, feeds: undefined }), null);
});

test("config: gravar preserva as outras chaves e recusa arquivo ilegível", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "config-"));
  const f = `${dir}/flow.config.json`;
  fs.writeFileSync(f, JSON.stringify({ weekStart: "mon", brave: { apps: [] } }));
  const cfg = normalizar({ secoes: [{ id: "youtube", ativa: false, largura: 3 }] });
  gravarConfig(f, cfg);
  assert.deepEqual(JSON.parse(fs.readFileSync(f, "utf8")), { weekStart: "mon", brave: cfg });
  assert.deepEqual(lerConfig(f), cfg);
  fs.writeFileSync(f, "{ quebrado");
  assert.throws(() => gravarConfig(f, cfg));
  assert.equal(fs.readFileSync(f, "utf8"), "{ quebrado");
  fs.rmSync(dir, { recursive: true });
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

test("ranking: posição só dos comparados, empates dividem, mortos não contam", () => {
  const n = (id, estado, prioridade) => ({ id, estado, extras: prioridade == null ? [] : [`prioridade: ${prioridade}`] });
  const r = rankings([n("a", "aberto", 1531), n("b", "fechado", 1469), n("c", "aberto"), n("d", "aberto", 1531), n("e", "concluido", 1900)]);
  assert.deepEqual(Object.fromEntries(r), { a: 1, d: 1, b: 4 }); // c (1500, nunca comparado) fica à frente de b, sem posição própria
});
test("Projetos: 🏅 com a posição depois do estado, trocada no lugar e sem virar tag", () => {
  const p = "- [ ] [[P/B/Kiro|Kiro]] #estudo\n- [ ] 🟢 🏅9 [[P/B/Delta|Delta]]\n- [ ] [[P/B/Novo|Novo]]";
  const r = marcarEstados(p, "P/B", { Kiro: "aberto", Delta: "fechado", Novo: "aberto" }, { Kiro: 3, Delta: 1 });
  assert.equal(r, "- [ ] 🟢 🏅3 [[P/B/Kiro|Kiro]] #estudo\n- [ ] ⚪ 🏅1 [[P/B/Delta|Delta]]\n- [ ] 🟢 [[P/B/Novo|Novo]]");
  assert.equal(marcarEstados(r, "P/B", { Kiro: "aberto", Delta: "fechado", Novo: "aberto" }, { Kiro: 3, Delta: 1 }), r);
  assert.ok(!/#\d/.test(r));
});

const PROJ = [
  "### 📋️ Sem Categoria",
  "- [ ] solta ➕ 2026-11-10",
  "- [ ] Dentista 9h ⏳ 2026-11-30",
  "- [ ] atrasada 📅 2026-11-28",
  "- [ ] futura ⏳ 2026-12-05",
  "- [ ] 🟢 [[Prática/Tarefas/Brave/Grupo|Grupo]] ⏳ 2026-11-30",
  "- [ ] ⚪ [[Prática/Tarefas/Brave/Livre|Livre]]",
  "## 🏠 Casa",
  "- [ ] 🧱 Épico",
  "\t- [ ] tirar fotos",
  "\t- [x] feita",
  "- [ ] Outro",
  "\t- [ ] tirar fotos",
  "- [ ] Datado ⏳ 2026-12-10",
  "\t- [ ] filha de datado",
  "",
].join("\n");

test("missões: folhas sem data, épicos e grupos de fora, ids estáveis e distintos", async () => {
  const { projetosJs } = await import("../fontes/missoes.mjs");
  const { semData, datadas } = projetosJs.missoes(PROJ);
  assert.deepEqual(semData.map((t) => [t.titulo, t.categoria, t.epico]), [["solta", null, null], ["tirar fotos", "Casa", "Épico"], ["tirar fotos", "Casa", "Outro"]]);
  assert.equal(new Set(semData.map((t) => t.id)).size, 3);
  assert.deepEqual(datadas.map((d) => d.titulo), ["Dentista 9h", "atrasada", "futura", "Grupo", "Datado"]);
  const id = semData[2].id;
  const agendado = projetosJs.agendarTarefa(PROJ, id, "2026-12-01");
  assert.ok(agendado.includes(`\t- [ ] tirar fotos 🆔 ${id} ⏳ 2026-12-01`));
  assert.equal(agendado.split("\n").filter((l, i) => l !== PROJ.split("\n")[i]).length, 1); // só a linha dela
  assert.equal(projetosJs.missoes(agendado).semData.length, 2);
  assert.equal(projetosJs.agendarTarefa(agendado, id, "2026-12-02").match(/⏳ 2026-12-02/g).length, 1); // troca, não soma
  assert.ok(projetosJs.agendarGrupo(PROJ, "Livre", "2026-12-03").includes("[[Prática/Tarefas/Brave/Livre|Livre]] 🆔"));
  assert.ok(projetosJs.concluirTarefaId(PROJ, semData[0].id, "2026-11-30").includes("- [x] solta ➕ 2026-11-10 🆔"));
  const grupo = projetosJs.tarefaParaGrupo(PROJ, semData[0].id, "Prática/Tarefas/Brave", "solta");
  assert.ok(grupo.includes(`- [ ] [[Prática/Tarefas/Brave/solta|solta]] ➕ 2026-11-10 🆔 ${semData[0].id}`));
  assert.equal(projetosJs.agendarTarefa(PROJ, "naoexiste", "2026-12-01"), null);
});

test("missões: tarefas no formato dos grupos, com estado próprio e 'parada desde' da criação", () => {
  const r = itensTarefas([{ id: "abc", titulo: "solta", categoria: "Casa", epico: null, criada: "2026-11-10" }, { id: "def", titulo: "nova", categoria: null, epico: "É", criada: null }],
    { abc: { prioridade: 1531, revisar: "2026-12-01", adiamentos: 1 }, def: { vistaEm: Date.UTC(2026, 10, 20) } }, Date.UTC(2026, 10, 30));
  assert.deepEqual(r.map((t) => [t.id, t.tipo, t.prioridade, t.revisar, t.adiamentos, t.tocadoEm.slice(0, 10)]), [["t-abc", "tarefa", 1531, "2026-12-01", 1, "2026-11-10"], ["t-def", "tarefa", 1500, null, 0, "2026-11-20"]]);
});

test("agenda: hoje e atrasadas, hora do texto, grupo pelo nome da nota", async () => {
  const { projetosJs } = await import("../fontes/missoes.mjs");
  const r = itensAgenda(projetosJs.missoes(PROJ).datadas, "2026-11-30", [{ arquivo: "Grupo", id: "g1" }]);
  assert.deepEqual(r.map((x) => [x.titulo, x.hora, x.atrasada, x.prazo, x.grupo]), [["Dentista 9h", "09:00", false, false, null], ["atrasada", null, true, true, null], ["Grupo", null, false, false, "g1"]]);
  assert.deepEqual(["às 14:30", "9h15 ok", "100h de curso", "2027.1", "Reunião 14h"].map(horaDoTitulo), ["14:30", "09:15", null, null, "14:00"]);
  const agenda = criarAgenda({});
  assert.equal(lerAcao(agenda, { acao: "concluir", id: "g1" }), null); // só tarefas do Projetos
});

test("rss: RSS e Atom, com entidades e CDATA", async () => {
  const rss = "<rss><channel><title>News</title><item><title><![CDATA[A &amp; B]]></title><link>https://n.org/1</link><description>&lt;p&gt;Oi&lt;/p&gt;</description></item></channel></rss>";
  assert.deepEqual(lerFeed(rss).map((i) => [i.titulo, i.url, i.resumo]), [["A & B", "https://n.org/1", "Oi"]]);
  const atom = '<feed><title>Canal</title><entry><yt:videoId>abc123def</yt:videoId><title>Vídeo</title><link rel="alternate" href="https://www.youtube.com/watch?v=abc123def"/><author><name>Canal</name></author><published>2026-11-27T08:00:00+00:00</published></entry></feed>';
  assert.deepEqual(lerFeed(atom)[0], { titulo: "Vídeo", url: "https://www.youtube.com/watch?v=abc123def", resumo: "", data: "2026-11-27T08:00:00+00:00", videoId: "abc123def", thumb: null, canal: "Canal" });
  assert.equal(await buscarNewsletter([], "2026-11-30"), null);
});

test("página de missão é aba gerenciada; outras páginas da extensão não", () => {
  assert.ok(gerenciada(`chrome-extension://${"a".repeat(32)}/quests/index.html?missao=ab12cd34`));
  assert.ok(!gerenciada(`chrome-extension://${"a".repeat(32)}/quests/index.html`));
  assert.ok(!gerenciada("chrome://newtab/"));
});
