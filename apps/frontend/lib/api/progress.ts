import { API_BASE, fetchWorkspaceResponse } from './client';

/** A fresh random id for one tailoring or writing run. */
export function newProgressId(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

/** Consume the PC worker's event stream over the same transport as the task. */
export function subscribeToProgress(id: string, onStage: (stage: string) => void): () => void {
  const controller = new AbortController();
  async function listen() {
    const response = await fetchWorkspaceResponse(
      `${API_BASE}/resumes/improve/progress/${encodeURIComponent(id)}`,
      { signal: controller.signal }
    );
    if (!response.ok || !response.body) return;
    const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
    let buffered = '';
    try {
      for (;;) {
        const chunk = await reader.read();
        if (chunk.done) break;
        buffered += chunk.value;
        const events = buffered.split(/\r?\n\r?\n/);
        buffered = events.pop()!;
        for (const event of events) {
          if (/^event: done$/m.test(event)) return;
          const line = /^data: (.+)$/m.exec(event);
          if (!line) continue;
          const data = JSON.parse(line[1]);
          if (!controller.signal.aborted && typeof data.stage === 'string') onStage(data.stage);
        }
      }
    } finally {
      await reader.cancel();
      reader.releaseLock();
    }
  }
  // The main operation reports its own result even if progress becomes unavailable.
  void listen().catch(() => undefined);
  return () => controller.abort();
}
