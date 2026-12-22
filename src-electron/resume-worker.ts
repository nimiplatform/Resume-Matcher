import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { createInterface } from "node:readline";
import { asNimiError } from "@nimiplatform/sdk";
import type { NimiElectronAppBusinessServices } from "@nimiplatform/kit/shell/electron/main";

const GRACEFUL_STOP_TIMEOUT_MS = 2000;
const FORCE_KILL_WAIT_MS = 1000;

function waitWithTimeout(promise: Promise<void>, timeoutMs: number): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([
    promise.then(() => true),
    new Promise<boolean>((resolve) => {
      timer = setTimeout(() => resolve(false), timeoutMs);
      timer.unref?.();
    }),
  ]).finally(() => {
    if (timer !== undefined) clearTimeout(timer);
  });
}

async function forceKillProcessTree(child: ChildProcessWithoutNullStreams): Promise<void> {
  const pid = child.pid;
  if (!pid) {
    try {
      child.kill("SIGKILL");
    } catch {
      // Child already exited.
    }
    return;
  }
  if (process.platform === "win32") {
    await new Promise<void>((resolve) => {
      const killer = spawn("taskkill", ["/PID", String(pid), "/T", "/F"], {
        windowsHide: true,
        stdio: "ignore",
      });
      killer.once("error", () => {
        try {
          child.kill();
        } catch {
          // Child already exited.
        }
        resolve();
      });
      killer.once("exit", () => resolve());
    });
    return;
  }
  try {
    process.kill(-pid, "SIGTERM");
  } catch {
    try {
      child.kill("SIGTERM");
    } catch {
      // Child already exited.
    }
  }
  await new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, 250);
    timer.unref?.();
  });
  if (child.exitCode === null && child.signalCode === null) {
    try {
      process.kill(-pid, "SIGKILL");
    } catch {
      try {
        child.kill("SIGKILL");
      } catch {
        // Child already exited.
      }
    }
  }
}

export interface WorkerSpawnSpec {
  readonly command: string;
  readonly args: readonly string[];
  readonly cwd: string;
  readonly env: Record<string, string | undefined>;
}

/**
 * Builds the isolated spawn specification for the Resume Matcher Python worker.
 * - Unpackaged development invokes Python with `-I -B -X utf8`.
 * - Packaged production ignores host Python/worker environment overrides and runs
 *   the bundled executable with explicit safe environment variables only.
 */
export function buildWorkerSpawnSpec(options: {
  readonly root: string;
  readonly dataDir: string;
  readonly workspaceId: string;
  readonly token: string;
  readonly rendererOrigin: string;
  readonly packaged: boolean;
  readonly resourcesPath?: string;
  readonly platform?: NodeJS.Platform;
  readonly hostEnv?: Readonly<Record<string, string | undefined>>;
}): WorkerSpawnSpec {
  const platform = options.platform ?? process.platform;
  const win = platform === "win32";
  const hostEnv = options.hostEnv ?? process.env;
  const resourcesPath =
    options.resourcesPath ??
    (process as NodeJS.Process & { resourcesPath?: string }).resourcesPath ??
    "";
  const cwd = options.packaged
    ? path.join(resourcesPath, "resume-worker")
    : path.join(options.root, "apps/backend");
  const command = options.packaged
    ? path.join(cwd, win ? "resume-worker.exe" : "resume-worker")
    : path.join(cwd, ".venv", win ? "Scripts/python.exe" : "bin/python");
  const args = options.packaged ? [] : ["-I", "-B", "-X", "utf8", "-m", "app.nimi_worker"];
  const env: Record<string, string | undefined> = {
    PATH: hostEnv.PATH,
    HOME: hostEnv.HOME,
    SYSTEMROOT: hostEnv.SYSTEMROOT,
    TEMP: hostEnv.TEMP,
    TMPDIR: hostEnv.TMPDIR,
    PYTHON_DOTENV_DISABLED: "1",
    PYTHONDONTWRITEBYTECODE: "1",
    PYTHONNOUSERSITE: "1",
    PYTHONUTF8: "1",
    PYTHONUNBUFFERED: "1",
    DATA_DIR: options.dataDir,
    RESUME_WORKSPACE_ID: options.workspaceId,
    RESUME_PROCESS_TOKEN: options.token,
    RESUME_RENDERER_ORIGIN: options.rendererOrigin,
    RESUME_PRINT_ROOT: options.packaged
      ? path.join(resourcesPath, "dist-print")
      : path.join(options.root, "dist-print"),
    ...(options.packaged
      ? { PLAYWRIGHT_BROWSERS_PATH: path.join(resourcesPath, "resume-browser") }
      : {}),
  };
  return { command, args, cwd, env };
}

export class ResumeWorker {
  readonly token = randomBytes(32).toString("hex");
  readonly controller = new AbortController();
  private child?: ChildProcessWithoutNullStreams;
  private exitPromise?: Promise<void>;
  private stopPromise?: Promise<void>;
  private calls = new Map<string, AbortController>();
  private apiOrigin = "";

  constructor(private services: NimiElectronAppBusinessServices) {}

  get origin(): string {
    return this.apiOrigin;
  }

