import { describe, expect, it, vi } from 'vitest';
import { ElectronSessionLifecycle } from '../../../src-electron/session-lifecycle';
import { buildWorkerSpawnSpec } from '../../../src-electron/resume-worker';

describe('ElectronSessionLifecycle: unconditional invalidation & serialized tunnel lifecycle', () => {
  it('unconditionally tears down and resets renderer even when cause.retryable is true', async () => {
    const events: string[] = [];
    const lifecycle = new ElectronSessionLifecycle({
      isQuitting: () => false,
      stopTunnelAndWorkspace: async () => {
        events.push('stop');
      },
      startTunnelForGeneration: async (generation) => {
        events.push(`start:${generation}`);
      },
      resetRenderer: () => {
        events.push('reset');
      },
    });

    await lifecycle.onSessionReady();
    expect(events).toEqual(['start:0']);

    await lifecycle.onSessionInvalidated({ retryable: true, reasonCode: 'SESSION_EXPIRED' });
    expect(lifecycle.currentGeneration).toBe(1);
    expect(events).toEqual(['start:0', 'reset', 'stop']);

    await lifecycle.onSessionInvalidated({ retryable: false, reasonCode: 'REVOKED' });
    expect(lifecycle.currentGeneration).toBe(2);
    expect(events).toEqual(['start:0', 'reset', 'stop', 'reset', 'stop']);
  });

  it('serializes stop/start and drops stale onSessionReady generations after invalidation', async () => {
    const order: string[] = [];
    let releaseFirstStop!: () => void;
    let stopCount = 0;

    const lifecycle = new ElectronSessionLifecycle({
      isQuitting: () => false,
      stopTunnelAndWorkspace: async () => {
        const index = ++stopCount;
        order.push(`stop-begin:${index}`);
        if (index === 1) {
          await new Promise<void>((resolve) => {
            releaseFirstStop = resolve;
          });
        }
        order.push(`stop-end:${index}`);
      },
      startTunnelForGeneration: async (generation) => {
        order.push(`start-begin:${generation}`);
        await Promise.resolve();
        order.push(`start-end:${generation}`);
      },
      resetRenderer: () => {
        order.push('reset');
      },
    });

    // Queue an invalidation whose stop is still pending, followed by a ready, then another invalidation.
    const inv1 = lifecycle.onSessionInvalidated({ retryable: true });
    await Promise.resolve();
    const staleReady = lifecycle.onSessionReady(); // generation 1
    const inv2 = lifecycle.onSessionInvalidated({ retryable: false }); // bumps to generation 2
    const freshReady = lifecycle.onSessionReady(); // generation 2

    releaseFirstStop();
    await Promise.all([inv1, staleReady, inv2, freshReady]);

    // Generation 1 must NEVER start; generation 2 starts strictly AFTER stop-end:2!
    expect(order).toEqual([
      'reset',
      'stop-begin:1',
      'reset',
      'stop-end:1',
      'stop-begin:2',
      'stop-end:2',
      'start-begin:2',
      'start-end:2',
    ]);
  });

  it('ignores tunnel errors from invalidated generations', async () => {
    const onTunnelError = vi.fn();
    let rejectStart!: (err: Error) => void;

    const lifecycle = new ElectronSessionLifecycle({
      isQuitting: () => false,
      stopTunnelAndWorkspace: async () => undefined,
      startTunnelForGeneration: () =>
        new Promise<void>((_resolve, reject) => {
          rejectStart = reject;
        }),
      resetRenderer: () => undefined,
      onTunnelError,
    });

    const startPromise = lifecycle.onSessionReady();
    await Promise.resolve();
    const invPromise = lifecycle.onSessionInvalidated({ retryable: true });
    rejectStart(new Error('stale failure'));
    await Promise.all([startPromise, invPromise]);

    expect(onTunnelError).not.toHaveBeenCalled();
  });
});

describe('buildWorkerSpawnSpec: portable Python flags & packaged env isolation', () => {
  it('invokes unpackaged dev Python with -I -B -X utf8 and clean env flags', () => {
    const spec = buildWorkerSpawnSpec({
      root: 'D:\\repo',
      dataDir: 'D:\\data\\workspaces\\w1',
      workspaceId: '11111111-2222-3333-4444-555555555555',
      token: 'secret-token',
      rendererOrigin: 'http://127.0.0.1:6154',
      packaged: false,
      platform: 'win32',
      hostEnv: {
        PATH: 'C:\\Windows\\System32',
        PYTHONPATH: 'C:\\malicious\\site-packages',
        PYTHONHOME: 'C:\\malicious\\python',
        DATA_DIR: 'C:\\wrong\\data',
      },
    });

    expect(spec.args).toEqual(['-I', '-B', '-X', 'utf8', '-m', 'app.nimi_worker']);
    expect(spec.env.PYTHONDONTWRITEBYTECODE).toBe('1');
    expect(spec.env.PYTHONNOUSERSITE).toBe('1');
    expect(spec.env.PYTHONUTF8).toBe('1');
    expect(spec.env.PYTHONPATH).toBeUndefined();
    expect(spec.env.PYTHONHOME).toBeUndefined();
    expect(spec.env.DATA_DIR).toBe('D:\\data\\workspaces\\w1');
  });

  it('ignores host env overrides when packaged === true', () => {
    const spec = buildWorkerSpawnSpec({
      root: 'D:\\repo',
      dataDir: 'D:\\appdata\\Resume Matcher\\workspaces\\w1',
      workspaceId: '11111111-2222-3333-4444-555555555555',
      token: 'secret-token',
      rendererOrigin: 'file://',
      packaged: true,
      resourcesPath: 'D:\\packaged\\resources',
      platform: 'win32',
      hostEnv: {
        PATH: 'C:\\Windows\\System32',
        PYTHONPATH: 'C:\\override\\py',
        PYTHONHOME: 'C:\\override\\home',
        PYTHONSTARTUP: 'C:\\override\\startup.py',
        RESUME_PRINT_ROOT: 'C:\\override\\print',
        PLAYWRIGHT_BROWSERS_PATH: 'C:\\override\\browsers',
        DATA_DIR: 'C:\\override\\data',
      },
    });

    expect(spec.args).toEqual([]);
    expect(spec.command).toContain('resume-worker.exe');
    expect(spec.env.PYTHONPATH).toBeUndefined();
    expect(spec.env.PYTHONHOME).toBeUndefined();
    expect(spec.env.PYTHONSTARTUP).toBeUndefined();
    expect(spec.env.PYTHONDONTWRITEBYTECODE).toBe('1');
    expect(spec.env.PYTHONNOUSERSITE).toBe('1');
    expect(spec.env.RESUME_PRINT_ROOT).toContain('dist-print');
    expect(spec.env.PLAYWRIGHT_BROWSERS_PATH).toContain('resume-browser');
    expect(spec.env.DATA_DIR).toBe('D:\\appdata\\Resume Matcher\\workspaces\\w1');
  });
});
