// Sincronia git: só repositórios temporários (um remoto bare e dois clones, PC e celular). Nunca toca o vault real.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { juntarProjetos } from "../armazem/projetos-juntar.mjs";
import { criarSincronia, nomeDeConflito, qrSvg, urlHttps } from "../sincronia.mjs";

const TOKEN = "github_pat_SEGREDO1234567890";
const git = (cwd, ...args) => execFileSync("git", args, { cwd, encoding: "utf8", env: { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_SYSTEM: "/dev/null" } });
const silencio = { log() {}, error() {} };

function cenario({ comToken = true } = {}) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "flow-sync-"));
  const remoto = path.join(base, "remoto.git");
  git(base, "init", "-q", "--bare", "-b", "main", remoto);
  const semente = path.join(base, "semente");
  git(base, "clone", "-q", remoto, semente);
  for (const [k, v] of [["user.name", "t"], ["user.email", "t@t"]]) git(semente, "config", k, v);
  fs.mkdirSync(path.join(semente, "Prática"), { recursive: true });
  fs.writeFileSync(path.join(semente, ".gitignore"), ".agents/flow.secrets.json\n");
  fs.writeFileSync(path.join(semente, "Prática/Projetos.md"), "## Casa\n- [ ] pia 🆔 aaa111\n- [ ] luz 🆔 bbb222\n- [ ] gás 🆔 ccc333\n");
  fs.writeFileSync(path.join(semente, "nota.md"), "um\n");
  git(semente, "add", "-A");
  git(semente, "commit", "-q", "-m", "início");
  git(semente, "push", "-q", "origin", "HEAD:main");
  const lado = (nome) => {
    const dir = path.join(base, nome);
    git(base, "clone", "-q", remoto, dir);
    for (const [k, v] of [["user.name", nome], ["user.email", `${nome}@t`]]) git(dir, "config", k, v);
    const segredos = path.join(dir, ".agents/flow.secrets.json");
    if (comToken) { fs.mkdirSync(path.dirname(segredos), { recursive: true }); fs.writeFileSync(segredos, JSON.stringify({ git: { token: TOKEN, usuario: "raul" } })); }
    const sinc = criarSincronia({ raiz: dir, segredos, estadoArquivo: path.join(base, `estado-${nome}`, "sync.json"), log: silencio });
    return { dir, sinc, ler: (f) => fs.readFileSync(path.join(dir, f), "utf8"), escrever: (f, t) => { fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); fs.writeFileSync(path.join(dir, f), t); } };
  };
  return { base, remoto, pc: lado("pc"), celular: lado("celular") };
}

test("juntarProjetos: tarefas diferentes entram as duas, novas ficam no lugar", () => {
  const base = "## A\n- [ ] x 🆔 1\n- [ ] y 🆔 2\n";
  const remoto = "## A\n- [ ] x editado 🆔 1\n- [ ] y 🆔 2\n";
  const local = "## A\n- [ ] x 🆔 1\n- [ ] y editado 🆔 2\n- [ ] nova 🆔 3\n";
  const r = juntarProjetos({ base, remoto, local });
  assert.equal(r.texto, "## A\n- [ ] x editado 🆔 1\n- [ ] y editado 🆔 2\n- [ ] nova 🆔 3\n");
  assert.deepEqual(r.conflitos, []);
});

test("juntarProjetos: mesma tarefa nos dois lados, a mais recente vence e a outra vai para os conflitos", () => {
  const base = "- [ ] x 🆔 1\n";
  const remoto = "- [ ] x remoto 🆔 1\n", local = "- [ ] x local 🆔 1\n";
  const a = juntarProjetos({ base, remoto, local, tempoRemoto: 10, tempoLocal: 20 });
  assert.equal(a.texto, local);
  assert.deepEqual(a.conflitos, [{ linhas: ["- [ ] x remoto 🆔 1"], de: "remoto" }]);
  const b = juntarProjetos({ base, remoto, local, tempoRemoto: 30, tempoLocal: 20 });
  assert.equal(b.texto, remoto);
  assert.equal(b.conflitos[0].de, "local");
});

test("juntarProjetos: apagar de um lado e editar no outro mantém a edição; apagar sem edição apaga; subtarefas e notas andam juntas", () => {
  const base = "- [ ] a 🆔 1\n\t- [ ] sub 🆔 2\n\t- nota\n- [ ] b 🆔 3\n";
  const remoto = "- [ ] b 🆔 3\n";
  const local = "- [ ] a 🆔 1\n\t- [ ] sub editada 🆔 2\n\t- nota\n- [ ] b 🆔 3\n";
  assert.equal(juntarProjetos({ base, remoto, local }).texto, "\t- [ ] sub editada 🆔 2\n\t- nota\n- [ ] b 🆔 3\n");
});

