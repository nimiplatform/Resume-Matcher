import { ensureNimiShellMounted, invokeShell, listenShell } from "@nimiplatform/app-shell/runtime";
import { mountResumeMatcher } from "./workspace";

declare const __RESUME_MATCHER_DESKTOP_BOOTSTRAP__: Record<string, unknown>;

// Ensure static Electron builds (file://dist/index.html) have canonical bootstrap metadata
// before <nimi-shell> connects as a sibling element of #root.
if (typeof document !== "undefined" && !document.getElementById("nimi-shell-bootstrap")) {
  const script = document.createElement("script");
  script.type = "application/json";
  script.id = "nimi-shell-bootstrap";
  script.textContent = JSON.stringify(__RESUME_MATCHER_DESKTOP_BOOTSTRAP__);
  document.head.appendChild(script);
}

const shell = ensureNimiShellMounted(document);
const unlistenMenu = listenShell?.("nimi.chrome.command", (event) => {
  const payload = event?.payload as { commandId?: string } | undefined;
  if (payload?.commandId === "app.nimi-account" && shell?.session?.account?.kind === "home-managed") {
    void shell.session.account.openAccountOwner();
  }
});

const dispose = mountResumeMatcher({
  carrier: "desktop",
  requestWorkspace: () => invokeShell<{ apiUrl: string }>("resume.workspace", {}),
});

if (import.meta.hot) {
  import.meta.hot.dispose(() => {
    void unlistenMenu?.then((unlisten) => unlisten());
    dispose();
  });
}
