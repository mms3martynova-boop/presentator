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
      'import.meta.env.VITE_MOCK_API': JSON.stringify(env.VITE_MOCK_API || env.MOCK_API || ''),
      'import.meta.env.MOCK_API': JSON.stringify(env.MOCK_API || env.VITE_MOCK_API || ''),
      'import.meta.env.VITE_API_BASE_URL': JSON.stringify(env.VITE_API_BASE_URL || env.API_BASE_URL || ''),
      'import.meta.env.API_BASE_URL': JSON.stringify(env.API_BASE_URL || env.VITE_API_BASE_URL || ''),
    },
    server: {
      port: 5173,
    },
  }
})
