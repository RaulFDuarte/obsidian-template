/**
 * Adapter for the flow-brave local service (the parent folder, .agents/brave),
 * which serves this app as the Brave new tab page (and the toolbar popup)
 * and owns the data, all of it in the Obsidian vault or the service's cache:
 * missions (tab groups synced to notes and undated tasks of Projetos), the
 * day's agenda, the focus session, the YouTube watch-later list and followed
 * channels, the daily routine (Prática/Rotinas.md), the daily reads
 * (Wikipedia, LeetCode, newsletter), today's weather and the page's config
 * (.agents/flow.config.json). The only module that knows that service
 * exists: the rules stay in backlog.ts / watchLater.ts / rulesEngine.ts, the
 * screens stay dumb.
 *
 * Every section has the same two routes: GET /secao/<id> for its data and
 * POST /acao/<id> for its actions. The service only answers requests from
 * the extension's own origin, so outside the extension (`npm run dev`)
 * everything here is unavailable.
 */

import type { BacklogItem } from './backlog.ts';
import type { Video } from './watchLater.ts';
import type { Block, Quest, QuestStatus } from './types.ts';
import type { CalendarMission } from './calendar.ts';
import type { Background, ThemeSetting } from './theme/theme.ts';
import { isPresetId, DEFAULT_THEME } from './theme/theme.ts';

/** Same port as the service's WebSocket (servico.mjs, FLOW_BRAVE_PORTA). */
export const SERVICE_URL = 'http://127.0.0.1:47291';

export const isInsideExtension = () => location.protocol === 'chrome-extension:';

/** Wire formats (Portuguese, like the service and the notes). */
interface WireItem {
  id: string;
  tipo: 'grupo' | 'tarefa';
  titulo: string;
  epico: string | null;
  categoria: string | null;
  motivo: string | null;
  revisar: string | null;
  adiamentos: number;
  prioridade: number;
  notas: { quando: string; texto: string }[];
  tocadoEm: string;
  excluido?: { abas: number; desde: string } | null;
}
interface WireFocus {
  id: string;
  titulo: string;
  desde: string;
  avisos?: string[];
}
interface WireVideo {
  id: string;
  titulo: string;
  canal: string;
  duracao: string;
  thumb: string;
  url: string;
}
interface WireAgenda {
  id: string;
  titulo: string;
  categoria: string | null;
  hora: string | null;
  atrasada: boolean;
  prazo: boolean;
  grupo: string | null;
}
interface WireDaily {
  fonte: string;
  tipo: string;
  rotulo: string;
  titulo: string;
  resumo: string;
  detalhe: string | null;
  imagem: string | null;
  url: string | null;
  comentarios: string | null;
  fixa: boolean;
}

/** The focus session lives in the service (not in this page), because the
 * toolbar badge, the popup and every open new tab must agree on it, and the
 * service is what notices the group being closed by hand. */
export interface Focus {
  id: string;
  title: string;
  startedAt: string;
  /** What went wrong opening it (group, brain.fm). The tab that opened the
   * mission reloads as the mission page before the answer arrives, so the
   * service keeps them here. */
  warnings?: string[];
}

function itemFromWire(item: WireItem): BacklogItem {
  return {
    id: item.id,
    kind: item.tipo === 'tarefa' ? 'task' : 'group',
    title: item.titulo,
    lastTouchedAt: item.tocadoEm,
    postponeCount: item.adiamentos,
    priority: item.prioridade,
    notes: item.notas.map((note) => ({ at: note.quando, text: note.texto })),
    ...(item.categoria ? { category: item.categoria } : {}),
    ...(item.motivo ? { motivation: item.motivo } : {}),
    ...(item.revisar ? { reviewOn: item.revisar } : {}),
    ...(item.epico ? { epic: item.epico } : {}),
    ...(item.excluido ? { deleted: { tabs: item.excluido.abas, since: item.excluido.desde } } : {}),
  };
}

const focusFromWire = (focus: WireFocus | null): Focus | undefined =>
  focus
    ? { id: focus.id, title: focus.titulo, startedAt: focus.desde, ...(focus.avisos?.length ? { warnings: focus.avisos } : {}) }
    : undefined;

