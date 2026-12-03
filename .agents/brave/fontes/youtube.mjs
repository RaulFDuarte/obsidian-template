// Fonte `youtube`: o "Assistir mais tarde". A extensão lê a lista com a sessão do usuário (a API pública
// não dá acesso a ela); aqui ficam o cache, a remoção e o registro dos removidos.
import fs from "node:fs";
import { gravar } from "../notas.mjs";
import { acao, comCache } from "./base.mjs";
import { buscarTexto, lerFeed } from "./rss.mjs";

const SEMANA = 7 * 24 * 60 * 60 * 1000;
const CANAL = /\/channel\/(UC[\w-]{22})/;

/** Endereço do feed (RSS público) de um canal: já é um feed, tem o id do canal, ou é um @nome a resolver. */
export async function feedDoCanal(url) {
  if (/\/feeds\/videos\.xml/.test(url)) return url;
  let id = url.match(CANAL)?.[1];
  if (!id) id = (await buscarTexto(url, { headers: { "accept-language": "en" } })).match(/<link rel="canonical" href="[^"]*\/channel\/(UC[\w-]{22})"/)?.[1];
  if (!id) throw new Error(`canal não encontrado em ${url}`);
  return `https://www.youtube.com/feeds/videos.xml?channel_id=${id}`;
}

/** O vídeo mais recente de cada canal seguido, se saiu na última semana. Canal que falha fica de fora. */
export async function buscarSeguidos(canais, resolvidos, agora = Date.now()) {
  const videos = [], erros = [];
  for (const { url } of canais) {
    try {
      resolvidos[url] ??= await feedDoCanal(url);
      const [v] = lerFeed(await buscarTexto(resolvidos[url]));
      if (!v?.videoId || agora - Date.parse(v.data) > SEMANA) continue;
      videos.push({ id: v.videoId, titulo: v.titulo, canal: v.canal, duracao: "", thumb: v.thumb?.replace(/\/hqdefault\.jpg$/, "/mqdefault.jpg") ?? `https://i.ytimg.com/vi/${v.videoId}/mqdefault.jpg`, url: v.url, data: v.data });
    } catch (e) { erros.push(e.message); }
  }
  if (!videos.length && erros.length) throw new Error(erros[0]);
  return videos.sort((a, b) => Date.parse(b.data) - Date.parse(a.data));
}

const DIA = 24 * 60 * 60 * 1000;
const CABECALHO_REGISTRO = "# YouTube - Assistir mais tarde\n\nRemovidos da playlist pelo Quests (nova aba do Brave). Só registro: editar aqui não muda nada no YouTube.\n\n";

/** Motivos da extensão traduzidos para o que o usuário pode fazer (a página oferece "U tentar de novo"). */
export function motivoYoutube(motivo) {
  if (/sem login/.test(motivo)) return "Entre na sua conta em youtube.com neste Brave.";
  if (/sem resposta|desconectada/.test(motivo)) return "O Brave não respondeu (extensão desconectada ou YouTube lento).";
  return `Não consegui ler a lista do YouTube: ${motivo}.`;
}

/**
 * ctx: `pedirExtensao(msg, ms)`, `conectado()`, `desatualizada()` (mensagem quando o service worker
 * conectado é de uma versão antiga, que ignora os pedidos sem erro nenhum), `cache` (arquivo),
 * `registro` (nota dos removidos), `agoraLocal()` ("AAAA-MM-DD HH:mm"), `canais()` (da config) e
 * `cacheSeguidos` (arquivo dos vídeos dos canais seguidos e dos já dispensados).
 */