test("urlHttps converte scp e ssh, tira credenciais e recusa o que não conhece", () => {
  assert.equal(urlHttps("git@github.com:RaulFDuarte/flow.git"), "https://github.com/RaulFDuarte/flow.git");
  assert.equal(urlHttps("ssh://git@github.com/o/r.git"), "https://github.com/o/r.git");
  assert.equal(urlHttps("https://usuario:segredo@github.com/o/r.git"), "https://github.com/o/r.git");
  assert.equal(urlHttps("/tmp/remoto.git"), null);
});

test("nomeDeConflito segue o padrão do app e não sobrescreve", () => {
  const d = new Date(2026, 11, 2, 14, 30);
  assert.equal(nomeDeConflito(() => false, "Pasta/Nota.md", d), "Pasta/Nota (conflito 2026-12-02 14h30).md");
  const usados = new Set(["Pasta/Nota (conflito 2026-12-02 14h30).md"]);
  assert.equal(nomeDeConflito((f) => usados.has(f), "Pasta/Nota.md", d), "Pasta/Nota (conflito 2026-12-02 14h30 2).md");
});

test("qrSvg gera um SVG local", () => {
  const svg = qrSvg('{"a":1}');
  assert.match(svg, /^<svg [^>]*viewBox="0 0 \d+ \d+"/);
  assert.match(svg, /<path d="M/);
});

test("o askpass entrega usuário e token só pelo ambiente", async () => {
  const { pc } = cenario();
  await pc.sinc.sincronizar();
  const askpass = path.join(path.dirname(path.join(pc.dir, "..", "estado-pc", "sync.json")), "askpass.sh");
  const env = { ...process.env, FLOW_GIT_USUARIO: "raul", FLOW_GIT_TOKEN: TOKEN };
  assert.equal(execFileSync(askpass, ["Username for 'https://github.com': "], { env, encoding: "utf8" }).trim(), "raul");
  assert.equal(execFileSync(askpass, ["Password for 'https://raul@github.com': "], { env, encoding: "utf8" }).trim(), TOKEN);
  assert.ok(!fs.readFileSync(askpass, "utf8").includes(TOKEN));
  assert.equal((fs.statSync(askpass).mode & 0o077), 0, "só o dono acessa");
});

test("o insteadOf troca o SSH por HTTPS sem gravar nada no .git/config", () => {
  const { pc } = cenario();
  git(pc.dir, "remote", "set-url", "origin", "git@github.com:o/r.git");
  const url = git(pc.dir, "-c", "url.https://github.com/o/r.git.insteadOf=git@github.com:o/r.git", "ls-remote", "--get-url", "origin").trim();
  assert.equal(url, "https://github.com/o/r.git");
  assert.ok(!fs.readFileSync(path.join(pc.dir, ".git/config"), "utf8").includes("https://github.com"));
});

test("sem token não faz nada", async () => {
  const { pc, remoto } = cenario({ comToken: false });
  pc.escrever("nova.md", "x\n");
  await pc.sinc.sincronizar();
  assert.equal(git(remoto, "log", "--oneline").trim().split("\n").length, 1);
  assert.equal((await pc.sinc.status()).token, false);
});

test("o ciclo publica o do PC e traz o do celular, sem o token em lugar nenhum", async () => {
  const { pc, celular, remoto } = cenario();
  pc.escrever("nota.md", "um\ndois\n");
  await pc.sinc.sincronizar();
  assert.match(git(remoto, "log", "-1", "--format=%s", "main"), /^Sincronia /);
  await celular.sinc.sincronizar();
  assert.equal(celular.ler("nota.md"), "um\ndois\n");
  celular.escrever("nova.md", "do celular\n");
  await celular.sinc.sincronizar();
  await pc.sinc.sincronizar();
  assert.equal(pc.ler("nova.md"), "do celular\n");

  const st = await pc.sinc.status();
  assert.equal(st.token, true);
  assert.equal(st.erro, null);
  assert.ok(st.ultimoSync);
  const tudo = JSON.stringify(st) + fs.readFileSync(path.join(pc.dir, ".git/config"), "utf8") + git(pc.dir, "log", "-p", "--all");
  assert.ok(!tudo.includes(TOKEN), "o token não aparece");
  assert.ok(!git(pc.dir, "ls-files").includes("flow.secrets.json"), "segredos fora do git");
  assert.equal(await pc.sinc.qr(), null, "remoto local não tem endereço https para o QR");
});

test("conflito no Projetos: tarefas diferentes se juntam; a mesma vai para a nota de conflito", async () => {
  const { pc, celular } = cenario();
  const P = "Prática/Projetos.md";
  pc.escrever(P, "## Casa\n- [ ] pia consertada 🆔 aaa111\n- [ ] luz 🆔 bbb222\n- [ ] gás 🆔 ccc333\n- [ ] do pc 🆔 ddd444\n");
  await pc.sinc.sincronizar();
  // O celular edita offline: outra tarefa, e a mesma "luz" depois do PC.
  celular.escrever(P, "## Casa\n- [ ] pia 🆔 aaa111\n- [ ] luz do celular 🆔 bbb222\n- [x] gás ✅ 2026-12-02 🆔 ccc333\n");
  await celular.sinc.sincronizar();
  const texto = celular.ler(P);
  assert.match(texto, /pia consertada 🆔 aaa111/);
  assert.match(texto, /\[x\] gás/);
  assert.match(texto, /do pc 🆔 ddd444/);
  assert.match(texto, /luz/);
  assert.ok(!/<<<<<<<|>>>>>>>/.test(texto));
  assert.equal((await celular.sinc.status()).erro, null);
  assert.equal(git(celular.dir, "status", "--porcelain").trim(), "");
  await pc.sinc.sincronizar();
  assert.equal(pc.ler(P), texto, "os dois lados convergem");
});

test("conflito na mesma tarefa guarda a perdedora numa nota sem o 🆔", async () => {
  const { pc, celular } = cenario();
  const P = "Prática/Projetos.md";
  pc.escrever(P, "## Casa\n- [ ] pia 🆔 aaa111\n- [ ] luz do pc 🆔 bbb222\n- [ ] gás 🆔 ccc333\n");
  await pc.sinc.sincronizar();
  celular.escrever(P, "## Casa\n- [ ] pia 🆔 aaa111\n- [ ] luz do celular 🆔 bbb222\n- [ ] gás 🆔 ccc333\n");
  await celular.sinc.sincronizar();
  assert.equal((await celular.sinc.status()).erro, null);
  const notas = fs.readdirSync(path.join(celular.dir, "Prática")).filter((f) => f.startsWith("Projetos (conflito"));
  assert.equal(notas.length, 1);
  const conteudo = celular.ler(`Prática/${notas[0]}`);
  assert.match(conteudo, /- \[ \] luz do (pc|celular)\n/);
  assert.ok(!conteudo.includes("🆔 bbb222"));
  assert.equal(celular.ler(P).match(/luz do (pc|celular)/g).length, 1);
});

test("conflito em outra nota: fica a do remoto e a local vira cópia de conflito", async () => {
  const { pc, celular } = cenario();
  pc.escrever("nota.md", "versão do pc\n");
  await pc.sinc.sincronizar();
  celular.escrever("nota.md", "versão do celular\n");
  await celular.sinc.sincronizar();
  assert.equal((await celular.sinc.status()).erro, null);
  assert.equal(celular.ler("nota.md"), "versão do pc\n");
  const copia = fs.readdirSync(celular.dir).find((f) => /^nota \(conflito .*\)\.md$/.test(f));
  assert.ok(copia);
  assert.equal(celular.ler(copia), "versão do celular\n");
  assert.equal(git(celular.dir, "status", "--porcelain").trim(), "");
});

test("recusa sincronizar se o arquivo de segredos não está no .gitignore", async () => {
  const { pc } = cenario();
  fs.writeFileSync(path.join(pc.dir, ".gitignore"), "");
  await pc.sinc.sincronizar();
  assert.match((await pc.sinc.status()).erro, /gitignore/);
  assert.ok(!git(pc.dir, "ls-files").includes("flow.secrets.json"));
});

test("salvar credenciais valida e grava só no arquivo de segredos", async () => {
  const { pc } = cenario({ comToken: false });
  assert.equal(pc.sinc.salvarCredenciais({ usuario: "raul", token: "curto" }).ok, false);
  assert.equal(pc.sinc.salvarCredenciais({ usuario: "raul", token: TOKEN }).ok, true);
  assert.equal(JSON.parse(pc.ler(".agents/flow.secrets.json")).git.token, TOKEN);
  assert.equal((await pc.sinc.status()).token, true);
  assert.equal(pc.sinc.salvarCredenciais({ usuario: "outro", token: "" }).ok, true, "token vazio mantém o atual");
  assert.equal(JSON.parse(pc.ler(".agents/flow.secrets.json")).git.token, TOKEN);
  pc.sinc.parar();
});
