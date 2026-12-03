// O vault como banco: caminhos seguros, leitura com versão e escrita atômica com detecção de conflito.
// O Obsidian, o celular (obsidian-git) e o próprio serviço editam os mesmos arquivos, então toda escrita
// confere a versão (hash do conteúdo) logo antes de trocar o arquivo e nunca sobrescreve o que não leu.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { escreveu } from "./escritas.mjs";

/** Versão de um conteúdo: hash curto. `null` é a versão de um arquivo que não existe. */
export const versaoDe = (conteudo) => (conteudo === null ? null : crypto.createHash("sha1").update(conteudo).digest("hex").slice(0, 16));

/** O arquivo mudou desde a versão que o cliente leu. `atual` é o conteúdo de agora (null se não existe). */
export class Conflito extends Error {
  constructor(atual) {
    super("o arquivo mudou desde a última leitura");
    this.atual = atual;
    this.versao = versaoDe(atual);
  }
}

/** Caminho inválido, oculto ou fora do vault. */
export class CaminhoInvalido extends Error {}

const lerOuNull = (abs) => { try { return fs.readFileSync(abs, "utf8"); } catch (e) { if (e.code === "ENOENT") return null; throw e; } };

// No Windows, trocar um arquivo aberto por outro processo (Obsidian, antivírus) falha por alguns instantes.
const PRESO = new Set(["EPERM", "EBUSY", "EACCES"]);
const pausa = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
const temporario = (abs) => path.join(path.dirname(abs), `.${path.basename(abs)}.${process.pid}.${crypto.randomBytes(3).toString("hex")}.tmp`);

function trocar(tmp, abs) {
  for (let tentativa = 0; ; tentativa++) {
    try { fs.renameSync(tmp, abs); return; } catch (e) {
      if (!PRESO.has(e.code) || tentativa >= 10) { fs.rmSync(tmp, { force: true }); throw e; }
      pausa(100);
    }
  }
}

/**
 * Grava `texto` em `abs` só se o arquivo ainda está na versão `esperada` (undefined = qualquer uma; null = não
 * pode existir). Escreve num temporário na mesma pasta e troca por rename (atômico), conferindo a versão de
 * novo logo antes da troca: o que mudou no meio vira Conflito, nunca escrita perdida. Devolve a versão nova.
 */
export function gravarAtomico(abs, texto, esperada) {
  const atual = lerOuNull(abs);
  if (esperada !== undefined && versaoDe(atual) !== esperada) throw new Conflito(atual);
  if (atual === texto) return versaoDe(texto);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  const tmp = temporario(abs);
  fs.writeFileSync(tmp, texto);
  const agora = lerOuNull(abs);
  if (agora !== atual) { fs.rmSync(tmp, { force: true }); throw new Conflito(agora); }
  if (atual === null) {
    // Criar sem sobrescrever: link falha se alguém criou o arquivo nesse meio tempo.
    try { fs.linkSync(tmp, abs); } catch (e) {
      fs.rmSync(tmp, { force: true });
      if (e.code === "EEXIST") throw new Conflito(lerOuNull(abs));
      throw e;
    }
    fs.rmSync(tmp, { force: true });
  } else trocar(tmp, abs);
  escreveu(abs);
  return versaoDe(texto);
}

/**
 * Muda o arquivo com `mudar(texto)` (texto "" se não existe), que devolve o texto novo ou null (nada a
 * mudar). Se outro processo gravou no meio, lê de novo e refaz (`mudar` precisa ser pura). Devolve se gravou.
 */
export function mudarArquivo(abs, mudar, tentativas = 5) {
  for (let i = 0; ; i++) {
    const atual = lerOuNull(abs);
    const novo = mudar(atual ?? "");
    if (novo === null || novo === atual) return false;
    try { gravarAtomico(abs, novo, versaoDe(atual)); return true; } catch (e) {
      if (!(e instanceof Conflito) || i + 1 >= tentativas) throw e;
    }
  }
}

// Fora do app: config do Obsidian, git, agentes, lixeira, worktrees. Tudo que começa com ponto.
const oculto = (nome) => nome.startsWith(".");

/**
 * Vault em `raiz`. Caminhos relativos sempre com "/", sem segmentos ocultos, "." ou "..", e sem escapar da
 * raiz por link simbólico.
 */
