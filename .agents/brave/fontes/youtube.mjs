// Fonte `youtube`: o "Assistir mais tarde". A extensão lê a lista com a sessão do usuário (a API pública
// não dá acesso a ela); aqui ficam o cache, a remoção e o registro dos removidos.
import fs from "node:fs";
import { gravar } from "../notas.mjs";
import { acao, comCache } from "./base.mjs";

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
 * `registro` (nota dos removidos) e `agoraLocal()` ("AAAA-MM-DD HH:mm").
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

  async function atualizar() {
    const velha = ctx.desatualizada();
    if (velha) return { ok: false, avisos: [velha] };
    await lista.atualizar();
    const { erro } = lista.ler();
    return { ok: !erro, avisos: erro ? [erro] : [] };
  }

  return {
    id: "youtube",
    dados() {
      const velha = ctx.desatualizada();
      if (velha) return { videos: lista.atual().videos, atualizando: false, erro: velha };
      const { valor, atualizando, erro } = lista.ler();
      return { videos: valor.videos, atualizando, erro };
    },
    acoes: {
      remover: acao((c) => (typeof c.videoId === "string" && /^[\w-]{6,20}$/.test(c.videoId) ? { videoId: c.videoId } : null), remover),
      atualizar: acao(() => ({}), atualizar),
    },
  };
}
