import path from "node:path";
import { defineConfig, loadEnv, mergeConfig } from "vite";
import { nimiAppVitePlugin } from "@nimiplatform/app-tools/vite";
import { baseViteConfig } from "./vite.config.ts";

export default defineConfig(({ mode }) =>
  mergeConfig(baseViteConfig, {
    cacheDir: "node_modules/.vite-resume-web",
    optimizeDeps: { entries: ["src/main.web.tsx"] },
    plugins: [
      nimiAppVitePlugin({
        root: import.meta.dirname,
        credentialMode: "same-origin-cookie",
        env: { ...loadEnv(mode, import.meta.dirname, ""), ...process.env },
        release: mode === "web-release",
      }),
      {
        name: "resume-web-entry",
        transformIndexHtml: {
          order: "pre",
          handler: (html: string) => html.replace("/src/main.tsx", "/src/main.web.tsx"),
        },
      },
    ],
    build: {
      outDir: path.resolve(import.meta.dirname, "dist-web"),
      emptyOutDir: true,
    },
  }),
);
