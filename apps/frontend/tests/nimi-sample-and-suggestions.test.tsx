import React from 'react';
import { Route, Routes } from 'react-router-dom';
import { act, fireEvent, render, renderHook, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { NimiAppSessionSnapshot, NimiShellElement } from '@nimiplatform/app-shell';
import DashboardPage from '@/app/(default)/dashboard/page';
import SamplePreviewPage from '@/app/(default)/sample-preview/page';
import { SampleTailorPreview } from '@/components/sample/sample-tailor-preview';
import { WritingPanel } from '@/components/builder/writing-panel';
import { RegenerateDiffPreview } from '@/components/builder/regenerate-diff-preview';
import TailorPage from '@/app/(default)/tailor/page';
import { useRegenerateWizard } from '@/hooks/use-regenerate-wizard';
import { ResumeConnection } from '@/lib/nimi/connection';
import { selectDraftWorkspace, workspaceKey } from '@/lib/nimi/draft-scope';
import { getAmbientRequestSignal } from '@/lib/api/client';
import type { ResumeData } from '@/components/dashboard/resume-component';
import type { RegenerateResponse } from '@/lib/api/enrichment';
import { AppShellFrame } from '../../../src/workspace';

const mocks = vi.hoisted(() => ({
  upload: vi.fn(),
  preview: vi.fn(),
  confirm: vi.fn(),
  list: vi.fn(),
  getResume: vi.fn(),
  push: vi.fn(),
  checkWriting: vi.fn(),
  improveWriting: vi.fn(),
  regenerateItems: vi.fn(),
  applyRegeneratedItems: vi.fn(),
  waitForNimiShell: vi.fn(),
}));

vi.mock('react-router-dom', async (original) => ({
  ...(await original<typeof import('react-router-dom')>()),
  useNavigate: () => mocks.push,
}));
vi.mock('@nimiplatform/app-shell', () => ({
  getNimiShell: () => ({ openCenter: vi.fn() }),
  waitForNimiShell: (...args: unknown[]) => mocks.waitForNimiShell(...args),
}));
vi.mock('@/lib/i18n', () => ({
  useTranslations: () => ({ t: (key: string) => key, locale: 'en' }),
}));
vi.mock('@/lib/api/resume', () => ({
  MAX_MASTER_RESUMES: 5,
  uploadJobDescriptions: mocks.upload,
  previewImproveResume: mocks.preview,
  confirmImproveResume: mocks.confirm,
  applyKeywords: vi.fn(),
  fetchResumeList: mocks.list,
  fetchResume: mocks.getResume,
  deleteResume: vi.fn(),
  retryProcessing: vi.fn(),
  fetchJobDescription: vi.fn().mockResolvedValue(null),
  setDefaultMasterResume: vi.fn(),
  duplicateResume: vi.fn(),
  toPageFitSettings: () => ({}),
}));
vi.mock('@/lib/api/config', () => ({
  fetchPromptConfig: async () => ({ prompt_options: [], default_prompt_id: 'keywords' }),
}));
vi.mock('@/lib/api/progress', () => ({
  newProgressId: () => 'prog-1',
  subscribeToProgress: () => () => undefined,
}));
vi.mock('@/lib/api/writing', () => ({
  checkWriting: mocks.checkWriting,
  improveWriting: mocks.improveWriting,
}));
vi.mock('@/lib/api/enrichment', () => ({
  regenerateItems: mocks.regenerateItems,
  applyRegeneratedItems: mocks.applyRegeneratedItems,
}));
vi.mock('@/components/common/resume_previewer_context', () => ({
  useResumePreview: () => ({ setImprovedData: vi.fn() }),
}));
vi.mock('@/lib/context/status-cache', () => ({
  useStatusCache: () => ({
    status: { llm_configured: true, llm_healthy: true },
    isLoading: false,
    isCheckingModel: false,
    incrementJobs: vi.fn(),
    incrementImprovements: vi.fn(),
    incrementResumes: vi.fn(),
    decrementResumes: vi.fn(),
    setHasMasterResume: vi.fn(),
  }),
  useOptionalStatusCache: () => ({
    status: { llm_configured: true, llm_healthy: true },
    isLoading: false,
    isCheckingModel: false,
    error: null,
    refreshLlmHealth: vi.fn(),
  }),
}));

const JOB_DESCRIPTION =
  'Senior Data Analyst role building SQL reconciliation checks and Python reporting pipelines.';

const sampleResume: ResumeData = {
  personalInfo: {
    name: 'Robin Vale',
    email: 'robin@example.com',
    phone: '555-0100',
    location: 'Portland',
  },
  summary: 'Responsible for weekly SQL checks.',
  workExperience: [
    {
      id: 1,
      title: 'Analyst',
      company: 'Northbridge Logistics',
      description: ['Responsible for billing reconciliation.'],
    },
  ],
  education: [],
  personalProjects: [],
  additional: {
    technicalSkills: ['SQL', 'Python'],
    languages: [],
    certificationsTraining: [],
    awards: [],
  },
};

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function createMockShell(initialSnapshot: NimiAppSessionSnapshot) {
  const listeners = new Map<string, Set<EventListener>>();
  const shell = {
    snapshot: initialSnapshot,
    addEventListener(type: string, listener: EventListener) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type)!.add(listener);
    },
    removeEventListener(type: string, listener: EventListener) {
      listeners.get(type)?.delete(listener);
    },
  };
  return {
    shell: shell as unknown as NimiShellElement,
    emit(type: string, snapshot: NimiAppSessionSnapshot, detail?: unknown) {
      shell.snapshot = snapshot;
      const event = new CustomEvent(type, { detail });
      for (const listener of listeners.get(type) ?? []) {
        listener(event);
      }
    },
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  mocks.list.mockResolvedValue([
    {
      resume_id: 'master-1',
      filename: null,
      is_master: true,
      is_default_master: true,
      parent_id: null,
      processing_status: 'ready',
      created_at: '',
      updated_at: '',
      title: 'Master Resume',
    },
  ]);
  mocks.getResume.mockResolvedValue({
    resume_id: 'master-1',
    processed_resume: sampleResume,
    raw_resume: {
      id: 1,
      content: 'Robin Vale',
      content_type: 'text/plain',
      created_at: '2026-01-01',
      processing_status: 'ready',
    },
  });
  mocks.upload.mockResolvedValue('job-1');
  mocks.checkWriting.mockResolvedValue({
    score: 70,
    before_score: null,
    findings: [],
    critic_notes: [],
    rewritten_paths: [],
    rejected_rewrites: 0,
  });
});

