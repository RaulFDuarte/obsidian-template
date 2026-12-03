// Sincronia do vault por git com token próprio do projeto (`.agents/flow.secrets.json`, fora do git).
// Um ciclo: commit dos arquivos mudados, fetch, rebase dos commits locais ainda não publicados sobre o remoto
// (conflitos resolvidos aqui, não por `.gitattributes`) e push. O token só vive no arquivo de segredos e, durante
// um comando de rede, na variável de ambiente do processo do git, lida por um GIT_ASKPASS fixo: nunca entra em
// URL de remote, `.git/config`, linha de comando, log nem resposta HTTP. Sem token, não faz nada (o obsidian-git
// e o SSH do PC seguem como antes).
import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import qrcode from "qrcode-generator";
import { juntarProjetos, notaDeConflito } from "./armazem/projetos-juntar.mjs";
import { gravar } from "./notas.mjs";

const PROJETOS = "Prática/Projetos.md";
const ASKPASS = `#!/bin/sh
case "$1" in
  *sername*) printf '%s\\n' "$FLOW_GIT_USUARIO" ;;
  *) printf '%s\\n' "$FLOW_GIT_TOKEN" ;;
esac
`;

const doisDigitos = (n) => String(n).padStart(2, "0");
const dataHora = (d, hSep = ":") => `${d.getFullYear()}-${doisDigitos(d.getMonth() + 1)}-${doisDigitos(d.getDate())} ${doisDigitos(d.getHours())}${hSep}${doisDigitos(d.getMinutes())}`;

/** Endereço HTTPS de um remote (scp `git@host:o/r.git`, `ssh://git@host/o/r.git` ou https já), sem credenciais; null se não souber. */
export function urlHttps(remoto) {
  let m;
  if ((m = /^[\w.-]+@([\w.-]+):(.+)$/.exec(remoto))) return `https://${m[1]}/${m[2]}`;
  if ((m = /^ssh:\/\/(?:[\w.-]+@)?([\w.-]+)(?::\d+)?\/(.+)$/.exec(remoto))) return `https://${m[1]}/${m[2]}`;
  try {
    const u = new URL(remoto);
    if (u.protocol === "https:") return `https://${u.host}${u.pathname}`;
  } catch {}
  return null;
}

/** Nome da cópia de conflito: `X (conflito AAAA-MM-DD HHhMM).ext`, sem sobrescrever outra. */
export function nomeDeConflito(existe, arquivo, quando) {
  const ext = path.extname(arquivo), sem = arquivo.slice(0, arquivo.length - ext.length);
  const carimbo = dataHora(quando, "h");
  for (let i = 1; ; i++) {
    const nome = `${sem} (conflito ${carimbo}${i > 1 ? ` ${i}` : ""})${ext}`;
    if (!existe(nome)) return nome;
  }
}

/** Desenha o QR como SVG (módulos escuros sobre fundo branco com a margem de silêncio), gerado aqui. */
export function qrSvg(texto) {
  const qr = qrcode(0, "M");
  qr.addData(texto);
  qr.make();
  const n = qr.getModuleCount(), margem = 4;
  let d = "";
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) d += `M${c + margem} ${r + margem}h1v1h-1z`;
  const t = n + margem * 2;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${t} ${t}" shape-rendering="crispEdges"><rect width="${t}" height="${t}" fill="#fff"/><path d="${d}" fill="#000"/></svg>`;
}

const TOKEN_OK = /^[\w-]{8,255}$/, USUARIO_OK = /^[\w.-]{1,60}$/;

