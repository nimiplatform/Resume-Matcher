import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { createInterface } from "node:readline";
import { asNimiError } from "@nimiplatform/sdk";
import type { NimiElectronAppBusinessServices } from "@nimiplatform/kit/shell/electron/main";

export class ResumeWorker {
  private child?: ChildProcessWithoutNullStreams;
  private lifetime = new AbortController();
  private calls = new Map<string, AbortController>();
  private token = randomBytes(32).toString("hex");

  constructor(private services: NimiElectronAppBusinessServices) {}

  async start(root: string, dataRoot: string, packaged: boolean) {
    const doc = await this.services.storage.readJson("resume/workspace.json").catch((error) => {
      if (["NOT_FOUND", "not-found"].includes(asNimiError(error).reasonCode))
        return { value: null };
      throw error;
    });
    this.lifetime.signal.throwIfAborted();
    let id = (doc.value as { id?: string } | null)?.id;
    if (doc.value == null) {
      id = randomUUID();
      await this.services.storage.writeJson("resume/workspace.json", { id });
    }
    if (!id || !/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/.test(id))
      throw new Error("Invalid resume workspace reference.");
    const data = path.join(dataRoot, "workspaces", id);
    await mkdir(data, { recursive: true, mode: 0o700 });
    this.lifetime.signal.throwIfAborted();
    const win = process.platform === "win32";
    const cwd = packaged
      ? path.join(process.resourcesPath, "resume-worker")
      : path.join(root, "apps/backend");
    const command = packaged
      ? path.join(cwd, win ? "resume-worker.exe" : "resume-worker")
      : path.join(cwd, ".venv", win ? "Scripts/python.exe" : "bin/python");
    const env: NodeJS.ProcessEnv = {
      PATH: process.env.PATH,
      HOME: process.env.HOME,
      SYSTEMROOT: process.env.SYSTEMROOT,
      TEMP: process.env.TEMP,
      TMPDIR: process.env.TMPDIR,
      PYTHON_DOTENV_DISABLED: "1",
      PYTHONUTF8: "1",
      PYTHONUNBUFFERED: "1",
      DATA_DIR: data,
      RESUME_WORKSPACE_ID: id,
      RESUME_PROCESS_TOKEN: this.token,
      RESUME_PRINT_ROOT: packaged
        ? path.join(process.resourcesPath, "dist-print")
        : path.join(root, "dist-print"),
      ...(packaged
        ? { PLAYWRIGHT_BROWSERS_PATH: path.join(process.resourcesPath, "resume-browser") }
        : {}),
    };
    const child = spawn(command, packaged ? [] : ["-m", "app.nimi_worker"], {
      cwd,
      env,
      windowsHide: true,
      stdio: "pipe",
    });
    this.child = child;
    child.stderr.pipe(process.stderr, { end: false });
    child.stdout.setEncoding("utf8");
    const lines = createInterface({ input: child.stdout });
    return new Promise<{ apiUrl: string; token: string }>((resolve, reject) => {
      const fail = (error: Error) => {
        reject(error);
        this.stop();
      };
      child.once("error", fail);
      child.once("exit", (code) => fail(new Error(`Resume worker exited (${code}).`)));
      lines.on("line", (line) => {
        try {
          const message = JSON.parse(line);
          if (Number.isInteger(message.port) && message.port > 0 && message.port <= 65535) {
            resolve({ apiUrl: `http://127.0.0.1:${message.port}`, token: this.token });
            return;
          }
          if (typeof message.cancel === "string") {
            this.calls.get(message.cancel)?.abort();
            return;
          }
          if (typeof message.id !== "string" || this.calls.has(message.id))
            throw new Error("Invalid worker request");
          const controller = new AbortController();
          this.calls.set(message.id, controller);
          const reply = (fields: object) => {
            if (!this.lifetime.signal.aborted && !child.stdin.destroyed)
              child.stdin.write(JSON.stringify({ id: message.id, ...fields }) + "\n");
          };
          void this.handle(message.operation, message.payload, controller.signal)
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
    if (operation === "configured") {
      const config = await this.services.aiConfig.get();
      return config.effectiveSelections.some(
        (row) => row.capabilityContract === "text.generate" && row.state === "ready",
      );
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
      { signal },
    );
    signal.throwIfAborted();
    if (result.output.type !== "text-generate" || result.output.finishReason !== "stop")
      throw new Error("Incomplete resume generation");
    return result.output.items
      .filter((item) => item.type === "text")
      .map((item) => item.text)
      .join("");
  }

  stop() {
    this.lifetime.abort();
    for (const call of this.calls.values()) call.abort();
    this.child?.stdin.end();
    this.child?.kill();
    this.child = undefined;
  }
}
