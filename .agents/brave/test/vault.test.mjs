// Backend do vault (L5): escrita atômica com conflito, armazém do Projetos, fonte `projetos` e rotas /vault/.
// Tudo num vault temporário.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { Conflito, criarVault, gravarAtomico, mudarArquivo, versaoDe } from "../vault.mjs";
import { comCampo, comHora, criarArmazemProjetosMd, partes } from "../armazem/projetos-md.mjs";
import { criarProjetos } from "../fontes/projetos.mjs";
import { acharArquivo, criarNotas, lerLink, reescreverLinks } from "../fontes/notas.mjs";
import { lerAcao } from "../fontes/base.mjs";
import { horaDoTitulo } from "../fontes/agenda.mjs";

const PROJ = [
  "### 📋️ Sem Categoria",
  "- [ ] ⚪ [[Prática/Tarefas/Brave/Docs|Docs]]",
  "",
  "---",
  "## 💎 Obsidian",
  "- [ ] Decidir link ⏳ 2026-12-02 🆔 aaa111",
  "- [ ] 🧱 Épico #tag",
  "\t- [x] filha feita ✅ 2026-11-02",
  "\t\t- contexto da filha",
  "\t- [ ] filha aberta 🆔 bbb222",
  "- [ ] solta sem id",
  "",
  "---",
  "## 🏠 Casa",
  "- [ ] Dentista 9h 🆔 ccc333 ⏳ 2026-12-03",
  "- [ ] Lavar roupa 🔁 every week 🆔 ddd444",
  "      ",
  "---",
  "## 💰 Finanças",
  "- [ ] 🟢 🏅3 [[Prática/Tarefas/Brave/money|money]]",
  "",
].join("\n");

function vaultTemp() {
  const raiz = fs.mkdtempSync(path.join(os.tmpdir(), "flow-vault-"));
  fs.mkdirSync(path.join(raiz, "Prática", "Tarefas", "Brave"), { recursive: true });
  fs.writeFileSync(path.join(raiz, "Prática", "Projetos.md"), PROJ);
  return raiz;
}

function montar(raiz = vaultTemp()) {
  const arq = path.join(raiz, "Prática", "Projetos.md");
  const vault = criarVault(raiz);
  const notas = criarNotas({ vault });
  const armazem = criarArmazemProjetosMd({
    projetos: () => fs.readFileSync(arq, "utf8"),
    mudarProjetos: async (fn) => mudarArquivo(arq, fn),
    resolver: (l) => notas.resolver(l, "Prática/Projetos.md").caminho,
  });
  const fonte = criarProjetos({ armazem, hoje: () => "2026-12-01", ordem: path.join(raiz, "Prática", ".ordem-do-dia.json") });
  const fazer = async (corpo) => {
    const a = lerAcao(fonte, corpo);
    assert.ok(a, `ação inválida: ${JSON.stringify(corpo)}`);
    return a.fazer(a.parametros);
  };
  return { raiz, arq, vault, notas, fonte, fazer, texto: () => fs.readFileSync(arq, "utf8") };
}
const linhas = (t) => t.split("\n");
const areas = (f) => f.dados().areas;
const missao = (f, titulo) => {
  const acha = (nos) => nos.flatMap((n) => [n, ...acha(n.filhos)]);
  return areas(f).flatMap((a) => acha(a.tarefas)).find((t) => t.titulo === titulo);
};

