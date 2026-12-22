'use client';

import { useContext, useEffect, useRef, useState } from 'react';
import { getNimiShell } from '@nimiplatform/app-shell';
import { PencilSimpleLine, SpinnerGap, X } from '@phosphor-icons/react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import type { ResumeData } from '@/components/dashboard/resume-component';
import { TailorProgress } from '@/components/tailor/tailor-progress';
import { WritingScoreCard } from '@/components/tailor/writing-score-card';
import { newProgressId, subscribeToProgress } from '@/lib/api/progress';
import {
  checkWriting,
  improveWriting,
  type WritingChange,
  type WritingImproveResult,
  type WritingReport,
} from '@/lib/api/writing';
import { useOptionalStatusCache } from '@/lib/context/status-cache';
import { ResumeConnection } from '@/lib/nimi/connection';
import { useTranslations } from '@/lib/i18n';
import { locatePath } from '@/lib/utils/resume-paths';

const CHECK_DEBOUNCE_MS = 800;
const BULLET_PATH = /^(workExperience|personalProjects)\[(\d+)\]\.description\[(\d+)\]$/;

function applyWritingChanges(base: ResumeData, changes: readonly WritingChange[]): ResumeData {
  const next: ResumeData = {
    ...base,
    workExperience: base.workExperience?.map((item) => ({
      ...item,
      description: item.description ? [...item.description] : item.description,
    })),
    personalProjects: base.personalProjects?.map((item) => ({
      ...item,
      description: item.description ? [...item.description] : item.description,
    })),
  };

  for (const change of changes) {
    if (change.path === 'summary') {
      next.summary = change.after;
      continue;
    }
    const match = BULLET_PATH.exec(change.path);
    if (!match) continue;
    const [, section, entryIndexRaw, lineIndexRaw] = match;
    const entryIndex = Number(entryIndexRaw);
    const lineIndex = Number(lineIndexRaw);
    const entries = section === 'workExperience' ? next.workExperience : next.personalProjects;
    const target = entries?.[entryIndex];
    if (target?.description && lineIndex >= 0 && lineIndex < target.description.length) {
      target.description[lineIndex] = change.after;
    }
  }
  return next;
}

interface WritingPanelProps {
  resumeData: ResumeData;
  /** Puts the accepted rewrite into the editor (it then saves like any edit). */
  onApply: (data: ResumeData) => void;
  /** In agent mode the agent rewrites: the button asks for a prompt instead. */
  agentMode: boolean;
  onAgentPrompt: () => void;
}

