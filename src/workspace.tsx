import { lazy, Suspense, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { waitForNimiShell, type NimiAppScope } from "@nimiplatform/app-shell";
import { HashRouter, Navigate, Route, Routes } from "react-router-dom";
import { loadDashboard } from "@/lib/dashboard-route";
import Layout from "@/app/(default)/layout";
import { bindResumeScope, resumeFetch } from "@/lib/nimi/transport";
import { selectDraftWorkspace } from "@/lib/nimi/draft-scope";
import { setResumeTransport } from "@/lib/api/client";
import appIcon from "../assets/app-icon.png";
import { ResumeConnection } from "@/lib/nimi/connection";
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

type MountOptions = Readonly<{
  carrier: "desktop" | "web";
  requestWorkspace?: () => Promise<{ apiUrl: string }>;
}>;

function TopBar() {
  return (
    <header className="sticky top-0 z-40 flex min-h-12 items-center justify-between gap-3 border-b border-ink bg-paper px-4 py-1 text-ink no-print">
      <span className="flex items-center gap-2 font-mono text-sm font-bold">
        <img src={appIcon} width={26} height={26} alt="" />
        <span>Resume Matcher</span>
      </span>
      <div className="flex items-center gap-2">
        <nimi-model-pill slot-id="main" />
        <nimi-status-pill variant="pill" align="end" />
      </div>
    </header>
  );
}

function Workspace({
  scope,
  carrier,
  requestWorkspace,
  language,
}: {
  scope: NimiAppScope | null;
  carrier: "desktop" | "web";
  requestWorkspace?: () => Promise<{ apiUrl: string }>;
  language: "en" | "zh";
}) {
  const [opened, setOpened] = useState(false);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!scope || scope.signal.aborted) {
      bindResumeScope(null, null);
      if (carrier === "desktop") setOpened(false);
      return;
    }
    let active = true;
    setError("");
    void (async () => {
      try {
        const apiUrl = carrier === "desktop" ? (await requestWorkspace!()).apiUrl : null;
        if (!active || scope.signal.aborted) return;
        bindResumeScope(scope, apiUrl);
        const response = await resumeFetch("/api/v1/workspace", { signal: scope.signal });
        if (!response.ok) throw new Error("Resume workspace unavailable.");
        const workspace = (await response.json()) as { id: string };
        if (active && !scope.signal.aborted) {
          selectDraftWorkspace(workspace.id);
          setOpened(true);
          setError("");
        }
      } catch (reason) {
        if (active && !scope.signal.aborted) {
          setError(reason instanceof Error ? reason.message : String(reason));
        }
      }
    })();
    return () => {
      active = false;
      bindResumeScope(null, null);
    };
  }, [scope, carrier, requestWorkspace, attempt]);

  return (
    <ResumeConnection.Provider
      value={carrier === "desktop" ? "desktop" : scope ? "connected" : "reconnecting"}
    >
      <ResumeScope.Provider value={scope}>
        {!scope && opened && (
          <p role="status" className="bg-paper px-4 py-2 text-ink border-b border-ink">
            {language === "zh"
              ? "正在重新连接电脑。可继续编辑草稿，连接恢复后即可提交。"
              : "Reconnecting to your PC. You can keep editing your draft and submit when connected."}
          </p>
        )}
        {!scope && !opened && (
          <p role="status" className="p-6 text-ink">
            {carrier === "desktop"
              ? language === "zh"
                ? "正在等待 Nimi 本地运行时连接…"
                : "Waiting for Nimi local runtime…"
              : language === "zh"
                ? "请先通过 Nimi 账号连接你的主电脑工作区…"
                : "Sign in and connect to your primary PC workspace…"}
          </p>
        )}
        {!opened && !error && scope && (
          <p role="status" className="p-6 text-ink">
            {language === "zh"
              ? "正在打开电脑上的简历工作区…"
              : "Opening the resume workspace on your PC…"}
          </p>
        )}
        {error && (
          <section
            role="alert"
            className="mx-auto my-12 max-w-lg space-y-3 border border-ink bg-paper p-6 text-ink"
          >
            <h2 className="font-bold">
              {language === "zh" ? "无法打开简历工作区" : "Your PC workspace is unavailable"}
            </h2>
            <p>
              {language === "zh"
                ? "请在主电脑打开 Resume Matcher，并确认已连接到同一 Nimi 账号。"
                : "Open Resume Matcher on your primary PC and make sure it is connected to your Nimi account."}
            </p>
            <button
              type="button"
              className="border border-ink px-3 py-1"
              disabled={!scope}
              onClick={() => setAttempt((count) => count + 1)}
            >
              {language === "zh" ? "重试" : "Try again"}
            </button>
            <details>
              <summary>{language === "zh" ? "技术详情" : "Technical details"}</summary>
              {error}
            </details>
          </section>
        )}
        {opened && (
          <HashRouter>
            <Layout>
              <Suspense fallback={null}>
                <Routes>
                  {routes.map(({ path, Page }) => (
                    <Route
                      key={path}
                      path={path}
                      element={
                        carrier === "web" && path === "/" ? (
                          <Navigate to="/dashboard" replace />
                        ) : (
                          <Page />
                        )
                      }
                    />
                  ))}
                </Routes>
              </Suspense>
            </Layout>
          </HashRouter>
        )}
      </ResumeScope.Provider>
    </ResumeConnection.Provider>
  );
}

