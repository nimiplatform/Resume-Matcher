import { lazy, Suspense, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  getNimiShell,
  requireNimiRuntime,
  waitForNimiShell,
  type NimiAppScope,
  type NimiShellEvents,
} from "@nimiplatform/app-shell";
import { HashRouter, Navigate, Route, Routes } from "react-router-dom";
import { loadDashboard } from "@/lib/dashboard-route";
import Layout from "@/app/(default)/layout";
import { bindResumeScope, resumeFetch } from "@/lib/nimi/transport";
import { clearDraftWorkspace, selectDraftWorkspace } from "@/lib/nimi/draft-scope";
import {
  createInitialSessionState,
  ResumeSessionLifecycle,
  type ResumeSessionState,
} from "@/lib/nimi/session-lifecycle";
import { GuestSamplePreview } from "@/components/nimi/guest-sample-preview";
import { setResumeTransport } from "@/lib/api/client";
import { ResumeConnection } from "@/lib/nimi/connection";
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

function sameSessionState(a: ResumeSessionState, b: ResumeSessionState): boolean {
  return (
    a.phase === b.phase &&
    a.scope === b.scope &&
    a.viewKey === b.viewKey &&
    a.identityStatus === b.identityStatus &&
    a.userDisplayName === b.userDisplayName &&
    a.runtimeStatus === b.runtimeStatus &&
    a.runtimeReason === b.runtimeReason &&
    a.revocationReasonCode === b.revocationReasonCode &&
    a.retained === b.retained &&
    a.issue?.reasonCode === b.issue?.reasonCode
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
  const [opened, setOpened] = useState<{ id: string; scope: NimiAppScope } | null>(null);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!scope || scope.signal.aborted) {
      bindResumeScope(null, null);
      if (carrier === "desktop") setOpened(null);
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
          setOpened({ id: workspace.id, scope });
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
      value={
        carrier === "desktop"
          ? "desktop"
          : scope && opened?.scope === scope
            ? "connected"
            : "reconnecting"
      }
    >
      {!scope && opened && (
        <p role="status" className="bg-paper px-4 py-2 text-ink border-b border-ink">
          {language === "zh"
            ? "正在重新连接电脑。可继续编辑草稿，重新连接后可手动提交。"
            : "Reconnecting to your PC. You can keep editing your draft and submit manually once reconnected."}
        </p>
      )}
      {!opened && !error && (
        <p role="status" className="p-6 text-ink">
          {carrier === "desktop"
            ? language === "zh"
              ? "正在连接电脑上的简历工作区…"
              : "Connecting to your resume workspace…"
            : language === "zh"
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
        <HashRouter key={opened.id}>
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
    </ResumeConnection.Provider>
  );
}

export function AppShellFrame({ carrier, requestWorkspace }: MountOptions) {
  const [sessionState, setSessionState] = useState<ResumeSessionState>(() =>
    createInitialSessionState(carrier)
  );
  const [connectingAction, setConnectingAction] = useState(false);
  const language: "en" | "zh" = navigator.language.toLowerCase().startsWith("zh") ? "zh" : "en";

  useEffect(() => {
    const controller = new AbortController();
    const lifecycle = new ResumeSessionLifecycle(carrier);
    let cleanup: (() => void) | null = null;

    const commit = (next: ResumeSessionState) => {
      if (next.shouldPurgePrivateCaches) {
        bindResumeScope(null, null);
        clearDraftWorkspace({ purgeStorage: true });
      } else if (!next.scope && !next.retained) {
        bindResumeScope(null, null);
        clearDraftWorkspace({ purgeStorage: false });
      }
      setSessionState((prev) => (sameSessionState(prev, next) ? prev : next));
    };

    void waitForNimiShell({ signal: controller.signal })
      .then((shell) => {
        if (controller.signal.aborted) return;

        const onReady = (ev: NimiShellEvents["nimi:ready"]) => {
          commit(lifecycle.applySnapshot(ev.detail?.snapshot ?? shell.snapshot));
        };
        const onScopeChange = (ev: NimiShellEvents["nimi:scope-change"]) => {
          commit(lifecycle.applySnapshot(shell.snapshot, ev.detail));
        };
        const onStateChange = (ev: NimiShellEvents["nimi:state-change"]) => {
          commit(lifecycle.applySnapshot(ev.detail?.snapshot ?? shell.snapshot));
        };
        const onRevoked = (ev: NimiShellEvents["nimi:revoked"]) => {
          commit(lifecycle.handleRevoked(shell.snapshot, ev.detail?.reasonCode));
        };

        commit(lifecycle.applySnapshot(shell.snapshot));
        shell.addEventListener("nimi:ready", onReady);
        shell.addEventListener("nimi:scope-change", onScopeChange);
        shell.addEventListener("nimi:state-change", onStateChange);
        shell.addEventListener("nimi:revoked", onRevoked);
        cleanup = () => {
          shell.removeEventListener("nimi:ready", onReady);
          shell.removeEventListener("nimi:scope-change", onScopeChange);
          shell.removeEventListener("nimi:state-change", onStateChange);
          shell.removeEventListener("nimi:revoked", onRevoked);
        };
      })
      .catch(() => undefined);

    return () => {
      controller.abort();
      cleanup?.();
    };
  }, [carrier]);

  const handleConnectPc = async () => {
    if (connectingAction) return;
    setConnectingAction(true);
    try {
      const result = await requireNimiRuntime({
        feature:
          language === "zh"
            ? "Resume Matcher 个人简历工作区"
            : "Resume Matcher personal workspace",
        action: "ai",
      });
      if (!result.ok && !result.prompted) {
        getNimiShell()?.openCenter({ section: "account" });
      }
    } finally {
      setConnectingAction(false);
    }
  };

  if (sessionState.phase === "revoked") {
    return (
      <section
        role="alert"
        className="mx-auto my-12 max-w-lg space-y-3 border-2 border-ink bg-paper p-6 text-ink"
      >
        <h2 className="font-bold">
          {language === "zh" ? "工作区访问已暂停或撤销" : "Workspace access paused or revoked"}
        </h2>
        <p className="text-sm text-ink-soft">
          {language === "zh"
            ? "当前 Nimi 会话访问已撤销，个人简历缓存已清除。请通过 Nimi Center 重新授权连接。"
            : "This Nimi session is paused or revoked and local private caches have been cleared. Re-authorize through Nimi Center to reconnect."}
        </p>
      </section>
    );
  }

  if (carrier === "web") {
    if (sessionState.phase === "checking") {
      return (
        <p role="status" className="p-6 text-ink">
          {language === "zh" ? "正在准备 Resume Matcher…" : "Preparing Resume Matcher…"}
        </p>
      );
    }
    if (sessionState.phase === "guest" || sessionState.phase === "pc-offline") {
      return (
        <GuestSamplePreview
          language={language}
          mode={sessionState.phase}
          userDisplayName={sessionState.userDisplayName}
          onConnectPc={() => void handleConnectPc()}
          isConnectingAction={connectingAction}
        />
      );
    }
    if (sessionState.phase === "connecting") {
      return (
        <p role="status" className="p-6 text-ink">
          {language === "zh"
            ? "正在连接到你的主电脑工作区…"
            : "Connecting to your primary PC workspace…"}
        </p>
      );
    }
  }

  if (carrier === "desktop" && (sessionState.phase === "pc-offline" || sessionState.phase === "connecting")) {
    return (
      <p role="status" className="p-6 text-ink">
        {language === "zh"
          ? "正在连接电脑上的简历工作区…"
          : "Connecting to your resume workspace…"}
      </p>
    );
  }

  return (
    <Workspace
      key={sessionState.viewKey ?? "signed-out"}
      scope={sessionState.viewKey ? sessionState.scope : null}
      carrier={carrier}
      requestWorkspace={requestWorkspace}
      language={language}
    />
  );
}

export function mountResumeMatcher(options: MountOptions) {
  setResumeTransport(resumeFetch);
  const root = createRoot(document.getElementById("root")!);
  root.render(<AppShellFrame {...options} />);
  return () => root.unmount();
}
