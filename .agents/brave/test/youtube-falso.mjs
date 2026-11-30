// Respostas do YouTube no formato real (lockupViewModel, conferido contra uma playlist pública em
// 2026-11-30), reduzidas ao que o parser usa e a cada atalho que a página tem (continuação de outra seção).
// Duração por id quando o teste precisa de faixas ("" = ao vivo, sem duração); senão uma derivada do id.
export const duracoes = {};
export const lockup = (id, thumb) => ({
  lockupViewModel: {
    contentId: id,
    contentType: "LOCKUP_CONTENT_TYPE_VIDEO",
    contentImage: { thumbnailViewModel: {
      image: { sources: [{ url: `${thumb}?w=168`, width: 168 }, { url: `${thumb}?w=246`, width: 246 }] },
      overlays: [{ thumbnailBottomOverlayViewModel: { badges: [{ thumbnailBadgeViewModel: { text: duracoes[id] ?? `${id.length}:0${id.length % 10}` } }] } }],
    } },
    metadata: { lockupMetadataViewModel: {
      title: { content: `Vídeo ${id}` },
      metadata: { contentMetadataViewModel: { metadataRows: [{ metadataParts: [{ text: { content: `Canal ${id}` } }] }] } },
    } },
  },
});

const continuacaoItem = (token) => ({ continuationItemViewModel: { continuationCommand: { innertubeCommand: { continuationCommand: { token, request: "CONTINUATION_REQUEST_TYPE_BROWSE" } } } } });

export function paginaInicial(ids, token, thumb, logado = true) {
  const dados = { contents: { twoColumnBrowseResultsRenderer: { tabs: [{ tabRenderer: { content: { sectionListRenderer: { contents: [
    { itemSectionRenderer: { contents: [...ids.map((id) => lockup(id, thumb(id))), ...(token ? [continuacaoItem(token)] : [])] } },
    continuacaoItem("TOKEN-DE-OUTRA-SECAO"),
  ] } } } }] } } };
  return `<html><script>ytcfg.set({"INNERTUBE_CLIENT_VERSION":"2.20261125.00.00","INNERTUBE_CONTEXT_CLIENT_NAME":1,"LOGGED_IN":${logado},"HL":"pt","GL":"BR"});</script>`
    + `<script>var ytInitialData = ${JSON.stringify(dados)};</script></html>`;
}

export const continuacao = (ids, token, thumb) => ({
  onResponseReceivedActions: [{ appendContinuationItemsAction: { continuationItems: [
    ...ids.map((id) => lockup(id, thumb(id))), ...(token ? [continuacaoItem(token)] : []),
  ] } }],
});
