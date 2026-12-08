import { readFileSync } from "node:fs";
import path from "node:path";
import { parse } from "yaml";
import { defineConfig, mergeConfig, type UserConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { nimiAppVitePlugin } from "@nimiplatform/app-tools/vite";

const appRoot = import.meta.dirname;
const manifest = parse(readFileSync(new URL("./nimi.app.yaml", import.meta.url), "utf8"));

const desktopBootstrap = {
  appId: manifest.app_id,
  slug: manifest.public_slug,
  displayName: manifest.locales?.en?.display_name ?? "Resume Matcher",
  description: manifest.locales?.en?.summary ?? "",
  surfaceTone: manifest.surface_tone ?? "light",
  accessMode: manifest.access_mode === "guest-preview" ? "guest-preview" : "auth-required",
  carrier: "native",
  aiSlots: (manifest.ai_slots ?? []).map((slot: Record<string, unknown>) => ({
    slotId: slot.slot_id,
    capabilityContract: slot.capability_contract,
    ...(slot.label !== undefined ? { label: slot.label } : {}),
    ...(slot.description !== undefined ? { description: slot.description } : {}),
    ...(slot.required !== undefined ? { required: slot.required } : {}),
    ...(slot.local_only !== undefined ? { localOnly: slot.local_only } : {}),
  })),
};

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
    define: {
      __RESUME_MATCHER_DESKTOP_BOOTSTRAP__: JSON.stringify(desktopBootstrap),
    },
    plugins: [
      nimiAppVitePlugin({ root: appRoot }),
    ],
    build: {
      outDir: path.resolve(appRoot, "dist"),
      emptyOutDir: true,
    },
  }),
);
