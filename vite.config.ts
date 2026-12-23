import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import path from 'path'
import { readFileSync } from 'node:fs'

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    {
      name: 'lottery-offline',
      apply: 'build',
      enforce: 'post',
      generateBundle(_, bundle) {
        const files = Object.keys(bundle).filter((name) => /\.(js|css)$/.test(name))
        this.emitFile({
          type: 'asset',
          fileName: 'lottery-sw.js',
          source:
            `const files = ${JSON.stringify(files)};\n` + readFileSync('src/lottery-sw.js', 'utf8'),
        })
      },
    },
  ],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
})