describe('Auth-required carrier boundary in AppShellFrame', () => {
  it('never renders a guest dual-track preview or calls /api/v1/workspace when signed out or PC offline', async () => {
    const fetchSpy = vi.spyOn(window, 'fetch');
    const mockShell = createMockShell({
      webView: null,
      pendingRevocation: false,
      identity: { status: 'signed-out' },
      runtime: { status: 'disconnected' },
      busy: 'none',
      issue: null,
      revoked: false,
      view: null,
    });
    mocks.waitForNimiShell.mockResolvedValue(mockShell.shell);

    render(<AppShellFrame carrier="web" />);
    await act(async () => {});

    expect(screen.getByRole('status')).toHaveTextContent(
      'Sign in with Nimi to connect to your primary PC workspace'
    );
    expect(screen.queryByTestId('sample-suggestion-sample-summary')).toBeNull();
    expect(fetchSpy).not.toHaveBeenCalled();

    // Signed in but PC offline still keeps the workspace unmounted behind the auth-required gate.
    act(() => {
      mockShell.emit('nimi:state-change', {
        webView: null,
        pendingRevocation: false,
        identity: {
          status: 'signed-in',
          user: { displayName: 'Lin Lan', accountId: 'acct-1' },
          viewKey: 'identity-acct-1',
          signal: new AbortController().signal,
        },
        runtime: { status: 'disconnected' },
        busy: 'none',
        issue: null,
        revoked: false,
        view: null,
      });
    });

    expect(screen.getByRole('status')).toHaveTextContent('Your primary PC workspace is offline');
    expect(screen.queryByTestId('sample-suggestion-sample-summary')).toBeNull();
    expect(fetchSpy).not.toHaveBeenCalled();

    fetchSpy.mockRestore();
  });

  it('renders the revoked alert and purges private workspace drafts when nimi:revoked fires', async () => {
    const workspaceId = '11111111-2222-3333-4444-555555555555';
    selectDraftWorkspace(workspaceId);
    localStorage.setItem(workspaceKey('tailor-job-draft'), 'Confidential JD');

    const mockShell = createMockShell({
      webView: null,
      pendingRevocation: false,
      identity: {
        status: 'signed-in',
        user: { displayName: 'Lin Lan', accountId: 'acct-1' },
        viewKey: 'identity-acct-1',
        signal: new AbortController().signal,
      },
      runtime: { status: 'disconnected' },
      busy: 'none',
      issue: null,
      revoked: false,
      view: null,
    });
    mocks.waitForNimiShell.mockResolvedValue(mockShell.shell);

    render(<AppShellFrame carrier="web" />);
    await act(async () => {});

    act(() => {
      mockShell.emit(
        'nimi:revoked',
        {
          webView: null,
          pendingRevocation: false,
          identity: { status: 'signed-out' },
          runtime: { status: 'disconnected' },
          busy: 'none',
          issue: { area: 'runtime', message: 'Paused', reasonCode: 'RUNTIME_CLIENT_SOURCE_PAUSED' },
          revoked: true,
          view: null,
        },
        { reasonCode: 'RUNTIME_CLIENT_SOURCE_PAUSED' }
      );
    });

    expect(screen.getByRole('alert')).toHaveTextContent('Workspace access paused or revoked');
    expect(localStorage.getItem(`resume-workspace:${workspaceId}:tailor-job-draft`)).toBeNull();
  });
});

