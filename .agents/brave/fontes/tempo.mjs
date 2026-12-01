// Fonte `tempo`: a previsão de hoje para a linha abaixo da data, no topo da nova aba, pela Open-Meteo (sem
// chave). O lugar é a cidade da config; sem ela, as coordenadas que a página mandar (a geolocalização do
// navegador). Também busca cidades pelo nome, para a config. Sempre ligada, como o foco.
// O formato da linha (ícone, quando mostrar a chuva) é regra da página: aqui só os números do dia.
//
//   GET /secao/tempo                   previsão da cidade da config
//   GET /secao/tempo?lat=-23.6&lon=-46.5   idem, para quando não há cidade
//   GET /secao/tempo?busca=santo andré    cidades com esse nome
import { comCache } from "./base.mjs";
import { buscarTexto } from "./rss.mjs";

const HORA = 60 * 60 * 1000;
const coordenada = (v, limite) => { const n = Number(v); return v !== null && v !== "" && Number.isFinite(n) && Math.abs(n) <= limite ? n : null; };

/** Previsão de hoje no lugar: `{ dia, codigo, min, max, chuva }`, com `chuva[h]` a probabilidade (%) da hora h. */
export async function buscarPrevisao(url, lat, lon) {
  const u = new URL(url);
  Object.entries({
    latitude: lat, longitude: lon, timezone: "auto", forecast_days: 1,
    daily: "weather_code,temperature_2m_max,temperature_2m_min", hourly: "precipitation_probability",
  }).forEach(([k, v]) => u.searchParams.set(k, String(v)));
  const j = JSON.parse(await buscarTexto(u.href));
  const d = j.daily;
  if (!d?.time?.length || d.temperature_2m_max?.[0] == null) throw new Error("previsão sem dados");
  const chuva = Array(24).fill(null);
  (j.hourly?.time ?? []).forEach((t, i) => {
    const h = Number(t.slice(11, 13));
    if (t.startsWith(d.time[0]) && h >= 0 && h < 24) chuva[h] = j.hourly.precipitation_probability?.[i] ?? null;
  });
  return { dia: d.time[0], codigo: d.weather_code?.[0] ?? null, min: Math.round(d.temperature_2m_min[0]), max: Math.round(d.temperature_2m_max[0]), chuva };
}

/** Até 8 cidades com o nome, como a geocoding da Open-Meteo as ordena (por população). */
export async function buscarCidades(url, nome) {
  const u = new URL(url);
  Object.entries({ name: nome, count: 8, language: "pt", format: "json" }).forEach(([k, v]) => u.searchParams.set(k, String(v)));
  const j = JSON.parse(await buscarTexto(u.href));
  return (j.results ?? [])
    .filter((c) => c.name && Number.isFinite(c.latitude) && Number.isFinite(c.longitude))
    .map((c) => ({ nome: c.name, regiao: [c.admin1, c.country].filter(Boolean).join(", "), lat: c.latitude, lon: c.longitude }));
}

/** ctx: `cidade()` (da config, ou null), `hoje()`, `urls: { previsao, geocoding }`. */
export function criarTempo(ctx) {
  // Um cache por lugar (coordenadas com 2 casas, ~1 km): trocar de cidade não espera a hora do anterior.
  const caches = new Map();
  const cacheDe = (lat, lon) => {
    const chave = `${lat.toFixed(2)},${lon.toFixed(2)}`;
    if (!caches.has(chave)) {
      if (caches.size > 20) caches.clear();
      caches.set(chave, comCache({ validade: HORA, vazio: null, buscar: () => buscarPrevisao(ctx.urls.previsao, lat, lon) }));
    }
    return caches.get(chave);
  };

  async function previsao(lat, lon) {
    const c = cacheDe(lat, lon);
    let r = c.ler();
    // Primeira busca, ou a de ontem: espera em vez de mostrar nada ou o dia errado.
    if ((r.valor === null && (r.atualizando || !r.erro)) || (r.valor && r.valor.dia !== ctx.hoje() && !r.erro)) { await c.atualizar(); r = c.ler(); }
    return { previsao: r.valor?.dia === ctx.hoje() ? r.valor : null, erro: r.erro };
  }

  return {
    id: "tempo",
    async dados(params = new URLSearchParams()) {
      const busca = params.get("busca")?.trim();
      if (busca) {
        try { return { cidades: await buscarCidades(ctx.urls.geocoding, busca.slice(0, 80)) }; } catch (e) { return { cidades: [], erro: e.message }; }
      }
      const cidade = ctx.cidade();
      const lat = cidade?.lat ?? coordenada(params.get("lat"), 90), lon = cidade?.lon ?? coordenada(params.get("lon"), 180);
      if (lat === null || lon === null) return { cidade: null, previsao: null, erro: null };
      return { cidade: cidade && { nome: cidade.nome, regiao: cidade.regiao }, ...(await previsao(lat, lon)) };
    },
    acoes: {},
  };
}