function AppShellFrame({ carrier, requestWorkspace }: MountOptions) {
  const [scope, setScope] = useState<NimiAppScope | null>(null);
  const [viewKey, setViewKey] = useState<string | null>(null);
  const language: "en" | "zh" = navigator.language.toLowerCase().startsWith("zh") ? "zh" : "en";

  useEffect(() => {
    const controller = new AbortController();
    let cleanup: (() => void) | null = null;

    void waitForNimiShell({ signal: controller.signal })
      .then((shell) => {
        if (controller.signal.aborted) return;
        const clear = () => {
          setScope(null);
          setViewKey(null);
        };
        const sync = () => {
          const snap = shell.snapshot;
          if (snap.pendingRevocation || snap.identity.status !== "signed-in") {
            clear();
            return;
          }
          if (carrier === "web") {
            if (!snap.webView) {
              clear();
              return;
            }
            const nextScope =
              snap.runtime.status === "connected" ? snap.runtime.scope : snap.webView.scope;
            setScope(nextScope ?? null);
            setViewKey(snap.webView.viewKey);
            return;
          }
          if (snap.runtime.status !== "connected") {
            clear();
            return;
          }
          setScope(snap.runtime.scope);
          setViewKey(snap.runtime.scope.viewKey);
        };
        sync();
        shell.addEventListener("nimi:ready", sync);
        shell.addEventListener("nimi:scope-change", sync);
        shell.addEventListener("nimi:state-change", sync);
        shell.addEventListener("nimi:revoked", clear);
        cleanup = () => {
          shell.removeEventListener("nimi:ready", sync);
          shell.removeEventListener("nimi:scope-change", sync);
          shell.removeEventListener("nimi:state-change", sync);
          shell.removeEventListener("nimi:revoked", clear);
        };
      })
      .catch(() => undefined);

    return () => {
      controller.abort();
      cleanup?.();
    };
  }, [carrier]);

  return (
    <>
      <TopBar />
      <Workspace
        key={viewKey ?? "signed-out"}
        scope={viewKey ? scope : null}
        carrier={carrier}
        requestWorkspace={requestWorkspace}
        language={language}
      />
    </>
  );
}

export function mountResumeMatcher(options: MountOptions) {
  setResumeTransport(resumeFetch);
  const root = createRoot(document.getElementById("root")!);
  root.render(<AppShellFrame {...options} />);
  return () => root.unmount();
}
