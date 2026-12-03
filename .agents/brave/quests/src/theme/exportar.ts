/**
 * Writes presets.json, the presets in a portable shape for the phone and watch
 * apps: `npm run tema` (run it after changing presets.ts; a test fails when the
 * two drift apart).
 */

import { writeFileSync } from 'node:fs';
import { portablePresets } from './portable.ts';

writeFileSync(new URL('./presets.json', import.meta.url), `${JSON.stringify(portablePresets(), null, 2)}\n`);
