import path from 'node:path';
import type { ResumeWorker as ResumeWorkerType } from './resume-worker.js';
import type { TunnelAuthForwarder } from './tunnel-bridge.js';
import { existsSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { app, BrowserWindow, ipcMain, Menu, protocol, session, shell, webContents } from 'electron';
import { configureNimiElectronAppHostProfile } from '@nimiplatform/kit/shell/electron/host-profile';
import type {
  NimiElectronLocalAppTunnelProxy,
  RegisteredNimiElectronAppBridge,
} from '@nimiplatform/kit/shell/electron/main';

declare const __NIMI_ELECTRON_PRODUCTION__: boolean;

// Bind user data, session data and temp to the Host profile Nimi Desktop
// prepared under the selected data root, before any session or window and
// before the rest of Kit loads: a module that failed to load first would
// leave Electron on its default paths in the OS user's profile.
try {
  configureNimiElectronAppHostProfile(app);
} catch (error) {
  process.stderr.write(`[nimi-app-host-profile] ${error instanceof Error ? error.message : String(error)}\n`);
  app.exit(78);
  throw error;
}

const {
  createNimiElectronAppChromeHost,
  isAllowedElectronRendererUrl,
  registerNimiElectronAppAssetProtocolScheme,
  registerNimiElectronAppBridge,
} = await import('@nimiplatform/kit/shell/electron/main');

const { ResumeWorker } = await import('./resume-worker.js');
const { RESUME_TUNNEL_ROUTES, createTunnelAuthForwarder } = await import('./tunnel-bridge.js');
const { ElectronSessionLifecycle } = await import('./session-lifecycle.js');

const APP_ID = 'io.github.nimiplatform.resume-matcher';
const NATIVE_BUNDLE_IDENTIFIER = 'ai.nimi.apps.io.github.nimiplatform.resume-matcher';
const IS_PRODUCTION_BUNDLE = typeof __NIMI_ELECTRON_PRODUCTION__ !== 'undefined'
  && __NIMI_ELECTRON_PRODUCTION__;
const currentDir = path.dirname(fileURLToPath(import.meta.url));
const appRoot = path.resolve(currentDir, '..');
const appIconPath = path.join(
  currentDir,
  process.platform === 'win32' ? 'app-icon.ico' : process.platform === 'darwin' ? 'app-icon-macos.png' : 'app-icon.png',
);
if (IS_PRODUCTION_BUNDLE && !existsSync(appIconPath)) throw new Error('Packaged App icon is missing.');
const windowIcon = existsSync(appIconPath) ? appIconPath : undefined;
const preloadPath = path.join(currentDir, 'preload.cjs');
const productionRendererUrl = pathToFileURL(path.join(appRoot, 'dist', 'index.html')).toString();
const developmentRendererUrl = readDevelopmentRendererUrl();
const rendererUrl = developmentRendererUrl || productionRendererUrl;
const allowedRendererUrls = [rendererUrl];

const QUIT_CLEANUP_TIMEOUT_MS = 4000;
let bridge: RegisteredNimiElectronAppBridge | undefined;
let worker: ResumeWorkerType | undefined;
let workspace: Promise<{ apiUrl: string; origin: string; token: string }> | undefined;
let tunnelForwarder: TunnelAuthForwarder | undefined;
let tunnelProxy: NimiElectronLocalAppTunnelProxy | undefined;
let resettingRenderer = false;
let quitting = false;
let quitCleanupStarted = false;
let quitCleanupDone = false;
let sessionLifecycle: InstanceType<typeof ElectronSessionLifecycle> | undefined;

async function stopTunnelAndWorkspace(options?: { unregisterBridge?: boolean }): Promise<void> {
  const closingProxy = tunnelProxy;
  tunnelProxy = undefined;
  const closingForwarder = tunnelForwarder;
  tunnelForwarder = undefined;
  const activeWorker = worker;
  worker = undefined;
  workspace = undefined;

  const tasks: Promise<unknown>[] = [];
  if (closingProxy) tasks.push(closingProxy.close());
  if (closingForwarder) tasks.push(closingForwarder.close());
  if (activeWorker) tasks.push(activeWorker.stop());
  if (options?.unregisterBridge) {
    const activeBridge = bridge;
    bridge = undefined;
    activeBridge?.unregister();
  }
  await Promise.allSettled(tasks);
}

app.setName('Resume Matcher');
if (process.platform === 'win32') {
  app.setAppUserModelId(IS_PRODUCTION_BUNDLE ? NATIVE_BUNDLE_IDENTIFIER : `ai.nimi.dev.apps.${APP_ID}`);
}
const chromeHost = createNimiElectronAppChromeHost({
  metadata: { name: 'Resume Matcher', version: '1.4.1' },
  titleBarStyle: 'native',
  allowedRendererUrls,
  app,
  menu: {
    buildFromTemplate: (template) => Menu.buildFromTemplate(template as Electron.MenuItemConstructorOptions[]),
    setApplicationMenu: (menu) => Menu.setApplicationMenu(menu as Electron.Menu | null),
  },
});
registerNimiElectronAppAssetProtocolScheme(protocol);

void app.whenReady().then(async () => {
  if (process.platform === 'darwin' && !IS_PRODUCTION_BUNDLE && windowIcon) app.dock?.setIcon(windowIcon);
  if (quitting) return;
  const lifecycle = new ElectronSessionLifecycle({
    isQuitting: () => quitting,
    stopTunnelAndWorkspace: () => stopTunnelAndWorkspace(),
    startTunnelForGeneration: (generation) => startTunnelForActiveSession(generation),
    resetRenderer: () => resetAccountScopedRenderer(),
    onTunnelError: (error) => {
      process.stderr.write(`[resume-tunnel] ${error instanceof Error ? error.message : String(error)}\n`);
    },
  });
  sessionLifecycle = lifecycle;

  const registeredBridge = registerNimiElectronAppBridge({
    chromeHost,
    appId: APP_ID,
    allowedRendererUrls,
    assetMediaPlatform: { protocol, webRequest: session.defaultSession.webRequest, webContents },
    ipcMain,
    appCommandHandlers: {
      'resume.workspace': async () => ({ apiUrl: (await ensureWorkspace()).apiUrl }),
    },
    onSessionReady: () => {
      void lifecycle.onSessionReady();
    },
    onSessionInvalidated: (cause) => {
      void lifecycle.onSessionInvalidated(cause);
    },
  });
  bridge = registeredBridge;

  async function ensureWorkspace(expectedGeneration?: number): Promise<{ apiUrl: string; origin: string; token: string }> {
    if (expectedGeneration === undefined) {
      await lifecycle.waitForPending();
    }
    if (worker?.controller.signal.aborted) {
      worker = undefined;
      workspace = undefined;
    }
    if (!workspace) {
      const generation = expectedGeneration ?? lifecycle.currentGeneration;
      workspace = (async () => {
        if (quitting || generation !== lifecycle.currentGeneration) {
          throw new Error('Workspace session invalidated before worker startup');
        }
        const current = new ResumeWorker(registeredBridge.services);
        worker = current;
        try {
          const started = await current.start(
            appRoot,
            path.join(app.getPath('appData'), 'Resume Matcher'),
            IS_PRODUCTION_BUNDLE,
            new URL(rendererUrl).origin,
          );
          if (quitting || generation !== lifecycle.currentGeneration) {
            await current.stop();
            throw new Error('Workspace session invalidated during worker startup');
          }
          return started;
        } catch (error) {
          await current.stop();
          if (current === worker) {
            worker = undefined;
            workspace = undefined;
          }
          throw error;
        }
      })();
    }
    return workspace;
  }

  async function startTunnelForActiveSession(generation: number): Promise<void> {
    const ready = await ensureWorkspace(generation);
    if (quitting || generation !== lifecycle.currentGeneration || !worker || worker.controller.signal.aborted) {
      return;
    }
    const previousProxy = tunnelProxy;
    tunnelProxy = undefined;
    await previousProxy?.close().catch(() => undefined);

    const previousForwarder = tunnelForwarder;
    tunnelForwarder = undefined;
    await previousForwarder?.close().catch(() => undefined);

    if (quitting || generation !== lifecycle.currentGeneration || !worker || worker.controller.signal.aborted) {
      return;
    }
    const forwarder = await createTunnelAuthForwarder({
      targetOrigin: ready.origin,
      token: worker.token,
      routes: RESUME_TUNNEL_ROUTES,
    });
    if (quitting || generation !== lifecycle.currentGeneration || !worker || worker.controller.signal.aborted) {
      await forwarder.close().catch(() => undefined);
      return;
    }
    tunnelForwarder = forwarder;
    try {
      const proxy = await registeredBridge.startLocalAppTunnel({
        baseUrl: forwarder.baseUrl,
        routes: RESUME_TUNNEL_ROUTES,
        locationPolicy: 'strip',
        onClosed: () => {
          if (tunnelProxy === proxy) tunnelProxy = undefined;
          if (tunnelForwarder === forwarder) {
            tunnelForwarder = undefined;
            void forwarder.close().catch(() => undefined);
          }
        },
      });
      if (quitting || generation !== lifecycle.currentGeneration) {
        await proxy.close().catch(() => undefined);
        await forwarder.close().catch(() => undefined);
        return;
      }
      tunnelProxy = proxy;
    } catch (error) {
      if (tunnelForwarder === forwarder) tunnelForwarder = undefined;
      await forwarder.close().catch(() => undefined);
      throw error;
    }
  }

  session.defaultSession.webRequest.onBeforeSendHeaders((details, done) => {
    if (
      worker?.origin
      && !worker.controller.signal.aborted
      && details.url.startsWith(`${worker.origin}/api/`)
      && details.frame
      && details.frame.parent === null
      && isAllowedElectronRendererUrl(details.frame.url, allowedRendererUrls)
      && BrowserWindow.getAllWindows().some((window) => window.webContents.id === details.webContentsId)
    ) {
      const parsed = URL.parse(details.url);
      if (parsed && parsed.origin === worker.origin && parsed.pathname.startsWith('/api/')) {
        details.requestHeaders['X-Resume-Process'] = worker.token;
      }
    }
    done({ requestHeaders: details.requestHeaders });
  });

  await createMainWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) void createMainWindow();
  });
});