  async start(
    root: string,
    dataRoot: string,
    packaged: boolean,
    rendererOrigin: string,
  ): Promise<{ apiUrl: string; origin: string; token: string }> {
    const doc = await this.services.storage.readJson("resume/workspace.json").catch((error) => {
      if (["NOT_FOUND", "not-found"].includes(asNimiError(error).reasonCode))
        return { value: null };
      throw error;
    });
    this.controller.signal.throwIfAborted();
    let id = (doc.value as { id?: string } | null)?.id;
    if (doc.value == null) {
      id = randomUUID();
      await this.services.storage.writeJson("resume/workspace.json", { id });
    }
    if (!id || !/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/.test(id))
      throw new Error("Invalid resume workspace reference.");
    const data = path.join(dataRoot, "workspaces", id);
    await mkdir(data, { recursive: true, mode: 0o700 });
    this.controller.signal.throwIfAborted();
    const win = process.platform === "win32";
    const spawnSpec = buildWorkerSpawnSpec({
      root,
      dataDir: data,
      workspaceId: id,
      token: this.token,
      rendererOrigin,
      packaged,
    });
    const child = spawn(spawnSpec.command, [...spawnSpec.args], {
      cwd: spawnSpec.cwd,
      env: spawnSpec.env,
      windowsHide: true,
      detached: !win,
      stdio: "pipe",
    });
    this.child = child;
    this.exitPromise = new Promise<void>((resolve) => {
      if (child.exitCode !== null || child.signalCode !== null) {
        resolve();
        return;
      }
      child.once("exit", () => resolve());
      child.once("error", () => resolve());
    });
    child.stderr.pipe(process.stderr, { end: false });
    child.stdout.setEncoding("utf8");
    const lines = createInterface({ input: child.stdout });
    return new Promise<{ apiUrl: string; origin: string; token: string }>((resolve, reject) => {
      let settled = false;
      const fail = (error: Error) => {
        if (!settled) {
          settled = true;
          reject(error);
        }
        void this.stop();
      };
      child.once("error", fail);
      child.once("exit", (code) => fail(new Error(`Resume worker exited (${code}).`)));
      lines.on("line", (line) => {
        try {
          const message = JSON.parse(line);
          if (Number.isInteger(message.port) && message.port > 0 && message.port <= 65535) {
            this.apiOrigin = `http://127.0.0.1:${message.port}`;
            if (!settled) {
              settled = true;
              resolve({ apiUrl: this.apiOrigin, origin: this.apiOrigin, token: this.token });
            }
            return;
          }
          if (typeof message.cancel === "string") {
            this.calls.get(message.cancel)?.abort();
            return;
          }
          if (typeof message.id !== "string" || this.calls.has(message.id))
            throw new Error("Invalid worker request");
          const callController = new AbortController();
          this.calls.set(message.id, callController);
          const reply = (fields: object) => {
            if (!this.controller.signal.aborted && !child.stdin.destroyed)
              child.stdin.write(JSON.stringify({ id: message.id, ...fields }) + "\n");
          };
          void this.handle(message.operation, message.payload, callController.signal)
            .then(
              (result) => reply({ result }),
              (error) =>
                reply({ error: error instanceof Error ? error.message : "Resume task failed" }),
            )
            .finally(() => this.calls.delete(message.id));
        } catch {
          fail(new Error("Invalid resume worker message"));
        }
      });
    });
  }

  private async handle(operation: string, payload: Record<string, unknown>, signal: AbortSignal) {
    if (operation === "model-state") {
      const config = await this.services.aiConfig.get({ slotId: "main" });
      const selected = config.effectiveSelections.find(
        (row) => row.capabilityContract === "text.generate",
      );
      return selected?.state ?? "missing";
    }
    if (
      operation !== "generate" ||
      typeof payload.prompt !== "string" ||
      typeof payload.system !== "string" ||
      typeof payload.maxTokens !== "number" ||
      typeof payload.temperature !== "number"
    )
      throw new Error("Invalid resume generation input");
    const result = await this.services.ai.scenario.execute(
      {
        type: "text-generate",
        messages: [
          { role: "system", text: payload.system },
          { role: "user", text: payload.prompt },
        ],
        maxTokens: payload.maxTokens,
        temperature: payload.temperature,
      },
      { signal, selection: { slotId: "main" } },
    );
    signal.throwIfAborted();
    if (result.output.type !== "text-generate" || result.output.finishReason !== "stop")
      throw new Error("Incomplete resume generation");
    return result.output.items
      .filter((item) => item.type === "text")
      .map((item) => item.text)
      .join("");
  }

  stop(): Promise<void> {
    if (this.stopPromise) return this.stopPromise;
    this.stopPromise = this.performStop();
    return this.stopPromise;
  }

  private async performStop(): Promise<void> {
    if (!this.controller.signal.aborted) {
      this.controller.abort();
    }
    for (const call of this.calls.values()) call.abort();
    this.calls.clear();
    const child = this.child;
    const exitPromise = this.exitPromise;
    this.child = undefined;
    this.exitPromise = undefined;
    this.apiOrigin = "";
    if (!child) return;
    try {
      if (!child.stdin.destroyed) child.stdin.end();
    } catch {
      // Worker stdin may already be closed.
    }
    if (child.exitCode === null && child.signalCode === null && exitPromise) {
      const exitedGracefully = await waitWithTimeout(exitPromise, GRACEFUL_STOP_TIMEOUT_MS);
      if (!exitedGracefully && child.exitCode === null && child.signalCode === null) {
        await forceKillProcessTree(child);
        await waitWithTimeout(exitPromise, FORCE_KILL_WAIT_MS);
      }
    }
  }
}
