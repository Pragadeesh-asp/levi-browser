import { defineConfig } from 'vite'
import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'

const projectRoot = fileURLToPath(new URL('.', import.meta.url))

export default defineConfig({
  // Electron loads packaged renderer pages from file:// URLs, so assets must
  // resolve relative to each page instead of the drive root.
  base: './',
  server: {
    host: '127.0.0.1',
    port: 4173,
    strictPort: true,
    watch: { ignored: ['**/.local-test-data/**', '**/release/**'] },
  },
  build: {
    rollupOptions: {
      input: {
        main: resolve(projectRoot, 'index.html'),
        browserAlpha: resolve(projectRoot, 'browser-alpha.html'),
        browserBeta: resolve(projectRoot, 'browser-beta.html'),
        ai: resolve(projectRoot, 'ai.html'),
        pick: resolve(projectRoot, 'pick.html'),
        ask: resolve(projectRoot, 'ask.html'),
        fill: resolve(projectRoot, 'fill.html'),
        usage: resolve(projectRoot, 'usage.html'),
        passwords: resolve(projectRoot, 'passwords.html'),
        browserProfile: resolve(projectRoot, 'browser-profile.html'),
      },
    },
  },
})
