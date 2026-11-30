// Contrato de uma fonte da nova aba (Quests): `dados()` responde GET /secao/:id e `acoes` responde
// POST /acao/:id. Cada fonte valida as próprias ações: o serviço só escolhe a fonte pela rota.
import fs from "node:fs";
import { gravar } from "../notas.mjs";

/**
 * Ação de uma fonte: `ler(corpo)` devolve os parâmetros já validados ou null (formato inválido),
 * `fazer(parametros)` executa e devolve `{ ok, avisos?, motivo? }`.
 */
export const acao = (ler, fazer) => ({ ler, fazer });

/** Corpo de POST /acao/:id para a ação da fonte, ou null se a ação não existe ou o formato não passa. */
export function lerAcao(fonte, corpo) {
  if (!corpo || typeof corpo !== "object" || typeof corpo.acao !== "string") return null;
  const a = Object.hasOwn(fonte.acoes, corpo.acao) ? fonte.acoes[corpo.acao] : null;
  const parametros = a?.ler(corpo);
  return parametros ? { nome: corpo.acao, parametros, fazer: a.fazer } : null;
}

/**
 * Fonte com cache: `buscar()` é caro ou remoto (a extensão, a rede), então `dados()` responde na hora com
 * o que já tem e, se passou da `validade` (ms), busca de novo em segundo plano. Uma falha guarda o motivo
 * e só tenta de novo depois de `esperaErro`, não a cada nova aba. Com `arquivo`, o cache sobrevive a
 * reinícios do serviço. `podeBuscar()` adia a busca quando ela não teria como dar certo (Brave fechado).
 * `buscar()` devolve o novo valor ou lança um Error com a mensagem para o usuário.
 */
export function comCache({ validade, esperaErro = 10 * 60000, arquivo = null, vazio, buscar, podeBuscar = () => true, agora = Date.now }) {
  let cache = { valor: vazio, atualizadoEm: null, tentativaEm: null, erro: null };
  if (arquivo) try {
    const salvo = JSON.parse(fs.readFileSync(arquivo, "utf8"));
    if (salvo.valor !== undefined) cache = { ...cache, ...salvo }; // formato antigo: busca de novo uma vez
  } catch {}
  let buscando = null;
  const salvar = () => {
    if (!arquivo) return;
    try { gravar(arquivo, JSON.stringify(cache)); } catch (e) { console.error(`cache ${arquivo}:`, e.message); }
  };

  function atualizar() {
    buscando ??= (async () => {
      try {
        cache = { valor: await buscar(), atualizadoEm: agora(), tentativaEm: null, erro: null };
      } catch (e) {
        cache = { ...cache, tentativaEm: agora(), erro: e.message };
      }
      salvar();
    })().finally(() => { buscando = null; });
    return buscando;
  }

  return {
    atualizar,
    /** O valor em cache, com `atualizando` e `erro`; dispara a busca se estiver velho. */
    ler() {
      const velho = cache.atualizadoEm === null || agora() - cache.atualizadoEm > validade;
      const esperar = cache.tentativaEm !== null && agora() - cache.tentativaEm < esperaErro;
      if (velho && !esperar && podeBuscar()) atualizar();
      return { valor: cache.valor, atualizando: !!buscando, erro: cache.erro };
    },
    /** O valor em cache, sem disparar busca. */
    atual: () => cache.valor,
    /** Muda o valor em cache sem buscar (ex.: um vídeo removido sai da lista na hora). */
    mudar(fn) {
      cache = { ...cache, valor: fn(cache.valor) };
      salvar();
    },
  };
}
