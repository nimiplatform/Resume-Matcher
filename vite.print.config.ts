import { mergeConfig } from "vite";
import base from "./vite.config";
export default mergeConfig(base, {
  root: "print",
  base: "/",
  build: { outDir: "../dist-print", emptyOutDir: true },
});
