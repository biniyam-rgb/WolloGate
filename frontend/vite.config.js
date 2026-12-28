import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import basicSsl from '@vitejs/plugin-basic-ssl'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const certPath = path.join(__dirname, '.certs', 'dev-cert.pem')
const keyPath = path.join(__dirname, '.certs', 'dev-key.pem')
const hasLocalCert = fs.existsSync(certPath) && fs.existsSync(keyPath)

// https://vite.dev/config/
export default defineConfig({
  devtools: false,
  plugins: [react(), tailwindcss(), ...(hasLocalCert ? [] : [basicSsl()])],
  server: {
    host: true,
    port: 5173,
    ...(hasLocalCert
      ? {
          https: {
            key: fs.readFileSync(keyPath),
            cert: fs.readFileSync(certPath),
          },
        }
      : {}),
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:8000',
        changeOrigin: true,
      },
      '/sanctum': {
        target: 'http://127.0.0.1:8000',
        changeOrigin: true,
      },
    },
  },
})