test("vault: gravação atômica com versão, criação sem sobrescrever e refazer no conflito", () => {
  const raiz = fs.mkdtempSync(path.join(os.tmpdir(), "flow-vault-"));
  const f = path.join(raiz, "a.md");
  assert.equal(gravarAtomico(f, "um", null), versaoDe("um"));
  assert.throws(() => gravarAtomico(f, "dois", null), Conflito); // criar não sobrescreve
  assert.throws(() => gravarAtomico(f, "dois", versaoDe("outro")), (e) => e instanceof Conflito && e.atual === "um");
  gravarAtomico(f, "dois", versaoDe("um"));
  assert.equal(fs.readFileSync(f, "utf8"), "dois");
  assert.deepEqual(fs.readdirSync(raiz), ["a.md"]); // sem temporário largado
  // Outro processo grava no meio: a mudança é refeita sobre o texto novo, não perde a escrita alheia.
  let vez = 0;
  mudarArquivo(f, (t) => { if (vez++ === 0) fs.writeFileSync(f, "do obsidian"); return `${t}+serviço`; });
  assert.equal(fs.readFileSync(f, "utf8"), "do obsidian+serviço");
});

test("vault: caminhos ocultos, fora da raiz e por link simbólico são recusados", () => {
  const raiz = vaultTemp();
  const v = criarVault(raiz);
  for (const ruim of ["../x.md", "/etc/passwd", ".obsidian/app.json", "a/.git/x", "a//b.md", "a\\b.md", "./a.md"]) assert.throws(() => v.absoluto(ruim), /caminho inválido|fora do vault/);
  const fora = fs.mkdtempSync(path.join(os.tmpdir(), "flow-fora-"));
  fs.writeFileSync(path.join(fora, "s.md"), "segredo");
  fs.symlinkSync(fora, path.join(raiz, "Atalho"));
  assert.throws(() => v.absoluto("Atalho/s.md"), /fora do vault/);
  fs.mkdirSync(path.join(raiz, ".obsidian"));
  fs.writeFileSync(path.join(raiz, ".obsidian", "x.md"), "");
  assert.deepEqual(v.arquivos(), ["Prática/Projetos.md"]);
});

test("linha: partes devolvem a linha exata, campos mudam no lugar e a hora segue a agenda", () => {
  const l = "\t- [ ] 🟢 🏅2 Dentista 9h #tag ⏳ 2026-12-02 🆔 abc123  ";
  const p = partes(l);
  assert.equal(p.prefixo + p.marcas + p.descricao + p.fim, l);
  assert.equal(p.descricao, "Dentista 9h #tag");
  assert.equal(comCampo(l, "⏳", "2026-12-09"), "\t- [ ] 🟢 🏅2 Dentista 9h #tag ⏳ 2026-12-09 🆔 abc123  ");
  assert.equal(comCampo(l, "⏳", null), "\t- [ ] 🟢 🏅2 Dentista 9h #tag 🆔 abc123  ");
  assert.equal(comCampo("- [ ] a", "📅", "2026-12-09"), "- [ ] a 📅 2026-12-09");
  assert.equal(comHora("Dentista às 14:30 rápido", "09:00"), "Dentista rápido 9h");
  assert.equal(horaDoTitulo(comHora("Reunião", "14:30")), "14:30");
  assert.equal(comHora("Dentista 9h", null), "Dentista");
});

test("projetos: árvore com áreas, épicos, contagens, grupo, ranking, hora separada do texto e ids", () => {
  const { fonte } = montar();
  const d = fonte.dados();
  assert.deepEqual(d.areas.map((a) => a.titulo), ["📋️ Sem Categoria", "💎 Obsidian", "🏠 Casa", "💰 Finanças"]);
  assert.equal(d.areas[1].nome, "Obsidian");
  assert.equal(d.areas[1].emoji, "💎");
  const epico = missao(fonte, "🧱 Épico #tag");
  assert.equal(epico.epico, true);
  assert.deepEqual(epico.contagens, { total: 2, feitas: 1, abertas: 1, canceladas: 0 });
  assert.deepEqual(epico.filhos[0].filhos[0], { tarefa: false, texto: "contexto da filha", detalhes: [], filhos: [] });
  const dentista = missao(fonte, "Dentista");
  assert.equal(dentista.hora, "09:00");
  assert.equal(dentista.texto, "Dentista");
  assert.equal(dentista.agendada, "2026-12-03");
  assert.equal(dentista.provisorio, false);
  assert.equal(missao(fonte, "solta sem id").provisorio, true);
  const money = missao(fonte, "money");
  assert.deepEqual(money.grupo, { nome: "money", estado: "aberto" });
  assert.equal(money.ranking, 3);
  assert.equal(money.nota, "Prática/Tarefas/Brave/money.md");
  assert.deepEqual(d.ordem, {});
});