app.on('before-quit', (event) => {
  if (quitCleanupDone) return;
  event.preventDefault();
  quitting = true;
  sessionLifecycle?.bumpGenerationForQuit();
  if (quitCleanupStarted) return;
  quitCleanupStarted = true;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const stopTask = sessionLifecycle
    ? sessionLifecycle.enqueue(() => stopTunnelAndWorkspace({ unregisterBridge: true }))
    : stopTunnelAndWorkspace({ unregisterBridge: true });
  void Promise.race([
    stopTask,
    new Promise<void>((resolve) => {
      timer = setTimeout(resolve, QUIT_CLEANUP_TIMEOUT_MS);
      timer.unref?.();
    }),
  ])
    .finally(() => {
      if (timer !== undefined) clearTimeout(timer);
      quitCleanupDone = true;
      app.quit();
    });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin' && !resettingRenderer && BrowserWindow.getAllWindows().length === 0) app.quit();
});

// A revoked/account-changed scope must not leave renderer timers or queued
// promises alive to use the rebound Host. This does not run on normal renewal.
function resetAccountScopedRenderer(): void {
  const windows = BrowserWindow.getAllWindows();
  if (quitting || windows.length === 0) return;
  resettingRenderer = true;
  try {
    for (const window of windows) window.destroy();
    void createMainWindow().catch((error: unknown) => {
      process.stderr.write(`[nimi-app-session-reset] ${error instanceof Error ? error.message : String(error)}\n`);
    });
  } finally {
    resettingRenderer = false;
  }
}

