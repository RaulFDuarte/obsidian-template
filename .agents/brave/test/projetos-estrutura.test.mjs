// Armazém do Projetos: subníveis, ordem das áreas, criar, agrupar, promover, arquivar, apagar do Arquivo e
// desfazer. Sempre em vaults temporários, nunca no Prática/Projetos.md de verdade.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { mudarArquivo } from "../vault.mjs";
import { merge3 } from "../armazem/desfazer.mjs";
import { criarArmazemProjetosMd } from "../armazem/projetos-md.mjs";
import { criarProjetos } from "../fontes/projetos.mjs";
import { lerAcao } from "../fontes/base.mjs";

const PROJ = [
  "### 📋️ Sem Categoria",
  "- [ ] solta",
  "",
  "---",
  "## 🖥️ Escritório",
  "- [ ] encaminhar itens 🆔 aaa111",
  "- [ ] gabinete 🆔 bbb222",
  "\t- [ ] mesa 🆔 mmm111",
  "- [ ] outro 🆔 ccc333",
  "",
  "---",
  "## 🏠 Casa",
  "- [x] lavar ✅ 2026-11-01",
  "- [x] pai ✅ 2026-11-01",
  "\t- [x] filho ✅ 2026-11-01",
  "",
  "---",
  "## 💰 Finanças",
  "- [ ] pagar 🆔 ddd444",
  "",
].join("\n");

const ARQ = ["### 📋️ Sem Categoria", "- [x] velha ✅ 2026-11-01", "", "---", "## 🏠 Casa", "- [x] antiga ✅ 2026-10-01", ""].join("\n");

function montar({ proj = PROJ, arq = ARQ } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "flow-estrutura-"));
  const P = path.join(dir, "Projetos.md"), H = path.join(dir, "Arquivo.md");
  fs.writeFileSync(P, proj);
  fs.writeFileSync(H, arq);
  const armazem = criarArmazemProjetosMd({
    projetos: () => fs.readFileSync(P, "utf8"),
    mudarProjetos: async (fn) => mudarArquivo(P, fn),
    historico: () => fs.readFileSync(H, "utf8"),
    mudarHistorico: async (fn) => mudarArquivo(H, fn),
  });
  const fonte = criarProjetos({ armazem, hoje: () => "2026-12-02", ordem: path.join(dir, "ordem.json") });
  const fazer = async (corpo) => {
    const a = lerAcao(fonte, corpo);
    assert.ok(a, `ação inválida: ${JSON.stringify(corpo)}`);
    return a.fazer(a.parametros);
  };
  return { armazem, fonte, fazer, P, H, proj: () => fs.readFileSync(P, "utf8"), arq: () => fs.readFileSync(H, "utf8") };
}
const HOJE = "2026-12-02";
const titulos = (t) => t.split("\n").filter((l) => l.startsWith("#"));

test("subníveis: Shift+→ põe a tarefa dentro da de cima e Shift+← sobe um nível", async () => {
  const m = montar();
  let r = await m.armazem.mudar("bbb222", null, { tipo: "mover", destino: { epico: "aaa111" } }, HOJE);
  assert.equal(r.ok, true);
  assert.ok(m.proj().includes("- [ ] encaminhar itens 🆔 aaa111\n\t- [ ] gabinete 🆔 bbb222\n\t\t- [ ] mesa 🆔 mmm111\n- [ ] outro"));
  // Volta um nível: depois do pai, no nível do pai (as subtarefas vão junto).
  r = await m.armazem.mudar("bbb222", null, { tipo: "mover", destino: { depois: "aaa111" } }, HOJE);
  assert.equal(r.ok, true);
  assert.equal(m.proj(), PROJ.replace("- [ ] gabinete 🆔 bbb222\n\t- [ ] mesa 🆔 mmm111\n", "").replace("- [ ] outro", "- [ ] gabinete 🆔 bbb222\n\t- [ ] mesa 🆔 mmm111\n- [ ] outro"));
  // Para dentro de si mesma não dá.
  r = await m.armazem.mudar("bbb222", null, { tipo: "mover", destino: { epico: "mmm111" } }, HOJE);
  assert.equal(r.ok, false);
});

