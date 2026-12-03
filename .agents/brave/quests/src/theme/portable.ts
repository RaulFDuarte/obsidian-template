import { PRESET_IDS, PRESETS } from './presets.ts';

/** The presets as plain JSON: `{ version, presets: [{ id, name, tokens }] }`. Token names are CSS custom property names without `--`. */
export const portablePresets = () => ({
  version: 1,
  presets: PRESET_IDS.map((id) => ({ id, name: PRESETS[id].name, tokens: PRESETS[id].tokens })),
});
