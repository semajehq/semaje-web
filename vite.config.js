import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { apiTarget, proxyErrorHandler } from './dev/apiProxy.js'

// The API address is configurable so dev works against any local stack:
// SEMAJE_API_URL=http://127.0.0.1:18080, or API_PORT=18080. Default http://localhost:3001.
const API = apiTarget()
const onError = proxyErrorHandler(API)

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      '/api': { target: API, changeOrigin: true, configure: proxy => proxy.on('error', onError) },
      '/ws': { target: API, ws: true, changeOrigin: true, configure: proxy => proxy.on('error', onError) },
    },
  },
})
