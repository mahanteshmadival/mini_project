import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const tunnels = ['.trycloudflare.com', '.loca.lt', '.ngrok-free.app']; // only needed if you open the site through a tunnel
const proxy = { '/api': 'http://localhost:5000', '/uploads': 'http://localhost:5000' };

export default defineConfig({
  plugins: [react()],
  // host: true = also listen on the Wi-Fi address, so a phone can open the site (same as `--host`)
  server: { host: true, allowedHosts: tunnels, proxy },
  preview: { host: true, allowedHosts: tunnels, proxy },
});