async function get<T>(path: string): Promise<T | undefined> {
  if (!isInsideExtension()) return undefined;
  try {
    const response = await fetch(`${SERVICE_URL}${path}`);
    return response.ok ? ((await response.json()) as T) : undefined;
  } catch {
    return undefined;
  }
}

/** Missions (tab groups and undated tasks), or undefined when the service can't be reached. */
export async function fetchBacklog(): Promise<BacklogItem[] | undefined> {
  const body = await get<{ itens: WireItem[] }>('/secao/missoes');
  return body?.itens.map(itemFromWire);
}

/** A task of Projetos for today (⏳/📅 today or overdue). */
export interface AgendaItem {
  id: string;
  title: string;
  category?: string;
  /** "HH:mm" written in the task's text ("Dentista 9h"), when there is one. */
  time?: string;
  overdue: boolean;
  /** Its 📅 due date is today or past. */
  due: boolean;
  /** The mission (tab group note id) when the task is a Brave group. */
  group?: string;
}

export async function fetchAgenda(): Promise<AgendaItem[] | undefined> {
  const body = await get<{ itens: WireAgenda[] }>('/secao/agenda');
  return body?.itens.map((item) => ({
    id: item.id,
    title: item.titulo,
    overdue: item.atrasada,
    due: item.prazo,
    ...(item.categoria ? { category: item.categoria } : {}),
    ...(item.hora ? { time: item.hora } : {}),
    ...(item.grupo ? { group: item.grupo } : {}),
  }));
}

/** Checks an agenda task off in Projetos ([x] ✅ today). */
export const completeAgendaItem = (id: string) => postAction('agenda', { acao: 'concluir', id });

/** One of the day's reads (fontes/dodia.mjs): a built-in source or an extra feed. */
export interface DailyRead {
  /** The source's key: a built-in id ("wikipedia") or the feed's URL. Same as `DailyEntry.id`. */
  source: string;
  /** The built-in id, or "feed". */
  kind: string;
  label: string;
  title: string;
  /** Plain text; paragraphs separated by a blank line. */
  summary: string;
  /** A short line under the title (difficulty, points, credit). */
  detail?: string;
  image?: string;
  url?: string;
  /** Hacker News: the discussion page. */
  commentsUrl?: string;
  /** Shown on every new tab; the others take turns (`Config.dailyRotation` of them per new tab). */
  fixed: boolean;
}

export async function fetchDaily(): Promise<{ reads: DailyRead[]; errors: string[] } | undefined> {
  const body = await get<{ itens: WireDaily[]; erros: string[] }>('/secao/dodia');
  return (
    body && {
      reads: body.itens.map((item) => ({
        source: item.fonte,
        kind: item.tipo,
        label: item.rotulo,
        title: item.titulo,
        summary: item.resumo,
        ...(item.detalhe ? { detail: item.detalhe } : {}),
        ...(item.imagem ? { image: item.imagem } : {}),
        ...(item.url ? { url: item.url } : {}),
        ...(item.comentarios ? { commentsUrl: item.comentarios } : {}),
        fixed: item.fixa,
      })),
      errors: body.erros,
    }
  );
}

/** The focus (cheap; polled while a focus screen is up). null = service down. */
export async function fetchFocus(): Promise<Focus | undefined | null> {
  const body = await get<{ foco: WireFocus | null }>('/secao/foco');
  return body === undefined ? null : focusFromWire(body.foco);
}

/** Sections the page can show, in the service's order (config.mjs SECOES). */
export type SectionId = 'hoje' | 'missoes' | 'youtube' | 'dodia';

export interface Section {
  id: SectionId;
  active: boolean;
  /** Columns of the 12-column grid. */
  width: number;
}

/** A place for the weather, from Open-Meteo's geocoding. */
export interface City {
  name: string;
  /** "São Paulo, Brasil" (state and country), to tell namesakes apart. */
  region: string;
  lat: number;
  lon: number;
}

/** Off (not fetched), fixed (on every new tab) or rotating (takes turns). */
export type DailyState = 'off' | 'fixed' | 'rotating';

