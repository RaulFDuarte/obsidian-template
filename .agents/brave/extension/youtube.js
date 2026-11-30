// Leitura do "Assistir mais tarde" do YouTube a partir do que a própria página recebe: o HTML inicial
// (ytInitialData + ytcfg) e as continuações da API interna (youtubei). Sem E/S aqui: o service worker busca,
// este módulo só interpreta, e os testes rodam no Node com respostas gravadas.
//
// A página de playlist usa hoje `lockupViewModel` para cada vídeo; `playlistVideoRenderer` é o formato
// anterior e continua aceito, porque o YouTube troca de formato aos poucos.

/** JSON que começa logo depois de `marca` e termina antes de `;</script>`, ou null. */
function jsonApos(html, marca) {
  const i = html.indexOf(marca);
  if (i < 0) return null;
  const fim = html.indexOf(";</script>", i);
  try { return JSON.parse(html.slice(i + marca.length, fim)); } catch { return null; }
}

/** Dados iniciais e a configuração mínima para continuar a lista pela API interna. */
export function extrairInicial(html) {
  const dados = jsonApos(html, "var ytInitialData = ") ?? jsonApos(html, 'window["ytInitialData"] = ');
  const texto = (k) => html.match(new RegExp(`"${k}":"([^"]*)"`))?.[1];
  const cfg = {
    versao: texto("INNERTUBE_CLIENT_VERSION") ?? "2.20250101.00.00",
    nomeCliente: html.match(/"INNERTUBE_CONTEXT_CLIENT_NAME":(\d+)/)?.[1] ?? "1",
    logado: /"LOGGED_IN":true/.test(html),
    hl: texto("HL") ?? "pt",
    gl: texto("GL") ?? "BR",
  };
  return { dados, cfg };
}

/** Corpo-base das chamadas a youtubei, igual ao da página. */
export const contexto = (cfg) => ({ client: { clientName: "WEB", clientVersion: cfg.versao, hl: cfg.hl, gl: cfg.gl } });

const ehVideo = (x) => x?.lockupViewModel?.contentType === "LOCKUP_CONTENT_TYPE_VIDEO" || !!x?.playlistVideoRenderer;

/** Primeiro valor de `chave` na árvore (em profundidade) que satisfaz `aceita`. */
function primeiro(o, chave, aceita = () => true) {
  if (!o || typeof o !== "object") return undefined;
  if (chave in o && aceita(o[chave])) return o[chave];
  for (const v of Object.values(o)) {
    const r = primeiro(v, chave, aceita);
    if (r !== undefined) return r;
  }
  return undefined;
}

function miniatura(fontes = []) {
  // Menor que cabe nítida num card de ~120px em tela 2x; senão, a maior.
  return (fontes.find((f) => f.width >= 240) ?? fontes.at(-1))?.url ?? "";
}

function deLockup(l, base) {
  const meta = l.metadata?.lockupMetadataViewModel;
  const id = l.contentId;
  return {
    id,
    titulo: meta?.title?.content ?? "",
    canal: meta?.metadata?.contentMetadataViewModel?.metadataRows?.[0]?.metadataParts?.[0]?.text?.content ?? "",
    duracao: primeiro(l.contentImage, "thumbnailBadgeViewModel")?.text ?? "",
    thumb: miniatura(l.contentImage?.thumbnailViewModel?.image?.sources),
    url: `${base}watch?v=${encodeURIComponent(id)}`,
  };
}

function deRenderer(r, base) {
  const id = r.videoId;
  return {
    id,
    titulo: r.title?.runs?.[0]?.text ?? r.title?.simpleText ?? "",
    canal: r.shortBylineText?.runs?.[0]?.text ?? "",
    duracao: r.lengthText?.simpleText ?? "",
    thumb: miniatura(r.thumbnail?.thumbnails),
    url: `${base}watch?v=${encodeURIComponent(id)}`,
  };
}

const tokenDe = (x) => (x?.continuationItemViewModel ?? x?.continuationItemRenderer)
  && primeiro(x, "continuationCommand", (c) => typeof c?.token === "string")?.token;

/**
 * Vídeos de uma resposta (página inicial ou continuação), na ordem da playlist, e o token da próxima
 * página. O token certo é o que fecha a mesma lista dos vídeos: a página tem outros (seções seguintes).
 */
export function extrairVideos(json, base) {
  const videos = [];
  let continuacao = null;
  (function andar(o) {
    if (!o || typeof o !== "object") return;
    if (Array.isArray(o) && o.some(ehVideo)) {
      for (const x of o) {
        if (x.lockupViewModel?.contentType === "LOCKUP_CONTENT_TYPE_VIDEO") videos.push(deLockup(x.lockupViewModel, base));
        else if (x.playlistVideoRenderer) videos.push(deRenderer(x.playlistVideoRenderer, base));
      }
      continuacao = tokenDe(o.at(-1)) || continuacao;
      return;
    }
    for (const v of Object.values(o)) andar(v);
  })(json);
  return { videos: videos.filter((v) => v.id), continuacao };
}