test("projetos: criar na área, no épico e sem área; o resto do arquivo fica byte a byte", async () => {
  const m = montar();
  let r = await m.fazer({ acao: "criar", texto: "Comprar tela", area: "Casa", agendada: "2026-12-05", hora: "14:30" });
  assert.equal(r.ok, true);
  assert.match(r.id, /^[0-9a-z]{6}$/);
  assert.equal(r.missao.hora, "14:30");
  assert.equal(r.missao.texto, "Comprar tela");
  const t = linhas(m.texto());
  const i = t.indexOf(`- [ ] Comprar tela 14h30 ➕ 2026-12-01 ⏳ 2026-12-05 🆔 ${r.id}`);
  assert.equal(t[i - 1], "- [ ] Lavar roupa 🔁 every week 🆔 ddd444"); // depois da última, antes do branco e do ---
  assert.deepEqual(t.filter((_, k) => k !== i), linhas(PROJ));

  r = await m.fazer({ acao: "criar", texto: "neta", epico: "bbb222" });
  assert.ok(m.texto().includes(`\t- [ ] filha aberta 🆔 bbb222\n\t\t- [ ] neta ➕ 2026-12-01 🆔 ${r.id}\n`));
  r = await m.fazer({ acao: "criar", texto: "sem área" });
  assert.ok(m.texto().includes(`[[Prática/Tarefas/Brave/Docs|Docs]]\n- [ ] sem área ➕ 2026-12-01 🆔 ${r.id}\n\n---`));
  assert.deepEqual(await m.fazer({ acao: "criar", texto: "x", area: "Nenhuma" }), { ok: false, motivo: "área não encontrada" });
  assert.equal(lerAcao(m.fonte, { acao: "criar", texto: "com ⏳ 2026-12-01" }), null);
});

test("projetos: sem a seção Sem Categoria, ela nasce no topo", async () => {
  const raiz = vaultTemp();
  fs.writeFileSync(path.join(raiz, "Prática", "Projetos.md"), "## 🏠 Casa\n- [ ] a\n");
  const m = montar(raiz);
  const r = await m.fazer({ acao: "criar", texto: "nova" });
  assert.equal(m.texto(), `### 📋️ Sem Categoria\n- [ ] nova ➕ 2026-12-01 🆔 ${r.id}\n\n---\n## 🏠 Casa\n- [ ] a\n`);
});

test("projetos: editar preserva hora, marcas e campos; concluir e reabrir; recorrente e grupo recusam", async () => {
  const m = montar();
  let r = await m.fazer({ acao: "editar", id: "ccc333", texto: "Dentista Dr. Silva" });
  assert.ok(m.texto().includes("- [ ] Dentista Dr. Silva 9h 🆔 ccc333 ⏳ 2026-12-03\n"));
  assert.equal(r.missao.hora, "09:00");
  r = await m.fazer({ acao: "concluir", id: "t-ccc333" });
  assert.ok(m.texto().includes("- [x] Dentista Dr. Silva 9h 🆔 ccc333 ⏳ 2026-12-03 ✅ 2026-12-01\n"));
  await m.fazer({ acao: "reabrir", id: "ccc333" });
  assert.ok(m.texto().includes("- [ ] Dentista Dr. Silva 9h 🆔 ccc333 ⏳ 2026-12-03\n"));
  assert.match((await m.fazer({ acao: "concluir", id: "ddd444" })).motivo, /recorrente/);
  const money = missao(m.fonte, "money");
  assert.match((await m.fazer({ acao: "editar", id: money.id, texto: "x" })).motivo, /grupo/);
  assert.match((await m.fazer({ acao: "excluir", id: money.id })).motivo, /grupo/);
});

