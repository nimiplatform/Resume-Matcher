import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { LlmSetupAlert } from '@/components/common/llm-setup-alert';
import { DefaultBadge } from '@/components/common/default-badge';

vi.mock('@/lib/i18n', () => ({ useTranslations: () => ({ t: (k: string) => k }) }));

const openModelDrawer = vi.hoisted(() => vi.fn());
vi.mock('@nimiplatform/app-shell', () => ({ getNimiShell: () => ({ openModelDrawer }) }));

describe('LlmSetupAlert', () => {
  it('opens the text model drawer without leaving the current draft', () => {
    render(
      <LlmSetupAlert
        titleKey="dashboard.llmNotConfiguredTitle"
        messageKey="dashboard.llmNotConfiguredMessage"
        actionKey="tailor.configureApiKey"
      />
    );
    const alert = screen.getByRole('alert');
    expect(alert).toHaveClass('border-warning', 'bg-warning-tint');
    expect(screen.getByText('dashboard.llmNotConfiguredTitle')).toBeInTheDocument();
    expect(screen.getByText('dashboard.llmNotConfiguredMessage')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'tailor.configureApiKey' }));
    expect(openModelDrawer).toHaveBeenCalledWith('main');
  });
});

describe('DefaultBadge', () => {
  it('renders its children as the mono ink-bordered marker', () => {
    render(<DefaultBadge>Default</DefaultBadge>);
    const badge = screen.getByText('Default');
    expect(badge).toHaveClass('font-mono', 'uppercase', 'border', 'border-ink');
  });
});