async function createMainWindow(): Promise<void> {
  const window = new BrowserWindow({
    width: 1180,
    height: 780,
    minWidth: 360,
    minHeight: 560,
    title: 'Resume Matcher',
    icon: windowIcon,
    autoHideMenuBar: true,
    webPreferences: {
      preload: preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  chromeHost.bindWindow(window);
  window.webContents.setWindowOpenHandler(({ url }) => {
    const target = URL.parse(url);
    if (target && ['https:', 'http:', 'mailto:'].includes(target.protocol) && !target.username && !target.password) {
      void shell.openExternal(target.href).catch((error) => {
        process.stderr.write(`[resume-external-link] ${error instanceof Error ? error.message : String(error)}\n`);
      });
    }
    return { action: 'deny' };
  });
  window.webContents.on('will-navigate', (event, url) => {
    if (!isAllowedElectronRendererUrl(url, allowedRendererUrls)) event.preventDefault();
  });
  try {
    await window.loadURL(rendererUrl);
  } catch (error) {
    if (!window.isDestroyed()) throw error;
  }
}

function readDevelopmentRendererUrl(): string {
  const flag = '--nimi-dev-renderer-url';
  const prefix = '--nimi-dev-renderer-url=';
  const hasDevelopmentRendererArgument = process.argv.some((value) => value === flag || value.startsWith(prefix));
  if (IS_PRODUCTION_BUNDLE && hasDevelopmentRendererArgument) {
    throw new Error('The production Electron bundle rejects --nimi-dev-renderer-url.');
  }
  if (process.argv.includes(flag)) throw new Error('Nimi development renderer URL is missing.');
  const values = process.argv.filter((value) => value.startsWith(prefix));
  if (values.length === 0) return '';
  if (values.length !== 1) throw new Error('Nimi development renderer URL must be singular.');
  const selected = values[0];
  if (!selected) throw new Error('Nimi development renderer URL is missing.');
  const raw = selected.slice(prefix.length);
  const parsed = new URL(raw);
  if (
    parsed.protocol !== 'http:'
    || !['127.0.0.1', 'localhost', '[::1]', '::1'].includes(parsed.hostname.toLowerCase())
    || !parsed.port
    || parsed.username
    || parsed.password
    || (parsed.pathname !== '/' && parsed.pathname !== '')
    || parsed.search
    || parsed.hash
  ) {
    throw new Error('Nimi development renderer URL must be exact loopback.');
  }
  return parsed.origin;
}