test("projetos: id provisório vira 🆔 na primeira escrita e continua o mesmo depois", async () => {
  const m = montar();
  const solta = missao(m.fonte, "solta sem id");
  const r = await m.fazer({ acao: "agendar", id: solta.id, data: "2026-12-04", hora: "08:15" });
  assert.equal(r.id, solta.id);
  assert.ok(m.texto().includes(`- [ ] solta sem id 8h15 🆔 ${solta.id} ⏳ 2026-12-04\n`));
  assert.equal(r.missao.provisorio, false);
  await m.fazer({ acao: "agendar", id: solta.id, data: null, hora: null, prazo: "2026-12-10" });
  assert.ok(m.texto().includes(`- [ ] solta sem id 🆔 ${solta.id} 📅 2026-12-10\n`));
  assert.equal(lerAcao(m.fonte, { acao: "agendar", id: solta.id }), null);
  assert.equal(lerAcao(m.fonte, { acao: "agendar", id: solta.id, data: "2026-02-30" }), null);
});

test("projetos: conflito quando a tarefa mudou desde a leitura (409), nada é gravado", async () => {
  const m = montar();
  const antes = missao(m.fonte, "Decidir link");
  fs.writeFileSync(m.arq, m.texto().replace("Decidir link", "Decidir link simbólico"));
  const gravado = m.texto();
  const r = await m.fazer({ acao: "concluir", id: "aaa111", versao: antes.versao });
  assert.equal(r.conflito, true);
  assert.equal(r.missao.titulo, "Decidir link simbólico");
  assert.equal(m.texto(), gravado);
  assert.equal((await m.fazer({ acao: "concluir", id: "aaa111", versao: r.missao.versao })).ok, true);
});

test("projetos: mover entre áreas e para épico reindenta a subárvore; reordenar; excluir", async () => {
  const m = montar();
  const epico = missao(m.fonte, "🧱 Épico #tag");
  await m.fazer({ acao: "mover", id: epico.id, area: "🏠 Casa" });
  const t = m.texto();
  assert.ok(t.includes("- [ ] Lavar roupa 🔁 every week 🆔 ddd444\n- [ ] 🧱 Épico #tag 🆔 "));
  assert.ok(t.includes("\t- [x] filha feita ✅ 2026-11-02\n\t\t- contexto da filha\n\t- [ ] filha aberta 🆔 bbb222\n      \n---\n## 💰"));
  await m.fazer({ acao: "mover", id: "aaa111", epico: "bbb222" });
  assert.ok(m.texto().includes("\t- [ ] filha aberta 🆔 bbb222\n\t\t- [ ] Decidir link ⏳ 2026-12-02 🆔 aaa111\n"));
  assert.match((await m.fazer({ acao: "mover", id: "bbb222", epico: "aaa111" })).motivo, /dentro dela mesma/);
  await m.fazer({ acao: "reordenar", id: "aaa111", antes: "ccc333" });
  assert.ok(m.texto().includes("## 🏠 Casa\n- [ ] Decidir link ⏳ 2026-12-02 🆔 aaa111\n- [ ] Dentista 9h"));
  assert.equal(lerAcao(m.fonte, { acao: "mover", id: "aaa111", area: "Casa", epico: "bbb222" }), null);
  await m.fazer({ acao: "excluir", id: "aaa111" });
  assert.ok(!m.texto().includes("aaa111"));
});

