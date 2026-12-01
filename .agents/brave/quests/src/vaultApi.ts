/**
 * Adapter for the vault side of the flow-brave service: the `projetos` source
 * (missions with a stable id, grouped in areas and epics) and the `/vault/…`
 * routes (folders, notes, search, links, attachments). It is the backend of
 * the screens that replace Obsidian (Projetos, Notas e recursos, the palette).
 *
 * Like flowBrave.ts, it only converts the wire format (Portuguese, as the
 * notes) to the app's types and exposes one function per route or action.
 * Where a mission lives (today, a line of Prática/Projetos.md) is the
 * service's business: nothing here knows that file's format.
 *
 * Writes carry the version that was read; when the vault changed since, the
 * service refuses with 409 and the current state, which comes back here as
 * `{ ok: false, conflict: true, … }` for the screen to resolve.
 */

import { isInsideExtension, SERVICE_URL } from './flowBrave.ts';

// --- Missions and projects (source `projetos`) ---------------------------------

/** A line under a mission that is not a task (a bullet with context). */
export interface Bullet {
  kind: 'bullet';
  text: string;
  details: string[];
  children: MissionChild[];
}

export interface Mission {
  kind: 'mission';
  id: string;
  /** Still without 🆔: the id comes from the text and position and may change after an edit in Obsidian. */
  provisional: boolean;
  /** Of the mission itself; sent back with every write to detect a change made elsewhere. */
  version: string;
  /** The checkbox character (" ", "x", "/", "-"...). */
  status: string;
  open: boolean;
  done: boolean;
  /** The editable text (without the time, which is in `time`). */
  text: string;
  /** For display (wikilinks by their name). */
  title: string;
  time?: string;
  /** ⏳ */
  scheduled?: string;
  /** 📅 */
  due?: string;
  created?: string;
  completed?: string;
  recurring: boolean;
  /** 🏅n: the position in the priority ranking. */
  ranking?: number;
  /** A Brave tab group: its name and whether it is open (🟢) or closed (⚪). */
  group?: { name: string; state: 'aberto' | 'fechado' | null };
  /** Path of the linked note (the group's, or the line's first link). */
  note?: string;
  /** An epic: has missions below. */
  epic: boolean;
  counts?: Counts;
  details: string[];
  children: MissionChild[];
}

export type MissionChild = Mission | Bullet;

export interface Counts {
  total: number;
  done: number;
  open: number;
}

export interface Area {
  /** What actions take as `area`. */
  id: string;
  title: string;
  name: string;
  emoji?: string;
  missions: MissionChild[];
  counts: Counts;
}

export interface Projects {
  version: string;
  areas: Area[];
  /** Manual order of each day: { "AAAA-MM-DD": [id, ...] }. */
  order: Record<string, string[]>;
}

interface WireCounts {
  total: number;
  feitas: number;
  abertas: number;
}
interface WireChild {
  tarefa: boolean;
  texto: string;
  detalhes: string[];
  filhos: WireChild[];
  id?: string;
  provisorio?: boolean;
  versao?: string;
  status?: string;
  aberta?: boolean;
  feita?: boolean;
  titulo?: string;
  hora?: string | null;
  agendada?: string | null;
  prazo?: string | null;
  criada?: string | null;
  concluida?: string | null;
  recorrente?: boolean;
  ranking?: number | null;
  grupo?: { nome: string; estado: 'aberto' | 'fechado' | null } | null;
  nota?: string | null;
  epico?: boolean;
  contagens?: WireCounts | null;
}
interface WireArea {
  id: string;
  titulo: string;
  nome: string;
  emoji: string | null;
  tarefas: WireChild[];
  contagens: WireCounts;
}

const countsFromWire = (c: WireCounts): Counts => ({ total: c.total, done: c.feitas, open: c.abertas });

