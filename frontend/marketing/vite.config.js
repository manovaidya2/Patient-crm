import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  base: '/marketing/',
  server: {
    proxy: {
      '/marketing/api': { target: process.env.VITE_API_TARGET || 'http://localhost:5019', changeOrigin: true },
      '/marketing/uploads': { target: process.env.VITE_API_TARGET || 'http://localhost:5019', changeOrigin: true },
    },
  },
})
