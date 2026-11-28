import path from "node:path";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// Point the dev proxy at another daemon with VIRALIZ_DAEMON_URL (e.g. a test daemon on another port)
const daemonUrl = process.env.VIRALIZ_DAEMON_URL ?? "http://127.0.0.1:41742";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "./src"),
    },
  },
  server: {
    port: 5173,
    proxy: {
      "/api": {
        target: daemonUrl,
        changeOrigin: true,
      },
      "/mcp": {
        target: daemonUrl,
        changeOrigin: true,
      },
    },
  },
});
