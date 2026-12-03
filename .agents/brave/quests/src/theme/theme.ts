/**
 * The page's theme: a preset plus a few overrides of root tokens (accent,
 * background, blur). Pure functions turn the setting into a flat token map;
 * `applyTheme` is the only part that touches the DOM. Also here: the contrast
 * check every preset and every override must pass (WCAG AA for text).
 */

import { DEFAULT_PRESET, PRESET_IDS, PRESETS, type PresetId } from './presets.ts';

export type Background = { kind: 'gradient'; from: string; to: string } | { kind: 'image'; url: string };

/** What is saved in the config (`brave.tema`). Only the preset is required. */
export interface ThemeSetting {
  preset: PresetId;
  /** The UI accent, `#rrggbb`. */
  accent?: string;
  background?: Background;
  /** Blur behind overlays, as a percentage of the default: 0 to 200 in steps of 25. */
  blur?: number;
}

export const DEFAULT_THEME: ThemeSetting = { preset: DEFAULT_PRESET };
export const BLUR_MIN = 0;
export const BLUR_MAX = 200;
export const BLUR_STEP = 25;
/** Contrast WCAG AA asks of text. */
export const MIN_CONTRAST = 4.5;

export const isPresetId = (value: unknown): value is PresetId => PRESET_IDS.includes(value as PresetId);
export const isHex = (value: unknown): value is string => typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value);
/** Only plain http(s) addresses, with nothing that could close a CSS url(). */
export const isImageUrl = (value: unknown): value is string => {
  if (typeof value !== 'string' || value.length > 500 || /["'()\\\s]/.test(value)) return false;
  try {
    return ['http:', 'https:'].includes(new URL(value).protocol);
  } catch {
    return false;
  }
};

// --- Colours -----------------------------------------------------------------

export interface Rgba {
  r: number;
  g: number;
  b: number;
  a: number;
}

/** `#rgb`, `#rrggbb`, `rgb(r g b)` and `rgb(r g b / a%)`; undefined for anything else. */
export function parseColor(text: string): Rgba | undefined {
  const value = text.trim().toLowerCase();
  const short = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/.exec(value);
  if (short) return { r: parseInt(short[1]! + short[1], 16), g: parseInt(short[2]! + short[2], 16), b: parseInt(short[3]! + short[3], 16), a: 1 };
  const long = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/.exec(value);
  if (long) return { r: parseInt(long[1]!, 16), g: parseInt(long[2]!, 16), b: parseInt(long[3]!, 16), a: 1 };
  const fn = /^rgb\(\s*(\d+)\s+(\d+)\s+(\d+)\s*(?:\/\s*([\d.]+)%\s*)?\)$/.exec(value);
  if (fn) return { r: Number(fn[1]), g: Number(fn[2]), b: Number(fn[3]), a: fn[4] === undefined ? 1 : Number(fn[4]) / 100 };
  return undefined;
}

const hex2 = (n: number) => Math.round(Math.min(255, Math.max(0, n))).toString(16).padStart(2, '0');
export const toHex = ({ r, g, b }: Rgba) => `#${hex2(r)}${hex2(g)}${hex2(b)}`;

/** `a` over `b` (a is translucent, b is the backdrop). */
export function over(a: Rgba, b: Rgba): Rgba {
  const alpha = a.a + b.a * (1 - a.a);
  const mix = (x: number, y: number) => (alpha === 0 ? 0 : (x * a.a + y * b.a * (1 - a.a)) / alpha);
  return { r: mix(a.r, b.r), g: mix(a.g, b.g), b: mix(a.b, b.b), a: alpha };
}

/** `t` of the way from `a` to `b` (0 = a, 1 = b), opaque. */
export const blend = (a: Rgba, b: Rgba, t: number): Rgba => ({
  r: a.r + (b.r - a.r) * t,
  g: a.g + (b.g - a.g) * t,
  b: a.b + (b.b - a.b) * t,
  a: 1,
});

const channel = (v: number) => {
  const s = v / 255;
  return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
};
const luminance = ({ r, g, b }: Rgba) => 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);

/** WCAG contrast ratio between two colours (the first may be translucent over `backdrop`). */
export function contrast(foreground: Rgba, background: Rgba, backdrop: Rgba = background): number {
  const bg = over(background, backdrop);
  const fg = over(foreground, bg);
  const [light, dark] = [luminance(fg), luminance(bg)].sort((x, y) => y - x) as [number, number];
  return (light + 0.05) / (dark + 0.05);
}

// --- Resolving the setting ---------------------------------------------------

const cssUrl = (url: string) => `url("${url}")`;

/** The token map of a setting: the preset, then the overrides. Keys have no leading `--`. */
export function resolveTokens(setting: ThemeSetting): Record<string, string> {
  const tokens = { ...PRESETS[setting.preset].tokens };
  const parse = (name: string) => parseColor(tokens[name]!)!;
  if (setting.accent && isHex(setting.accent)) {
    tokens['color-accent'] = setting.accent;
    // The lighter (or darker, on a light theme) variant used for text over a tint of the accent.
    tokens['text-accent'] = toHex(blend(parseColor(setting.accent)!, parse('ink'), 0.4));
  }
  const background = setting.background;
  if (background?.kind === 'gradient' && isHex(background.from) && isHex(background.to)) {
    const [from, to] = [parseColor(background.from)!, parseColor(background.to)!];
    tokens['page-glow-1'] = tokens['page-glow-2'] = 'rgb(0 0 0 / 0%)';
    [0, 1, 2, 3].forEach((i) => (tokens[`page-grad-${i}`] = toHex(blend(from, to, i / 3))));
    tokens.bg = toHex(blend(from, to, 0.5));
  } else if (background?.kind === 'image' && isImageUrl(background.url)) {
    // A veil in the theme's own colour keeps text readable over any picture.
    const veil = `color-mix(in srgb, ${tokens.bg} 62%, transparent)`;
    tokens['page-background'] = `linear-gradient(${veil}, ${veil}), ${cssUrl(background.url)} center / cover no-repeat`;
  }
  if (typeof setting.blur === 'number') tokens['blur-scale'] = String(setting.blur / 100);
  return tokens;
}

/** What the page checks of a token map; each problem is a sentence for the person. Empty = fine. */
export function contrastProblems(tokens: Record<string, string>): string[] {
  const get = (name: string) => parseColor(tokens[name] ?? '');
  const problems: string[] = [];
  const stops = [0, 1, 2, 3].map((i) => get(`page-grad-${i}`)).filter((c): c is Rgba => !!c);
  const surface = get('surface');
  const solid = get('surface-solid');
  const bg = get('bg');
  if (!surface || !solid || !bg || stops.length === 0) return ['tema incompleto'];
  const check = (label: string, foreground: string, background: Rgba, backdrop?: Rgba) => {
    const color = get(foreground);
    if (!color) return problems.push(`${label}: cor ilegível`);
    const ratio = contrast(color, background, backdrop);
    if (ratio < MIN_CONTRAST) problems.push(`${label}: contraste ${ratio.toFixed(1)}:1, o mínimo é ${MIN_CONTRAST}:1`);
  };
  // Text over a translucent card, over every stop of the page gradient.
  for (const stop of stops) {
    for (const name of ['ink', 'ink-muted', 'ink-soft', 'color-accent', 'color-priority', 'color-late', 'color-followed', 'color-pending', 'color-done']) {
      check(`${name} sobre o cartão`, name, surface, stop);
    }
  }
  for (const name of ['ink', 'ink-muted', 'ink-soft', 'color-accent', 'color-priority', 'color-late', 'color-followed', 'color-pending', 'color-done', 'text-accent', 'text-late', 'text-late-soft', 'text-done', 'text-done-strong']) {
    check(`${name} sobre o painel`, name, solid);
  }
  for (const name of ['color-accent', 'color-done', 'color-priority']) {
    const fill = get(name)!;
    check(`ink-on-accent sobre ${name}`, 'ink-on-accent', fill);
  }
  return [...new Set(problems)];
}

/** Problems of one setting, with an accent or background that would make the text unreadable. */
export const themeProblems = (setting: ThemeSetting): string[] => contrastProblems(resolveTokens(setting));

// --- DOM ---------------------------------------------------------------------

const CACHE_KEY = 'quests-app:theme:v1';
/** The tokens set inline on <html> by the last applyTheme, to take them off when the theme changes. */
let applied: string[] = [];

export function applyTheme(setting: ThemeSetting, root: HTMLElement = document.documentElement): void {
  for (const name of applied) root.style.removeProperty(`--${name}`);
  const tokens = resolveTokens(setting);
  applied = Object.keys(tokens);
  for (const name of applied) root.style.setProperty(`--${name}`, tokens[name]!);
}

/** The last theme the page applied, for the next new tab to paint it before the config arrives. */
export function cachedTheme(): ThemeSetting {
  try {
    const saved = JSON.parse(localStorage.getItem(CACHE_KEY) ?? 'null') as ThemeSetting | null;
    return saved && isPresetId(saved.preset) ? saved : DEFAULT_THEME;
  } catch {
    return DEFAULT_THEME;
  }
}

export function cacheTheme(setting: ThemeSetting): void {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(setting));
  } catch {
    // ignore: the next tab shows the default until the config arrives
  }
}
