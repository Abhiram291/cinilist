import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// The website calls the API at "/api" on its own address. In development Vite
// passes those requests on to the local API (like Vercel does in production),
// so the refresh cookie is same-site. API_PROXY_TARGET changes where they go
// (the phone test uses port 5002).
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      '/api': process.env.API_PROXY_TARGET || 'http://localhost:5001',
    },
  },
  // `npm run build && npm run preview`: the built site (with the app's service
  // worker) on 4173, passing /api on the same way.
  preview: {
    port: 4173,
    proxy: {
      '/api': process.env.API_PROXY_TARGET || 'http://localhost:5001',
    },
  },
})
