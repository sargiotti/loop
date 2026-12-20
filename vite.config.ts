import { defineConfig } from 'vite';

// GitHub Pages sirve en /loop/; Cloudflare Pages (define CF_PAGES=1 al compilar) sirve en la raíz.
export default defineConfig({
  base: process.env.CF_PAGES ? '/' : '/loop/',
});
