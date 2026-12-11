import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import React from 'react';
import { StatusCacheProvider, useStatusCache } from '@/lib/context/status-cache';

const api = vi.hoisted(() => ({ fetchSystemStatus: vi.fn() }));
vi.mock('@/lib/api/config', () => ({
  fetchSystemStatus: (...args: unknown[]) => api.fetchSystemStatus(...args),
}));

const status = (agentMode: boolean) => ({
  status: 'ready',
  llm_configured: !agentMode,
  llm_healthy: !agentMode,
  agent_mode: agentMode,
  has_master_resume: true,
  database_stats: {
    total_resumes: 1,
    total_jobs: 0,
    total_improvements: 0,
    has_master_resume: true,
  },
});

function AgentModeProbe() {
  const { status: current } = useStatusCache();
  return <output data-testid="configured">{String(current?.llm_configured ?? 'loading')}</output>;
}

async function renderProvider() {
  render(
    <StatusCacheProvider>
      <AgentModeProbe />
    </StatusCacheProvider>
  );
  await act(async () => {
    await vi.advanceTimersByTimeAsync(0);
  });
}

beforeEach(() => {
  vi.useFakeTimers();
  api.fetchSystemStatus.mockReset().mockResolvedValue(status(false));
});
afterEach(() => vi.useRealTimers());

describe('Nimi model status on return to the workspace', () => {
  it('refreshes the dashboard when the user chooses a model in the shell', async () => {
    await renderProvider();
    api.fetchSystemStatus.mockResolvedValue({ ...status(false), llm_configured: false });
    await act(async () => {
      document.dispatchEvent(new CustomEvent('nimi:slot-change', { detail: { slotId: 'main' } }));
    });
    expect(api.fetchSystemStatus).toHaveBeenCalledTimes(2);
    expect(screen.getByTestId('configured')).toHaveTextContent('false');
  });

  it('refreshes model readiness from the PC workspace when the page regains focus', async () => {
    await renderProvider();
    api.fetchSystemStatus.mockResolvedValue({ ...status(false), llm_configured: false });
    await act(async () => {
      window.dispatchEvent(new Event('focus'));
    });
    expect(api.fetchSystemStatus).toHaveBeenCalledTimes(2);
    expect(screen.getByTestId('configured')).toHaveTextContent('false');
  });
});
