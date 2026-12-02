import {
  installNimiShellRuntimeBridge,
  invokeShell,
} from "@nimiplatform/kit/shell/renderer/bridge";
import { createDesktopNimiAppSession } from "@nimiplatform/kit/auth/app/desktop";
import { mountResumeMatcher } from "./workspace";
installNimiShellRuntimeBridge();
const dispose = mountResumeMatcher(createDesktopNimiAppSession(), invokeShell);
if (import.meta.hot) import.meta.hot.dispose(dispose);