export function childFromWire(w: WireChild): MissionChild {
  const children = w.filhos.map(childFromWire);
  if (!w.tarefa) return { kind: 'bullet', text: w.texto, details: w.detalhes, children };
  return {
    kind: 'mission',
    id: w.id!,
    provisional: w.provisorio ?? false,
    version: w.versao ?? '',
    status: w.status ?? ' ',
    open: w.aberta ?? true,
    done: w.feita ?? false,
    text: w.texto,
    title: w.titulo ?? w.texto,
    recurring: w.recorrente ?? false,
    epic: w.epico ?? false,
    details: w.detalhes,
    children,
    ...(w.hora ? { time: w.hora } : {}),
    ...(w.agendada ? { scheduled: w.agendada } : {}),
    ...(w.prazo ? { due: w.prazo } : {}),
    ...(w.criada ? { created: w.criada } : {}),
    ...(w.concluida ? { completed: w.concluida } : {}),
    ...(w.ranking != null ? { ranking: w.ranking } : {}),
    ...(w.grupo ? { group: { name: w.grupo.nome, state: w.grupo.estado } } : {}),
    ...(w.nota ? { note: w.nota } : {}),
    ...(w.contagens ? { counts: countsFromWire(w.contagens) } : {}),
  };
}

async function getJson<T>(path: string): Promise<{ status: number; body?: T }> {
  if (!isInsideExtension()) return { status: 0 };
  try {
    const response = await fetch(`${SERVICE_URL}${path}`);
    return { status: response.status, body: (await response.json()) as T };
  } catch {
    return { status: 0 };
  }
}

