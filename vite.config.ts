import { defineConfig } from 'vite';

export default defineConfig({
  // Relative base so a `vite build` runs from any static host or file path.
  base: './',
  // Prefer .ts over .js so stray tsc output in src/ can never shadow the source.
  resolve: {
    extensions: ['.ts', '.tsx', '.mts', '.mjs', '.js', '.jsx', '.json'],
  },
});
