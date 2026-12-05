import process from "node:process";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// https://vite.dev/config/
export default defineConfig({
  base: process.env.VITE_BASE_PATH || "/",
  plugins: [react()],
  server: {
    host: "0.0.0.0",
    port: 3000,
    allowedHosts: true,
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes("node_modules")) return;
          if (/[/\\]node_modules[/\\](react|react-dom|scheduler)[/\\]/.test(id)) {
            return "react-vendor";
          }
          if (/[/\\]node_modules[/\\]react-player[/\\]/.test(id)) {
            return "player-vendor";
          }
          if (
            /[/\\]node_modules[/\\](fuse\.js|react-window|axios)[/\\]/.test(id)
          ) {
            return "search-vendor";
          }
          if (/[/\\]node_modules[/\\]lucide-react[/\\]/.test(id)) {
            return "icons-vendor";
          }
        },
      },
    },
  },
});