test("projetos: ordem do dia no arquivo do Painel, com ids fixados e dias velhos podados", async () => {
  const m = montar();
  fs.writeFileSync(path.join(m.raiz, "Prática", ".ordem-do-dia.json"), JSON.stringify({ "2026-10-01": ["x"], "2026-11-30": ["y"] }));
  const solta = missao(m.fonte, "solta sem id");
  const r = await m.fazer({ acao: "ordem", data: "2026-12-02", ids: ["ccc333", solta.id] });
  assert.deepEqual(r, { ok: true, ids: ["ccc333", solta.id] });
  assert.ok(m.texto().includes(`- [ ] solta sem id 🆔 ${solta.id}`));
  assert.deepEqual(m.fonte.dados().ordem, { "2026-11-30": ["y"], "2026-12-02": ["ccc333", solta.id] });
  assert.equal((await m.fazer({ acao: "ordem", data: "2026-12-02", ids: ["naoexiste"] })).ok, false);
});

test("notas: resolver wikilink, embed, link Markdown e onde nasce a nota nova", () => {
  const todos = ["Prática/Projetos.md", "Recursos/Saúde.md", "Prática/Saúde.md", "Recursos/img/a b.png", "Matrícula 2027.1.md"];
  assert.equal(acharArquivo(todos, "Saúde", "Prática/Projetos.md"), "Prática/Saúde.md"); // mesma pasta primeiro
  assert.equal(acharArquivo(todos, "Saúde", "x.md"), "Prática/Saúde.md"); // caminho mais curto empata: alfabética
  assert.equal(acharArquivo(todos, "Recursos/Saúde"), "Recursos/Saúde.md");
  assert.equal(acharArquivo(todos, "saúde.md", "Recursos/x.md"), "Recursos/Saúde.md");
  assert.equal(acharArquivo(todos, "Matrícula 2027.1"), "Matrícula 2027.1.md");
  assert.equal(acharArquivo(todos, "./img/a b.png", "Recursos/n.md"), "Recursos/img/a b.png");
  assert.deepEqual(lerLink("![[Saúde#Exames|ver]]"), { alvo: "Saúde", secao: "Exames", wiki: true });
  assert.deepEqual(lerLink("[x](img/a%20b.png)"), { alvo: "img/a b.png", secao: null, wiki: false });

  const raiz = vaultTemp();
  fs.mkdirSync(path.join(raiz, ".obsidian"));
  fs.writeFileSync(path.join(raiz, ".obsidian", "app.json"), JSON.stringify({ newFileLocation: "current" }));
  const n = criarNotas({ vault: criarVault(raiz) });
  assert.deepEqual(n.resolver("[[Projetos]]", "x.md"), { caminho: "Prática/Projetos.md", tipo: "nota", existe: true, secao: null, novo: null });
  assert.equal(n.resolver("[[Nova]]", "Prática/Projetos.md").novo, "Prática/Nova.md");
});

test("notas: renomear atualiza wikilinks e links Markdown no mesmo estilo, inclusive os relativos da própria nota", () => {
  const todos = ["A/Velha.md", "A/img.png", "B/Outra.md", "Projetos.md"];
  const r = reescreverLinks("ver [[Velha]], [[A/Velha#Sec|alias]], ![[Velha]] e [x](A/Velha.md) e [[Outra]]", { todos, de: "A/Velha.md", para: "C/Nova.md", fonteAntes: "Projetos.md", fonteDepois: "Projetos.md" });
  assert.equal(r.texto, "ver [[Nova]], [[C/Nova#Sec|alias]], ![[Nova]] e [x](C/Nova.md) e [[Outra]]");
  assert.equal(r.links, 4);
  const propria = reescreverLinks("![img](img.png) e [o](<../B/Outra.md>)", { todos, de: "A/Velha.md", para: "C/Nova.md", fonteAntes: "A/Velha.md", fonteDepois: "C/Nova.md" });
  assert.equal(propria.texto, "![img](../A/img.png) e [o](<../B/Outra.md>)");
});

