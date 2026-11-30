/**
 * Adapter for the flow-brave local service (the parent folder, .agents/brave),
 * which serves this app as the Brave new tab page (and the toolbar popup)
 * and owns the data, all of it in the Obsidian vault or the service's cache:
 * tab groups synced to notes, the focus session, the YouTube watch-later
 * list, the daily routine (Prática/Rotinas.md) and which sections are on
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

/** Same port as the service's WebSocket (servico.mjs, FLOW_BRAVE_PORTA). */
const SERVICE_URL = 'http://127.0.0.1:47291';

export const isInsideExtension = () => location.protocol === 'chrome-extension:';

/** Wire formats (Portuguese, like the service and the notes). */
interface WireItem {
  id: string;
  titulo: string;
  categoria: string | null;
  motivo: string | null;
  revisar: string | null;
  adiamentos: number;
  prioridade: number;
  notas: { quando: string; texto: string }[];
  tocadoEm: string;
}
interface WireFocus {
  id: string;
  titulo: string;
  desde: string;
}
interface WireVideo {
  id: string;
  titulo: string;
  canal: string;
  duracao: string;
  thumb: string;
  url: string;
}

/** The focus session lives in the service (not in this page), because the
 * toolbar badge, the popup and every open new tab must agree on it, and the
 * service is what notices the group being closed by hand. */
export interface Focus {
  id: string;
  title: string;
  startedAt: string;
}

function itemFromWire(item: WireItem): BacklogItem {
  return {
    id: item.id,
    title: item.titulo,
    lastTouchedAt: item.tocadoEm,
    postponeCount: item.adiamentos,
    priority: item.prioridade,
    notes: item.notas.map((note) => ({ at: note.quando, text: note.texto })),
    ...(item.categoria ? { category: item.categoria } : {}),
    ...(item.motivo ? { motivation: item.motivo } : {}),
    ...(item.revisar ? { reviewOn: item.revisar } : {}),
  };
}

const focusFromWire = (focus: WireFocus | null): Focus | undefined =>
  focus ? { id: focus.id, title: focus.titulo, startedAt: focus.desde } : undefined;

async function get<T>(path: string): Promise<T | undefined> {
  if (!isInsideExtension()) return undefined;
  try {
    const response = await fetch(`${SERVICE_URL}${path}`);
    return response.ok ? ((await response.json()) as T) : undefined;
  } catch {
    return undefined;
  }
}

/** Backlog items, or undefined when the service can't be reached. */
export async function fetchBacklog(): Promise<BacklogItem[] | undefined> {
  const body = await get<{ itens: WireItem[] }>('/secao/backlog');
  return body?.itens.map(itemFromWire);
}

/** The focus (cheap; polled while a focus screen is up). null = service down. */
export async function fetchFocus(): Promise<Focus | undefined | null> {
  const body = await get<{ foco: WireFocus | null }>('/secao/foco');
  return body === undefined ? null : focusFromWire(body.foco);
}

/** Sections the page can show, in the service's order (config.mjs SECOES). */
export type SectionId = 'rotina' | 'backlog' | 'youtube';

export interface Config {
  /** Every known section once, in display order; inactive ones are not fetched. */
  sections: { id: SectionId; active: boolean }[];
  apps: { name: string; url: string }[];
}

/** The page's config (flow.config.json, key `brave`), or undefined when the service can't be reached. */
export async function fetchConfig(): Promise<Config | undefined> {
  const body = await get<{ secoes: { id: SectionId; ativa: boolean }[]; apps: { nome: string; url: string }[] }>('/config');
  return (
    body && {
      sections: body.secoes.map((section) => ({ id: section.id, active: section.ativa })),
      apps: body.apps.map((app) => ({ name: app.nome, url: app.url })),
    }
  );
}

export async function saveConfig(config: Config): Promise<ActionResult> {
  return post('/config', {
    secoes: config.sections.map((section) => ({ id: section.id, ativa: section.active })),
    apps: config.apps.map((app) => ({ nome: app.name, url: app.url })),
  });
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

/** Today's variant of a block (back to the full list on the next day). */
export const setBlockVariant = (blockId: string, variantId: string) =>
  postAction('rotina', { acao: 'variante', bloco: blockId, variante: variantId });

export interface WatchLater {
  videos: Video[];
  /** The service is fetching the list from YouTube right now. */
  refreshing: boolean;
  /** Last fetch failed (not logged in, YouTube changed): short reason. */
  error?: string;
}

export async function fetchWatchLater(): Promise<WatchLater | undefined> {
  const body = await get<{ videos: WireVideo[]; atualizando: boolean; erro: string | null }>('/secao/youtube');
  return (
    body && {
      videos: body.videos.map((video) => ({
        id: video.id,
        title: video.titulo,
        channel: video.canal,
        duration: video.duracao,
        thumbnail: video.thumb,
        url: video.url,
      })),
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

const postAction = (section: SectionId | 'foco', body: Record<string, unknown>) => post(`/acao/${section}`, body);

/** Opens (or focuses) the tab group, starts the focus session and brain.fm. */
export const openItem = (id: string) => postAction('backlog', { acao: 'abrir', id });

/** Brings the focused group to the front again, without restarting anything. */
export const goToGroup = (id: string) => postAction('foco', { acao: 'irAoGrupo', id });

/** Ends the focus session: pauses brain.fm and closes (saves) the group. */
export const endFocus = () => postAction('foco', { acao: 'encerrar' });

/** Persists a postpone computed by backlog.nextPostpone. */
export const postponeItem = (id: string, reviewOn: string, postponeCount: number) =>
  postAction('backlog', { acao: 'adiar', id, revisar: reviewOn, adiamentos: postponeCount });

/** Appends a timestamped note to the group's Obsidian note. */
export const addNote = (id: string, text: string) => postAction('backlog', { acao: 'nota', id, texto: text });

/** Persists new Elo ratings computed by backlog.rankMatches. */
export const savePriorities = (ratings: ReadonlyMap<string, number>) =>
  postAction('backlog', { acao: 'priorizar', prioridades: Object.fromEntries(ratings) });

export const removeVideo = (id: string) => postAction('youtube', { acao: 'remover', videoId: id });

export const refreshWatchLater = () => postAction('youtube', { acao: 'atualizar' });
