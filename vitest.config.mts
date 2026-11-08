import { resolve } from 'path'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  resolve: {
    alias: {
      '@core': resolve('src/core')
    }
  },
  oxc: { jsx: { runtime: 'automatic' } },
  test: {
    environment: 'node',
    // Renderer tests opt in to jsdom with a `// @vitest-environment jsdom` docblock.
    include: ['tests/**/*.test.{ts,tsx}']
  }
})
