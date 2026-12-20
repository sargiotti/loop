import { defineConfig } from 'vite';

// GitHub Pages sirve en /loop/; Cloudflare (Pages define CF_PAGES, Workers Builds define WORKERS_CI)
// sirve en la raíz.
export default defineConfig({
  base: process.env.CF_PAGES || process.env.WORKERS_CI ? '/' : '/loop/',
});
