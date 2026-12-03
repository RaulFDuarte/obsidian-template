/**
 * Reading a note's Markdown, in plain TS (no DOM): the frontmatter, links in
 * Obsidian's syntax, a heading's section (for `![[note#section]]`), and what a
 * mission's note holds (its tabs and its `## Notas`). Shared by the editor's
 * live preview and the Projetos screen.
 */

/** The frontmatter block at the very start (`---` … `---`): its end offset (after the closing line) and its fields. */
export function frontmatter(text: string): { end: number; fields: Record<string, string> } | undefined {
  const match = /^---\r?\n([\s\S]*?)\r?\n?---[ \t]*(?:\r?\n|$)/.exec(text);
  if (!match) return undefined;
  const fields: Record<string, string> = {};
  for (const line of match[1]!.split(/\r?\n/)) {
    const field = /^([\w-]+):\s*(.*)$/.exec(line);
    if (field) fields[field[1]!] = field[2]!.trim();
  }
  return { end: match[0].length, fields };
}

/** `[[target#section|alias]]`'s inside, split. */
export function parseWikilink(inner: string): { target: string; section?: string; alias?: string } {
  const bar = inner.indexOf('|');
  const link = bar < 0 ? inner : inner.slice(0, bar);
  const alias = bar < 0 ? undefined : inner.slice(bar + 1).trim();
  const hash = link.indexOf('#');
  const target = (hash < 0 ? link : link.slice(0, hash)).trim();
  const section = hash < 0 ? undefined : link.slice(hash + 1).trim();
  return { target, ...(section ? { section } : {}), ...(alias ? { alias } : {}) };
}

/** What a wikilink shows: the alias, or the file name without folders and `.md` (and the section after ›). */
export function wikilinkLabel(inner: string): string {
  const { target, section, alias } = parseWikilink(inner);
  if (alias) return alias;
  const name = target.split('/').pop()!.replace(/\.md$/i, '');
  if (!name) return section ?? '';
  return section ? `${name} › ${section}` : name;
}

const IMAGE = /\.(png|jpe?g|gif|webp|svg|bmp|avif)$/i;
export const isImage = (path: string) => IMAGE.test(path);
export const isPdf = (path: string) => /\.pdf$/i.test(path);
/** Audio and video attachments: shown with a download link, not as text. */
export const isMedia = (path: string) => /\.(mp3|wav|ogg|m4a|flac|mp4|webm|mov)$/i.test(path);

/** `![[img.png|300]]` / `![[img.png|300x200]]`: the size Obsidian reads from the alias. */
export function embedSize(alias: string | undefined): { width?: number; height?: number } {
  const match = alias && /^(\d+)(?:x(\d+))?$/.exec(alias.trim());
  if (!match) return {};
  return { width: Number(match[1]), ...(match[2] ? { height: Number(match[2]) } : {}) };
}

const slug = (text: string) => text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

/** A heading's section, from the heading line to the next heading of the same or a higher level; the whole note when absent. */
export function sectionOf(text: string, heading: string | undefined): string {
  const body = text.slice(frontmatter(text)?.end ?? 0);
  if (!heading) return body;
  const lines = body.split('\n');
  const start = lines.findIndex((line) => {
    const match = /^(#{1,6})\s+(.*)$/.exec(line);
    return match && slug(match[2]!) === slug(heading);
  });
  if (start < 0) return body;
  const level = /^#+/.exec(lines[start]!)![0].length;
  const end = lines.findIndex((line, index) => index > start && /^(#{1,6})\s/.test(line) && /^#+/.exec(line)![0].length <= level);
  return lines.slice(start, end < 0 ? undefined : end).join('\n');
}

const TAB = /^\s*[-*]\s+\[((?:\\.|[^\]\\])*)\]\(<?((?:\\.|[^)\\])*?)>?\)\s*$/;
const BARE = /^\s*(?:[-*]\s+)?<?([a-z][a-z0-9+.-]*:\/\/\S+?)>?\s*$/i;
const NOTE = /^\s*[-*]\s+(\d{4}-\d{2}-\d{2}(?: \d{2}:\d{2})?)\s+(.*)$/;
const unescape = (text: string) => text.replace(/\\(.)/g, '$1');

/**
 * What a mission's note holds, as the service writes it (notas.mjs): the
 * group's id in the frontmatter, one tab per link line, and the dated lines
 * of `## Notas`. Lines starting with a date are notes, never tabs.
 */
export function missionNote(text: string): { groupId?: string; tabs: { title: string; url: string }[]; notes: { at: string; text: string }[] } {
  const fm = frontmatter(text);
  const tabs: { title: string; url: string }[] = [];
  const notes: { at: string; text: string }[] = [];
  let inNotes = false;
  for (const line of text.slice(fm?.end ?? 0).split('\n')) {
    if (/^#{1,6}\s/.test(line)) {
      inNotes = /^#{1,6}\s+notas\s*$/i.test(line);
      continue;
    }
    if (line.includes('<!--celular-->')) break;
    const note = NOTE.exec(line);
    if (inNotes && note) {
      notes.push({ at: note[1]!, text: note[2]!.trim() });
      continue;
    }
    if (inNotes) continue;
    const tab = TAB.exec(line);
    if (tab) {
      tabs.push({ title: unescape(tab[1]!), url: unescape(tab[2]!) });
      continue;
    }
    const bare = BARE.exec(line);
    if (bare) tabs.push({ title: '', url: bare[1]! });
  }
  return { ...(fm?.fields.id ? { groupId: fm.fields.id } : {}), tabs, notes };
}

/** A path's file name without the extension. */
export const baseName = (path: string) => path.split('/').pop()!.replace(/\.[^.]+$/, '');

/** A path's folder ("" at the vault's root). */
export const folderOf = (path: string) => (path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '');
