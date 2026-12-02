import React from 'react';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import SettingsPage from '@/app/(default)/settings/page';
import { FeaturePromptsError } from '@/lib/api/config';
import { EffectsProvider, useEffectsEnabled } from '@/lib/context/effects-context';

const api = vi.hoisted(() => ({
  fetchPromptConfig: vi.fn(),
  fetchFeaturePrompts: vi.fn(),
  fetchFeatureConfig: vi.fn(),
  updateFeaturePrompts: vi.fn(),
  refreshStatus: vi.fn(),
  setUiLanguage: vi.fn(),
  setContentLanguage: vi.fn(),
  unavailable: () => Promise.reject(new Error('not under test')),
}));
// Module-level so the page's load effect (deps: [t]) runs once.
const t = (key: string) => key;
// The picker label comes from i18n (the mocked t returns the key).
let currentStatus: typeof systemStatus | null = null;
const systemStatus = {
  status: 'setup_required' as const,
  llm_configured: false,
  llm_healthy: true,
  has_master_resume: false,
  database_stats: {
    total_resumes: 3,
    total_jobs: 2,
    total_improvements: 1,
    has_master_resume: false,
  },
};

vi.mock('@/lib/i18n', () => ({ useTranslations: () => ({ t, locale: 'en' }) }));
// The background effect is covered in background-effect.test.tsx; jsdom has no canvas.
vi.mock('next/dynamic', () => ({ default: () => () => null }));
vi.mock('@/lib/context/status-cache', () => ({
  useStatusCache: () => ({
    status: currentStatus,
    isLoading: false,
    lastFetched: null,
    refreshStatus: api.refreshStatus,
  }),
}));
vi.mock('@/lib/context/language-context', () => ({
  useLanguage: () => ({
    contentLanguage: 'en',
    uiLanguage: 'en',
    setContentLanguage: api.setContentLanguage,
    setUiLanguage: api.setUiLanguage,
    languageNames: { en: 'English', es: 'Español' },
    supportedLanguages: ['en', 'es'],
    isLoading: false,
  }),
}));
vi.mock('@/lib/api/config', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/api/config')>();
  return {
    ...actual,
    fetchFeatureConfig: api.fetchFeatureConfig,
    updateFeaturePrompts: api.updateFeaturePrompts,
    fetchPromptConfig: api.fetchPromptConfig,
    fetchFeaturePrompts: api.fetchFeaturePrompts,
  };
});

beforeEach(() => {
  vi.clearAllMocks();
  currentStatus = systemStatus;
  api.refreshStatus.mockResolvedValue(undefined);
  // Per-test overrides must not leak: reset to "unavailable" every time.
  api.fetchFeatureConfig.mockResolvedValue({
    enable_cover_letter: false,
    enable_outreach_message: false,
    enable_interview_prep: false,
  });
  api.fetchPromptConfig.mockResolvedValue({ prompt_options: [], default_prompt_id: 'keywords' });
  api.fetchFeaturePrompts.mockResolvedValue({
    cover_letter_prompt: '',
    outreach_message_prompt: '',
    cover_letter_default: '',
    outreach_message_default: '',
  });
});

async function renderLoaded() {
  render(<SettingsPage />);
  // The saved-key list only appears once the load effect has resolved.
  await screen.findByText('settings.contentGeneration.title');
}

/** A StatusIndicator label: its sibling is the 12px square, never an icon. */
function expectStatusSquare(label: HTMLElement, square: string) {
  const sibling = label.previousElementSibling;
  expect(sibling?.tagName).toBe('SPAN');
  expect(sibling).toHaveClass('size-3', square);
}

