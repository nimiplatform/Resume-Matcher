import { mergeConfig } from "vite";
import { baseViteConfig } from "./vite.config";

export default mergeConfig(baseViteConfig, {
  root: "print",
  base: "/",
  build: { outDir: "../dist-print", emptyOutDir: true },
});