/** One source of Do dia in the config's single list: a built-in one (`id` only) or an extra feed (`id` is its URL). */
export interface DailyEntry {
  id: string;
  state: DailyState;
  /** Extra feeds only. */
  name?: string;
  url?: string;
}

export interface Config {
  /** Every known section once, in display order; inactive ones are not fetched. */
  sections: Section[];
  /** Favorites (the Brave bookmarks bar) shown on the top bar before the "+N": 10 to 20. */
  favoritesOnTop: number;
  /** Where the weather is for; null = the browser's location. */
  city: City | null;
  /** The old top bar shortcuts, until the page moves them to the bookmarks bar (then empty, and the key leaves the file). */
  legacyApps: { name: string; url: string }[];
  /** YouTube channels whose newest video shows up in the watch-later column. */
  channels: { url: string }[];
  /** The daily reads, built-in sources and extra feeds in one list (a built-in one can be deleted; "restore" brings them back). Up to 9 fixed. */
  daily: DailyEntry[];
  /** How many of the rotating reads show at once (1 to 5). */
  dailyRotation: number;
  /** Hoje's week as an hour grid (A) instead of a list per day (B, the default). */
  weekGrid: boolean;
  /** First day of the week (0 = domingo), from the vault's `weekStart`; null = the browser's locale. Read only. */
  firstDay: number | null;
  /** The look of the page: a preset and a few overrides (config.tema). */
  theme: ThemeSetting;
}

type WireBackground = { tipo: 'degrade'; de: string; para: string } | { tipo: 'imagem'; url: string };
interface WireTheme {
  preset: string;
  acento?: string;
  fundo?: WireBackground;
  desfoque?: number;
}
const themeFromWire = (wire?: WireTheme): ThemeSetting =>
  wire && isPresetId(wire.preset)
    ? {
        preset: wire.preset,
        ...(wire.acento ? { accent: wire.acento } : {}),
        ...(wire.fundo ? { background: (wire.fundo.tipo === 'degrade' ? { kind: 'gradient', from: wire.fundo.de, to: wire.fundo.para } : { kind: 'image', url: wire.fundo.url }) satisfies Background } : {}),
        ...(wire.desfoque !== undefined ? { blur: wire.desfoque } : {}),
      }
    : DEFAULT_THEME;
const themeToWire = (theme: ThemeSetting): WireTheme => ({
  preset: theme.preset,
  ...(theme.accent ? { acento: theme.accent } : {}),
  ...(theme.background ? { fundo: theme.background.kind === 'gradient' ? { tipo: 'degrade', de: theme.background.from, para: theme.background.to } : { tipo: 'imagem', url: theme.background.url } } : {}),
  ...(theme.blur !== undefined ? { desfoque: theme.blur } : {}),
});

interface WireCity {
  nome: string;
  regiao: string;
  lat: number;
  lon: number;
}
const cityFromWire = (city: WireCity): City => ({ name: city.nome, region: city.regiao, lat: city.lat, lon: city.lon });

type WireDailyState = 'desligada' | 'fixa' | 'rodizio';
const DAILY_STATE_FROM_WIRE: Record<WireDailyState, DailyState> = { desligada: 'off', fixa: 'fixed', rodizio: 'rotating' };
const DAILY_STATE_TO_WIRE: Record<DailyState, WireDailyState> = { off: 'desligada', fixed: 'fixa', rotating: 'rodizio' };

interface WireConfig {
  secoes: { id: SectionId; ativa: boolean; largura: number }[];
  favoritosNoTopo: number;
  cidade: WireCity | null;
  apps?: { nome: string; url: string }[];
  canais: { url: string }[];
  leituras: ({ id: string; estado: WireDailyState } | { nome: string; url: string; estado: WireDailyState })[];
  leiturasEmRodizio: number;
  semanaGrade: boolean;
  inicioSemana?: number | null;
  tema?: WireTheme;
}