test("rotas /vault/: árvore, ler, gravar com conflito, criar, renomear, buscar, anexo", async () => {
  const raiz = vaultTemp();
  fs.mkdirSync(path.join(raiz, "Recursos"));
  fs.writeFileSync(path.join(raiz, "Recursos", "Saúde.md"), "# Saúde\nExame de sangue em dezembro\n");
  fs.writeFileSync(path.join(raiz, "Recursos", "foto.png"), Buffer.from([137, 80, 78, 71]));
  fs.writeFileSync(path.join(raiz, "Prática", "Painel.md"), "ver [[Saúde]]\n");
  fs.mkdirSync(path.join(raiz, ".git"));
  const n = criarNotas({ vault: criarVault(raiz) });
  const ir = (metodo, url, corpo) => n.atender(metodo, url, async () => corpo);

  const arv = (await ir("GET", "/vault/arvore")).corpo.itens;
  assert.deepEqual(arv.map((x) => [x.nome, x.tipo]), [["Prática", "pasta"], ["Recursos", "pasta"]]);
  assert.deepEqual(arv[1].filhos.map((x) => [x.nome, x.tipo]), [["foto.png", "anexo"], ["Saúde.md", "nota"]]);

  const lida = (await ir("GET", `/vault/nota?caminho=${encodeURIComponent("Recursos/Saúde.md")}`)).corpo;
  assert.equal(lida.texto, "# Saúde\nExame de sangue em dezembro\n");
  let r = await ir("POST", "/vault/nota", { caminho: "Recursos/Saúde.md", texto: "novo", versao: lida.versao });
  assert.equal(r.status, 200);
  r = await ir("POST", "/vault/nota", { caminho: "Recursos/Saúde.md", texto: "de novo", versao: lida.versao });
  assert.equal(r.status, 409);
  assert.equal(r.corpo.texto, "novo");
  assert.equal((await ir("POST", "/vault/nota", { caminho: "Recursos/Saúde.md", texto: "x", versao: null })).status, 409);
  assert.equal((await ir("POST", "/vault/nota", { caminho: "Novas/Ideia.md", texto: "acao rapida", versao: null })).status, 200);
  assert.equal((await ir("POST", "/vault/nota", { caminho: ".obsidian/x.md", texto: "", versao: null })).status, 400);
  assert.equal((await ir("GET", "/vault/nota?caminho=..%2Fx.md")).status, 400);

  r = await ir("POST", "/vault/renomear", { de: "Recursos/Saúde.md", para: "Recursos/Saúde e exames" });
  assert.deepEqual(r.corpo, { ok: true, caminho: "Recursos/Saúde e exames.md", links: 1 });
  assert.equal(fs.readFileSync(path.join(raiz, "Prática", "Painel.md"), "utf8"), "ver [[Saúde e exames]]\n");
  assert.equal((await ir("POST", "/vault/renomear", { de: "Novas/Ideia.md", para: "Recursos/Saúde e exames.md" })).status, 409);

  const busca = (await ir("GET", "/vault/busca?q=AÇÃO")).corpo.resultados;
  assert.deepEqual(busca.map((x) => x.caminho), ["Novas/Ideia.md"]);
  assert.deepEqual(busca[0].trechos, [{ linha: 1, texto: "acao rapida" }]);
  assert.equal((await ir("GET", "/vault/busca?q=saude")).corpo.resultados[0].caminho, "Recursos/Saúde e exames.md");

  const anexo = await ir("GET", "/vault/anexo?caminho=Recursos/foto.png");
  assert.equal(anexo.tipo, "image/png");
  assert.equal(anexo.arquivo.length, 4);
  assert.equal((await ir("GET", "/vault/anexo?caminho=Recursos/Saúde e exames.md")).status, 400);
  assert.equal((await ir("GET", "/vault/resolver?link=%5B%5Bfoto.png%5D%5D&de=Prática/Painel.md")).corpo.caminho, "Recursos/foto.png");
});

