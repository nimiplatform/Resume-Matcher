'use client';

import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowCounterClockwise,
  Check,
  FileText,
  ShieldCheck,
  Trash,
  Warning,
  X,
} from '@phosphor-icons/react';
import { Button, buttonClass } from '@/components/ui/button';
import { Alert } from '@/components/ui/alert';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Input } from '@/components/ui/input';
import { PageFrame } from '@/components/ui/page-frame';
import { PageHeader } from '@/components/ui/page-header';
import { useTranslations } from '@/lib/i18n';

type SampleFieldKey = 'summary' | 'experienceBullet' | 'skills';

type SampleSuggestion = Readonly<{
  id: string;
  field: SampleFieldKey;
  sectionLabel: { en: string; zh: string };
  sourceLabel: { en: string; zh: string };
  originalValue: { en: string; zh: string };
  proposedValue: { en: string; zh: string };
  highRisk?: boolean;
  riskNote?: { en: string; zh: string };
}>;

type SuggestionDecision = 'pending' | 'accepted' | 'rejected';

const SAMPLE_JOB = {
  en: {
    role: 'Data Quality Analyst — Harborline Freight Systems (Fictional Job Posting)',
    summary:
      'Seeking an analyst to maintain SQL reconciliation checks, automate weekly reporting pipelines with Python, partner with logistics teams on data quality, and coordinate with platform engineers running Kubernetes.',
  },
  zh: {
    role: '数据质量分析师 — Harborline 货运系统（虚构职位描述）',
    summary:
      '负责维护 SQL 对账校验规则、使用 Python 自动化每周报表流程、协同物流团队提升数据质量，并与运维团队协作对接 Kubernetes 平台。',
  },
} as const;

const INITIAL_DRAFT = {
  en: {
    name: 'Robin Vale (Fictional Sample)',
    role: 'Operations & Data Analyst · Northbridge Logistics (2022–2025)',
    summary:
      'Operations analyst with 4 years of experience tracking shipment records and writing SQL checks for warehouse teams.',
    experienceBullet:
      'Maintained weekly SQL reconciliation checks that cut shipment billing discrepancies from 6 hours to 90 minutes.',
    skills: 'SQL, Python, Excel, dbt, Looker',
  },
  zh: {
    name: 'Robin Vale（虚构示例）',
    role: '运营与数据分析师 · Northbridge 物流（2022–2025）',
    summary: '4 年运营与数据分析经验，负责跟踪货运记录并为仓储团队编写 SQL 数据核验脚本。',
    experienceBullet: '维护每周 SQL 对账检查，将货运账单差异排查耗时从 6 小时缩短至 90 分钟。',
    skills: 'SQL, Python, Excel, dbt, Looker',
  },
} as const;

const SAMPLE_SUGGESTIONS: readonly SampleSuggestion[] = [
  {
    id: 'sample-summary',
    field: 'summary',
    sectionLabel: { en: 'Summary', zh: '个人简介' },
    sourceLabel: {
      en: 'Source: Master Summary + Northbridge Logistics',
      zh: '来源：主简历简介 + Northbridge 物流经历',
    },
    originalValue: {
      en: INITIAL_DRAFT.en.summary,
      zh: INITIAL_DRAFT.zh.summary,
    },
    proposedValue: {
      en: 'Data Quality Analyst with 4 years of experience building SQL reconciliation checks and automated shipment reporting for logistics teams.',
      zh: '4 年数据质量分析经验，专注于为物流与仓储团队构建 SQL 对账核验规则与自动化货运报表流程。',
    },
  },
  {
    id: 'sample-experience',
    field: 'experienceBullet',
    sectionLabel: { en: 'Work Experience', zh: '工作经历' },
    sourceLabel: {
      en: 'Source: Northbridge Logistics · Bullet 1 (metrics preserved: 6 hours -> 90 minutes)',
      zh: '来源：Northbridge 物流 · 第 1 条（保留原始指标：6 小时 -> 90 分钟）',
    },
    originalValue: {
      en: INITIAL_DRAFT.en.experienceBullet,
      zh: INITIAL_DRAFT.zh.experienceBullet,
    },
    proposedValue: {
      en: 'Built weekly SQL reconciliation checks across warehouse billing tables, reducing discrepancy review time from 6 hours to 90 minutes.',
      zh: '围绕仓储账单表建立每周 SQL 对账校验流程，将异常差异排查耗时从 6 小时缩短至 90 分钟。',
    },
  },
  {
    id: 'sample-skills',
    field: 'skills',
    sectionLabel: { en: 'Technical Skills', zh: '技术技能' },
    sourceLabel: {
      en: 'Source: Job description only — not in source resume',
      zh: '来源：仅来自职位描述 — 原简历未提及',
    },
    originalValue: {
      en: INITIAL_DRAFT.en.skills,
      zh: INITIAL_DRAFT.zh.skills,
    },
    proposedValue: {
      en: 'SQL, Python, Excel, dbt, Looker, Kubernetes',
      zh: 'SQL, Python, Excel, dbt, Looker, Kubernetes',
    },
    highRisk: true,
    riskNote: {
      en: 'High-risk addition: "Kubernetes" is absent from Robin Vale’s source experience. Reject or delete unless substantiated.',
      zh: '高风险新增：原经历中未包含 "Kubernetes"，除非属实，否则请拒绝或删除此建议。',
    },
  },
];

