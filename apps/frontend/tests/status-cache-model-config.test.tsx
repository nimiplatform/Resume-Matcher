import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { WritingPanel } from '@/components/builder/writing-panel';
import { ResumeConnection } from '@/lib/nimi/connection';
import type { ResumeData } from '@/components/dashboard/resume-component';
import { StatusCacheProvider, useStatusCache } from '@/lib/context/status-cache';

const api = vi.hoisted(() => ({
  fetchSystemStatus: vi.fn(),
  openCenter: vi.fn(),
  improveWriting: vi.fn(),
}));
vi.mock('@nimiplatform/app-shell', () => ({
  getNimiShell: () => ({ openCenter: api.openCenter }),
}));
vi.mock('@/lib/i18n', () => ({ useTranslations: () => ({ t: (key: string) => key }) }));
vi.mock('@/lib/api/writing', () => ({ checkWriting: vi.fn(), improveWriting: api.improveWriting }));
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

describe('writing model availability', () => {
  const writing = (agentMode = false, onAgentPrompt = vi.fn()) => (
    <StatusCacheProvider>
      <WritingPanel
        resumeData={{} as ResumeData}
        agentMode={agentMode}
        onAgentPrompt={onAgentPrompt}
        onApply={vi.fn()}
      />
    </StatusCacheProvider>
  );

  it('blocks rewrites during checks and when a configured model is unavailable', async () => {
    api.fetchSystemStatus.mockResolvedValue({ ...status(false), llm_healthy: false });
    render(writing());
    const improve = screen.getByRole('button', { name: 'builder.writing.improve' });
    expect(improve).toBeDisabled();
    expect(screen.getByText('builder.writing.checkingModel')).toBeInTheDocument();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(screen.getByText('builder.writing.modelUnavailable')).toBeInTheDocument();
    fireEvent.click(improve);
    expect(api.improveWriting).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'tailor.configureApiKey' }));
    expect(api.openCenter).toHaveBeenCalledWith({ section: 'models', slotId: 'main' });
    api.fetchSystemStatus.mockResolvedValue(status(false));
    await act(async () => {
      document.dispatchEvent(new CustomEvent('nimi:slot-change', { detail: { slotId: 'main' } }));
    });
    expect(improve).toBeEnabled();
    expect(api.improveWriting).not.toHaveBeenCalled();
  });

  it('discards an old workspace response after disconnect and reconnection', async () => {
    const previous = Promise.withResolvers<ReturnType<typeof status>>();
    api.fetchSystemStatus.mockReturnValueOnce(previous.promise);
    const workspace = (value: 'connected' | 'reconnecting') => (
      <ResumeConnection.Provider value={value}>{writing()}</ResumeConnection.Provider>
    );
    const view = render(workspace('connected'));
    view.rerender(workspace('reconnecting'));
    api.fetchSystemStatus.mockResolvedValue({
      ...status(false),
      llm_configured: false,
      llm_healthy: false,
    });
    view.rerender(workspace('connected'));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    await act(async () => {
      previous.resolve(status(false));
    });
    expect(screen.getByText('builder.writing.modelRequired')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'builder.writing.improve' })).toBeDisabled();
  });

  it('allows an agent prompt without a healthy model', async () => {
    api.fetchSystemStatus.mockResolvedValue(status(true));
    const prompt = vi.fn();
    render(writing(true, prompt));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    fireEvent.click(screen.getByRole('button', { name: 'builder.writing.improve' }));
    expect(prompt).toHaveBeenCalledOnce();
    expect(api.improveWriting).not.toHaveBeenCalled();
  });
});