test("rotas /vault/: ordem livre, mover entre pastas com links e proteção de caminho", async () => {
  const raiz = vaultTemp();
  const R = (...p) => path.join(raiz, "Recursos", ...p);
  fs.mkdirSync(R("A"), { recursive: true });
  fs.mkdirSync(R("B"));
  fs.mkdirSync(R("Vazia"));
  fs.writeFileSync(R("A", "x.md"), "x\n");
  fs.writeFileSync(R("A", "y.md"), "ver [[Raiz]]\n");
  fs.writeFileSync(R("Raiz.md"), "link [[A/x]] e [o](A/y.md)\n");
  const n = criarNotas({ vault: criarVault(raiz) });
  const ir = (metodo, url, corpo) => n.atender(metodo, url, async () => corpo);
  const nomes = async (rel) => {
    let itens = (await ir("GET", "/vault/arvore")).corpo.itens;
    let acc = "";
    for (const parte of rel.split("/")) { acc = acc ? `${acc}/${parte}` : parte; itens = itens.find((i) => i.caminho === acc).filhos; }
    return itens.map((i) => i.nome);
  };

  // Só a ordem: Raiz.md antes das pastas; o resto continua pela regra de sempre.
  let r = await ir("POST", "/vault/mover", { de: "Recursos/Raiz.md", pasta: "Recursos", ordem: ["Raiz.md", "B", "A"] });
  assert.equal(r.status, 200);
  assert.deepEqual(await nomes("Recursos"), ["Raiz.md", "B", "A", "Vazia"]);
  assert.equal(JSON.parse(fs.readFileSync(R(".ordem-notas.json"), "utf8")).Recursos[0], "Raiz.md");

  // Nota para outra pasta: links atualizados e a ordem das duas pastas acompanha.
  r = await ir("POST", "/vault/mover", { de: "Recursos/A/x.md", pasta: "Recursos/B", ordem: ["x.md"] });
  assert.deepEqual(r.corpo, { ok: true, caminho: "Recursos/B/x.md", links: 1 });
  assert.equal(fs.readFileSync(R("Raiz.md"), "utf8"), "link [[Recursos/B/x]] e [o](A/y.md)\n");
  assert.equal(fs.existsSync(R("A", "x.md")), false);

  // Pasta inteira (com nota dentro) e pasta vazia.
  r = await ir("POST", "/vault/mover", { de: "Recursos/A", pasta: "Recursos/B", ordem: ["x.md", "A"] });
  assert.equal(r.status, 200);
  assert.equal(fs.readFileSync(R("Raiz.md"), "utf8"), "link [[Recursos/B/x]] e [o](Recursos/B/A/y.md)\n");
  assert.equal(fs.readFileSync(R("B", "A", "y.md"), "utf8"), "ver [[Raiz]]\n");
  assert.equal(fs.existsSync(R("A")), false);
  r = await ir("POST", "/vault/mover", { de: "Recursos/Vazia", pasta: "Recursos/B", ordem: ["x.md", "A", "Vazia"] });
  assert.equal(r.status, 200);
  assert.equal(fs.statSync(R("B", "Vazia")).isDirectory(), true);
  assert.deepEqual(await nomes("Recursos/B"), ["x.md", "A", "Vazia"]);

  // Renomear uma nota mantém o lugar dela na ordem.
  await ir("POST", "/vault/renomear", { de: "Recursos/B/x.md", para: "Recursos/B/z" });
  assert.deepEqual(await nomes("Recursos/B"), ["z.md", "A", "Vazia"]);

  // Recusas: conflito de nome, pasta dentro dela mesma, destino que não existe, ocultos e fora do vault.
  fs.writeFileSync(R("Raiz2.md"), "");
  fs.writeFileSync(R("B", "Raiz2.md"), "");
  assert.equal((await ir("POST", "/vault/mover", { de: "Recursos/Raiz2.md", pasta: "Recursos/B", ordem: ["Raiz2.md"] })).status, 409);
  assert.equal((await ir("POST", "/vault/mover", { de: "Recursos/B", pasta: "Recursos/B/A", ordem: ["B"] })).status, 400);
  assert.equal((await ir("POST", "/vault/mover", { de: "Recursos/B", pasta: "Recursos/Nada", ordem: ["B"] })).status, 404);
  assert.equal((await ir("POST", "/vault/mover", { de: "../fora.md", pasta: "Recursos", ordem: [] })).status, 400);
  assert.equal((await ir("POST", "/vault/mover", { de: "Recursos/Raiz.md", pasta: "Recursos", ordem: ["../x"] })).status, 400);
  assert.equal((await ir("POST", "/vault/mover", { de: "Recursos/Raiz.md", pasta: ".git", ordem: [] })).status, 400);
  assert.equal((await ir("POST", "/vault/mover", { de: "Recursos/Raiz.md", pasta: "Recursos", ordem: [".x"] })).status, 400);
});

