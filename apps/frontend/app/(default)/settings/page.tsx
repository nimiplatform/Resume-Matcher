'use client';
import { workspaceKeys } from '@/lib/nimi/draft-scope';
import resumeLogo from '@/public/logo.svg?url';
import { useEffect, useMemo, useState } from 'react';
import {
  fetchFeatureConfig,
  updateFeatureConfig,
  fetchPromptConfig,
  updatePromptConfig,
  resetDatabase,
  fetchFeaturePrompts,
  updateFeaturePrompts,
  FeaturePromptsError,
  type PromptOption,
  type FeaturePromptsUpdate,
} from '@/lib/api/config';
import { getVersionString } from '@/lib/config/version';
import { useEffectsEnabled, useSetEffectsEnabled } from '@/lib/context/effects-context';
import { useContext } from 'react';
import { ResumeConnection } from '@/lib/nimi/connection';
import { ResumeModels } from '@/lib/nimi/models';
import { ToggleSwitch } from '@/components/ui/toggle-switch';
import { useStatusCache } from '@/lib/context/status-cache';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { Alert } from '@/components/ui/alert';
import { StatusIndicator } from '@/components/ui/status-indicator';
import { SegmentedControl } from '@/components/ui/segmented-control';
import { PageFrame } from '@/components/ui/page-frame';
import { PageHeader } from '@/components/ui/page-header';
import { SettingsAbout, SettingsSupportStrip } from '@/components/settings/community';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Dropdown } from '@/components/ui/dropdown';
import {
  Database,
  Pulse,
  SpinnerGap,
  ArrowsClockwise,
  HardDrives,
  FileText,
  Briefcase,
  Clock,
  SlidersHorizontal,
  Globe,
  Monitor,
  Trash,
  Warning,
} from '@phosphor-icons/react';
import { useLanguage } from '@/lib/context/language-context';
import { useTranslations } from '@/lib/i18n';
import { ATTACHMENT_DRAFT_STORAGE_PREFIX } from '@/lib/utils/attachment-draft-storage';
import { RESUME_DRAFT_STORAGE_PREFIX, safeStorage } from '@/lib/utils/resume-draft-storage';
import type { SupportedLanguage } from '@/lib/api/config';
import type { Locale } from '@/i18n/config';
export default function SettingsPage() {
  const desktop = useContext(ResumeConnection) === 'desktop';
  const [error, setError] = useState<string | null>(null);

  const {
    status: systemStatus,
    isLoading: statusLoading,
    lastFetched,
    refreshStatus,
  } = useStatusCache();
  // Feature config state
  const [enableCoverLetter, setEnableCoverLetter] = useState(false);
  const [enableOutreach, setEnableOutreach] = useState(false);
  const [enableInterviewPrep, setEnableInterviewPrep] = useState(false);
  const [featureConfigLoading, setFeatureConfigLoading] = useState(false);
  const [promptConfigLoading, setPromptConfigLoading] = useState(false);
  const [promptOptions, setPromptOptions] = useState<PromptOption[]>([]);
  const [defaultPromptId, setDefaultPromptId] = useState('keywords');

  // Custom feature prompts (cover letter, cold outreach). Empty string
  // means "use default"; the backend's *_default fields give us the
  // actual default text for placeholder display.
  const [coverLetterPrompt, setCoverLetterPrompt] = useState('');
  const [outreachPrompt, setOutreachPrompt] = useState('');
  const [coverLetterDefault, setCoverLetterDefault] = useState('');
  const [outreachDefault, setOutreachDefault] = useState('');
  const [featurePromptSaving, setFeaturePromptSaving] = useState<string | null>(null);
  const [featurePromptError, setFeaturePromptError] = useState<{
    field: string;
    missing: string[];
  } | null>(null);

  const [showResetDatabaseDialog, setShowResetDatabaseDialog] = useState(false);
  const [showSuccessDialog, setShowSuccessDialog] = useState(false);
  const [successMessage, setSuccessDialogMessage] = useState({ title: '', description: '' });
  const [isResetting, setIsResetting] = useState(false);

  // Language settings
  const {
    contentLanguage,
    uiLanguage,
    setContentLanguage,
    setUiLanguage,
    languageNames,
    supportedLanguages,
    isLoading: languageLoading,
  } = useLanguage();

  // Display settings (client-only, like the UI language)
  const effectsEnabled = useEffectsEnabled();
  const setEffectsEnabled = useSetEffectsEnabled();

  // Translations
  const { t } = useTranslations();
  const fallbackPromptOptions = useMemo<PromptOption[]>(
    () => [
      {
        id: 'nudge',
        label: t('tailor.promptOptions.nudge.label'),
        description: t('tailor.promptOptions.nudge.description'),
      },
      {
        id: 'keywords',
        label: t('tailor.promptOptions.keywords.label'),
        description: t('tailor.promptOptions.keywords.description'),
      },
      {
        id: 'full',
        label: t('tailor.promptOptions.full.label'),
        description: t('tailor.promptOptions.full.description'),
      },
    ],
    [t]
  );
  const promptOptionOverrides = useMemo<Record<string, { label: string; description: string }>>(
    () => ({
      nudge: {
        label: t('tailor.promptOptions.nudge.label'),
        description: t('tailor.promptOptions.nudge.description'),
      },
      keywords: {
        label: t('tailor.promptOptions.keywords.label'),
        description: t('tailor.promptOptions.keywords.description'),
      },
      full: {
        label: t('tailor.promptOptions.full.label'),
        description: t('tailor.promptOptions.full.description'),
      },
    }),
    [t]
  );
  const localizedPromptOptions = useMemo(() => {
    const options = promptOptions.length ? promptOptions : fallbackPromptOptions;
    return options.map((option) => {
      const override = promptOptionOverrides[option.id];
      return override ? { ...option, ...override } : option;
    });
  }, [promptOptions, fallbackPromptOptions, promptOptionOverrides]);
  useEffect(() => {
    let cancelled = false;

    async function loadConfig() {
      try {
        const [featureConfig, promptConfig, featurePrompts] = await Promise.all([
          fetchFeatureConfig(),
          fetchPromptConfig(),
          fetchFeaturePrompts(),
        ]);
        if (cancelled) return;
        if (featureConfig) {
          setEnableCoverLetter(featureConfig.enable_cover_letter);
          setEnableOutreach(featureConfig.enable_outreach_message);
          setEnableInterviewPrep(featureConfig.enable_interview_prep);
        }

        if (promptConfig) {
          setPromptOptions(promptConfig.prompt_options || []);
          setDefaultPromptId(promptConfig.default_prompt_id || 'keywords');
        }

        if (featurePrompts) {
          setCoverLetterPrompt(featurePrompts.cover_letter_prompt);
          setOutreachPrompt(featurePrompts.outreach_message_prompt);
          setCoverLetterDefault(featurePrompts.cover_letter_default);
          setOutreachDefault(featurePrompts.outreach_message_default);
        }
      } catch (err) {
        console.error('Failed to load settings', err);
        if (!cancelled) {
          setError(t('settings.errors.unableToConnectBackend'));
        }
      }
    }

    void loadConfig();
    return () => {
      cancelled = true;
    };
  }, [t]);
  // Update feature config
  const handleFeatureConfigChange = async (
    key: 'enable_cover_letter' | 'enable_outreach_message' | 'enable_interview_prep',
    value: boolean
  ) => {
    setFeatureConfigLoading(true);
    try {
      const updated = await updateFeatureConfig({ [key]: value });
      setEnableCoverLetter(updated.enable_cover_letter);
      setEnableOutreach(updated.enable_outreach_message);
      setEnableInterviewPrep(updated.enable_interview_prep);
    } catch (err) {
      console.error('Failed to update feature config', err);
      // Revert on error
      if (key === 'enable_cover_letter') {
        setEnableCoverLetter(!value);
      } else if (key === 'enable_outreach_message') {
        setEnableOutreach(!value);
      } else {
        setEnableInterviewPrep(!value);
      }
    } finally {
      setFeatureConfigLoading(false);
    }
  };

  const handleFeaturePromptSave = async (
    field: 'cover_letter_prompt' | 'outreach_message_prompt',
    value: string
  ) => {
    setFeaturePromptSaving(field);
    // Only clear the error for the field being saved; keep errors on the
    // other field visible until the user addresses them.
    setFeaturePromptError((prev) => (prev?.field === field ? null : prev));
    try {
      const update: FeaturePromptsUpdate = { [field]: value };
      const fresh = await updateFeaturePrompts(update);
      setCoverLetterPrompt(fresh.cover_letter_prompt);
      setOutreachPrompt(fresh.outreach_message_prompt);
    } catch (err) {
      if (err instanceof FeaturePromptsError) {
        setFeaturePromptError({ field: err.detail.field, missing: err.detail.missing });
      } else {
        setError((err as Error).message);
      }
    } finally {
      setFeaturePromptSaving(null);
    }
  };

  const handlePromptConfigChange = async (value: string) => {
    setPromptConfigLoading(true);
    setError(null);
    try {
      const updated = await updatePromptConfig({ default_prompt_id: value });
      setDefaultPromptId(updated.default_prompt_id);
      if (updated.prompt_options?.length) {
        setPromptOptions(updated.prompt_options);
      }
    } catch (err) {
      console.error('Failed to update prompt config', err);
      setError((err as Error).message || t('settings.errors.unableToSaveConfiguration'));
    } finally {
      setPromptConfigLoading(false);
    }
  };
  // Handle Reset Database
  const handleResetDatabase = async () => {
    setIsResetting(true);
    try {
      await resetDatabase();

      // Clear all related localStorage keys. Routed through safeStorage so a
      // context where storage throws (enterprise policy, iframe) cannot abort
      // the reset flow *after* the server-side wipe has already succeeded.
      safeStorage.remove('master_resume_id');
      safeStorage.remove('resume_builder_draft');
      try {
        workspaceKeys()
          .filter(
            (key) =>
              key.startsWith(RESUME_DRAFT_STORAGE_PREFIX) ||
              key.startsWith(ATTACHMENT_DRAFT_STORAGE_PREFIX)
          )
          .forEach((key) => safeStorage.remove(key));
      } catch {
        // Enumerating localStorage can throw for the same reasons; the scoped
        // drafts simply stay until their TTL expires.
      }
      safeStorage.remove('resume_builder_settings');
      safeStorage.remove('resume_matcher_content_language');
      safeStorage.remove('resume_matcher_ui_language');

      // Refresh status to show empty counts
      await refreshStatus();
      // Clear health check as context is lost
      setError(null);
      setSuccessDialogMessage({
        title: t('common.success'),
        description: t('common.databaseReset'),
      });
      setShowSuccessDialog(true);
    } catch (err) {
      console.error('Failed to reset database', err);
      setError(t('settings.errors.failedToResetDatabase'));
    } finally {
      setIsResetting(false);
      setShowResetDatabaseDialog(false);
    }
  };

  // Format last fetched time for display
  const formatLastFetched = () => {
    if (!lastFetched) return t('settings.systemStatus.lastFetched.never');
    // oxlint-disable-next-line react/purity -- relative "last fetched" label must read the clock
    const now = new Date();
    const diff = Math.floor((now.getTime() - lastFetched.getTime()) / 1000);
    if (diff < 60) return t('settings.systemStatus.lastFetched.justNow');
    if (diff < 3600)
      return t('settings.systemStatus.lastFetched.minutesAgo', { minutes: Math.floor(diff / 60) });
    return t('settings.systemStatus.lastFetched.hoursAgo', { hours: Math.floor(diff / 3600) });
  };
  return (
    <>
      <PageFrame width="narrow">
        <PageHeader>
          <PageHeader.Back href="/dashboard">{t('common.back')}</PageHeader.Back>
          <PageHeader.Title>{t('settings.title')}</PageHeader.Title>
          <PageHeader.Subtitle>{t('settings.subtitle')}</PageHeader.Subtitle>
        </PageHeader>

        <div className="px-8 py-8 md:px-12 space-y-8">
          {desktop && <SettingsSupportStrip />}

          {/* System Status Panel */}
          <section className="space-y-4">
            <div className="flex items-center justify-between border-b border-panel-hover pb-2">
              <div className="flex items-center gap-3">
                <div className="flex items-center gap-2">
                  <Pulse className="w-4 h-4" />
                  <h2 className="font-serif text-xl font-bold text-ink text-balance">
                    {t('settings.systemStatus.title')}
                  </h2>
                </div>
                {lastFetched && (
                  <span className="font-mono text-xs text-steel flex items-center gap-1">
                    <Clock className="size-4" />
                    {formatLastFetched()}
                  </span>
                )}
              </div>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={refreshStatus}
                disabled={statusLoading}
                className="gap-1 text-xs"
              >
                <ArrowsClockwise className={statusLoading ? 'animate-spin' : undefined} />
                {t('settings.systemStatus.refresh')}
              </Button>
            </div>

            {statusLoading ? (
              <div className="flex items-center justify-center p-8">
                <SpinnerGap className="w-6 h-6 animate-spin text-steel" />
              </div>
            ) : !systemStatus ? (
              <Alert tone="error" title={t('settings.systemStatus.unableToConnect')}>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={refreshStatus}
                  className="mt-3"
                >
                  <ArrowsClockwise aria-hidden="true" />
                  {t('common.retry')}
                </Button>
              </Alert>
            ) : (
              // @container so the status cards adapt to the section width
              // rather than the viewport — useful when the settings page is
              // shown alongside a sidebar or in a split view.
              <div className="@container">
                <div className="grid grid-cols-2 @3xl:grid-cols-4 gap-4">
                  {/* LLM Status */}
                  <div className="border border-ink bg-white p-4 shadow-sw-nested">
                    <div className="flex items-center gap-2 mb-2">
                      <HardDrives className="w-4 h-4 text-steel" />
                      <span className="font-mono text-xs uppercase text-steel">
                        {t('settings.statusCards.llm')}
                      </span>
                    </div>
                    <StatusIndicator tone={systemStatus.llm_healthy ? 'ready' : 'error'}>
                      {systemStatus.llm_healthy
                        ? t('settings.statusValues.healthy')
                        : systemStatus.llm_configured
                          ? t('settings.statusValues.offline')
                          : t('settings.statusValues.notSet')}
                    </StatusIndicator>
                  </div>

                  {/* Database Status */}
                  <div className="border border-ink bg-white p-4 shadow-sw-nested">
                    <div className="flex items-center gap-2 mb-2">
                      <Database className="w-4 h-4 text-steel" />
                      <span className="font-mono text-xs uppercase text-steel">
                        {t('settings.statusCards.database')}
                      </span>
                    </div>
                    <StatusIndicator tone="ready">
                      {t('settings.statusValues.connected')}
                    </StatusIndicator>
                  </div>

                  {/* Resumes Count */}
                  <div className="border border-ink bg-white p-4 shadow-sw-nested">
                    <div className="flex items-center gap-2 mb-2">
                      <FileText className="w-4 h-4 text-steel" />
                      <span className="font-mono text-xs uppercase text-steel">
                        {t('settings.statusCards.resumes')}
                      </span>
                    </div>
                    <span className="font-mono text-2xl font-bold tabular-nums">
                      {systemStatus.database_stats.total_resumes}
                    </span>
                  </div>

                  {/* Jobs Count */}
                  <div className="border border-ink bg-white p-4 shadow-sw-nested">
                    <div className="flex items-center gap-2 mb-2">
                      <Briefcase className="w-4 h-4 text-steel" />
                      <span className="font-mono text-xs uppercase text-steel">
                        {t('settings.statusCards.jobs')}
                      </span>
                    </div>
                    <span className="font-mono text-2xl font-bold tabular-nums">
                      {systemStatus.database_stats.total_jobs}
                    </span>
                  </div>
                </div>
              </div>
            )}

            {/* Additional Stats Row */}
            {systemStatus && (
              <div className="grid grid-cols-2 gap-4">
                <div className="border border-ink bg-white p-4 shadow-sw-nested">
                  <div className="flex items-center gap-2 mb-2">
                    <span className="font-mono text-xs uppercase text-steel">
                      {t('settings.statusCards.improvements')}
                    </span>
                  </div>
                  <span className="font-mono text-2xl font-bold tabular-nums">
                    {systemStatus.database_stats.total_improvements}
                  </span>
                </div>
                <div className="border border-ink bg-white p-4 shadow-sw-nested">
                  <div className="flex items-center gap-2 mb-2">
                    <FileText className="w-4 h-4 text-steel" />
                    <span className="font-mono text-xs uppercase text-steel">
                      {t('settings.statusCards.masterResume')}
                    </span>
                  </div>
                  {systemStatus.has_master_resume ? (
                    <StatusIndicator tone="ready">
                      {t('settings.statusValues.configured')}
                    </StatusIndicator>
                  ) : (
                    <StatusIndicator tone="warning">
                      {t('settings.statusValues.notSet')}
                    </StatusIndicator>
                  )}
                </div>
              </div>
            )}
          </section>

          <ResumeModels />
          {error && <Alert tone="warning">{error}</Alert>}
          {/* Content Generation Section */}
          <section className="space-y-6">
            <div className="flex items-center gap-2 border-b border-panel-hover pb-2">
              <SlidersHorizontal className="w-4 h-4" />
              <h2 className="font-serif text-xl font-bold text-ink text-balance">
                {t('settings.contentGeneration.title')}
              </h2>
            </div>

            <div className="space-y-2">
              <p className="text-sm text-ink-soft mb-4">
                {t('settings.contentGeneration.description')}
              </p>

              <div className="space-y-3">
                <ToggleSwitch
                  checked={enableCoverLetter}
                  onCheckedChange={(checked) => {
                    setEnableCoverLetter(checked);
                    void handleFeatureConfigChange('enable_cover_letter', checked);
                  }}
                  label={t('settings.contentGeneration.coverLetter.label')}
                  description={t('settings.contentGeneration.coverLetter.description')}
                  disabled={featureConfigLoading}
                />
                {enableCoverLetter && (
                  <div className="pl-6 space-y-2">
                    <Label htmlFor="coverLetterPrompt">
                      {t('settings.contentGeneration.customPromptLabel')}
                    </Label>
                    <Textarea
                      id="coverLetterPrompt"
                      rows={8}
                      aria-invalid={featurePromptError?.field === 'cover_letter_prompt'}
                      aria-describedby={
                        featurePromptError?.field === 'cover_letter_prompt'
                          ? 'coverLetterPrompt-error'
                          : undefined
                      }
                      value={coverLetterPrompt}
                      onChange={(e) => setCoverLetterPrompt(e.target.value)}
                      placeholder={coverLetterDefault}
                      className="font-mono text-xs break-words"
                    />
                    <p className="text-xs text-steel font-mono">
                      {t('settings.contentGeneration.customPromptHelp')}
                    </p>
                    {featurePromptError?.field === 'cover_letter_prompt' && (
                      <p
                        id="coverLetterPrompt-error"
                        role="alert"
                        className="text-xs text-destructive font-mono break-words"
                      >
                        {t('settings.contentGeneration.customPromptErrorMissing', {
                          missing: featurePromptError.missing.join(', '),
                        })}
                      </p>
                    )}
                    <div className="flex gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        onClick={() =>
                          handleFeaturePromptSave('cover_letter_prompt', coverLetterPrompt)
                        }
                        disabled={featurePromptSaving === 'cover_letter_prompt'}
                      >
                        {featurePromptSaving === 'cover_letter_prompt' ? (
                          <>
                            <SpinnerGap aria-hidden="true" className="animate-spin" />
                            {t('common.saving')}
                          </>
                        ) : (
                          t('common.save')
                        )}
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        onClick={() => handleFeaturePromptSave('cover_letter_prompt', '')}
                        disabled={featurePromptSaving === 'cover_letter_prompt'}
                      >
                        {t('settings.contentGeneration.customPromptResetButton')}
                      </Button>
                    </div>
                  </div>
                )}
                <ToggleSwitch
                  checked={enableOutreach}
                  onCheckedChange={(checked) => {
                    setEnableOutreach(checked);
                    void handleFeatureConfigChange('enable_outreach_message', checked);
                  }}
                  label={t('settings.contentGeneration.outreachMessage.label')}
                  description={t('settings.contentGeneration.outreachMessage.description')}
                  disabled={featureConfigLoading}
                />
                {enableOutreach && (
                  <div className="pl-6 space-y-2">
                    <Label htmlFor="outreachPrompt">
                      {t('settings.contentGeneration.customPromptLabel')}
                    </Label>
                    <Textarea
                      id="outreachPrompt"
                      rows={8}
                      aria-invalid={featurePromptError?.field === 'outreach_message_prompt'}
                      aria-describedby={
                        featurePromptError?.field === 'outreach_message_prompt'
                          ? 'outreachPrompt-error'
                          : undefined
                      }
                      value={outreachPrompt}
                      onChange={(e) => setOutreachPrompt(e.target.value)}
                      placeholder={outreachDefault}
                      className="font-mono text-xs break-words"
                    />
                    <p className="text-xs text-steel font-mono">
                      {t('settings.contentGeneration.customPromptHelp')}
                    </p>
                    {featurePromptError?.field === 'outreach_message_prompt' && (
                      <p
                        id="outreachPrompt-error"
                        role="alert"
                        className="text-xs text-destructive font-mono break-words"
                      >
                        {t('settings.contentGeneration.customPromptErrorMissing', {
                          missing: featurePromptError.missing.join(', '),
                        })}
                      </p>
                    )}
                    <div className="flex gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        onClick={() =>
                          handleFeaturePromptSave('outreach_message_prompt', outreachPrompt)
                        }
                        disabled={featurePromptSaving === 'outreach_message_prompt'}
                      >
                        {featurePromptSaving === 'outreach_message_prompt' ? (
                          <>
                            <SpinnerGap aria-hidden="true" className="animate-spin" />
                            {t('common.saving')}
                          </>
                        ) : (
                          t('common.save')
                        )}
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        onClick={() => handleFeaturePromptSave('outreach_message_prompt', '')}
                        disabled={featurePromptSaving === 'outreach_message_prompt'}
                      >
                        {t('settings.contentGeneration.customPromptResetButton')}
                      </Button>
                    </div>
                  </div>
                )}
                <ToggleSwitch
                  checked={enableInterviewPrep}
                  onCheckedChange={(checked) => {
                    setEnableInterviewPrep(checked);
                    void handleFeatureConfigChange('enable_interview_prep', checked);
                  }}
                  label={t('settings.contentGeneration.interviewPrep.label')}
                  description={t('settings.contentGeneration.interviewPrep.description')}
                  disabled={featureConfigLoading}
                />
              </div>

              <div className="pt-4 border-t border-paper">
                <Dropdown
                  options={localizedPromptOptions}
                  value={defaultPromptId}
                  onChange={handlePromptConfigChange}
                  label={t('settings.promptSettings.title')}
                  description={t('settings.promptSettings.description')}
                  disabled={promptConfigLoading}
                />
              </div>
            </div>
          </section>

          {/* Language Settings Section */}
          <section className="space-y-6">
            <div className="flex items-center gap-2 border-b border-panel-hover pb-2">
              <Globe className="w-4 h-4" />
              <h2 className="font-serif text-xl font-bold text-ink text-balance">
                {t('settings.languageTitle')}
              </h2>
            </div>

            {/* UI Language */}
            <div className="space-y-4">
              <div>
                <h3
                  id="ui-language-heading"
                  className="font-mono text-xs font-bold uppercase tracking-wider text-ink-soft mb-2"
                >
                  {t('settings.uiLanguage')}
                </h3>
                <p className="text-sm text-ink-soft mb-3">{t('settings.uiLanguageDescription')}</p>
              </div>

              <SegmentedControl
                aria-labelledby="ui-language-heading"
                className="grid grid-cols-2 md:grid-cols-4"
                items={supportedLanguages.map((lang) => ({
                  value: lang,
                  label: languageNames[lang],
                  disabled: languageLoading,
                }))}
                value={uiLanguage}
                onChange={(lang) => setUiLanguage(lang as Locale)}
              />
            </div>

            {/* Content Language */}
            <div className="space-y-4 pt-4 border-t border-paper">
              <div>
                <h3
                  id="content-language-heading"
                  className="font-mono text-xs font-bold uppercase tracking-wider text-ink-soft mb-2"
                >
                  {t('settings.contentLanguage')}
                </h3>
                <p className="text-sm text-ink-soft mb-3">
                  {t('settings.contentLanguageDescription')}
                </p>
              </div>

              <SegmentedControl
                aria-labelledby="content-language-heading"
                className="grid grid-cols-2 md:grid-cols-4"
                items={supportedLanguages.map((lang) => ({
                  value: lang,
                  label: languageNames[lang],
                  disabled: languageLoading,
                }))}
                value={contentLanguage}
                onChange={(lang) => setContentLanguage(lang as SupportedLanguage)}
              />
            </div>
          </section>

          {/* Display Settings Section */}
          <section className="space-y-6">
            <div className="flex items-center gap-2 border-b border-panel-hover pb-2">
              <Monitor className="w-4 h-4" />
              <h2 className="font-serif text-xl font-bold text-ink text-balance">
                {t('settings.display.title')}
              </h2>
            </div>

            <ToggleSwitch
              checked={effectsEnabled}
              onCheckedChange={setEffectsEnabled}
              label={t('settings.display.backgroundEffects')}
              description={t('settings.display.backgroundEffectsDescription')}
            />
          </section>

          {/* Danger Zone */}
          <section className="space-y-6">
            <div className="flex items-center gap-2 border-b border-destructive pb-2">
              <Warning className="w-4 h-4 text-destructive" />
              <h2 className="font-serif text-xl font-bold text-ink text-balance">
                {t('settings.dangerZone')}
              </h2>
            </div>

            <div className="grid md:grid-cols-2 gap-6">
              {/* Reset Database */}
              <div className="border border-destructive bg-destructive-tint p-6 space-y-4">
                <div>
                  <h3 className="font-serif text-lg font-bold text-ink text-balance mb-1">
                    {t('settings.resetDatabase')}
                  </h3>
                  <p className="text-xs text-ink-soft text-pretty">
                    {t('settings.resetDatabaseDescription')}
                  </p>
                </div>
                <Button
                  type="button"
                  variant="destructive"
                  className="w-full"
                  onClick={() => setShowResetDatabaseDialog(true)}
                  disabled={isResetting}
                >
                  <Trash className="w-4 h-4" />
                  {t('settings.resetDatabase')}
                </Button>
              </div>
            </div>
          </section>

          {desktop && <SettingsAbout />}
        </div>

        {/* Footer */}
        <div className="bg-canvas p-4 border-t border-ink flex justify-between items-center">
          <div className="flex items-center gap-2">
            <img src={resumeLogo} alt="Resume Matcher" width={20} height={20} className="w-5 h-5" />
            <span className="font-mono text-xs text-steel">{getVersionString().toUpperCase()}</span>
          </div>
          <div className="flex items-center gap-2">
            {statusLoading ? (
              <>
                <SpinnerGap className="size-4 animate-spin text-steel" />
                <span className="font-mono text-xs text-steel">
                  {t('settings.footer.status.checking')}
                </span>
              </>
            ) : systemStatus ? (
              <StatusIndicator tone={systemStatus.status === 'ready' ? 'ready' : 'warning'}>
                {systemStatus.status === 'ready'
                  ? t('settings.footer.status.ready')
                  : t('settings.footer.status.setupRequired')}
              </StatusIndicator>
            ) : (
              <span className="font-mono text-xs text-steel">
                {t('settings.footer.status.offline')}
              </span>
            )}
          </div>
        </div>
      </PageFrame>
      <ConfirmDialog
        open={showResetDatabaseDialog}
        onOpenChange={setShowResetDatabaseDialog}
        title={t('confirmations.resetDatabase')}
        description={t('confirmations.resetDatabaseDescription')}
        confirmLabel={t('common.reset')}
        variant="danger"
        onConfirm={handleResetDatabase}
      />

      <ConfirmDialog
        open={showSuccessDialog}
        onOpenChange={setShowSuccessDialog}
        title={successMessage.title}
        description={successMessage.description}
        confirmLabel={t('common.close')}
        showCancelButton={false}
        variant="success"
        onConfirm={() => setShowSuccessDialog(false)}
      />
    </>
  );
}