describe('settings page (Swiss sweep)', () => {
  it('has one page title and serif, sentence-case section headings', async () => {
    await renderLoaded();

    const titles = screen.getAllByRole('heading', { level: 1 });
    expect(titles).toHaveLength(1);
    expect(titles[0]).toHaveTextContent('settings.title');

    const sections = screen.getAllByRole('heading', { level: 2 });
    expect(sections.map((h) => h.textContent)).toEqual([
      'settings.systemStatus.title',
      'settings.contentGeneration.title',
      'settings.languageTitle',
      'settings.display.title',
      'settings.dangerZone',
      'community.aboutTitle',
    ]);
    for (const heading of sections) {
      expect(heading).toHaveClass('font-serif', 'font-bold', 'text-ink');
      expect(heading).not.toHaveClass('font-mono');
      expect(heading).not.toHaveClass('uppercase');
    }
  });

  it('reports status with a labelled square, not an icon', async () => {
    await renderLoaded();
    expectStatusSquare(screen.getByText('settings.statusValues.healthy'), 'bg-success');
    expectStatusSquare(screen.getByText('settings.statusValues.connected'), 'bg-success');
    expectStatusSquare(screen.getByText('settings.statusValues.notSet'), 'bg-warning');
    expectStatusSquare(screen.getByText('settings.footer.status.setupRequired'), 'bg-warning');
  });

  it('chooses languages through labelled radiogroups', async () => {
    await renderLoaded();

    const ui = screen.getByRole('radiogroup', { name: 'settings.uiLanguage' });
    fireEvent.click(within(ui).getByRole('radio', { name: 'Español' }));
    expect(api.setUiLanguage).toHaveBeenCalledWith('es');

    const content = screen.getByRole('radiogroup', { name: 'settings.contentLanguage' });
    fireEvent.click(within(content).getByRole('radio', { name: 'Español' }));
    expect(api.setContentLanguage).toHaveBeenCalledWith('es');
  });

  it('sits in the narrow frame and lets its form columns fill it', async () => {
    api.fetchFeatureConfig.mockResolvedValue({
      enable_cover_letter: true,
      enable_outreach_message: true,
      enable_interview_prep: false,
    });
    const { container } = render(<SettingsPage />);
    await screen.findByText('settings.contentGeneration.title');

    const frame = screen.getByRole('heading', { level: 1 }).closest('.shadow-sw-lg') as HTMLElement;
    expect(frame).toHaveClass('max-w-4xl');
    expect(frame).not.toHaveClass('max-w-[86rem]');

    // No inner column cap: fields and prompts fill the frame instead of leaving a gap.
    expect(container.querySelector('.max-w-3xl')).toBeNull();
    const promptBody = screen.getByText('settings.contentGeneration.description')
      .parentElement as HTMLElement;
    for (const id of ['coverLetterPrompt', 'outreachPrompt']) {
      expect(promptBody).toContainElement(document.getElementById(id));
    }
  });

  it('keeps the compact vertical rhythm: tight body padding, 8-unit section gaps', async () => {
    await renderLoaded();
    const body = screen.getByText('settings.systemStatus.title').closest('section')
      ?.parentElement as HTMLElement;
    expect(body).toHaveClass('py-8', 'space-y-8');
    for (const old of ['py-12', 'md:py-12', 'space-y-12']) expect(body).not.toHaveClass(old);
    // The horizontal gutter matches the shared page header (md:p-12) so edges align.
    expect(body).toHaveClass('px-8', 'md:px-12');
  });

  it('gives nested boxes the nested shadow and keeps solid ink for controls', async () => {
    const { container } = render(<SettingsPage />);
    await screen.findByText('settings.contentGeneration.title');
    const statBoxes = [
      'settings.statusCards.llm',
      'settings.statusCards.database',
      'settings.statusCards.resumes',
      'settings.statusCards.jobs',
      'settings.statusCards.improvements',
      'settings.statusCards.masterResume',
    ].map((label) => screen.getByText(label).closest('.border') as HTMLElement);
    for (const box of statBoxes) {
      expect(box).toHaveClass('border-ink', 'shadow-sw-nested');
      expect(box).not.toHaveClass('shadow-sw-sm');
    }

    // Solid `sm` shadow is for pressable controls only.
    const solid = Array.from(container.querySelectorAll('.shadow-sw-sm'));
    expect(solid.length).toBeGreaterThan(0);
    // The Back link is a link styled with buttonClass.
    for (const el of solid) expect(['BUTTON', 'A']).toContain(el.tagName);
  });

  it('gives every action button type="button"', async () => {
    api.fetchFeatureConfig.mockResolvedValue({
      enable_cover_letter: true,
      enable_outreach_message: true,
      enable_interview_prep: false,
    });
    await renderLoaded();

    expect(
      screen.getAllByRole('button', { name: 'settings.contentGeneration.customPromptResetButton' })
    ).toHaveLength(2);
    for (const button of screen.getAllByRole('button')) {
      expect(button).toHaveAttribute('type', 'button');
    }
  });

  it('sets the footer on canvas, not panel', async () => {
    await renderLoaded();
    const footer = screen
      .getByText('settings.footer.status.setupRequired')
      .closest('.justify-between');
    expect(footer).toHaveClass('bg-canvas', 'border-t');
    expect(footer).not.toHaveClass('bg-panel');
    expect(footer).not.toHaveClass('bg-secondary');
  });

  it('announces a rejected feature prompt and ties it to its textarea', async () => {
    api.fetchFeatureConfig.mockResolvedValue({
      enable_cover_letter: true,
      enable_outreach_message: true,
      enable_interview_prep: false,
    });
    api.updateFeaturePrompts.mockRejectedValue(
      new FeaturePromptsError({
        code: 'missing_placeholders',
        field: 'cover_letter_prompt',
        missing: ['{job_description}'],
      })
    );
    await renderLoaded();
    const cover = document.getElementById('coverLetterPrompt') as HTMLTextAreaElement;
    const outreach = document.getElementById('outreachPrompt') as HTMLTextAreaElement;
    expect(cover).not.toHaveAttribute('aria-invalid', 'true');

    await act(async () => {
      fireEvent.click(
        within(cover.closest('.pl-6') as HTMLElement).getByRole('button', { name: 'common.save' })
      );
    });

    const message = (await screen.findByText(
      'settings.contentGeneration.customPromptErrorMissing'
    )) as HTMLElement;
    expect(message).toHaveAttribute('id', 'coverLetterPrompt-error');
    expect(message).toHaveAttribute('role', 'alert');
    expect(cover).toHaveAttribute('aria-invalid', 'true');
    expect(cover).toHaveAttribute('aria-describedby', 'coverLetterPrompt-error');
    // The other field is untouched.
    expect(outreach).not.toHaveAttribute('aria-invalid', 'true');
    expect(outreach).not.toHaveAttribute('aria-describedby');
  });

  it('shows an unreachable backend as an error Alert with a retry, not a dashed box', async () => {
    currentStatus = null;
    render(<SettingsPage />);
    const alert = (await screen.findByText('settings.systemStatus.unableToConnect')).closest(
      '[role="alert"]'
    ) as HTMLElement;
    expect(alert).toHaveClass('border-2', 'border-destructive', 'bg-destructive-tint');
    expect(alert).not.toHaveClass('border-dashed');
    expect(alert).toHaveTextContent('settings.systemStatus.unableToConnect');

    fireEvent.click(within(alert).getByRole('button', { name: 'common.retry' }));
    expect(api.refreshStatus).toHaveBeenCalled();
  });

  it('leads every section heading, Display included, with a 16px icon', async () => {
    await renderLoaded();
    for (const heading of screen.getAllByRole('heading', { level: 2 })) {
      const icon = heading.previousElementSibling;
      expect(icon?.tagName.toLowerCase(), heading.textContent ?? '').toBe('svg');
      expect(icon).toHaveClass('w-4', 'h-4');
    }
  });

  it('switches background effects on and off, and remembers the choice', async () => {
    localStorage.removeItem('resume_matcher_effects');
    function Seen() {
      return <p data-testid="effects">{String(useEffectsEnabled())}</p>;
    }
    render(
      <EffectsProvider>
        <SettingsPage />
        <Seen />
      </EffectsProvider>
    );
    await screen.findByText('settings.contentGeneration.title');

    const toggle = screen.getByRole('switch', { name: /settings\.display\.backgroundEffects/ });
    expect(toggle).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByText('settings.display.backgroundEffectsDescription')).toBeInTheDocument();

    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-checked', 'false');
    expect(screen.getByTestId('effects')).toHaveTextContent('false');
    expect(localStorage.getItem('resume_matcher_effects')).toBe('false');

    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByTestId('effects')).toHaveTextContent('true');
    expect(localStorage.getItem('resume_matcher_effects')).toBe('true');
  });
});