describe('Authenticated SampleTailorPreview: reachability, interactivity & strict sandbox isolation', () => {
  it('is reachable from an empty authenticated Dashboard and navigates cleanly to /sample-preview', async () => {
    mocks.list.mockResolvedValue([]);

    render(
      <Routes>
        <Route path="/" element={<DashboardPage />} />
        <Route path="/dashboard" element={<DashboardPage />} />
        <Route path="/sample-preview" element={<SamplePreviewPage />} />
      </Routes>
    );

    const tileLink = await screen.findByRole('link', { name: 'dashboard.samplePreviewTitle' });
    expect(tileLink).toHaveAttribute('href', '/sample-preview');
    expect(screen.getByRole('link', { name: 'nav.samplePreview' })).toHaveAttribute(
      'href',
      '/sample-preview'
    );

    fireEvent.click(tileLink);

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Sample Suggestion Review' })
    ).toBeInTheDocument();
    expect(screen.getByText('Fictional Sample Sandbox')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'common.back' })).toHaveAttribute('href', '/dashboard');
  });

  it('hides the empty-workspace onboarding tile once a master resume exists while keeping the footer entry reachable', async () => {
    render(<DashboardPage />);

    expect(await screen.findByRole('link', { name: 'Master Resume' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'dashboard.samplePreviewTitle' })).toBeNull();
    expect(screen.getByRole('link', { name: 'nav.samplePreview' })).toHaveAttribute(
      'href',
      '/sample-preview'
    );
  });

  it('supports section-by-section accept/reject/delete, editing, and reset with zero API or storage writes', () => {
    const fetchSpy = vi.spyOn(window, 'fetch');

    render(<SampleTailorPreview language="en" />);

    expect(screen.getByText('Fictional Sample Sandbox')).toBeInTheDocument();
    expect(screen.getAllByText('Grounded in Source')).toHaveLength(2);
    expect(screen.getByText('Unverified Claim')).toBeInTheDocument();

    const summaryCard = screen.getByTestId('sample-suggestion-sample-summary');
    const skillsCard = screen.getByTestId('sample-suggestion-sample-skills');
    const summaryInput = screen.getByLabelText('Summary (Editable Draft)') as HTMLTextAreaElement;
    const skillsInput = screen.getByLabelText('Technical Skills (Editable Draft)') as HTMLInputElement;

    // Accept summary suggestion -> updates draft
    fireEvent.click(within(summaryCard).getByRole('button', { name: 'Accept Section' }));
    expect(summaryInput.value).toContain('Data Quality Analyst with 4 years');

    // Reject summary suggestion -> reverts to original and stays editable
    fireEvent.click(within(summaryCard).getByRole('button', { name: 'Reject (Keep Original)' }));
    expect(summaryInput.value).toContain('Operations analyst with 4 years');
    fireEvent.change(summaryInput, { target: { value: 'Manually edited summary after reject.' } });
    expect(summaryInput.value).toBe('Manually edited summary after reject.');

    // Delete unverified skills suggestion -> removes card and keeps skills editable
    fireEvent.click(within(skillsCard).getByRole('button', { name: 'Delete Suggestion' }));
    expect(screen.queryByTestId('sample-suggestion-sample-skills')).toBeNull();
    expect(skillsInput).toBeEnabled();
    fireEvent.change(skillsInput, { target: { value: 'SQL, Python, dbt' } });
    expect(skillsInput.value).toBe('SQL, Python, dbt');

    // Reset Sample restores all cards and original fictional draft
    fireEvent.click(screen.getByRole('button', { name: 'Reset Sample' }));
    expect(screen.getByTestId('sample-suggestion-sample-skills')).toBeInTheDocument();
    expect(summaryInput.value).toContain('Operations analyst with 4 years');
    expect(skillsInput.value).toBe('SQL, Python, Excel, dbt, Looker');

    // Strictly sandboxed: never auto-saves to localStorage or sends API calls
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(localStorage.length).toBe(0);

    fetchSpy.mockRestore();
  });

  it('renders Chinese fictional sample content and supports section decisions without saving', () => {
    const fetchSpy = vi.spyOn(window, 'fetch');

    render(<SampleTailorPreview language="zh" />);

    expect(screen.getByText('虚构示例沙盒')).toBeInTheDocument();
    expect(screen.getByText('未在原经历中发现')).toBeInTheDocument();

    const expCard = screen.getByTestId('sample-suggestion-sample-experience');
    const expInput = screen.getByLabelText('工作经历要点（可随时手动修改）') as HTMLTextAreaElement;

    fireEvent.click(within(expCard).getByRole('button', { name: '接受此段建议' }));
    expect(expInput.value).toContain('围绕仓储账单表建立每周 SQL 对账校验流程');

    fireEvent.click(within(expCard).getByRole('button', { name: '拒绝（保留原文）' }));
    expect(expInput.value).toContain('维护每周 SQL 对账检查');

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(localStorage.length).toBe(0);

    fetchSpy.mockRestore();
  });
});

