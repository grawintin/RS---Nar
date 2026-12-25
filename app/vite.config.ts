import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import path from 'node:path'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      // единственный источник правды по участкам — /data/plots.json в корне проекта
      '@data': path.resolve(__dirname, '../data'),
    },
  },
  server: {
    fs: { allow: ['..'] },
  },
})