export function criarYoutube(ctx) {
  const lista = comCache({
    // No máximo uma leitura por dia; se falhou, tenta de novo em 10 minutos.
    validade: DIA,
    arquivo: ctx.cache,
    vazio: { videos: [] },
    podeBuscar: ctx.conectado,
    async buscar() {
      // Uma lista de 1000+ vídeos leva uns 15 s (100 por página); 2 minutos já é falha, não lentidão.
      const r = await ctx.pedirExtensao({ tipo: "youtubeLer" }, 120000);
      console.log(r.ok ? `youtube: ${r.videos.length} vídeos` : `youtube falhou: ${r.motivo}`);
      if (!r.ok) throw new Error(motivoYoutube(r.motivo));
      return { videos: r.videos };
    },
  });

  const canais = () => ctx.canais?.() ?? [];
  // Canais seguidos: o RSS de cada um, no máximo a cada 3 horas. Dispensar tira o vídeo de vez.
  const resolvidos = {};
  let canaisVistos = JSON.stringify(canais());
  const seguidos = comCache({
    validade: 3 * 60 * 60 * 1000,
    arquivo: ctx.cacheSeguidos,
    vazio: { videos: [], dispensados: [] },
    buscar: async () => ({ videos: await buscarSeguidos(canais(), resolvidos), dispensados: seguidos.atual().dispensados ?? [] }),
  });
  async function lerSeguidos() {
    if (!canais().length) return { videos: [], atualizando: false };
    const atuais = JSON.stringify(canais());
    if (atuais !== canaisVistos) { canaisVistos = atuais; await seguidos.atualizar(); }
    let r = seguidos.ler();
    if (r.atualizando && !r.valor.videos.length) { await seguidos.atualizar(); r = seguidos.ler(); }
    const fora = new Set(r.valor.dispensados ?? []);
    return { videos: r.valor.videos.filter((v) => !fora.has(v.id)), atualizando: r.atualizando };
  }

  async function remover({ videoId }) {
    const video = lista.atual().videos.find((v) => v.id === videoId);
    if (!video) return { ok: false, motivo: "vídeo fora da lista" };
    const r = await ctx.pedirExtensao({ tipo: "youtubeRemover", videoId });
    if (!r.ok) return { ok: false, motivo: r.motivo };
    lista.mudar((v) => ({ ...v, videos: v.videos.filter((x) => x.id !== videoId) }));
    const linha = `- ${ctx.agoraLocal()} [${video.titulo.replace(/([\[\]])/g, "\\$1")}](${video.url}) - ${video.canal}`;
    let atual = CABECALHO_REGISTRO;
    try { atual = fs.readFileSync(ctx.registro, "utf8"); } catch {}
    gravar(ctx.registro, `${atual.replace(/\n*$/, "\n")}${linha}\n`);
    return { ok: true };
  }

  // O "U" da página: leitura nova da lista e dos canais, mas sem segurar a resposta. Ler as 1000+ da
  // playlist leva uns 15 s; a ação só dispara e a página segue mostrando o cache (como no F5), perguntando
  // em `dados()` (`atualizando`) quando a lista nova chegou. Uma falha aparece em `erro`.
  function atualizar() {
    const velha = ctx.desatualizada();
    if (velha) return { ok: false, avisos: [velha] };
    void lista.atualizar();
    if (canais().length) void seguidos.atualizar();
    return { ok: true, avisos: [] };
  }

  return {
    id: "youtube",
    async dados() {
      const s = await lerSeguidos();
      const extra = { seguidos: s.videos };
      const velha = ctx.desatualizada();
      if (velha) return { videos: lista.atual().videos, atualizando: false, erro: velha, ...extra };
      const { valor, atualizando, erro } = lista.ler();
      return { videos: valor.videos, atualizando: atualizando || s.atualizando, erro, ...extra };
    },
    acoes: {
      remover: acao((c) => (typeof c.videoId === "string" && /^[\w-]{6,20}$/.test(c.videoId) ? { videoId: c.videoId } : null), remover),
      atualizar: acao(() => ({}), atualizar),
      dispensar: acao((c) => (typeof c.videoId === "string" && /^[\w-]{6,20}$/.test(c.videoId) ? { videoId: c.videoId } : null), ({ videoId }) => {
        seguidos.mudar((v) => ({ ...v, dispensados: [...new Set([...(v.dispensados ?? []), videoId])].slice(-200) }));
        return { ok: true };
      }),
    },
  };
}
