import { resolve } from 'path'
import { defineConfig } from 'electron-vite'
import react from '@vitejs/plugin-react'

const core = { '@core': resolve('src/core') }

export default defineConfig({
  main: { resolve: { alias: core } },
  preload: { resolve: { alias: core } },
  renderer: {
    resolve: {
      alias: {
        '@renderer': resolve('src/renderer/src'),
        ...core
      }
    },
    plugins: [react()]
  }
})
