import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import path from "node:path";

export default defineConfig({
  base: "./",
  publicDir: false,
  server: {
    watch: {
      ignored: [
        "**/.nimi/local/**",
        "**/dist/**",
        "**/dist-*/**",
        "**/apps/backend/**",
        "**/apps/frontend/tests/**",
      ],
    },
  },
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: { "@": path.resolve(import.meta.dirname, "apps/frontend") },
    dedupe: ["react", "react-dom"],
  },
  define: {
    "process.env.NEXT_PUBLIC_API_URL": "undefined",
    "process.env.NEXT_PUBLIC_REQUEST_TIMEOUT_MS": "undefined",
    "process.env.BACKEND_ORIGIN": "undefined",
  },
});
