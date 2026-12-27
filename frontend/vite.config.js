import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  // A fixed port matters: the backend's CORS setting names this exact address.
  // If the port is taken, fail loudly instead of quietly picking another one
  // (which would make every API call fail with a confusing CORS error).
  server: { port: 5173, strictPort: true },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: './src/setupTests.js',
  },
})
