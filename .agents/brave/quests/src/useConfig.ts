/**
 * The page's config (flow.config.json, key `brave`, through the service):
 * which sections show, in what order and width, how many favorites the top
 * bar shows, the weather's city, the followed channels and the newsletter
 * feeds. Saved as soon as it changes.
 */

import { useEffect, useState } from 'react';
import { applyTheme, cacheTheme } from './theme/theme.ts';
import { fetchConfig, isInsideExtension, saveConfig, type ActionResult, type Config, type SectionId } from './flowBrave.ts';

/** The service's defaults (config.mjs LARGURAS), for when it can't be reached. */
export const DEFAULT_SECTIONS: Config['sections'] = [
  { id: 'hoje', active: true, width: 3 },
  { id: 'missoes', active: true, width: 4 },
  { id: 'youtube', active: true, width: 3 },
  { id: 'dodia', active: true, width: 2 },
];

export function useConfig() {
  const [config, setConfig] = useState<Config | undefined | 'loading'>(isInsideExtension() ? 'loading' : undefined);
  useEffect(() => {
    if (isInsideExtension()) void fetchConfig().then(setConfig);
  }, []);

  // The saved theme wins over the cached one; a change in the config (the preview in Tema) shows at once.
  const theme = config === 'loading' || config === undefined ? undefined : config.theme;
  useEffect(() => {
    if (!theme) return;
    applyTheme(theme);
    cacheTheme(theme);
  }, [theme]);

  /** Shows the change at once and saves it; on failure the page goes back to what is saved. */
  const save = async (next: Config): Promise<ActionResult> => {
    setConfig(next);
    const result = await saveConfig(next);
    if (!result.ok) void fetchConfig().then(setConfig);
    return result;
  };

  return { config, save } as const;
}

/** Active sections of a config, in order: none while it loads; all of them
 * (default widths) when the service can't be reached, so each says so
 * instead of vanishing. */
export const activeSections = (config: Config | undefined | 'loading'): Config['sections'] =>
  config === 'loading' ? [] : (config?.sections ?? DEFAULT_SECTIONS).filter((section) => section.active);

export const SECTION_NAMES: Record<SectionId, string> = {
  hoje: 'Hoje',
  missoes: 'Tarefas',
  youtube: 'Assistir mais tarde',
  dodia: 'Do dia',
};
