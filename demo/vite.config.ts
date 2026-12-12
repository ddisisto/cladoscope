import { defineConfig } from 'vite';

// Both pages are built, and assets are linked relatively, so the build works
// from any path (GitHub Pages serves it under /cladoscope/).
export default defineConfig({
  base: './',
  build: {
    rollupOptions: {
      input: {
        main: new URL('./index.html', import.meta.url).pathname,
        panes: new URL('./panes.html', import.meta.url).pathname,
      },
    },
  },
});
