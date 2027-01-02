import react from '@vitejs/plugin-react'
import { fileURLToPath } from 'node:url'
import { defineConfig, loadEnv } from 'vite'

export default defineConfig(({ mode, command }) => {
  const frontend = fileURLToPath(new URL('../', import.meta.url))
  const operation = loadEnv(mode, frontend, 'VITE_API_URL')
  const marketing = loadEnv(mode, fileURLToPath(new URL('.', import.meta.url)), 'VITE_')
  const api = marketing.VITE_API_URL || operation.VITE_API_URL
  const url = /^https?:\/\//i.test(api) ? new URL(api) : null
  const origin = url?.origin || ''
  // Local builds are also served under /marketing/ by the CRM backend.
  const useOrigin = command === 'build' && url && !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
  const target = marketing.VITE_API_TARGET || origin || 'http://localhost:5000'
  return {
    plugins: [react()],
    base: '/marketing/',
    // Operation and Marketing share the backend host, but have separate auth routes.
    define: { 'import.meta.env.VITE_CRM_ORIGIN': JSON.stringify(useOrigin ? origin : '') },
    server: {
      proxy: {
        '/marketing/api': { target, changeOrigin: true },
        '/marketing/uploads': { target, changeOrigin: true },
      },
    },
  }
})
