import { readFileSync } from 'node:fs';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

const region = JSON.parse(readFileSync(new URL('../region.json', import.meta.url), 'utf8'));
const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');

/** Τίτλος και περιγραφή της σελίδας από το region.json. */
function regionHtml(): Plugin {
  return {
    name: 'region-html',
    transformIndexHtml: (html) =>
      html.replace('%REGION_NAME%', escapeHtml(region.name)).replace('%REGION_DESCRIPTION%', escapeHtml(region.description)),
  };
}

export default defineConfig({
  plugins: [react(), regionHtml()],
  // Το region.json βρίσκεται έξω από τον φάκελο web/
  server: { port: 5173, fs: { allow: ['..'] } },
});
