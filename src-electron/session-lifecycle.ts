export interface SessionInvalidatedCause {
  readonly retryable?: boolean;
  readonly reasonCode?: string;
}

export interface ElectronSessionLifecycleDeps {
  readonly isQuitting: () => boolean;
  readonly stopTunnelAndWorkspace: () => Promise<void>;
  readonly startTunnelForGeneration: (generation: number) => Promise<void>;
  readonly resetRenderer: () => void;
  readonly onTunnelError?: (error: unknown) => void;
}

/**
 * Serializes Electron Desktop session teardown/startup and enforces unconditional
 * invalidation with zero `cause.retryable` retention.
 */
export class ElectronSessionLifecycle {
  private generation = 0;
  private queue: Promise<void> = Promise.resolve();

  constructor(private readonly deps: ElectronSessionLifecycleDeps) {}

  get currentGeneration(): number {
    return this.generation;
  }

  enqueue<T>(operation: () => Promise<T>): Promise<T> {
    const run = this.queue.then(operation, operation);
    this.queue = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  waitForPending(): Promise<void> {
    return this.queue;
  }

  onSessionReady(): Promise<void> {
    const generation = this.generation;
    return this.enqueue(async () => {
      if (this.deps.isQuitting() || generation !== this.generation) {
        return;
      }
      try {
        await this.deps.startTunnelForGeneration(generation);
      } catch (error) {
        if (this.deps.isQuitting() || generation !== this.generation) {
          return;
        }
        this.deps.onTunnelError?.(error);
      }
    });
  }

  /**
   * Unconditionally invalidates the active session generation, queues full tunnel
   * and worker teardown, and resets account-scoped renderer windows. Never retains
   * state based on `cause.retryable`.
   */
  onSessionInvalidated(_cause?: SessionInvalidatedCause): Promise<void> {
    this.generation += 1;
    const teardown = this.enqueue(() => this.deps.stopTunnelAndWorkspace());
    this.deps.resetRenderer();
    return teardown;
  }

  bumpGenerationForQuit(): number {
    this.generation += 1;
    return this.generation;
  }
}