async function postJson<T>(path: string, body: unknown): Promise<{ status: number; body?: T }> {
  try {
    const response = await fetch(`${SERVICE_URL}${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      // A note saved as the overlay (or the tab) closes must still arrive.
      keepalive: JSON.stringify(body).length < 60000,
    });
    return { status: response.status, body: (await response.json()) as T };
  } catch {
    return { status: 0 };
  }
}

const OFFLINE = 'Serviço flow-brave fora do ar.';

/** Every area with its missions, or undefined when the service can't be reached. */
export async function fetchProjects(): Promise<Projects | undefined> {
  const { body } = await getJson<{ versao: string; areas: WireArea[]; ordem?: Record<string, string[]> }>('/secao/projetos');
  return (
    body && {
      version: body.versao,
      order: body.ordem ?? {},
      areas: body.areas.map((area) => ({
        id: area.id,
        title: area.titulo,
        name: area.nome,
        missions: area.tarefas.map(childFromWire),
        counts: countsFromWire(area.contagens),
        ...(area.emoji ? { emoji: area.emoji } : {}),
      })),
    }
  );
}

export type MissionResult =
  | { ok: true; id: string; mission?: Mission }
  | { ok: false; conflict: boolean; reason: string; mission?: Mission };

interface WireMissionResult {
  ok: boolean;
  id?: string;
  missao?: WireChild | null;
  motivo?: string;
  conflito?: boolean;
}

/** Edits to one mission (or a new one). `version` = the mission's as read: a 409 means it changed meanwhile. */
export type MissionAction =
  | { action: 'criar'; text: string; area?: string; epic?: string; scheduled?: string; due?: string; time?: string }
  | { action: 'editar'; id: string; version?: string; text: string }
  | { action: 'concluir' | 'reabrir' | 'excluir'; id: string; version?: string }
  | { action: 'agendar'; id: string; version?: string; date?: string | null; due?: string | null; time?: string | null }
  | { action: 'mover'; id: string; version?: string; area?: string; epic?: string; before?: string; after?: string }
  | { action: 'reordenar'; id: string; version?: string; before?: string; after?: string };

/** The action as the service takes it (Portuguese keys; `undefined` keys are dropped by JSON). */
export function actionToWire(a: MissionAction): Record<string, unknown> {
  switch (a.action) {
    case 'criar':
      return { acao: 'criar', texto: a.text, area: a.area, epico: a.epic, agendada: a.scheduled, prazo: a.due, hora: a.time };
    case 'editar':
      return { acao: 'editar', id: a.id, versao: a.version, texto: a.text };
    case 'agendar':
      return { acao: 'agendar', id: a.id, versao: a.version, data: a.date, prazo: a.due, hora: a.time };
    case 'mover':
    case 'reordenar':
      return { acao: a.action, id: a.id, versao: a.version, area: 'area' in a ? a.area : undefined, epico: 'epic' in a ? a.epic : undefined, antes: a.before, depois: a.after };
    default:
      return { acao: a.action, id: a.id, versao: a.version };
  }
}

export async function missionAction(action: MissionAction): Promise<MissionResult> {
  const { status, body } = await postJson<WireMissionResult>('/acao/projetos', actionToWire(action));
  if (!body) return { ok: false, conflict: false, reason: status === 0 ? OFFLINE : `erro ${status}` };
  const mission = body.missao ? childFromWire(body.missao) : undefined;
  const asMission = mission?.kind === 'mission' ? { mission } : {};
  if (body.ok) return { ok: true, id: body.id ?? ('id' in action ? action.id : ''), ...asMission };
  return { ok: false, conflict: status === 409 || body.conflito === true, reason: body.motivo ?? 'falhou', ...asMission };
}

/** The manual order of a day (level 1 of the day strip). Provisional ids come back final. */
export async function saveDayOrder(date: string, ids: string[]): Promise<{ ok: boolean; ids?: string[]; reason?: string }> {
  const { body } = await postJson<{ ok: boolean; ids?: string[]; motivo?: string }>('/acao/projetos', { acao: 'ordem', data: date, ids });
  if (!body) return { ok: false, reason: OFFLINE };
  return { ok: body.ok, ...(body.ids ? { ids: body.ids } : {}), ...(body.motivo ? { reason: body.motivo } : {}) };
}

// --- Notes and resources (/vault/…) -------------------------------------------

export type EntryKind = 'pasta' | 'nota' | 'anexo' | 'outro';

export interface TreeEntry {
  name: string;
  path: string;
  kind: EntryKind;
  children?: TreeEntry[];
}

interface WireEntry {
  nome: string;
  caminho: string;
  tipo: EntryKind;
  filhos?: WireEntry[];
}

const entryFromWire = (e: WireEntry): TreeEntry => ({
  name: e.nome,
  path: e.caminho,
  kind: e.tipo,
  ...(e.filhos ? { children: e.filhos.map(entryFromWire) } : {}),
});

/** The vault's folders and files (no dot folders), folders first. */
export async function fetchTree(): Promise<TreeEntry[] | undefined> {
  const { body } = await getJson<{ itens: WireEntry[] }>('/vault/arvore');
  return body?.itens.map(entryFromWire);
}

export interface NoteFile {
  path: string;
  text: string;
  version: string;
}

/** A note's text and version; null when it does not exist; undefined when the service is down. */
export async function readNote(path: string): Promise<NoteFile | null | undefined> {
  const { status, body } = await getJson<{ caminho: string; texto: string; versao: string }>(`/vault/nota?caminho=${encodeURIComponent(path)}`);
  if (status === 404) return null;
  return body && status === 200 ? { path: body.caminho, text: body.texto, version: body.versao } : undefined;
}

export type SaveResult =
  | { ok: true; path: string; version: string }
  | { ok: false; conflict: true; text: string | null; version: string | null; reason: string }
  | { ok: false; conflict: false; reason: string };

/** Writes a note if it is still at `version`; `version: null` creates it (never overwrites). */
export async function saveNote(path: string, text: string, version: string | null): Promise<SaveResult> {
  const { status, body } = await postJson<{ ok: boolean; caminho?: string; versao?: string | null; texto?: string | null; motivo?: string; conflito?: boolean }>(
    '/vault/nota',
    { caminho: path, texto: text, versao: version }
  );
  if (!body) return { ok: false, conflict: false, reason: status === 0 ? OFFLINE : `erro ${status}` };
  if (body.ok) return { ok: true, path: body.caminho ?? path, version: body.versao ?? '' };
  if (status === 409 || body.conflito)
    return { ok: false, conflict: true, text: body.texto ?? null, version: body.versao ?? null, reason: body.motivo ?? 'conflito' };
  return { ok: false, conflict: false, reason: body.motivo ?? 'falhou' };
}

/** Renames or moves a file and rewrites the links to it across the vault. */
export async function renameEntry(from: string, to: string): Promise<{ ok: boolean; path?: string; links?: number; reason?: string }> {
  const { status, body } = await postJson<{ ok: boolean; caminho?: string; links?: number; motivo?: string }>('/vault/renomear', { de: from, para: to });
  if (!body) return { ok: false, reason: status === 0 ? OFFLINE : `erro ${status}` };
  return { ok: body.ok, ...(body.caminho ? { path: body.caminho } : {}), ...(body.links !== undefined ? { links: body.links } : {}), ...(body.motivo ? { reason: body.motivo } : {}) };
}

export interface SearchHit {
  path: string;
  name: string;
  kind: EntryKind;
  byName: boolean;
  snippets: { line: number; text: string }[];
}

/** Folders and files by name, notes by content (accent and case insensitive); name matches first. */
export async function searchVault(query: string, limit = 50): Promise<SearchHit[] | undefined> {
  const { body } = await getJson<{ resultados: { caminho: string; nome: string; tipo: EntryKind; porNome: boolean; trechos: { linha: number; texto: string }[] }[] }>(
    `/vault/busca?q=${encodeURIComponent(query)}&limite=${limit}`
  );
  return body?.resultados.map((r) => ({ path: r.caminho, name: r.nome, kind: r.tipo, byName: r.porNome, snippets: r.trechos.map((t) => ({ line: t.linha, text: t.texto })) }));
}

export interface Resolved {
  /** null when the link points nowhere (see `create`) or outside the vault. */
  path: string | null;
  kind: EntryKind | 'externo';
  exists: boolean;
  section: string | null;
  /** Where Obsidian would create the note, when it does not exist. */
  create: string | null;
  url?: string;
}

/** Resolves `[[a#b|c]]`, `![[a]]`, `a#b` or a Markdown href as seen from the note `from`. */
export async function resolveLink(link: string, from: string): Promise<Resolved | undefined> {
  const { body } = await getJson<{ caminho: string | null; tipo: EntryKind | 'externo'; existe: boolean; secao: string | null; novo: string | null; url?: string }>(
    `/vault/resolver?link=${encodeURIComponent(link)}&de=${encodeURIComponent(from)}`
  );
  return (
    body && {
      path: body.caminho,
      kind: body.tipo,
      exists: body.existe,
      section: body.secao,
      create: body.novo,
      ...(body.url ? { url: body.url } : {}),
    }
  );
}

const blobs = new Map<string, Promise<string | undefined>>();

/**
 * An attachment as a blob URL. `<img src>` to the service would carry no
 * Origin header and be refused, so it is fetched here and shown from memory.
 * Kept for the page's life: a note re-rendering its images costs nothing.
 */
export function attachmentUrl(path: string): Promise<string | undefined> {
  let url = blobs.get(path);
  if (!url) {
    url = (async () => {
      if (!isInsideExtension()) return undefined;
      try {
        const response = await fetch(`${SERVICE_URL}/vault/anexo?caminho=${encodeURIComponent(path)}`);
        return response.ok ? URL.createObjectURL(await response.blob()) : undefined;
      } catch {
        return undefined;
      }
    })();
    blobs.set(path, url);
    void url.then((value) => value === undefined && blobs.delete(path));
  }
  return url;
}