export function criarVault(raiz) {
  const real = fs.realpathSync(raiz);
  const dentro = (abs) => abs === real || abs.startsWith(real + path.sep);

  /** Caminho absoluto de `rel`, validado. Lança CaminhoInvalido. */
  function absoluto(rel) {
    if (typeof rel !== "string" || !rel || rel.length > 1024 || /[\0\\]/.test(rel) || rel.startsWith("/")) throw new CaminhoInvalido("caminho inválido");
    const partes = rel.split("/");
    if (partes.some((p) => !p || p === "." || p === ".." || oculto(p))) throw new CaminhoInvalido("caminho inválido");
    const abs = path.join(real, ...partes);
    // O ancestral mais próximo que existe não pode sair do vault (link simbólico para fora).
    let x = abs;
    while (!fs.existsSync(x)) x = path.dirname(x);
    if (!dentro(fs.realpathSync(x))) throw new CaminhoInvalido("fora do vault");
    return abs;
  }

  const relativo = (abs) => path.relative(real, abs).split(path.sep).join("/");

  /** Todos os arquivos (não pastas), relativos, sem ocultos e sem seguir links simbólicos. */
  function arquivos() {
    const lista = [];
    const visita = (abs) => {
      for (const d of fs.readdirSync(abs, { withFileTypes: true })) {
        if (oculto(d.name) || d.isSymbolicLink()) continue;
        const filho = path.join(abs, d.name);
        if (d.isDirectory()) visita(filho);
        else if (d.isFile()) lista.push(relativo(filho));
      }
    };
    visita(real);
    return lista;
  }

  /**
   * Árvore de pastas: `{ nome, caminho, tipo: "pasta", filhos }` e arquivos `{ nome, caminho, tipo }`.
   * `ordem` ({ pasta: [nomes] }) manda na ordem de cada pasta: os nomes listados primeiro, na ordem da lista;
   * o resto depois, com pastas antes e por nome.
   */
  function arvore(tipoDe, ordem = {}) {
    const visita = (abs) => fs.readdirSync(abs, { withFileTypes: true })
      .filter((d) => !oculto(d.name) && !d.isSymbolicLink() && (d.isDirectory() || d.isFile()))
      .map((d) => {
        const filho = path.join(abs, d.name);
        return d.isDirectory()
          ? { nome: d.name, caminho: relativo(filho), tipo: "pasta", filhos: visita(filho) }
          : { nome: d.name, caminho: relativo(filho), tipo: tipoDe(d.name) };
      })
      .sort((a, b) => (a.tipo === "pasta") !== (b.tipo === "pasta") ? (a.tipo === "pasta" ? -1 : 1)
        : a.nome.localeCompare(b.nome, "pt-BR", { numeric: true, sensitivity: "base" }));
    const ordenar = (itens, pasta) => {
      const lista = Array.isArray(ordem?.[pasta]) ? ordem[pasta] : [];
      const posicao = (nome) => { const i = lista.indexOf(nome); return i < 0 ? Infinity : i; };
      for (const item of itens) if (item.filhos) item.filhos = ordenar(item.filhos, item.caminho);
      return lista.length ? itens.map((item, i) => ({ item, i })).sort((a, b) => {
        const pa = posicao(a.item.nome), pb = posicao(b.item.nome);
        return pa === pb ? a.i - b.i : pa < pb ? -1 : 1;
      }).map((x) => x.item) : itens;
    };
    return ordenar(visita(real), "");
  }

  return {
    raiz: real,
    absoluto,
    relativo,
    arquivos,
    arvore,
    existe: (rel) => fs.existsSync(absoluto(rel)),
    /** `{ texto, versao, mtime }`, ou null se não existe. */
    ler(rel) {
      const abs = absoluto(rel);
      const texto = lerOuNull(abs);
      return texto === null ? null : { texto, versao: versaoDe(texto), mtime: fs.statSync(abs).mtimeMs };
    },
    lerBinario: (rel) => fs.readFileSync(absoluto(rel)),
    /** Tamanho em bytes, ou null se não é arquivo. */
    tamanho: (rel) => { const st = fs.statSync(absoluto(rel), { throwIfNoEntry: false }); return st?.isFile() ? st.size : null; },
    ehPasta: (rel) => !!fs.statSync(absoluto(rel), { throwIfNoEntry: false })?.isDirectory(),
    /** Move uma pasta inteira sem sobrescrever (Conflito se o destino existe). */
    renomearPasta(de, para) {
      const a = absoluto(de), b = absoluto(para);
      if (fs.existsSync(b)) throw new Conflito(null);
      fs.mkdirSync(path.dirname(b), { recursive: true });
      fs.renameSync(a, b);
    },
    /** Apaga `rel` e as pastas dentro dele se não sobrou nenhum arquivo (nem oculto). Devolve se apagou. */
    removerSeVazia(rel) {
      const tira = (abs) => {
        let vazio = true;
        for (const d of fs.readdirSync(abs, { withFileTypes: true })) {
          if (d.isDirectory() && !d.isSymbolicLink() && tira(path.join(abs, d.name))) continue;
          vazio = false;
        }
        if (vazio) fs.rmdirSync(abs);
        return vazio;
      };
      const abs = absoluto(rel);
      return fs.statSync(abs, { throwIfNoEntry: false })?.isDirectory() ? tira(abs) : false;
    },
    gravar: (rel, texto, esperada) => gravarAtomico(absoluto(rel), texto, esperada),
    mudar: (rel, mudar) => mudarArquivo(absoluto(rel), mudar),
    /** Renomeia sem sobrescrever (Conflito se o destino existe). */
    renomear(de, para) {
      const a = absoluto(de), b = absoluto(para);
      if (!fs.statSync(a, { throwIfNoEntry: false })?.isFile()) return false;
      const mesmo = fs.existsSync(b) && fs.realpathSync(a) === fs.realpathSync(b); // só muda maiúsculas
      if (fs.existsSync(b) && !mesmo) throw new Conflito(lerOuNull(b));
      fs.mkdirSync(path.dirname(b), { recursive: true });
      if (mesmo) { fs.renameSync(a, b); return true; }
      // link + unlink não sobrescreve um destino criado nesse meio tempo; sem hard link (exFAT), rename.
      try { fs.linkSync(a, b); } catch (e) {
        if (e.code === "EEXIST") throw new Conflito(lerOuNull(b));
        fs.renameSync(a, b);
        return true;
      }
      fs.unlinkSync(a);
      return true;
    },
  };
}
