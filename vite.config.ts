import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
// the phone app reuses a few CommonJS files from electron/ (database schema, Markdown, backup), so let the build read them
export default defineConfig({ plugins: [react()], base: './', build: { outDir: 'dist', commonjsOptions: { include: [/electron\/.*\.cjs$/, /node_modules/], transformMixedEsModules: true } } });