describe('Section-by-section accept/reject & editability in TailorPage and Builder suggestions', () => {
  it('sends rejected_sections when a section is rejected in DiffPreviewModal while preserving preview payload', async () => {
    const previewPayload = {
      request_id: 'req-1',
      data: {
        job_id: 'job-1',
        preview_id: 'prev-1',
        resume_id: null,
        resume_preview: {
          ...sampleResume,
          summary: 'Tailored summary',
          additional: {
            ...sampleResume.additional,
            technicalSkills: ['SQL', 'Python', 'Kubernetes'],
          },
        },
        improvements: [],
        diff_summary: {
          total_changes: 2,
          skills_added: 1,
          skills_removed: 0,
          descriptions_modified: 1,
          certifications_added: 0,
          high_risk_changes: 1,
        },
        detailed_changes: [
          {
            field_path: 'summary',
            field_type: 'summary',
            change_type: 'modified',
            original_value: 'Responsible for weekly SQL checks.',
            new_value: 'Tailored summary',
            confidence: 'medium',
          },
          {
            field_path: 'additional.technicalSkills',
            field_type: 'skill',
            change_type: 'added',
            new_value: 'Kubernetes',
            confidence: 'high',
          },
        ],
      },
    };
    mocks.preview.mockResolvedValue(previewPayload);
    mocks.confirm.mockResolvedValue({
      request_id: 'req-2',
      data: { job_id: 'job-1', resume_id: 'tailored-1' },
    });

    render(<TailorPage />);
    await act(async () => {});

    fireEvent.change(screen.getByRole('textbox'), { target: { value: JOB_DESCRIPTION } });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'tailor.generateTailored' }));
    });

    const rejectSkillsBtn = screen.getByRole('button', {
      name: /tailor\.diffModal\.rejectSection — tailor\.diffModal\.skillChanges/,
    });
    fireEvent.click(rejectSkillsBtn);
    expect(screen.getByText('tailor.diffModal.sectionRejected')).toBeInTheDocument();

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'tailor.diffModal.confirmButton' }));
    });

    expect(mocks.confirm).toHaveBeenCalledTimes(1);
    expect(mocks.confirm.mock.calls[0][0].rejected_sections).toEqual(['skills']);
    expect(mocks.confirm.mock.calls[0][0].improved_data).toEqual(previewPayload.data.resume_preview);
  });

  it('rejects individual WritingPanel suggestions without overwriting rejected lines and preserves editability', async () => {
    const onApply = vi.fn();
    mocks.improveWriting.mockResolvedValue({
      improved_data: {
        ...sampleResume,
        summary: 'Automated weekly SQL checks.',
        workExperience: [
          {
            ...sampleResume.workExperience![0],
            description: ['Streamlined billing reconciliation.'],
          },
        ],
      },
      writing: {
        score: 90,
        before_score: 70,
        findings: [],
        critic_notes: [],
        rewritten_paths: ['summary', 'workExperience[0].description[0]'],
        rejected_rewrites: 0,
      },
      changes: [
        {
          path: 'summary',
          before: 'Responsible for weekly SQL checks.',
          after: 'Automated weekly SQL checks.',
        },
        {
          path: 'workExperience[0].description[0]',
          before: 'Responsible for billing reconciliation.',
          after: 'Streamlined billing reconciliation.',
        },
      ],
    });

    render(
      <WritingPanel
        resumeData={sampleResume}
        onApply={onApply}
        agentMode={false}
        onAgentPrompt={vi.fn()}
      />
    );

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'builder.writing.improve' }));
    });

    // Reject the summary suggestion, keep the bullet suggestion.
    const rejectSummary = screen.getByRole('button', {
      name: /builder\.writing\.rejectSuggestion — tailor\.forceKeywords\.where\.summary/,
    });
    fireEvent.click(rejectSummary);
    expect(screen.queryByText('Automated weekly SQL checks.')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'builder.writing.applyChanges' }));
    expect(onApply).toHaveBeenCalledTimes(1);
    const applied = onApply.mock.calls[0][0] as ResumeData;
    // Summary kept original; experience bullet accepted.
    expect(applied.summary).toBe('Responsible for weekly SQL checks.');
    expect(applied.workExperience?.[0]?.description?.[0]).toBe('Streamlined billing reconciliation.');
  });

  it('allows rejecting an individual regenerated section in RegenerateDiffPreview', () => {
    const onRemoveItem = vi.fn();
    render(
      <RegenerateDiffPreview
        open
        onOpenChange={vi.fn()}
        regeneratedItems={[
          {
            item_id: 'exp_0',
            item_type: 'experience',
            title: 'Analyst',
            subtitle: 'Northbridge Logistics',
            original_content: ['Old line'],
            new_content: ['New line'],
            diff_summary: 'Tighter phrasing',
          },
        ]}
        error={null}
        onAccept={vi.fn()}
        onReject={vi.fn()}
        onRemoveItem={onRemoveItem}
        isApplying={false}
      />
    );

    fireEvent.click(
      screen.getByRole('button', {
        name: /builder\.regenerate\.diffPreview\.removeItem — Analyst \| Northbridge Logistics/,
      })
    );
    expect(onRemoveItem).toHaveBeenCalledWith('exp_0');
  });
});