export function criarSincronia({ raiz, segredos, estadoArquivo, ocupado = () => false, log = console, agora = () => new Date() }) {
  const pastaAskpass = path.dirname(estadoArquivo);
  const askpass = path.join(pastaAskpass, "askpass.sh");
  let ultimoSync = null, erro = null, sincronizando = false, repetir = false, timer = null, periodico = null, ultimaAbertura = 0;
  try { ultimoSync = JSON.parse(fs.readFileSync(estadoArquivo, "utf8")).ultimoSync ?? null; } catch {}

  const lerSegredos = () => { try { return JSON.parse(fs.readFileSync(segredos, "utf8")); } catch { return {}; } };
  const credenciais = () => { const g = lerSegredos().git ?? {}; return { token: typeof g.token === "string" ? g.token : "", usuario: typeof g.usuario === "string" ? g.usuario : "" }; };
  const redigir = (texto) => {
    const { token } = credenciais();
    let t = String(texto);
    if (token) t = t.split(token).join("***");
    return t.replace(/(https?:\/\/)[^/@\s]+@/g, "$1***@");
  };

  function git(args, { cwd = raiz, rede = false, buffer = false, ambiente = {}, https = null } = {}) {
    const { token, usuario } = credenciais();
    const env = { ...process.env, GIT_EDITOR: "true", GIT_TERMINAL_PROMPT: "0", LC_ALL: "C", ...ambiente };
    const prefixo = ["-c", "core.quotepath=false"];
    if (rede) {
      Object.assign(env, { GIT_ASKPASS: askpass, FLOW_GIT_TOKEN: token, FLOW_GIT_USUARIO: usuario });
      prefixo.push("-c", "credential.helper=");
      if (https) prefixo.push("-c", `url.${https.para}.insteadOf=${https.de}`);
    }
    return new Promise((ok) => {
      execFile("git", [...prefixo, ...args], { cwd, env, encoding: buffer ? "buffer" : "utf8", maxBuffer: 64 * 1024 * 1024 }, (e, saida, err) => {
        ok({ ok: !e, codigo: e ? (typeof e.code === "number" ? e.code : 1) : 0, saida: saida ?? "", erro: redigir(err || e?.message || "") });
      });
    });
  }
  const falha = (r, o) => new Error(`git ${o}: ${redigir(String(r.erro).trim().split("\n").slice(-2).join(" "))}`);

  async function identidade() {
    const [n, e] = await Promise.all([git(["config", "user.name"]), git(["config", "user.email"])]);
    return n.saida.trim() && e.saida.trim() ? {} : { GIT_AUTHOR_NAME: "flow", GIT_AUTHOR_EMAIL: "flow@localhost", GIT_COMMITTER_NAME: "flow", GIT_COMMITTER_EMAIL: "flow@localhost" };
  }

  async function resolverArquivo(arquivo, topo, ref, id) {
    const estagios = {};
    for (const linha of (await git(["ls-files", "-u", "-z", "--", arquivo], { cwd: topo })).saida.split("\0").filter(Boolean)) {
      const m = /^\d+ ([0-9a-f]+) (\d)\t/.exec(linha);
      if (m) estagios[m[2]] = m[1];
    }
    const blob = async (sha) => (sha ? (await git(["cat-file", "blob", sha], { cwd: topo, buffer: true })).saida : Buffer.alloc(0));
    const abs = path.join(topo, arquivo);
    const adicionar = async (f) => { const r = await git(["add", "--", f], { cwd: topo }); if (!r.ok) throw falha(r, "add"); };
    const quando = agora();
    if (estagios[2] && estagios[3]) {
      if (arquivo === PROJETOS) {
        const tempo = async (args) => Number((await git(args, { cwd: topo })).saida.trim()) || 0;
        const { texto, conflitos } = juntarProjetos({
          base: (await blob(estagios[1])).toString("utf8"),
          remoto: (await blob(estagios[2])).toString("utf8"),
          local: (await blob(estagios[3])).toString("utf8"),
          tempoRemoto: await tempo(["log", "-1", "--format=%ct", ref, "--", arquivo]),
          tempoLocal: await tempo(["show", "-s", "--format=%ct", "REBASE_HEAD"]),
        });
        fs.writeFileSync(abs, texto);
        await adicionar(arquivo);
        if (conflitos.length) {
          const nome = nomeDeConflito((f) => fs.existsSync(path.join(topo, f)), arquivo, quando);
          fs.writeFileSync(path.join(topo, nome), notaDeConflito(conflitos, dataHora(quando)));
          await adicionar(nome);
          log.log?.(`sincronia: ${conflitos.length} tarefa(s) em conflito, a outra versão está em ${nome}`);
        }
        return;
      }
      // Outras notas: fica a do remoto; a versão deste PC vira a cópia de conflito.
      const nome = nomeDeConflito((f) => fs.existsSync(path.join(topo, f)), arquivo, quando);
      fs.writeFileSync(path.join(topo, nome), await blob(estagios[3]));
      fs.writeFileSync(abs, await blob(estagios[2]));
      await adicionar(arquivo);
      await adicionar(nome);
      log.log?.(`sincronia: conflito em ${arquivo}, a versão local está em ${nome}`);
      return;
    }
    // Apagado de um lado e editado no outro: a edição fica.
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, await blob(estagios[2] ?? estagios[3]));
    await adicionar(arquivo);
  }

  async function emRebase(topo) {
    for (const d of ["rebase-merge", "rebase-apply"]) if (fs.existsSync(path.join(topo, ".git", d))) return true;
    return false;
  }

  /** Resolve os conflitos do rebase em andamento, um commit por vez, até acabar. */
  async function resolverRebase(topo, ref) {
    for (let i = 0; i < 200; i++) {
      const nao = (await git(["diff", "--name-only", "--diff-filter=U", "-z"], { cwd: topo })).saida.split("\0").filter(Boolean);
      for (const f of nao) await resolverArquivo(f, topo, ref);
      const r = await git(["rebase", "--continue"], { cwd: topo });
      if (r.ok) return;
      if (!(await emRebase(topo))) throw falha(r, "rebase");
      const aindaNao = (await git(["diff", "--name-only", "--diff-filter=U"], { cwd: topo })).saida.trim();
      if (aindaNao) continue; // o próximo commit também conflitou
      if ((await git(["diff", "--cached", "--quiet"], { cwd: topo })).ok) { // a resolução não deixou diferença: descarta o commit
        const s = await git(["rebase", "--skip"], { cwd: topo });
        if (s.ok) return;
        continue;
      }
      throw falha(r, "rebase");
    }
    throw new Error("git rebase: conflitos demais");
  }

  async function executar() {
    const { token } = credenciais();
    if (!token) return "sem token";
    const dentro = await git(["rev-parse", "--show-toplevel"]);
    if (!dentro.ok) throw new Error("o vault não é um repositório git");
    const topo = dentro.saida.trim();
    const relSegredos = path.relative(topo, segredos);
    if (!relSegredos.startsWith("..") && !(await git(["check-ignore", "-q", "--", relSegredos], { cwd: topo })).ok) {
      throw new Error("o arquivo de segredos não está no .gitignore: sincronia desligada");
    }
    const gitDir = path.resolve(topo, (await git(["rev-parse", "--git-dir"], { cwd: topo })).saida.trim());
    for (const f of ["rebase-merge", "rebase-apply", "MERGE_HEAD", "index.lock"]) if (fs.existsSync(path.join(gitDir, f))) return "ocupado";
    const ramo = (await git(["symbolic-ref", "--short", "-q", "HEAD"], { cwd: topo })).saida.trim();
    if (!ramo) throw new Error("o repositório está com HEAD solto");
    const origem = (await git(["remote", "get-url", "origin"], { cwd: topo })).saida.trim();
    if (!origem) throw new Error("o repositório não tem remote origin");
    const https = urlHttps(origem);
    const rede = { rede: true, cwd: topo, https: https && https !== origem ? { de: origem, para: https } : null };
    fs.mkdirSync(pastaAskpass, { recursive: true });
    if (!fs.existsSync(askpass) || fs.readFileSync(askpass, "utf8") !== ASKPASS) fs.writeFileSync(askpass, ASKPASS, { mode: 0o700 });
    const id = await identidade();
    const remoto = `origin/${ramo}`;

    for (let tentativa = 0; tentativa < 2; tentativa++) {
      if ((await git(["status", "--porcelain=v1", "--untracked-files=all"], { cwd: topo })).saida.trim()) {
        const a = await git(["add", "-A"], { cwd: topo });
        if (!a.ok) throw falha(a, "add");
        if (!(await git(["diff", "--cached", "--quiet"], { cwd: topo })).ok) {
          const c = await git(["commit", "-q", "-m", `Sincronia ${dataHora(agora())}`], { cwd: topo, ambiente: id });
          if (!c.ok) throw falha(c, "commit");
        }
      }
      const f = await git(["fetch", "-q", "origin", `+refs/heads/${ramo}:refs/remotes/${remoto}`], rede);
      const semRamo = !f.ok && /couldn't find remote ref/.test(f.erro);
      if (!f.ok && !semRamo) throw falha(f, "fetch");
      if (!semRamo) {
        const atras = Number((await git(["rev-list", "--count", `HEAD..${remoto}`], { cwd: topo })).saida);
        if (atras > 0) {
          if ((await git(["rev-list", "--merges", `${remoto}..HEAD`], { cwd: topo })).saida.trim()) {
            throw new Error("há um merge local não publicado: publique-o pelo obsidian-git antes");
          }
          const r = await git(["rebase", remoto], { cwd: topo, ambiente: id });
          if (!r.ok) {
            try { await resolverRebase(topo, remoto); } catch (e) {
              await git(["rebase", "--abort"], { cwd: topo });
              throw e;
            }
          }
        }
      }
      const adiante = semRamo || Number((await git(["rev-list", "--count", `${remoto}..HEAD`], { cwd: topo })).saida) > 0;
      if (!adiante) return "ok";
      const p = await git(["push", "-q", "origin", `HEAD:refs/heads/${ramo}`], rede);
      if (p.ok) return "ok";
      if (tentativa === 1) throw falha(p, "push");
    }
    return "ok";
  }

  async function sincronizar() {
    if (sincronizando) { repetir = true; return; }
    if (ocupado()) return agendar(5000);
    sincronizando = true;
    try {
      const r = await executar();
      if (r === "ocupado") return agendar(30000);
      if (r === "sem token") { erro = null; return; }
      erro = null;
      ultimoSync = agora().toISOString();
      try { gravar(estadoArquivo, JSON.stringify({ ultimoSync })); } catch {}
    } catch (e) {
      erro = redigir(e.message);
      log.error?.(`sincronia falhou: ${erro}`);
    } finally {
      sincronizando = false;
      if (repetir) { repetir = false; agendar(2000); }
    }
  }

  /** Depois de uma escrita: espera `ms` sem mais escritas para sincronizar. */
  function agendar(ms = 15000) {
    clearTimeout(timer);
    timer = setTimeout(() => void sincronizar(), ms);
    timer.unref?.();
  }

  return {
    sincronizar,
    agendar,
    /** Nova aba aberta: sincroniza logo, no máximo uma vez a cada 30 s. */
    aoAbrirAba() {
      if (!credenciais().token || Date.now() - ultimaAbertura < 30000) return;
      ultimaAbertura = Date.now();
      agendar(500);
    },
    iniciar(intervalo = 120000) {
      agendar(10000);
      periodico = setInterval(() => void sincronizar(), intervalo);
      periodico.unref?.();
    },
    parar() { clearTimeout(timer); clearInterval(periodico); },
    /** Nunca inclui o token. */
    async status() {
      const { token, usuario } = credenciais();
      const origem = (await git(["config", "--get", "remote.origin.url"])).saida.trim();
      return { token: !!token, usuario, repo: origem ? urlHttps(origem) : null, ultimoSync, erro, sincronizando };
    },
    salvarCredenciais({ usuario, token }) {
      if (typeof usuario !== "string" || !USUARIO_OK.test(usuario)) return { ok: false, motivo: "usuário inválido" };
      const atual = credenciais();
      if (token === undefined || token === "") token = atual.token;
      if (typeof token !== "string" || !TOKEN_OK.test(token)) return { ok: false, motivo: "token inválido" };
      const todo = lerSegredos();
      fs.mkdirSync(path.dirname(segredos), { recursive: true });
      const tmp = `${segredos}.tmp`;
      fs.writeFileSync(tmp, `${JSON.stringify({ ...todo, git: { ...todo.git, usuario, token } }, null, 2)}\n`, { mode: 0o600 });
      fs.renameSync(tmp, segredos);
      erro = null;
      agendar(1000);
      return { ok: true };
    },
    removerToken() {
      const todo = lerSegredos();
      if (todo.git) delete todo.git.token;
      fs.writeFileSync(segredos, `${JSON.stringify(todo, null, 2)}\n`, { mode: 0o600 });
      return { ok: true };
    },
    /** SVG do QR Code com `{repo, usuario, token}`, para o app do celular; null sem token ou sem remote. */
    async qr() {
      const { token, usuario } = credenciais();
      const repo = (await this.status()).repo;
      if (!token || !repo) return null;
      return qrSvg(JSON.stringify({ repo, usuario, token }));
    },
  };
}
