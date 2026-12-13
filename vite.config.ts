import path from "node:path";
import { defineConfig, mergeConfig, type UserConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { nimiAppVitePlugin } from "@nimiplatform/app-tools/vite";

const appRoot = import.meta.dirname;

export const baseViteConfig: UserConfig = {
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
    alias: { "@": path.resolve(appRoot, "apps/frontend") },
    dedupe: ["react", "react-dom"],
  },
  define: {
    "process.env.NEXT_PUBLIC_API_URL": "undefined",
    "process.env.NEXT_PUBLIC_REQUEST_TIMEOUT_MS": "undefined",
    "process.env.BACKEND_ORIGIN": "undefined",
  },
};

export default defineConfig(
  mergeConfig(baseViteConfig, {
    optimizeDeps: { entries: ["src/main.tsx"] },
    plugins: [
      nimiAppVitePlugin({ root: appRoot }),
    ],
    build: {
      outDir: path.resolve(appRoot, "dist"),
      emptyOutDir: true,
    },
  }),
);