/** The page's config (flow.config.json, key `brave`), or undefined when the service can't be reached. */
export async function fetchConfig(): Promise<Config | undefined> {
  const body = await get<WireConfig>('/config');
  return (
    body && {
      sections: body.secoes.map((section) => ({ id: section.id, active: section.ativa, width: section.largura })),
      favoritesOnTop: body.favoritosNoTopo,
      city: body.cidade && cityFromWire(body.cidade),
      legacyApps: (body.apps ?? []).map((app) => ({ name: app.nome, url: app.url })),
      channels: body.canais.map((channel) => ({ url: channel.url })),
      daily: body.leituras.map((entry): DailyEntry =>
        'url' in entry
          ? { id: entry.url, name: entry.nome, url: entry.url, state: DAILY_STATE_FROM_WIRE[entry.estado] }
          : { id: entry.id, state: DAILY_STATE_FROM_WIRE[entry.estado] }
      ),
      dailyRotation: body.leiturasEmRodizio,
      weekGrid: body.semanaGrade === true,
      firstDay: body.inicioSemana ?? null,
      theme: themeFromWire(body.tema),
    }
  );
}

export async function saveConfig(config: Config): Promise<ActionResult> {
  return post('/config', {
    secoes: config.sections.map((section) => ({ id: section.id, ativa: section.active, largura: section.width })),
    favoritosNoTopo: config.favoritesOnTop,
    cidade: config.city && { nome: config.city.name, regiao: config.city.region, lat: config.city.lat, lon: config.city.lon },
    ...(config.legacyApps.length ? { apps: config.legacyApps.map((app) => ({ nome: app.name, url: app.url })) } : {}),
    canais: config.channels.map((channel) => ({ url: channel.url })),
    leituras: config.daily.map((entry) => ({
      ...(entry.url !== undefined ? { nome: entry.name ?? entry.url, url: entry.url } : { id: entry.id }),
      estado: DAILY_STATE_TO_WIRE[entry.state],
    })),
    leiturasEmRodizio: config.dailyRotation,
    semanaGrade: config.weekGrid,
    tema: themeToWire(config.theme),
  });
}

/** Git sync state of the vault (service sincronia.mjs). The token itself never comes back: only whether there is one. */
export interface SyncStatus {
  hasToken: boolean;
  user: string;
  /** https address of the vault's origin (what the phone app clones); null when it has none. */
  repo: string | null;
  lastSync: string | null;
  error: string | null;
  syncing: boolean;
}

interface WireSync {
  token: boolean;
  usuario: string;
  repo: string | null;
  ultimoSync: string | null;
  erro: string | null;
  sincronizando: boolean;
}

export async function fetchSync(): Promise<SyncStatus | undefined> {
  const body = await get<WireSync>('/sincronia');
  return body && { hasToken: body.token, user: body.usuario, repo: body.repo, lastSync: body.ultimoSync, error: body.erro, syncing: body.sincronizando };
}

