// Desfazer a última ação estrutural nos arquivos do vault (Ctrl+Z da nova aba). Não conhece o formato dos
// arquivos: guarda o texto de antes e de depois de cada um e, ao desfazer, junta "antes" com o que há agora
// por linhas (merge de 3 vias, base = "depois"). Assim uma escrita do Obsidian ou do ciclo do serviço no meio
// não impede o desfazer; só duas mudanças na mesma linha impedem, e aí nada é gravado. Guarda só a última ação.
import crypto from "node:crypto";

/** Para cada linha de `a`, o índice da mesma linha em `b` numa subsequência comum mais longa, ou -1. */
function parear(a, b) {
  const par = new Int32Array(a.length).fill(-1);
  let ini = 0;
  while (ini < a.length && ini < b.length && a[ini] === b[ini]) { par[ini] = ini; ini++; }
  let fa = a.length, fb = b.length;
  while (fa > ini && fb > ini && a[fa - 1] === b[fb - 1]) { fa--; fb--; par[fa] = fb; }
  const n = fa - ini, m = fb - ini;
  if (n === 0 || m === 0) return par;
  const larg = m + 1;
  const tabela = new Uint32Array((n + 1) * larg);
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      tabela[i * larg + j] = a[ini + i] === b[ini + j] ? tabela[(i + 1) * larg + j + 1] + 1 : Math.max(tabela[(i + 1) * larg + j], tabela[i * larg + j + 1]);
    }
  }
  let i = 0, j = 0;
  while (i < n && j < m) {
    if (a[ini + i] === b[ini + j]) { par[ini + i] = ini + j; i++; j++; }
    else if (tabela[(i + 1) * larg + j] >= tabela[i * larg + j + 1]) i++;
    else j++;
  }
  return par;
}

const igual = (a, b) => a.length === b.length && a.every((l, i) => l === b[i]);

/** Merge de 3 vias por linhas. `limpo: false` quando os dois lados mudaram o mesmo trecho de modos diferentes. */
export function merge3(base, meu, deles) {
  if (meu === deles || deles === base) return { limpo: true, texto: meu };
  if (meu === base) return { limpo: true, texto: deles };
  const B = base.split("\n"), M = meu.split("\n"), T = deles.split("\n");
  const paraMeu = parear(B, M), paraDeles = parear(B, T);
  const saida = [];
  let b = 0, m = 0, t = 0;
  const trecho = (bFim, mFim, tFim) => {
    const deB = B.slice(b, bFim), deM = M.slice(m, mFim), deT = T.slice(t, tFim);
    if (igual(deM, deB)) saida.push(...deT);
    else if (igual(deT, deB) || igual(deM, deT)) saida.push(...deM);
    else return false;
    return true;
  };
  for (let k = 0; k < B.length; k++) {
    const noMeu = paraMeu[k], noDeles = paraDeles[k];
    if (noMeu < m || noDeles < t || noMeu < 0 || noDeles < 0) continue;
    if (!trecho(k, noMeu, noDeles)) return { limpo: false, texto: meu };
    saida.push(B[k]);
    b = k + 1; m = noMeu + 1; t = noDeles + 1;
  }
  if (!trecho(B.length, M.length, T.length)) return { limpo: false, texto: meu };
  return { limpo: true, texto: saida.join("\n") };
}

/**
 * `arquivos`: por nome, `{ ler(), mudar(fn) }` (fn(texto) devolve o texto novo ou null; `mudar` devolve se gravou).
 * `registrar(rotulo, [{ nome, antes, depois }])` guarda a ação e devolve `{ token, rotulo }`.
 * `desfazer(token)` devolve `{ ok, motivo? }`; só a última ação registrada pode ser desfeita.
 */
export function criarDesfazer(arquivos) {
  let ultimo = null;
  return {
    registrar(rotulo, passos) {
      if (!passos.length) return undefined;
      ultimo = { token: crypto.randomBytes(5).toString("hex"), rotulo, passos };
      return { token: ultimo.token, rotulo };
    },
    async desfazer(token) {
      if (!ultimo || ultimo.token !== token) return { ok: false, motivo: "não há mais o que desfazer" };
      const { passos } = ultimo;
      for (const p of passos) {
        if (!merge3(p.depois, p.antes, arquivos[p.nome].ler()).limpo) return { ok: false, motivo: "o arquivo mudou fora daqui; não dá para desfazer" };
      }
      for (const p of [...passos].reverse()) {
        await arquivos[p.nome].mudar((atual) => { const r = merge3(p.depois, p.antes, atual); return r.limpo ? r.texto : null; });
      }
      ultimo = null;
      return { ok: true };
    },
  };
}
