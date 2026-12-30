import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

const previewHost = process.env.CODEX_PREVIEW_HOST?.trim();
const previewOrigin = process.env.CODEX_PREVIEW_ORIGIN?.trim();
const allowedHosts = [
  ...(previewHost ? [previewHost] : []),
  ".trycloudflare.com",
  ".ngrok-free.app",
  ".ngrok-free.dev",
  ".ngrok.io",
];

export default defineConfig({
  envDir: "../../",
  plugins: [react(), tailwindcss()],
  server: {
    host: true,
    port: 5173,
    strictPort: true,
    allowedHosts,
    ...(previewOrigin ? { origin: previewOrigin, hmr: { clientPort: 443 } } : {}),
    proxy: {
      "/api": "http://127.0.0.1:3001",
    },
  },
  preview: {
    allowedHosts,
    proxy: {
      "/api": "http://127.0.0.1:3001",
    },
  },
});