describe('Disconnect safety: never auto-resubmit in-flight AI work or overwrite resume', () => {
  it('aborts in-flight tailoring on disconnect, preserves draft, and does NOT auto-resubmit on reconnect', async () => {
    let capturedSignal: AbortSignal | undefined;
    const pendingPreview = deferred<unknown>();
    mocks.preview.mockImplementation(() => {
      capturedSignal = getAmbientRequestSignal();
      return pendingPreview.promise;
    });

    const renderTailor = (connection: 'connected' | 'reconnecting') => (
      <ResumeConnection.Provider value={connection}>
        <TailorPage />
      </ResumeConnection.Provider>
    );

    const view = render(renderTailor('connected'));
    await act(async () => {});

    fireEvent.change(screen.getByRole('textbox'), { target: { value: JOB_DESCRIPTION } });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'tailor.generateTailored' }));
    });

    expect(mocks.upload).toHaveBeenCalledTimes(1);
    expect(mocks.preview).toHaveBeenCalledTimes(1);
    expect(capturedSignal?.aborted).toBe(false);

    // Simulate tunnel disconnect while preview is in flight.
    view.rerender(renderTailor('reconnecting'));
    expect(capturedSignal?.aborted).toBe(true);
    expect(screen.getByRole('textbox')).toHaveValue(JOB_DESCRIPTION);
    expect(screen.getByText('tailor.errors.previewAccess')).toBeInTheDocument();

    // Even if the stale promise resolves later, it must NOT open a diff modal or overwrite anything.
    await act(async () => {
      pendingPreview.resolve({
        request_id: 'late',
        data: { job_id: 'job-1', resume_preview: sampleResume, diff_summary: {}, detailed_changes: [] },
      });
    });
    expect(screen.queryByRole('button', { name: 'tailor.diffModal.confirmButton' })).toBeNull();

    // Reconnect: MUST NOT auto-resubmit upload or preview!
    view.rerender(renderTailor('connected'));
    await act(async () => {});
    expect(mocks.upload).toHaveBeenCalledTimes(1);
    expect(mocks.preview).toHaveBeenCalledTimes(1);
    expect(mocks.confirm).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'tailor.generateTailored' })).toBeEnabled();
  });

  it('aborts in-flight WritingPanel rewrite on disconnect and does NOT auto-resubmit or overwrite on reconnect', async () => {
    let capturedSignal: AbortSignal | undefined;
    const pendingRewrite = deferred<unknown>();
    const onApply = vi.fn();
    mocks.improveWriting.mockImplementation((_data, _progressId, signal?: AbortSignal) => {
      capturedSignal = signal;
      return pendingRewrite.promise;
    });

    const renderWriting = (connection: 'connected' | 'reconnecting') => (
      <ResumeConnection.Provider value={connection}>
        <WritingPanel
          resumeData={sampleResume}
          onApply={onApply}
          agentMode={false}
          onAgentPrompt={vi.fn()}
        />
      </ResumeConnection.Provider>
    );

    const view = render(renderWriting('connected'));
    act(() => {
      fireEvent.click(screen.getByRole('button', { name: 'builder.writing.improve' }));
    });

    expect(mocks.improveWriting).toHaveBeenCalledTimes(1);
    expect(capturedSignal?.aborted).toBe(false);

    view.rerender(renderWriting('reconnecting'));
    expect(capturedSignal?.aborted).toBe(true);

    await act(async () => {
      pendingRewrite.resolve({
        improved_data: { ...sampleResume, summary: 'Late overwrite' },
        writing: {
          score: 95,
          before_score: 70,
          findings: [],
          critic_notes: [],
          rewritten_paths: ['summary'],
          rejected_rewrites: 0,
        },
        changes: [{ path: 'summary', before: 'old', after: 'Late overwrite' }],
      });
    });

    view.rerender(renderWriting('connected'));
    await act(async () => {});
    expect(mocks.improveWriting).toHaveBeenCalledTimes(1);
    expect(onApply).not.toHaveBeenCalled();
    expect(screen.queryByText('Late overwrite')).toBeNull();
  });

  it('aborts in-flight useRegenerateWizard generation on disconnect and does NOT auto-resubmit on reconnect', async () => {
    let capturedSignal: AbortSignal | undefined;
    const pendingRegen = deferred<RegenerateResponse>();
    mocks.regenerateItems.mockImplementation((_req, signal?: AbortSignal) => {
      capturedSignal = signal;
      return pendingRegen.promise;
    });

    let connection: 'connected' | 'reconnecting' = 'connected';
    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <ResumeConnection.Provider value={connection}>{children}</ResumeConnection.Provider>
    );

    const { result, rerender } = renderHook(
      () => useRegenerateWizard({ resumeId: 'resume-1' }),
      { wrapper }
    );

    act(() => {
      result.current.setSelectedItems([
        {
          item_id: 'exp_0',
          item_type: 'experience',
          title: 'Analyst',
          current_content: ['Old line'],
        },
      ]);
    });

    let op!: Promise<void>;
    act(() => {
      op = result.current.generate();
    });

    expect(mocks.regenerateItems).toHaveBeenCalledTimes(1);
    expect(capturedSignal?.aborted).toBe(false);

    connection = 'reconnecting';
    rerender();
    expect(capturedSignal?.aborted).toBe(true);
    expect(result.current.isGenerating).toBe(false);
    expect(result.current.step).toBe('instructing');

    await act(async () => {
      pendingRegen.resolve({ regenerated_items: [], errors: [] });
      await op;
    });

    connection = 'connected';
    rerender();
    expect(mocks.regenerateItems).toHaveBeenCalledTimes(1);
    expect(result.current.step).toBe('instructing');
  });
});