test("ordenar áreas: o separador fica na posição, não na área; some a repetição", async () => {
  const m = montar();
  const r = await m.fazer({ acao: "ordenarArea", area: "💰 Finanças", antes: "🖥️ Escritório" });
  assert.equal(r.ok, true);
  assert.deepEqual(titulos(m.proj()), ["### 📋️ Sem Categoria", "## 💰 Finanças", "## 🖥️ Escritório", "## 🏠 Casa"]);
  assert.equal(m.proj(), [
    "### 📋️ Sem Categoria", "- [ ] solta", "", "---",
    "## 💰 Finanças", "- [ ] pagar 🆔 ddd444", "", "---",
    "## 🖥️ Escritório", "- [ ] encaminhar itens 🆔 aaa111", "- [ ] gabinete 🆔 bbb222", "\t- [ ] mesa 🆔 mmm111", "- [ ] outro 🆔 ccc333", "", "---",
    "## 🏠 Casa", "- [x] lavar ✅ 2026-11-01", "- [x] pai ✅ 2026-11-01", "\t- [x] filho ✅ 2026-11-01", "",
  ].join("\n"));
  // A última para o fim e de volta: o arquivo termina como começou.
  await m.fazer({ acao: "ordenarArea", area: "🖥️ Escritório", depois: "🏠 Casa" });
  assert.deepEqual(titulos(m.proj()), ["### 📋️ Sem Categoria", "## 💰 Finanças", "## 🏠 Casa", "## 🖥️ Escritório"]);
  assert.ok(m.proj().endsWith("- [ ] outro 🆔 ccc333\n"));
  assert.ok(!m.proj().includes("---\n\n---"));
  assert.deepEqual(await m.fazer({ acao: "ordenarArea", area: "Nada", antes: "🏠 Casa" }), { ok: false, motivo: "projeto não encontrado" });
});

test("projeto novo entra no fim, com separador, e não repete nome", async () => {
  const m = montar();
  assert.equal((await m.fazer({ acao: "criarArea", titulo: "🧪 Novo" })).ok, true);
  assert.ok(m.proj().endsWith("- [ ] pagar 🆔 ddd444\n\n---\n## 🧪 Novo\n"));
  assert.deepEqual(await m.fazer({ acao: "criarArea", titulo: "Novo" }), { ok: false, motivo: "já existe um projeto com esse nome" });
  assert.equal(lerAcao(m.fonte, { acao: "criarArea", titulo: "# virou nível" }), null);
  assert.equal(lerAcao(m.fonte, { acao: "criarArea", titulo: "duas\nlinhas" }), null);
});

test("agrupar: os projetos viram tarefas de um projeto novo, com as tarefas deles como subtarefas", async () => {
  const m = montar();
  const r = await m.fazer({ acao: "agrupar", areas: ["🏠 Casa", "🖥️ Escritório"], titulo: "Meu grupo" });
  assert.equal(r.ok, true);
  const t = m.proj().split("\n");
  assert.deepEqual(titulos(m.proj()), ["### 📋️ Sem Categoria", "## Meu grupo", "## 💰 Finanças"].slice(0, 2).concat(["## 💰 Finanças"]));
  const i = t.indexOf("## Meu grupo");
  assert.match(t[i + 1], /^- \[ \] 🖥️ Escritório ➕ 2026-12-02 🆔 \w{6}$/);
  assert.deepEqual(t.slice(i + 2, i + 7), ["\t- [ ] encaminhar itens 🆔 aaa111", "\t- [ ] gabinete 🆔 bbb222", "\t\t- [ ] mesa 🆔 mmm111", "\t- [ ] outro 🆔 ccc333", t[i + 6]]);
  assert.match(t[i + 6], /^- \[x\] 🏠 Casa ➕ 2026-12-02 🆔 \w{6} ✅ 2026-12-02$/); // concluído: o projeto todo estava feito
  assert.deepEqual(t.slice(i + 7, i + 10), ["\t- [x] lavar ✅ 2026-11-01", "\t- [x] pai ✅ 2026-11-01", "\t\t- [x] filho ✅ 2026-11-01"]);
  assert.deepEqual(t.slice(i + 10, i + 13), ["", "---", "## 💰 Finanças"]);
  assert.deepEqual(await m.fazer({ acao: "agrupar", areas: ["💰 Finanças"], titulo: "Meu grupo" }), { ok: false, motivo: "já existe um projeto com esse nome" });
});

