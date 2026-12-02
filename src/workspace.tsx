import { lazy, Suspense, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { NimiThemeProvider, TooltipProvider } from "@nimiplatform/kit/ui";
import { NimiAppChrome } from "@nimiplatform/kit/ui/app-chrome";
import {
  NimiAppSessionProvider,
  NimiAppAccessGate,
  NimiConnectionDock,
  type NimiAppScope,
  type NimiAppSession,
} from "@nimiplatform/kit/auth/app";
import { HashRouter, Route, Routes } from "react-router-dom";
import { loadDashboard } from "@/lib/dashboard-route";
import Layout from "@/app/(default)/layout";
import { bindResumeScope, connectResumeWorkspace, resumeFetch } from "@/lib/nimi/transport";
import { selectDraftWorkspace } from "@/lib/nimi/draft-scope";
import { setResumeTransport } from "@/lib/api/client";
import { ResumeScope } from "@/lib/nimi/models";
import "@/app/(default)/css/globals.css";

const routes = [
  { path: "/", Page: lazy(() => import("@/app/(default)/page")) },
  { path: "/dashboard", Page: lazy(loadDashboard) },
  { path: "/builder", Page: lazy(() => import("@/app/(default)/builder/page")) },
  { path: "/tailor", Page: lazy(() => import("@/app/(default)/tailor/page")) },
  { path: "/resumes/:id", Page: lazy(() => import("@/app/(default)/resumes/[id]/page")) },
  { path: "/tracker", Page: lazy(() => import("@/app/(default)/tracker/page")) },
  { path: "/queue", Page: lazy(() => import("@/app/(default)/queue/page")) },
  { path: "/settings", Page: lazy(() => import("@/app/(default)/settings/page")) },
  { path: "/resume-wizard", Page: lazy(() => import("@/app/(default)/resume-wizard/page")) },
];
type LocalCall = Parameters<typeof bindResumeScope>[1];
function Workspace({ scope, local }: { scope: NimiAppScope | null; local: LocalCall }) {
  const [opened, setOpened] = useState(false);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!scope) return;
    let active = true;
    bindResumeScope(scope, local);
    connectResumeWorkspace()
      .then(async () => {
        const response = await resumeFetch("/api/v1/workspace", { signal: scope.signal });
        if (!response.ok) throw new Error("Resume workspace unavailable.");
        const workspace = await response.json();
        if (active) {
          selectDraftWorkspace(workspace.id);
          setOpened(true);
          setError("");
        }
      })
      .catch((reason) => {
        if (active) setError(String(reason.message || reason));
      });
    return () => {
      active = false;
    };
  }, [scope, local, attempt]);
  return (
    <ResumeScope.Provider value={scope}>
      {error && (
        <p role="alert">
          Open Resume Matcher on your primary PC and allow access to its workspace. {error}{" "}
          <button onClick={() => setAttempt(attempt + 1)}>Reconnect</button>
        </p>
      )}
      {opened && (
        <HashRouter>
          <Layout>
            <Suspense fallback={null}>
              <Routes>
                {routes.map(({ path, Page }) => (
                  <Route key={path} path={path} element={<Page />} />
                ))}
              </Routes>
            </Suspense>
          </Layout>
        </HashRouter>
      )}
    </ResumeScope.Provider>
  );
}
export function mountResumeMatcher(session: NimiAppSession, local: LocalCall) {
  setResumeTransport(resumeFetch);
  const root = createRoot(document.getElementById("root")!);
  const language = navigator.language.startsWith("zh") ? "zh" : "en";
  root.render(
    <NimiThemeProvider accentPack="nimi-accent">
      <TooltipProvider>
        <NimiAppSessionProvider session={session}>
          {local && (
            <NimiAppChrome
              metadata={{ name: "Resume Matcher", version: "1.4.0", license: "Apache-2.0" }}
              locale={language}
              commands={[
                {
                  id: "app.nimi-account",
                  menu: "file",
                  label: language === "zh" ? "Nimi 账号" : "Nimi account",
                  state: () => ({ visible: true, enabled: true }),
                  execute: async () => {
                    if (session.account.kind === "home-managed")
                      await session.account.openAccountOwner();
                  },
                },
              ]}
            />
          )}
          {local ? (
            <NimiAppAccessGate title="Resume Matcher">
              {(scope) => <Workspace key={scope.viewKey} scope={scope} local={local} />}
            </NimiAppAccessGate>
          ) : (
            <>
              <NimiAppAccessGate title="Resume Matcher" retainWebView webApp={{}}>
                {(view) => <Workspace key={view.viewKey} scope={view.scope} local={null} />}
              </NimiAppAccessGate>
              <NimiConnectionDock language={language} />
            </>
          )}
        </NimiAppSessionProvider>
      </TooltipProvider>
    </NimiThemeProvider>,
  );
  void session.start();
  return () => {
    session.dispose();
    root.unmount();
  };
}
