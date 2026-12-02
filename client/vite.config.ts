import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// En développement, Vite (port 5173) redirige l'API et le temps réel vers Node (port 3001).
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    host: true, // accessible depuis les téléphones du même Wi-Fi
    proxy: {
      '/api': 'http://localhost:3001',
      '/socket.io': { target: 'http://localhost:3001', ws: true },
    },
  },
});