test("promover: a tarefa vira projeto depois do dela, e as subtarefas viram tarefas", async () => {
  const m = montar();
  const r = await m.fazer({ acao: "promover", id: "bbb222" });
  assert.equal(r.ok, true);
  assert.ok(m.proj().includes("- [ ] outro 🆔 ccc333\n\n---\n## gabinete\n- [ ] mesa 🆔 mmm111\n\n---\n## 🏠 Casa"));
  assert.ok(!m.proj().includes("- [ ] gabinete"));
  assert.deepEqual(await m.fazer({ acao: "promover", id: "zzz999" }), { ok: false, motivo: "tarefa não encontrada" });
  const c = await m.fazer({ acao: "promover", id: "aaa111", versao: "0123456789" });
  assert.equal(c.conflito, true);
});

test("arquivar: o projeto concluído vai para o Arquivo, no mesmo título, e sai do Projetos", async () => {
  const m = montar();
  const r = await m.fazer({ acao: "arquivarArea", area: "🏠 Casa" });
  assert.equal(r.ok, true);
  assert.deepEqual(titulos(m.proj()), ["### 📋️ Sem Categoria", "## 🖥️ Escritório", "## 💰 Finanças"]);
  assert.ok(m.proj().includes("- [ ] outro 🆔 ccc333\n\n---\n## 💰 Finanças"));
  assert.equal(m.arq(), [
    "### 📋️ Sem Categoria", "- [x] velha ✅ 2026-11-01", "", "---",
    "## 🏠 Casa", "- [x] antiga ✅ 2026-10-01", "- [x] lavar ✅ 2026-11-01", "- [x] pai ✅ 2026-11-01", "\t- [x] filho ✅ 2026-11-01", "",
  ].join("\n"));
  // Sem o título no Arquivo, a seção nasce no fim, com separador.
  await m.fazer({ acao: "criarArea", titulo: "🎸 Música" });
  await m.fazer({ acao: "criar", texto: "afinar", area: "🎸 Música" });
  await m.fazer({ acao: "concluir", id: m.fonte.dados().areas.find((a) => a.nome === "Música").tarefas[0].id });
  assert.equal((await m.fazer({ acao: "arquivarArea", area: "🎸 Música" })).ok, true);
  assert.match(m.arq(), /- \[x\] filho ✅ 2026-11-01\n\n---\n## 🎸 Música\n- \[x\] afinar .* ✅ 2026-12-02\n$/);
  // O Arquivo se lê como o Projetos.
  const arvore = m.fonte.dados(new URLSearchParams("arquivo=1"));
  assert.deepEqual(arvore.areas.map((a) => a.nome), ["Sem Categoria", "Casa", "Música"]);
  assert.equal(arvore.areas[1].tarefas.length, 3);
});

test("arquivar recusa projeto com tarefa aberta, vazio ou com grupo vivo do Brave", async () => {
  const m = montar({ proj: `${PROJ}\n---\n## 🐾 Pets\n- [x] [[Prática/Tarefas/Brave/Cão|Cão]] ✅ 2026-11-01\n\n---\n## 🕳️ Vazio\n` });
  assert.deepEqual(await m.fazer({ acao: "arquivarArea", area: "🖥️ Escritório" }), { ok: false, motivo: "ainda há tarefas abertas neste projeto" });
  assert.deepEqual(await m.fazer({ acao: "arquivarArea", area: "🐾 Pets" }), { ok: false, motivo: "há grupos do Brave ainda abertos neste projeto" });
  assert.deepEqual(await m.fazer({ acao: "arquivarArea", area: "🕳️ Vazio" }), { ok: false, motivo: "o projeto não tem tarefas" });
  assert.equal(m.arq(), ARQ);
});

test("apagar do Arquivo: uma tarefa ou o projeto inteiro", async () => {
  const m = montar();
  const arvore = m.fonte.dados(new URLSearchParams("arquivo=1"));
  const antiga = arvore.areas[1].tarefas[0];
  assert.equal((await m.fazer({ acao: "apagarArquivo", id: antiga.id, versao: antiga.versao })).ok, true);
  assert.ok(!m.arq().includes("antiga"));
  assert.equal((await m.fazer({ acao: "apagarArquivo", area: "🏠 Casa" })).ok, true);
  assert.equal(m.arq(), "### 📋️ Sem Categoria\n- [x] velha ✅ 2026-11-01\n");
  assert.equal(lerAcao(m.fonte, { acao: "apagarArquivo", area: "" }), null); // o grupo sem título não se apaga
  assert.equal(m.proj(), PROJ); // o Projetos nunca é tocado
});

test("desfazer: devolve cada ação estrutural, nos dois arquivos, e só a última", async () => {
  const m = montar();
  const feitas = [
    { acao: "ordenarArea", area: "💰 Finanças", antes: "🖥️ Escritório" },
    { acao: "criarArea", titulo: "Novo" },
    { acao: "agrupar", areas: ["🏠 Casa", "💰 Finanças"], titulo: "G" },
    { acao: "promover", id: "bbb222" },
    { acao: "arquivarArea", area: "🏠 Casa" },
    { acao: "mover", id: "bbb222", epico: "aaa111" },
    { acao: "excluir", id: "ccc333" },
  ];
  for (const f of feitas) {
    const [proj, arq] = [m.proj(), m.arq()];
    const r = await m.fazer(f);
    assert.equal(r.ok, true, JSON.stringify(f));
    assert.ok(r.desfazer?.token, JSON.stringify(f));
    assert.notEqual(m.proj() + m.arq(), proj + arq);
    assert.deepEqual(await m.fazer({ acao: "desfazer", token: r.desfazer.token }), { ok: true });
    assert.equal(m.proj(), proj, JSON.stringify(f));
    assert.equal(m.arq(), arq, JSON.stringify(f));
    assert.equal((await m.fazer({ acao: "desfazer", token: r.desfazer.token })).ok, false); // já desfeito
  }
  const a = await m.fazer({ acao: "criarArea", titulo: "A" });
  await m.fazer({ acao: "criarArea", titulo: "B" });
  assert.deepEqual(await m.fazer({ acao: "desfazer", token: a.desfazer.token }), { ok: false, motivo: "não há mais o que desfazer" });
  const apagar = await m.fazer({ acao: "apagarArquivo", area: "🏠 Casa" });
  assert.equal((await m.fazer({ acao: "desfazer", token: apagar.desfazer.token })).ok, true);
  assert.ok(m.arq().includes("antiga"));
});

test("desfazer convive com escrita de fora em outra linha e recusa na mesma", async () => {
  const m = montar();
  const r = await m.fazer({ acao: "ordenarArea", area: "💰 Finanças", antes: "🖥️ Escritório" });
  // O ciclo do serviço (ou o Obsidian) marca outra tarefa no meio.
  fs.writeFileSync(m.P, m.proj().replace("- [ ] solta", "- [ ] solta 🟢"));
  assert.deepEqual(await m.fazer({ acao: "desfazer", token: r.desfazer.token }), { ok: true });
  assert.equal(m.proj(), PROJ.replace("- [ ] solta", "- [ ] solta 🟢"));
  const e = await m.fazer({ acao: "excluir", id: "ccc333" });
  fs.writeFileSync(m.P, m.proj().replace("- [ ] pagar 🆔 ddd444", "- [ ] pagar tudo 🆔 ddd444").replace("- [ ] outro 🆔 ccc333\n", ""));
  const antes = m.proj();
  assert.equal((await m.fazer({ acao: "desfazer", token: e.desfazer.token })).ok, true); // linhas diferentes: junta
  assert.ok(m.proj().includes("- [ ] outro 🆔 ccc333") && m.proj().includes("pagar tudo"));
  const d = await m.fazer({ acao: "excluir", id: "ddd444" });
  fs.writeFileSync(m.P, `- [ ] intrusa\n${m.proj()}`);
  assert.equal((await m.fazer({ acao: "desfazer", token: d.desfazer.token })).ok, true);
  assert.ok(m.proj().includes("pagar tudo") && m.proj().includes("intrusa"));
  assert.notEqual(m.proj(), antes);
});

test("merge3: junta mudanças em linhas diferentes e recusa na mesma", () => {
  assert.deepEqual(merge3("a\nb\nc", "A\nb\nc", "a\nb\nC"), { limpo: true, texto: "A\nb\nC" });
  assert.equal(merge3("a\nb\nc", "A\nb\nc", "X\nb\nc").limpo, false);
  assert.deepEqual(merge3("a\nb", "a\nb", "a\nb\nc"), { limpo: true, texto: "a\nb\nc" });
});

test("a fonte valida as ações de projetos", () => {
  const { fonte } = montar();
  for (const ruim of [
    { acao: "ordenarArea", area: "x" },
    { acao: "ordenarArea", area: "x", antes: "a", depois: "b" },
    { acao: "agrupar", areas: [], titulo: "t" },
    { acao: "agrupar", areas: ["a"], titulo: "" },
    { acao: "arquivarArea" },
    { acao: "apagarArquivo" },
    { acao: "desfazer", token: "../x" },
  ]) assert.equal(lerAcao(fonte, ruim), null, JSON.stringify(ruim));
});

test("progresso: concluídas do Arquivo e do Projetos sobre o total dos dois", () => {
  const { armazem } = montar();
  const por = Object.fromEntries(armazem.arvore().areas.map((a) => [a.nome, a.progresso]));
  assert.deepEqual(por["Casa"], { feitas: 4, total: 4 }); // lavar, pai, filho + antiga (Arquivo)
  assert.deepEqual(por["Escritório"], { feitas: 0, total: 4 });
  assert.deepEqual(por["Sem Categoria"], { feitas: 1, total: 2 }); // velha (Arquivo) em solta
  assert.deepEqual(por["Finanças"], { feitas: 0, total: 1 });
});

test("progresso: sem Arquivo vale só o Projetos", () => {
  const { armazem } = montar({ arq: "" });
  assert.deepEqual(armazem.arvore().areas.find((a) => a.nome === "Casa").progresso, { feitas: 3, total: 3 });
});

test("progresso: tarefas canceladas não entram no total", () => {
  const { armazem } = montar({ proj: "## Casa\n- [x] a ✅ 2026-11-01\n- [-] b\n- [ ] c\n", arq: "## Casa\n- [-] velha\n- [x] z ✅ 2026-10-01\n" });
  assert.deepEqual(armazem.arvore().areas.find((a) => a.nome === "Casa").progresso, { feitas: 2, total: 3 });
});

test("progresso: concluir uma tarefa sobe a contagem", async () => {
  const { armazem, fazer } = montar();
  await fazer({ acao: "concluir", id: "aaa111" });
  assert.deepEqual(armazem.arvore().areas.find((a) => a.nome === "Escritório").progresso, { feitas: 1, total: 4 });
});