/** Writing score for the resume being edited, and the Improve writing action. */
export function WritingPanel({ resumeData, onApply, agentMode, onAgentPrompt }: WritingPanelProps) {
  const { t } = useTranslations();
  const statusCache = useOptionalStatusCache();
  const reconnecting = useContext(ResumeConnection) === 'reconnecting';
  const checkingModel = statusCache?.isLoading || statusCache?.isCheckingModel;
  const canImprove =
    !reconnecting &&
    !checkingModel &&
    !statusCache?.error &&
    statusCache?.status?.llm_healthy === true;
  const [report, setReport] = useState<WritingReport | null>(null);
  const [checkFailed, setCheckFailed] = useState(false);
  const [improving, setImproving] = useState(false);
  const [stage, setStage] = useState<string | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [proposal, setProposal] = useState<WritingImproveResult | null>(null);
  const [dismissedPaths, setDismissedPaths] = useState<Set<string>>(() => new Set());
  const [error, setError] = useState<string | null>(null);
  // The resume the proposal was made from; applying it over later edits would lose them.
  const requestedFrom = useRef<string | null>(null);
  const improveControllerRef = useRef<AbortController | null>(null);
  const stopProgressRef = useRef<(() => void) | null>(null);
  const improveGenerationRef = useRef(0);
  const wasReconnectingRef = useRef(reconnecting);
  const currentJson = JSON.stringify(resumeData);

  useEffect(() => {
    return () => {
      improveGenerationRef.current += 1;
      improveControllerRef.current?.abort();
      improveControllerRef.current = null;
      stopProgressRef.current?.();
      stopProgressRef.current = null;
    };
  }, []);

  useEffect(() => {
    const startedReconnecting = reconnecting && !wasReconnectingRef.current;
    wasReconnectingRef.current = reconnecting;
    if (!startedReconnecting) return;
    if (!improving && !improveControllerRef.current) return;
    improveGenerationRef.current += 1;
    improveControllerRef.current?.abort();
    improveControllerRef.current = null;
    stopProgressRef.current?.();
    stopProgressRef.current = null;
    setImproving(false);
    setError(t('builder.writing.error'));
  }, [reconnecting, improving, t]);

  useEffect(() => {
    if (reconnecting) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      checkWriting(resumeData).then(
        (next) => {
          if (cancelled) return;
          setReport(next);
          setCheckFailed(false);
        },
        (err) => {
          console.error('Writing check failed:', err);
          if (!cancelled) setCheckFailed(true);
        }
      );
    }, CHECK_DEBOUNCE_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [resumeData, reconnecting]);

  useEffect(() => {
    if (!improving) return;
    setElapsed(0);
    const timer = setInterval(() => setElapsed((s) => s + 1), 1000);
    return () => clearInterval(timer);
  }, [improving]);

  const handleImprove = async () => {
    if (agentMode) {
      onAgentPrompt();
      return;
    }
    if (reconnecting) return;
    const generation = ++improveGenerationRef.current;
    improveControllerRef.current?.abort();
    const controller = new AbortController();
    improveControllerRef.current = controller;
    setImproving(true);
    setError(null);
    setProposal(null);
    setDismissedPaths(new Set());
    setStage(null);
    requestedFrom.current = currentJson;
    const progressId = newProgressId();
    const stop = subscribeToProgress(progressId, (nextStage) => {
      if (improveGenerationRef.current === generation) setStage(nextStage);
    });
    stopProgressRef.current = stop;
    try {
      const result = await improveWriting(resumeData, progressId, controller.signal);
      if (improveGenerationRef.current !== generation) return;
      setProposal(result);
    } catch (err) {
      if (improveGenerationRef.current !== generation) return;
      console.error('Improve writing failed:', err);
      setError(t('builder.writing.error'));
    } finally {
      stop();
      if (stopProgressRef.current === stop) stopProgressRef.current = null;
      if (improveControllerRef.current === controller) improveControllerRef.current = null;
      if (improveGenerationRef.current === generation) setImproving(false);
    }
  };

  const keptChanges = proposal
    ? proposal.changes.filter((change) => !dismissedPaths.has(change.path))
    : [];

  const handleRejectSuggestion = (path: string) => {
    setDismissedPaths((prev) => {
      const next = new Set(prev);
      next.add(path);
      return next;
    });
  };

  const handleApply = () => {
    if (!proposal || keptChanges.length === 0) return;
    if (requestedFrom.current !== currentJson) {
      setError(t('builder.writing.changedMeanwhile'));
      setProposal(null);
      setDismissedPaths(new Set());
      return;
    }
    const nextData =
      dismissedPaths.size === 0
        ? proposal.improved_data
        : applyWritingChanges(resumeData, keptChanges);
    onApply(nextData);
    setProposal(null);
    setDismissedPaths(new Set());
  };

  const where = (path: string) => {
    const location = locatePath(resumeData, path);
    if (location.kind === 'summary') return t('tailor.forceKeywords.where.summary');
    if (location.kind === 'bullet')
      return t('tailor.forceKeywords.where.bullet', { entry: location.entry, line: location.line });
    return path;
  };

  return (
    <div className="space-y-4">
      <div className="border-2 border-ink bg-white p-4">
        <h3 className="mb-2 font-mono text-sm font-bold uppercase">
          {t('builder.writing.aboutTitle')}
        </h3>
        <p className="text-sm leading-relaxed text-ink-soft">
          {t('builder.writing.aboutDescription')}
        </p>
        <Button
          className="mt-4"
          onClick={() => void handleImprove()}
          disabled={improving || (!agentMode && !canImprove)}
        >
          {improving ? (
            <SpinnerGap className="size-4 animate-spin" aria-hidden="true" />
          ) : (
            <PencilSimpleLine className="size-4" aria-hidden="true" />
          )}
          {improving ? t('builder.writing.improving') : t('builder.writing.improve')}
        </Button>
        {!agentMode && !canImprove && (
          <div role="status" className="mt-2 text-sm text-ink-soft">
            {checkingModel ? (
              t('builder.writing.checkingModel')
            ) : statusCache?.error ? (
              <>
                {t('builder.writing.modelCheckFailed')}{' '}
                <button
                  type="button"
                  className="underline"
                  onClick={() => void statusCache.refreshLlmHealth()}
                >
                  {t('common.retry')}
                </button>
              </>
            ) : (
              <>
                {statusCache?.status?.llm_configured
                  ? t('builder.writing.modelUnavailable')
                  : t('builder.writing.modelRequired')}{' '}
                <button
                  type="button"
                  className="underline"
                  onClick={() => getNimiShell()?.openCenter({ section: 'models', slotId: 'main' })}
                >
                  {t('tailor.configureApiKey')}
                </button>
              </>
            )}
          </div>
        )}
      </div>

      {improving && (
        <TailorProgress
          stage={stage}
          elapsed={elapsed}
          withSelection={false}
          withRewrite
          steps={['critique', 'rewrite', 'verify']}
        />
      )}

      {error && <Alert tone="error">{error}</Alert>}

      {proposal && (
        <section
          aria-labelledby="writing-proposal-heading"
          className="space-y-3 border-2 border-ink bg-white p-4"
        >
          <h3
            id="writing-proposal-heading"
            className="font-mono text-sm font-bold uppercase tracking-wider"
          >
            {t('builder.writing.reviewTitle')}
          </h3>
          {keptChanges.length === 0 ? (
            <p className="text-sm text-ink-soft">{t('builder.writing.noChanges')}</p>
          ) : (
            <ul className="space-y-3">
              {keptChanges.map((change) => (
                <li key={change.path} className="border border-ink bg-info-tint p-3">
                  <div className="flex items-start justify-between gap-2">
                    <p className="font-mono text-xs uppercase tracking-wider text-ink-soft">
                      {where(change.path)}
                    </p>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      aria-label={`${t('builder.writing.rejectSuggestion')} — ${where(change.path)}`}
                      onClick={() => handleRejectSuggestion(change.path)}
                    >
                      <X className="size-4" aria-hidden="true" />
                      {t('builder.writing.rejectSuggestion')}
                    </Button>
                  </div>
                  <del className="mt-1 block text-sm text-destructive line-through">
                    {change.before}
                  </del>
                  <ins className="block text-sm text-ink no-underline">{change.after}</ins>
                </li>
              ))}
            </ul>
          )}
          <p className="text-sm text-ink-soft">{t('builder.writing.applyNote')}</p>
          <div className="flex flex-wrap gap-3">
            <Button
              variant="outline"
              onClick={() => {
                setProposal(null);
                setDismissedPaths(new Set());
              }}
            >
              {t('builder.writing.discard')}
            </Button>
            <Button
              variant="success"
              onClick={handleApply}
              disabled={keptChanges.length === 0}
            >
              {t('builder.writing.applyChanges')}
            </Button>
          </div>
        </section>
      )}

      {proposal ? (
        <WritingScoreCard writing={proposal.writing} resume={proposal.improved_data} />
      ) : report ? (
        <WritingScoreCard writing={report} resume={resumeData} />
      ) : checkFailed ? (
        <Alert tone="error">{t('builder.writing.checkError')}</Alert>
      ) : null}
    </div>
  );
}
