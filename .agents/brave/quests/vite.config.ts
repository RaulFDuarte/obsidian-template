import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  // Relative asset URLs: the build is also served from inside the flow-brave
  // extension (chrome-extension://<id>/quests/), not from a site root.
  base: './',
});
