import { ensureNimiShellMounted, invokeShell } from "@nimiplatform/app-shell/runtime";
import { mountResumeMatcher } from "./workspace";

// Ensure static Electron builds (file://dist/index.html) have canonical bootstrap metadata
// before <nimi-shell> connects as a sibling element of #root.
if (
  typeof document !== "undefined" &&
  !document.getElementById("nimi-shell-bootstrap") &&
  typeof __NIMI_APP_SHELL_BOOTSTRAP__ !== "undefined"
) {
  const script = document.createElement("script");
  script.type = "application/json";
  script.id = "nimi-shell-bootstrap";
  script.textContent = JSON.stringify(__NIMI_APP_SHELL_BOOTSTRAP__);
  document.head.appendChild(script);
}

ensureNimiShellMounted(document);

const dispose = mountResumeMatcher({
  carrier: "desktop",
  requestWorkspace: () => invokeShell<{ apiUrl: string }>("resume.workspace", {}),
});

if (import.meta.hot) {
  import.meta.hot.dispose(dispose);
}
