// Junção de três versões do Projetos.md por tarefa (🆔), usada pela sincronia git quando o rebase conflita.
// Não usa `.gitattributes`: lá o Projetos.md é `merge=ours` para o merge com o upstream do template.
// Cada tarefa (a linha e as linhas recuadas que não são tarefas) é uma unidade com a chave do 🆔; as demais
// linhas (títulos, separadores) são unidades por texto. Edições em tarefas diferentes entram as duas; a mesma
// tarefa editada nos dois lados fica com a versão mais recente e a outra volta em `conflitos`.

const RE_TAREFA = /^\s*- \[.\]/u;
const RE_ID = /🆔\s*([\w-]+)/u;
const RE_ID_TODO = /\s*🆔\s*[\w-]+/gu;

/** Lista de unidades `{ chave, valor }` do texto, sem a quebra de linha final. */
function unidades(texto) {
  const linhas = texto.split("\n");
  if (linhas.at(-1) === "") linhas.pop();
  const vistas = new Map();
  const lista = [];
  const chavar = (base) => { const n = (vistas.get(base) ?? 0) + 1; vistas.set(base, n); return `${base}#${n}`; };
  for (let i = 0; i < linhas.length; i++) {
    const linha = linhas[i];
    if (!RE_TAREFA.test(linha)) { lista.push({ chave: chavar(`l:${linha}`), valor: linha }); continue; }
    const bloco = [linha];
    while (i + 1 < linhas.length && /^\s+\S/u.test(linhas[i + 1]) && !RE_TAREFA.test(linhas[i + 1])) bloco.push(linhas[++i]);
    const id = linha.match(RE_ID)?.[1];
    lista.push({ chave: chavar(id ? `id:${id}` : `t:${linha}`), valor: bloco.join("\n") });
  }
  return lista;
}

const mapa = (lista) => new Map(lista.map((u) => [u.chave, u.valor]));
const ordemIgual = (a, b) => a.length === b.length && a.every((k, i) => k === b[i]);

/**
 * `{ texto, conflitos }`. `base` é o ancestral comum, `remoto` o que já está no servidor e `local` o que este
 * PC quer publicar. `tempoRemoto` e `tempoLocal` (segundos) decidem a tarefa editada nos dois lados.
 * `conflitos` traz o bloco perdedor de cada uma: `{ linhas, de }`.
 */
export function juntarProjetos({ base, remoto, local, tempoRemoto = 0, tempoLocal = 0 }) {
  const B = unidades(base), R = unidades(remoto), L = unidades(local);
  const mb = mapa(B), mr = mapa(R), ml = mapa(L);
  const conflitos = [];
  const valores = new Map();
  for (const k of new Set([...mb.keys(), ...mr.keys(), ...ml.keys()])) {
    const b = mb.get(k), r = mr.get(k), l = ml.get(k);
    let v;
    if (r === l) v = r;
    else if (r === b) v = l;
    else if (l === b) v = r;
    else if (r === undefined) v = l; // apagada de um lado e editada no outro: a edição fica
    else if (l === undefined) v = r;
    else {
      const localVence = tempoLocal > tempoRemoto;
      v = localVence ? l : r;
      conflitos.push({ linhas: (localVence ? r : l).split("\n"), de: localVence ? "remoto" : "local" });
    }
    if (v !== undefined) valores.set(k, v);
  }

  // O lado que reordenou dá o esqueleto; o outro só acrescenta o que é novo, depois do vizinho de antes.
  const chavesR = R.map((u) => u.chave), chavesL = L.map((u) => u.chave), chavesB = B.map((u) => u.chave);
  const comuns = (ks, outro) => ks.filter((k) => outro.has(k));
  const remotoReordenou = !ordemIgual(comuns(chavesR, mb), comuns(chavesB, mr));
  const [esqueleto, outro] = remotoReordenou ? [chavesR, chavesL] : [chavesL, chavesR];
  const saida = esqueleto.filter((k) => valores.has(k));
  let pos = -1;
  for (const k of outro) {
    const i = saida.indexOf(k);
    if (i >= 0) pos = i;
    else if (valores.has(k)) saida.splice(++pos, 0, k);
  }
  const fim = /\n$/.test(remoto) || /\n$/.test(local) ? "\n" : "";
  return { texto: saida.map((k) => valores.get(k)).join("\n") + fim, conflitos };
}

/** Nota com as tarefas que perderam a disputa, sem o 🆔 (para não duplicar o id do Projetos). */
export function notaDeConflito(conflitos, quando) {
  const itens = conflitos.map((c) => c.linhas.map((l) => l.replace(RE_ID_TODO, "")).join("\n")).join("\n");
  return `# Conflito no Projetos (${quando})\n\nA mesma tarefa foi editada neste PC e em outro lugar. A versão mais recente ficou no Projetos; estas são as outras.\n\n${itens}\n`;
}