export interface SampleTailorPreviewProps {
  language?: 'en' | 'zh';
}

function SampleTailorWorkspace({
  language,
  backLabel,
}: {
  language: 'en' | 'zh';
  backLabel: string;
}) {
  const initial = INITIAL_DRAFT[language];
  const [draft, setDraft] = useState<{
    summary: string;
    experienceBullet: string;
    skills: string;
  }>(() => ({
    summary: initial.summary,
    experienceBullet: initial.experienceBullet,
    skills: initial.skills,
  }));
  const [decisions, setDecisions] = useState<Record<string, SuggestionDecision>>(() =>
    Object.fromEntries(SAMPLE_SUGGESTIONS.map((item) => [item.id, 'pending' as const]))
  );
  const [deletedIds, setDeletedIds] = useState<Set<string>>(() => new Set());

  const visibleSuggestions = SAMPLE_SUGGESTIONS.filter((item) => !deletedIds.has(item.id));

  const acceptSuggestion = (item: SampleSuggestion) => {
    setDecisions((prev) => ({ ...prev, [item.id]: 'accepted' }));
    setDraft((prev) => ({
      ...prev,
      [item.field]: item.proposedValue[language],
    }));
  };

  const rejectSuggestion = (item: SampleSuggestion) => {
    setDecisions((prev) => ({ ...prev, [item.id]: 'rejected' }));
    setDraft((prev) => ({
      ...prev,
      [item.field]:
        prev[item.field] === item.proposedValue[language]
          ? item.originalValue[language]
          : prev[item.field],
    }));
  };

  const deleteSuggestion = (item: SampleSuggestion) => {
    setDeletedIds((prev) => {
      const next = new Set(prev);
      next.add(item.id);
      return next;
    });
    setDraft((prev) => ({
      ...prev,
      [item.field]:
        prev[item.field] === item.proposedValue[language]
          ? item.originalValue[language]
          : prev[item.field],
    }));
  };

  const resetSample = () => {
    const base = INITIAL_DRAFT[language];
    setDraft({
      summary: base.summary,
      experienceBullet: base.experienceBullet,
      skills: base.skills,
    });
    setDecisions(
      Object.fromEntries(SAMPLE_SUGGESTIONS.map((item) => [item.id, 'pending' as const]))
    );
    setDeletedIds(new Set());
  };

  const acceptedCount = visibleSuggestions.filter((item) => decisions[item.id] === 'accepted').length;

  return (
    <PageFrame>
      <PageHeader className="p-6 md:p-8">
        <PageHeader.Back href="/dashboard">{backLabel}</PageHeader.Back>
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <span className="border border-ink bg-panel px-2 py-1 font-mono text-xs font-bold uppercase tracking-wider text-ink">
            {language === 'zh' ? '虚构示例沙盒' : 'Fictional Sample Sandbox'}
          </span>
          <span className="font-mono text-xs text-steel">
            {language === 'zh'
              ? '仅用于交互体验 · 不会自动保存，也不会混入个人简历库'
              : 'Interactive walkthrough only · Never auto-saved or mixed into your resumes'}
          </span>
        </div>
        <PageHeader.Title>
          {language === 'zh' ? '岗位建议审核示例' : 'Sample Suggestion Review'}
        </PageHeader.Title>
        <PageHeader.Subtitle>
          {language === 'zh'
            ? '逐段对比虚构求职者经历与岗位定制建议，提前熟悉审核与防虚构核验流程'
            : 'Compare fictional source experience against section-by-section tailoring edits before uploading your own resume'}
        </PageHeader.Subtitle>
        <PageHeader.Actions>
          <Button type="button" variant="outline" size="sm" onClick={resetSample}>
            <ArrowCounterClockwise aria-hidden="true" className="size-4" />
            {language === 'zh' ? '重置示例' : 'Reset Sample'}
          </Button>
          <Link to="/dashboard" className={buttonClass({ variant: 'outline', size: 'sm' })}>
            {language === 'zh' ? '前往工作台上传我的简历' : 'Go to Dashboard to Upload Yours'}
          </Link>
        </PageHeader.Actions>
      </PageHeader>

      <div className="grid grid-cols-1 gap-6 bg-paper p-6 lg:grid-cols-2">
        {/* Left column: Fictional job target + section-by-section suggestions */}
        <section
          aria-label={language === 'zh' ? '岗位建议对比' : 'Sample Suggestion Comparison'}
          className="space-y-4"
        >
          <div className="border-2 border-ink bg-white p-4 shadow-sw-nested">
            <div className="mb-2 flex items-center gap-2">
              <FileText aria-hidden="true" className="size-4 text-primary" />
              <h2 className="font-mono text-xs font-bold uppercase tracking-wider text-ink">
                {SAMPLE_JOB[language].role}
              </h2>
            </div>
            <p className="text-sm text-ink-soft">{SAMPLE_JOB[language].summary}</p>
          </div>

          <div className="flex items-center justify-between">
            <h2 className="font-mono text-xs font-bold uppercase tracking-wider text-ink">
              {language === 'zh'
                ? `逐段修改建议（已接受 ${acceptedCount} / ${visibleSuggestions.length}）`
                : `Section Suggestions (${acceptedCount} of ${visibleSuggestions.length} accepted)`}
            </h2>
          </div>

          {visibleSuggestions.length === 0 ? (
            <div className="border-2 border-ink bg-white p-4 text-sm text-ink-soft">
              {language === 'zh'
                ? '所有示例建议已删除。右侧虚构简历草稿仍可继续编辑，或点击“重置示例”恢复建议。'
                : 'All sample suggestions have been removed. Your fictional resume draft stays fully editable on the right, or click Reset Sample to restore them.'}
            </div>
          ) : (
            <div className="space-y-4">
              {visibleSuggestions.map((item) => {
                const decision = decisions[item.id] ?? 'pending';
                return (
                  <article
                    key={item.id}
                    data-testid={`sample-suggestion-${item.id}`}
                    className="space-y-3 border-2 border-ink bg-white p-4 shadow-sw-nested"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-xs font-bold uppercase tracking-wider text-ink">
                          {item.sectionLabel[language]}
                        </span>
                        {item.highRisk ? (
                          <span className="inline-flex items-center gap-1 border border-warning bg-warning-tint px-2 py-1 font-mono text-xs text-warning-text">
                            <Warning aria-hidden="true" className="size-4" />
                            {language === 'zh' ? '未在原经历中发现' : 'Unverified Claim'}
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 border border-success bg-success-tint px-2 py-1 font-mono text-xs text-success">
                            <ShieldCheck aria-hidden="true" className="size-4" />
                            {language === 'zh' ? '源自原经历' : 'Grounded in Source'}
                          </span>
                        )}
                      </div>
                      <span className="font-mono text-xs uppercase text-steel">
                        {decision === 'accepted'
                          ? language === 'zh'
                            ? '已接受'
                            : 'Accepted'
                          : decision === 'rejected'
                            ? language === 'zh'
                              ? '已拒绝'
                              : 'Rejected'
                            : language === 'zh'
                              ? '待审核'
                              : 'Pending'}
                      </span>
                    </div>

                    <p className="font-mono text-xs text-steel">{item.sourceLabel[language]}</p>

                    {item.riskNote && <Alert tone="warning">{item.riskNote[language]}</Alert>}

                    <div className="space-y-2 border border-ink bg-canvas p-3 text-sm">
                      <del className="block text-destructive line-through">
                        {item.originalValue[language]}
                      </del>
                      <ins className="block text-ink no-underline">
                        {item.proposedValue[language]}
                      </ins>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        type="button"
                        size="sm"
                        variant={decision === 'accepted' ? 'success' : 'outline'}
                        aria-pressed={decision === 'accepted'}
                        onClick={() => acceptSuggestion(item)}
                      >
                        <Check aria-hidden="true" className="size-4" />
                        {language === 'zh' ? '接受此段建议' : 'Accept Section'}
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        aria-pressed={decision === 'rejected'}
                        onClick={() => rejectSuggestion(item)}
                      >
                        <X aria-hidden="true" className="size-4" />
                        {language === 'zh' ? '拒绝（保留原文）' : 'Reject (Keep Original)'}
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() => deleteSuggestion(item)}
                      >
                        <Trash aria-hidden="true" className="size-4" />
                        {language === 'zh' ? '删除建议' : 'Delete Suggestion'}
                      </Button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>

        {/* Right column: Live editable fictional draft */}
        <section
          aria-label={language === 'zh' ? '可编辑的虚构简历草稿' : 'Editable Fictional Resume Draft'}
          className="space-y-4"
        >
          <div className="space-y-4 border-2 border-ink bg-white p-6 shadow-sw-nested">
            <div className="border-b border-ink pb-3">
              <h2 className="font-serif text-xl font-bold text-ink">{initial.name}</h2>
              <p className="font-mono text-xs text-steel">{initial.role}</p>
            </div>

            <div className="space-y-2">
              <Label htmlFor="sample-draft-summary">
                {language === 'zh' ? '个人简介（可随时手动修改）' : 'Summary (Editable Draft)'}
              </Label>
              <Textarea
                id="sample-draft-summary"
                rows={3}
                value={draft.summary}
                onChange={(e) => setDraft((prev) => ({ ...prev, summary: e.target.value }))}
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="sample-draft-experience">
                {language === 'zh'
                  ? '工作经历要点（可随时手动修改）'
                  : 'Work Experience Bullet (Editable Draft)'}
              </Label>
              <Textarea
                id="sample-draft-experience"
                rows={3}
                value={draft.experienceBullet}
                onChange={(e) =>
                  setDraft((prev) => ({ ...prev, experienceBullet: e.target.value }))
                }
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="sample-draft-skills">
                {language === 'zh' ? '技术技能（可随时手动修改）' : 'Technical Skills (Editable Draft)'}
              </Label>
              <Input
                id="sample-draft-skills"
                value={draft.skills}
                onChange={(e) => setDraft((prev) => ({ ...prev, skills: e.target.value }))}
              />
            </div>

            <div className="border-t border-panel-hover pt-4 text-xs text-steel">
              {language === 'zh'
                ? '此页面仅包含虚构示例数据，所有修改仅保留在当前预览中，不会保存到主电脑的个人简历库。准备好处理个人简历时，请返回工作台上传 PDF/DOCX 或启动简历向导。'
                : 'This preview uses fictional sample data only. Edits stay ephemeral inside this view and are never saved to your personal resume library. Return to the Dashboard whenever you are ready to upload your own PDF/DOCX or run the Resume Wizard.'}
            </div>
          </div>
        </section>
      </div>
    </PageFrame>
  );
}

export function SampleTailorPreview({ language }: SampleTailorPreviewProps) {
  const { t, locale } = useTranslations();
  const resolvedLanguage: 'en' | 'zh' = language ?? (locale === 'zh' ? 'zh' : 'en');
  return (
    <SampleTailorWorkspace
      key={resolvedLanguage}
      language={resolvedLanguage}
      backLabel={t('common.back')}
    />
  );
}
