import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { PRESET_IDS, PRESETS, ROOT_TOKEN_NAMES } from '../src/theme/presets.ts';
import { blend, contrast, contrastProblems, isHex, isImageUrl, parseColor, resolveTokens, themeProblems, toHex } from '../src/theme/theme.ts';
import { portablePresets } from '../src/theme/portable.ts';

const SRC = new URL('../src/', import.meta.url).pathname;
const cssFiles = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? cssFiles(path) : path.endsWith('.css') ? [path] : [];
  });
const tokensCss = readFileSync(join(SRC, 'theme/tokens.css'), 'utf8');
const sourceFiles = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? sourceFiles(path) : /\.tsx?$/.test(path) ? [path] : [];
  });
const stripComments = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, '');

describe('presets', () => {
  it('each preset has exactly the root tokens, all readable colours (except scheme)', () => {
    for (const id of PRESET_IDS) {
      const preset = PRESETS[id];
      assert.equal(preset.id, id);
      assert.deepEqual(Object.keys(preset.tokens).sort(), [...ROOT_TOKEN_NAMES].sort(), id);
      for (const [name, value] of Object.entries(preset.tokens)) {
        if (name === 'scheme') assert.ok(value === 'dark' || value === 'light');
        else assert.ok(parseColor(value), `${id}.${name} = ${value}`);
      }
    }
  });

  it('the default preset is the first block of tokens.css, token by token', () => {
    const block = /:root \{([^}]*)\}/.exec(stripComments(tokensCss))![1]!;
    const css = Object.fromEntries([...block.matchAll(/--([\w-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2]!.trim()]));
    assert.deepEqual(css, PRESETS.quests.tokens);
  });

  it('every preset keeps text readable (WCAG AA) over its surfaces', () => {
    for (const id of PRESET_IDS) assert.deepEqual(contrastProblems(PRESETS[id].tokens), [], id);
  });

  it('presets.json matches presets.ts (run `npm run tema` to refresh it)', () => {
    const file = JSON.parse(readFileSync(join(SRC, 'theme/presets.json'), 'utf8'));
    assert.deepEqual(file, JSON.parse(JSON.stringify(portablePresets())));
  });

  it('the service validates the same preset ids', () => {
    const source = readFileSync(new URL('../../config.mjs', import.meta.url), 'utf8');
    const ids = [...(/PRESETS_TEMA = \[([^\]]*)\]/.exec(source)?.[1] ?? '').matchAll(/"([^"]+)"/g)].map((m) => m[1]);
    assert.deepEqual(ids, [...PRESET_IDS]);
  });
});

describe('contrast math', () => {
  it('black on white is 21:1 and a colour on itself 1:1', () => {
    assert.equal(Math.round(contrast(parseColor('#000000')!, parseColor('#ffffff')!)), 21);
    assert.equal(contrast(parseColor('#336699')!, parseColor('#336699')!), 1);
  });

  it('translucent surfaces are composed over the backdrop', () => {
    const onDark = contrast(parseColor('#ffffff')!, parseColor('rgb(255 255 255 / 10%)')!, parseColor('#000000')!);
    const onPlain = contrast(parseColor('#ffffff')!, parseColor('#000000')!);
    assert.ok(onDark < onPlain && onDark > 10);
  });

  it('parses and prints colours', () => {
    assert.deepEqual(parseColor('rgb(1 2 3 / 50%)'), { r: 1, g: 2, b: 3, a: 0.5 });
    assert.equal(toHex(parseColor('#abc')!), '#aabbcc');
    assert.equal(parseColor('red'), undefined);
    assert.equal(toHex(blend(parseColor('#000000')!, parseColor('#ffffff')!, 0.5)), '#808080');
  });
});