async function syncPost(body: Record<string, unknown>): Promise<{ ok: boolean; reason?: string; svg?: string }> {
  try {
    const response = await fetch(`${SERVICE_URL}/sincronia`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const result = (await response.json()) as { ok: boolean; motivo?: string; svg?: string };
    return { ok: result.ok, reason: result.motivo, svg: result.svg };
  } catch {
    return { ok: false, reason: 'Serviço flow-brave fora do ar.' };
  }
}

/** Saves the git user and token (an empty token keeps the saved one). */
export const saveSyncCredentials = (user: string, token: string) => syncPost({ acao: 'salvar', usuario: user, token });
export const removeSyncToken = () => syncPost({ acao: 'remover' });
export const syncNow = () => syncPost({ acao: 'agora' });
/** The QR Code (SVG) with {repo, usuario, token} for the phone app, generated by the service. Only on request. */
export const fetchSyncQr = () => syncPost({ acao: 'qr' });

/** Today's forecast where the user is (Open-Meteo, through the service, cached for an hour). */
export interface Forecast {
  /** WMO weather code of the day (weather.ts turns it into an icon). */
  code: number | null;
  min: number;
  max: number;
  /** Chance of rain (%) for each hour of today, 0-23; null where unknown. */
  rain: (number | null)[];
}

export interface Weather {
  /** The config's city; null when the forecast is for the browser's location (or there is none). */
  city: { name: string; region: string } | null;
  forecast: Forecast | null;
  error: string | null;
}

/** Today's weather for the config's city or, without one, for these coordinates. undefined = service down. */
export async function fetchWeather(coords?: { lat: number; lon: number }): Promise<Weather | undefined> {
  const query = coords ? `?lat=${coords.lat.toFixed(3)}&lon=${coords.lon.toFixed(3)}` : '';
  const body = await get<{
    cidade: { nome: string; regiao: string } | null;
    previsao: { codigo: number | null; min: number; max: number; chuva: (number | null)[] } | null;
    erro: string | null;
  }>(`/secao/tempo${query}`);
  return (
    body && {
      city: body.cidade && { name: body.cidade.nome, region: body.cidade.regiao },
      forecast: body.previsao && { code: body.previsao.codigo, min: body.previsao.min, max: body.previsao.max, rain: body.previsao.chuva },
      error: body.erro,
    }
  );
}

/** Cities with this name (Open-Meteo geocoding), most populous first. undefined = search failed. */
export async function searchCities(name: string): Promise<City[] | undefined> {
  const body = await get<{ cidades: WireCity[]; erro?: string }>(`/secao/tempo?busca=${encodeURIComponent(name)}`);
  return body && !body.erro ? body.cidades.map(cityFromWire) : undefined;
}

/** Routine statuses on the wire, as written in the note's checkboxes (fontes/rotina.mjs). */
const STATUS_TO_WIRE: Record<QuestStatus, string> = {
  pending: 'pendente',
  done: 'feita',
  skipped: 'pulada',
  snoozed: 'adiada',
  waiting: 'aguardando',
};
const STATUS_FROM_WIRE = Object.fromEntries(Object.entries(STATUS_TO_WIRE).map(([status, wire]) => [wire, status])) as Record<
  string,
  QuestStatus
>;

interface WireBlock {
  id: string;
  titulo: string;
  horario: string;
  horarioOriginal?: string | null;
  variante: string;
  variantes: { id: string; titulo: string; tarefas: string[] }[];
  tarefas: { id: string; titulo: string; principal: boolean; motivo: string | null; status: string; ultimaVez: string | null }[];
}

export interface Routine {
  /** Prática/Rotinas.md exists (without it the section shows how to start one). */
  exists: boolean;
  blocks: Block[];
  /** Quest ids are "<block id>/<task id>": a task belongs to one block. */
  questsById: Map<string, Quest>;
}

/** The routine blocks from the vault, or undefined when the service can't be reached. */
export async function fetchRoutine(): Promise<Routine | undefined> {
  const body = await get<{ existe: boolean; blocos: WireBlock[] }>('/secao/rotina');
  if (body === undefined) return undefined;
  const questsById = new Map<string, Quest>();
  const blocks = body.blocos.map((block): Block => {
    block.tarefas.forEach((task, index) => {
      const id = `${block.id}/${task.id}`;
      questsById.set(id, {
        id,
        title: task.titulo,
        type: task.principal ? 'main' : 'side',
        status: STATUS_FROM_WIRE[task.status] ?? 'pending',
        // The note's order is the block's order, and the urgency the rules engine drops by.
        urgencyRank: index + 1,
        ...(task.ultimaVez ? { lastCompletedAt: new Date(`${task.ultimaVez}T00:00`).toISOString() } : {}),
        ...(task.motivo ? { motivation: task.motivo } : {}),
      });
    });
    return {
      id: block.id,
      label: block.titulo,
      scheduledStart: block.horario,
      ...(block.horarioOriginal ? { originalStart: block.horarioOriginal } : {}),
      activeVariantId: block.variante,
      variants: block.variantes.map((variant) => ({
        id: variant.id,
        label: variant.titulo,
        questIds: variant.tarefas.map((task) => `${block.id}/${task}`),
      })),
    };
  });
  return { exists: body.existe, blocks, questsById };
}

/** Writes a routine task's new status to its checkbox in Prática/Rotinas.md. */
export function setQuestStatus(questId: string, status: QuestStatus): Promise<ActionResult> {
  const [block, task] = questId.split('/');
  return postAction('rotina', { acao: 'marcar', bloco: block, tarefa: task, status: STATUS_TO_WIRE[status] });
}

/** Moves a block's start today only (null = back to the note's time); the service forgets it at the turn of the day. */
export const postponeBlock = (blockId: string, time: string | null) => postAction('rotina', { acao: 'adiar', bloco: blockId, horario: time });

/** Today's variant of a block (back to the full list on the next day). */
export const setBlockVariant = (blockId: string, variantId: string) =>
  postAction('rotina', { acao: 'variante', bloco: blockId, variante: variantId });

export interface WatchLater {
  videos: Video[];
  /** Newest video of each followed channel (last week), not yet dismissed. */
  followed: Video[];
  /** The service is fetching the list from YouTube right now. */
  refreshing: boolean;
  /** Last fetch failed (not logged in, YouTube changed): short reason. */
  error?: string;
}

const videoFromWire = (video: WireVideo): Video => ({
  id: video.id,
  title: video.titulo,
  channel: video.canal,
  duration: video.duracao,
  thumbnail: video.thumb,
  url: video.url,
});

export async function fetchWatchLater(): Promise<WatchLater | undefined> {
  const body = await get<{ videos: WireVideo[]; seguidos?: WireVideo[]; atualizando: boolean; erro: string | null }>('/secao/youtube');
  return (
    body && {
      videos: body.videos.map(videoFromWire),
      followed: (body.seguidos ?? []).map((video) => ({ ...videoFromWire(video), followed: true })),
      refreshing: body.atualizando,
      ...(body.erro ? { error: body.erro } : {}),
    }
  );
}

export interface ActionResult {
  ok: boolean;
  /** Short, user-facing notes on partial failures (group didn't open,
   * brain.fm button not found) — shown discreetly, never blocking. */
  warnings: string[];
}

async function post(path: string, body: Record<string, unknown>): Promise<ActionResult> {
  try {
    const response = await fetch(`${SERVICE_URL}${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      // Priority writes are flushed when the tab closes; keepalive lets them finish.
      keepalive: true,
    });
    const result = (await response.json()) as { ok: boolean; motivo?: string; avisos?: string[] };
    return { ok: result.ok, warnings: result.avisos ?? (result.motivo ? [result.motivo] : []) };
  } catch {
    return { ok: false, warnings: ['Serviço flow-brave fora do ar.'] };
  }
}

/** Data sources on the service (fontes/): a section can draw on more than one. */
type Source = 'foco' | 'missoes' | 'agenda' | 'rotina' | 'youtube' | 'dodia';
const postAction = (source: Source, body: Record<string, unknown>) => post(`/acao/${source}`, body);

/** This page's own tab, when it is one (the toolbar popup isn't). Extension
 * pages reach chrome.tabs.getCurrent without any permission. */
async function currentTabId(): Promise<number | undefined> {
  const tabs = (globalThis as { chrome?: { tabs?: { getCurrent?: () => Promise<{ id?: number } | undefined> } } }).chrome?.tabs;
  try {
    return (await tabs?.getCurrent?.())?.id;
  } catch {
    return undefined;
  }
}

/** Opens a mission: starts the focus session and brain.fm, and this tab
 * becomes the first tab of the mission's group (the group is born from it
 * when there is none: an undated task, a group deleted in Brave). The
 * extension then reloads this tab as the mission page. */
export async function openItem(id: string, origin?: FocusOrigin): Promise<ActionResult> {
  const tab = await currentTabId();
  return postAction('missoes', {
    acao: 'abrir',
    id,
    ...(tab !== undefined ? { aba: tab } : {}),
    ...(origin ? { origem: { tipo: 'projetos', missao: origin.mission } } : {}),
  });
}

/** Where a focus started, so ending it can go back there. Only Projetos for now: `mission` is the task's id there. */
export interface FocusOrigin {
  kind: 'projects';
  mission: string | null;
}

/** Where the new tab goes right after a focus that started in `origin` ended (null = nowhere). */
export async function fetchFocusReturn(): Promise<{ origin: FocusOrigin; title: string } | null> {
  const body = await get<{ retorno: { origem: { tipo: 'projetos'; missao: string | null }; titulo: string } | null }>('/secao/foco');
  const back = body?.retorno;
  return back ? { origin: { kind: 'projects', mission: back.origem.missao }, title: back.titulo } : null;
}

/** This tab went back already: the next new tab must not. */
export const ackFocusReturn = () => postAction('foco', { acao: 'retornoLido' });

/** Postpones the focused item to `reviewOn` (a day the user chose) and ends the focus. */
export async function postponeAndEndFocus(id: string, reviewOn: string, postponeCount: number): Promise<ActionResult> {
  const postponed = await postponeItem(id, reviewOn, postponeCount);
  if (!postponed.ok) return postponed;
  return endFocus();
}

/** A group deleted in Brave was done: its task is checked off and the note archived. */
export const completeDeleted = (id: string) => postAction('missoes', { acao: 'concluir', id });

/** A group deleted in Brave stays a mission (task back to `[ ]`); the group comes back on the next open. */
export const keepMission = (id: string) => postAction('missoes', { acao: 'manter', id });

/** Brings the focused group to the front again, without restarting anything. */
export const goToGroup = (id: string) => postAction('foco', { acao: 'irAoGrupo', id });

/** Ends the focus session: pauses brain.fm and closes (saves) the group. */
export const endFocus = () => postAction('foco', { acao: 'encerrar' });

/** Persists a postpone computed by backlog.nextPostpone. */
export const postponeItem = (id: string, reviewOn: string, postponeCount: number) =>
  postAction('missoes', { acao: 'adiar', id, revisar: reviewOn, adiamentos: postponeCount });

/** Appends a timestamped note to the group's Obsidian note. */
export const addNote = (id: string, text: string) => postAction('missoes', { acao: 'nota', id, texto: text });

/** Persists new Elo ratings computed by backlog.rankMatches. */
export const savePriorities = (ratings: ReadonlyMap<string, number>) =>
  postAction('missoes', { acao: 'priorizar', prioridades: Object.fromEntries(ratings) });

export const removeVideo = (id: string) => postAction('youtube', { acao: 'remover', videoId: id });

export const refreshWatchLater = () => postAction('youtube', { acao: 'atualizar' });

/** A followed channel's video leaves the column for good (it isn't in Watch Later to remove). */
export const dismissFollowed = (id: string) => postAction('youtube', { acao: 'dispensar', videoId: id });

export const refreshDaily = () => postAction('dodia', { acao: 'atualizar' });

// --- projetos: the missions of Projetos for the calendar (fontes/projetos.mjs) -------------------

interface WireMission {
  tarefa: true;
  id: string;
  aberta: boolean;
  feita: boolean;
  titulo: string;
  epico: boolean;
  hora: string | null;
  agendada: string | null;
  prazo: string | null;
  grupo: { nome: string } | null;
  nota: string | null;
  detalhes: string[];
  filhos: WireChild[];
}
type WireChild = WireMission | { tarefa: false; texto: string; detalhes: string[]; filhos: WireChild[] };

/** A line under a mission in Projetos: a sub-task (checkbox) or a bullet. */
export interface SubItem {
  text: string;
  task: boolean;
  done: boolean;
  children: SubItem[];
}

export interface ProjectMission extends CalendarMission {
  /** The area's id (its heading in Projetos, emoji and all): what `createMission` takes in `area`. */
  areaId: string;
  /** Has missions below it (the creator files into it with `#área/épico`). */
  epic: boolean;
  /** The note linked to it (the group's, or the line's first link). */
  note?: string;
  /** The lines under it: sub-tasks, bullets and loose text. */
  children: SubItem[];
}

/** An area of Projetos (a heading). */
export interface ProjectArea {
  /** The heading, emoji and all. */
  id: string;
  /** The heading without the emoji. */
  name: string;
}

export interface Projects {
  /** The headings, in file order. */
  areas: ProjectArea[];
  /** Every mission of Projetos, nested ones included, in file order. */
  missions: ProjectMission[];
  /** The manual order of each day: `{ "YYYY-MM-DD": [id, ...] }`. */
  order: Record<string, string[]>;
}

const looseLine = (text: string): SubItem => ({ text, task: false, done: false, children: [] });
const subItem = (child: WireChild): SubItem =>
  child.tarefa
    ? { text: child.titulo, task: true, done: child.feita, children: child.filhos.map(subItem) }
    : { text: child.texto, task: false, done: false, children: [...child.detalhes.map(looseLine), ...child.filhos.map(subItem)] };

/** The missions of Projetos and the order of each day, or undefined when the service can't be reached. */
export async function fetchProjects(): Promise<Projects | undefined> {
  const body = await get<{ areas: { id: string; nome: string; tarefas: WireChild[] }[]; ordem: Record<string, string[]> }>('/secao/projetos');
  if (body === undefined) return undefined;
  const missions: ProjectMission[] = [];
  const walk = (children: WireChild[], area: string, areaId: string) => {
    for (const child of children) {
      if (!child.tarefa) continue;
      missions.push({
        id: child.id,
        title: child.titulo,
        done: child.feita,
        open: child.aberta,
        area,
        areaId,
        epic: child.epico,
        children: [...child.detalhes.map(looseLine), ...child.filhos.map(subItem)],
        ...(child.hora ? { time: child.hora } : {}),
        ...(child.agendada ? { scheduled: child.agendada } : {}),
        ...(child.prazo ? { due: child.prazo } : {}),
        ...(child.grupo ? { group: child.grupo.nome } : {}),
        ...(child.nota ? { note: child.nota } : {}),
      });
      walk(child.filhos, area, areaId);
    }
  };
  for (const area of body.areas) walk(area.tarefas, area.nome, area.id);
  return { areas: body.areas.filter((area) => area.id).map((area) => ({ id: area.id, name: area.nome })), missions, order: body.ordem };
}

/** ⏳ and/or 📅 of a mission (null clears one). */
export const scheduleMission = (id: string, dates: { data?: string | null; prazo?: string | null }) =>
  post('/acao/projetos', { acao: 'agendar', id, ...dates });

/** The manual order of a day (the Painel's calendar file): every id must be a mission. */
export const setDayOrder = (date: string, ids: readonly string[]) => post('/acao/projetos', { acao: 'ordem', data: date, ids });

/** [x] ✅ today on a mission of Projetos. */
export const completeMission = (id: string) => post('/acao/projetos', { acao: 'concluir', id });

/** The first tabs a group's note keeps (`- [title](url)` lines), for the selected card. */
export async function fetchNoteTabs(path: string, max = 5): Promise<string[] | undefined> {
  const body = await get<{ texto: string }>(`/vault/nota?caminho=${encodeURIComponent(path)}`);
  if (body === undefined) return undefined;
  return [...body.texto.matchAll(/^- \[([^\]]*)\]\([a-z][\w+.-]*:[^)]*\)/gim)].slice(0, max).map((match) => match[1]!.trim() || 'aba');
}

/** A projetos action's answer: `id` is the mission's (final) id after the write. */
export interface MissionResult extends ActionResult {
  id?: string;
}

async function postProjects(body: Record<string, unknown>): Promise<MissionResult> {
  try {
    const response = await fetch(`${SERVICE_URL}/acao/projetos`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    const result = (await response.json()) as { ok: boolean; id?: string; motivo?: string };
    return { ok: result.ok, warnings: result.motivo ? [result.motivo] : [], ...(result.id ? { id: result.id } : {}) };
  } catch {
    return { ok: false, warnings: ['Serviço flow-brave fora do ar.'] };
  }
}

export interface NewMission {
  text: string;
  /** An area's id; without one, the service files it under 📋️ Sem Categoria. */
  area?: string;
  /** An epic's mission id (inside `area`). */
  epic?: string;
  scheduled?: string;
  deadline?: string;
  time?: string;
}

/** Creates a mission in Projetos (➕ today and 🆔). */
export const createMission = (mission: NewMission) =>
  postProjects({
    acao: 'criar',
    texto: mission.text,
    ...(mission.area ? { area: mission.area } : {}),
    ...(mission.epic ? { epico: mission.epic } : {}),
    ...(mission.scheduled ? { agendada: mission.scheduled } : {}),
    ...(mission.deadline ? { prazo: mission.deadline } : {}),
    ...(mission.time ? { hora: mission.time } : {}),
  });

/** ⏳ and, when given, the time of a mission, answering its final id (A in Hoje). Takes the `t-` ids of Hoje too. */
export const scheduleMissionAt = (id: string, date: string, time?: string) =>
  postProjects({ acao: 'agendar', id, data: date, ...(time !== undefined ? { hora: time } : {}) });
