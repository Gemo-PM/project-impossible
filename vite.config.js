import { defineConfig } from 'vite';
// Relative paths so the same build runs on the web, inside the Android app and in the Windows app.
export default defineConfig({ base: './', build: { outDir: 'dist', emptyOutDir: true } });