describe('overrides', () => {
  it('without overrides the tokens are the preset as is', () => {
    assert.deepEqual(resolveTokens({ preset: 'claro' }), PRESETS.claro.tokens);
  });

  it('an accent replaces the accent and its text variant', () => {
    const tokens = resolveTokens({ preset: 'quests', accent: '#ff8800' });
    assert.equal(tokens['color-accent'], '#ff8800');
    assert.notEqual(tokens['text-accent'], PRESETS.quests.tokens['text-accent']);
    assert.deepEqual(themeProblems({ preset: 'quests', accent: '#ff8800' }), []);
  });

  it('an accent that cannot be read on the surfaces is refused by the contrast check', () => {
    assert.ok(themeProblems({ preset: 'quests', accent: '#202020' }).length > 0);
    assert.ok(themeProblems({ preset: 'claro', accent: '#f5f5a0' }).length > 0);
  });

  it('a gradient background spreads over the four stops and drops the glows', () => {
    const tokens = resolveTokens({ preset: 'quests', background: { kind: 'gradient', from: '#000000', to: '#300060' } });
    assert.equal(tokens['page-grad-0'], '#000000');
    assert.equal(tokens['page-grad-3'], '#300060');
    assert.equal(tokens['page-glow-1'], 'rgb(0 0 0 / 0%)');
  });

  it('an image background becomes a veiled url() and the blur a scale', () => {
    const tokens = resolveTokens({ preset: 'quests', background: { kind: 'image', url: 'https://x.org/a.jpg' }, blur: 150 });
    assert.match(tokens['page-background']!, /url\("https:\/\/x\.org\/a\.jpg"\)/);
    assert.equal(tokens['blur-scale'], '1.5');
  });

  it('an unsafe image address is ignored', () => {
    assert.ok(!isImageUrl('https://x.org/a")}body{display:none'));
    assert.ok(!isImageUrl('javascript:alert(1)'));
    assert.equal(resolveTokens({ preset: 'quests', background: { kind: 'image', url: 'https://x.org/a b' } })['page-background'], undefined);
    assert.ok(isHex('#a1B2c3') && !isHex('#abc'));
  });
});

describe('stylesheets use tokens only', () => {
  const sheets = cssFiles(SRC).filter((file) => !file.includes('/theme/'));

  it('no literal colour, radius in rem or duration outside theme/', () => {
    const offenders: string[] = [];
    for (const file of sheets) {
      stripComments(readFileSync(file, 'utf8')).replace(/var\([^)]*\)/g, 'var()').split('\n').forEach((line, index) => {
        const where = `${file.replace(SRC, '')}:${index + 1}: ${line.trim()}`;
        if (/#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(|\bhwb\(|\b(oklch|oklab|lab|lch)\(/.test(line)) offenders.push(`cor literal ${where}`);
        if (/border-(?:[a-z]+-){0,2}radius:[^;]*\d(?:rem|px)/.test(line) && !/radius:\s*1px/.test(line)) offenders.push(`raio literal ${where}`);
        if (/(?:transition|animation)[^;]*[\d.]+m?s\b/.test(line) && !/0\.01ms/.test(line)) offenders.push(`duração literal ${where}`);
      });
    }
    assert.deepEqual(offenders, []);
  });

  it('every var(--token) a stylesheet uses is defined in tokens.css or in the stylesheet itself', () => {
    const defined = new Set([...stripComments(tokensCss).matchAll(/--([\w-]+):/g)].map((m) => m[1]));
    // Properties the components set inline (style={{ '--span': 4 }}).
    for (const file of sourceFiles(SRC)) for (const [, name] of readFileSync(file, 'utf8').matchAll(/'--([\w-]+)'/g)) defined.add(name);
    const missing: string[] = [];
    for (const file of sheets) {
      const css = stripComments(readFileSync(file, 'utf8'));
      const local = new Set([...css.matchAll(/--([\w-]+):/g)].map((m) => m[1]));
      for (const [, name] of css.matchAll(/var\(--([\w-]+)/g)) if (!defined.has(name) && !local.has(name)) missing.push(`${file.replace(SRC, '')}: --${name}`);
    }
    assert.deepEqual([...new Set(missing)], []);
  });
});
