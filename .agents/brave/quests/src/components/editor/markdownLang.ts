/**
 * The Markdown language of the note editor: CommonMark from @lezer/markdown,
 * plus tables, strikethrough and bare URLs (GFM), and Obsidian's inline syntax:
 * `[[wikilink]]`, `![[embed]]` and `#tag`. Task checkboxes are read by the live
 * preview itself (Obsidian's statuses go beyond GFM's `[ ]`/`[x]`).
 */

import { Language, defineLanguageFacet, languageDataProp } from '@codemirror/language';
import { Autolink, Strikethrough, Table, parser as commonmark, type MarkdownConfig } from '@lezer/markdown';

const BANG = 33;
const HASH = 35;
const OPEN = 91;

/** `[[…]]` and `![[…]]` on one line, without nested brackets; `#tag` after a space or at the start. */
const obsidian: MarkdownConfig = {
  defineNodes: [{ name: 'Wikilink' }, { name: 'Embed' }, { name: 'WikilinkMark' }, { name: 'Tag' }],
  parseInline: [
    {
      name: 'Wikilink',
      before: 'Link',
      parse(cx, next, pos) {
        const embed = next === BANG && cx.char(pos + 1) === OPEN && cx.char(pos + 2) === OPEN;
        if (!embed && !(next === OPEN && cx.char(pos + 1) === OPEN)) return -1;
        const open = pos + (embed ? 3 : 2);
        const rest = cx.slice(open, cx.end);
        const close = rest.indexOf(']]');
        if (close <= 0 || /[\n[]/.test(rest.slice(0, close))) return -1;
        const end = open + close + 2;
        return cx.addElement(cx.elt(embed ? 'Embed' : 'Wikilink', pos, end, [cx.elt('WikilinkMark', pos, open), cx.elt('WikilinkMark', end - 2, end)]));
      },
    },
    {
      name: 'Tag',
      parse(cx, next, pos) {
        if (next !== HASH) return -1;
        if (pos > cx.offset && !/\s/.test(String.fromCharCode(cx.char(pos - 1)))) return -1;
        const match = /^#[\p{L}\p{N}_/-]*[\p{L}_/-][\p{L}\p{N}_/-]*/u.exec(cx.slice(pos, Math.min(cx.end, pos + 200)));
        return match ? cx.addElement(cx.elt('Tag', pos, pos + match[0].length)) : -1;
      },
    },
  ],
};

const data = defineLanguageFacet({ commentTokens: { block: { open: '<!--', close: '-->' } } });

export const markdownParser = commonmark.configure([Table, Strikethrough, Autolink, obsidian, { props: [languageDataProp.add((type) => (type.isTop ? data : undefined))] }]);

export const markdownLanguage = new Language(data, markdownParser, [], 'markdown');
