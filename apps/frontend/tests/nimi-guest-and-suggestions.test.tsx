import React from 'react';
import { act, fireEvent, render, renderHook, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { GuestSamplePreview } from '@/components/nimi/guest-sample-preview';
import { WritingPanel } from '@/components/builder/writing-panel';
import { RegenerateDiffPreview } from '@/components/builder/regenerate-diff-preview';
import TailorPage from '@/app/(default)/tailor/page';
import { useRegenerateWizard } from '@/hooks/use-regenerate-wizard';
import { ResumeConnection } from '@/lib/nimi/connection';
import { getAmbientRequestSignal } from '@/lib/api/client';
import type { ResumeData } from '@/components/dashboard/resume-component';
import type { RegenerateResponse } from '@/lib/api/enrichment';

const mocks = vi.hoisted(() => ({
  upload: vi.fn(),
  preview: vi.fn(),
  confirm: vi.fn(),
  list: vi.fn(),
  push: vi.fn(),
  checkWriting: vi.fn(),
  improveWriting: vi.fn(),
  regenerateItems: vi.fn(),
  applyRegeneratedItems: vi.fn(),
}));

vi.mock('react-router-dom', async (original) => ({
  ...(await original<typeof import('react-router-dom')>()),
  useNavigate: () => mocks.push,
}));
vi.mock('@nimiplatform/app-shell', () => ({
  getNimiShell: () => ({ openCenter: vi.fn() }),
}));
vi.mock('@/lib/i18n', () => ({
  useTranslations: () => ({ t: (key: string) => key, locale: 'en' }),
}));
vi.mock('@/lib/api/resume', () => ({
  uploadJobDescriptions: mocks.upload,
  previewImproveResume: mocks.preview,
  confirmImproveResume: mocks.confirm,
  applyKeywords: vi.fn(),
  fetchResumeList: mocks.list,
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

describe('GuestSamplePreview: fictional sample comparison & full editability', () => {
  it('allows section-by-section accept/reject/delete while keeping the fictional draft fully editable', () => {
    const onConnectPc = vi.fn();
    render(
      <GuestSamplePreview language="en" mode="guest" onConnectPc={onConnectPc} />
    );

    // Passive startup never invokes sign-in automatically.
    expect(onConnectPc).not.toHaveBeenCalled();

    // Provenance badges distinguish grounded suggestions from high-risk unverified claims.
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

    // User-initiated PC connect button works on demand
    fireEvent.click(screen.getByRole('button', { name: 'Sign In & Connect PC' }));
    expect(onConnectPc).toHaveBeenCalledTimes(1);
  });

  it('clearly distinguishes signed-in-but-PC-offline from signed-out guest', () => {
    render(
      <GuestSamplePreview
        language="en"
        mode="pc-offline"
        userDisplayName="Lin Lan"
        onConnectPc={vi.fn()}
      />
    );

    expect(
      screen.getByText('Signed in as Lin Lan — Primary PC Workspace Offline')
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Connect Primary PC' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Sign In & Connect PC' })).toBeNull();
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
