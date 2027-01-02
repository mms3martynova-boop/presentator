import process from 'node:process'
import { defineConfig, loadEnv } from 'vite'
import mockApiPlugin from './viteMockApiPlugin.js'
import react from '@vitejs/plugin-react'

export default defineConfig(({ mode }) => {
  const fileEnv = loadEnv(mode, process.cwd(), '')
  const env = { ...fileEnv, ...process.env }

  return {
    plugins: [react(), mockApiPlugin()],
    define: {
      'import.meta.env.SUPABASE_URL': JSON.stringify(env.SUPABASE_URL || ''),
      'import.meta.env.SUPABASE_ANON_KEY': JSON.stringify(env.SUPABASE_ANON_KEY || ''),
    },
    server: {
      port: 5173,
    },
  }
})
