import { defineConfig, loadEnv, mergeConfig } from "vite";
import { nimiWebViteConfig } from "@nimiplatform/app-tools/web";
import base from "./vite.config";
export default defineConfig(({ command, mode }) =>
  mergeConfig(
    mergeConfig(base, {
      build: { outDir: "dist-web" },
      plugins: [
        {
          name: "resume-web-entry",
          transformIndexHtml: {
            order: "pre",
            handler: (html: string) => html.replace("/src/main.tsx", "/src/main.web.tsx"),
          },
        },
      ],
    }),
    nimiWebViteConfig({
      credentialMode: "same-origin-cookie",
      root: import.meta.dirname,
      env: { ...loadEnv(mode, import.meta.dirname, ""), ...process.env },
      serve: command === "serve",
      release: mode === "web-release",
    }),
  ),
);