test("rotas /vault/: texto cru, PDF para a barra de endereço e tarefas que linkam a nota", async () => {
  const raiz = vaultTemp();
  fs.mkdirSync(path.join(raiz, "Recursos"));
  fs.writeFileSync(path.join(raiz, "Recursos", "dados.csv"), "a,b\n1,2\n");
  fs.writeFileSync(path.join(raiz, "Recursos", "bin.dat"), Buffer.from([1, 0, 2]));
  fs.writeFileSync(path.join(raiz, "Recursos", "Doc.pdf"), Buffer.from("%PDF-1.4"));
  fs.writeFileSync(path.join(raiz, "Recursos", "Ideia.md"), "# Ideia\n");
  fs.writeFileSync(path.join(raiz, "Recursos", "Outra.md"), "");
  const tarefas = [
    { id: "t1", texto: "ler [[Ideia]] hoje", titulo: "ler Ideia hoje", feita: false, area: "Casa" },
    { id: "t2", texto: "ver [a](Recursos/Ideia.md#x) e [[Outra]]", titulo: "ver", feita: true, area: "Casa" },
    { id: "t3", texto: "nada a ver https://exemplo.org/Ideia.md", titulo: "nada", feita: false },
  ];
  const n = criarNotas({ vault: criarVault(raiz), tarefas: async () => tarefas });
  const ir = (metodo, url) => n.atender(metodo, url, async () => null);

  assert.equal((await ir("GET", "/vault/texto?caminho=Recursos/dados.csv")).corpo.texto, "a,b\n1,2\n");
  assert.equal((await ir("GET", "/vault/texto?caminho=Recursos/bin.dat")).status, 415);
  assert.equal((await ir("GET", "/vault/texto?caminho=Recursos/Ideia.md")).status, 400);
  assert.equal((await ir("GET", "/vault/texto?caminho=Recursos/nada.txt")).status, 404);
  assert.equal((await ir("GET", "/vault/texto?caminho=..%2Fx.txt")).status, 400);
  assert.equal((await ir("GET", "/vault/texto?caminho=.git%2Fconfig")).status, 400);

  const pdf = await ir("GET", "/vault/pdf?caminho=Recursos/Doc.pdf");
  assert.equal(pdf.status, 200);
  assert.equal(pdf.tipo, "application/pdf");
  assert.equal(pdf.pagina, true);
  assert.equal((await ir("GET", "/vault/pdf?caminho=Recursos/dados.csv")).status, 400);
  assert.equal((await ir("GET", "/vault/pdf?caminho=..%2Fx.pdf")).status, 400);
  assert.equal((await ir("GET", "/vault/pdf?caminho=Recursos/Falta.pdf")).status, 404);

  const t = async (c) => (await ir("GET", `/vault/tarefas?caminho=${encodeURIComponent(c)}`)).corpo.tarefas.map((x) => x.id);
  assert.deepEqual(await t("Recursos/Ideia.md"), ["t1", "t2"]);
  assert.deepEqual(await t("Recursos/Outra.md"), ["t2"]);
  assert.deepEqual(await t("Recursos/dados.csv"), []);
  assert.equal((await ir("GET", "/vault/tarefas?caminho=..%2Fx.md")).status, 400);
  assert.equal((await ir("GET", "/vault/tarefas")).status, 400);
});
