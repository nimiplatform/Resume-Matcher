import { createContext, useContext, useEffect } from 'react';
import { waitForNimiShell, type NimiAppScope } from '@nimiplatform/app-shell';
import { useStatusCache } from '@/lib/context/status-cache';
import { useTranslations } from '@/lib/i18n';
import { ResumeConnection } from './connection';

export const ResumeScope = createContext<NimiAppScope | null>(null);

export function ResumeModels() {
  const scope = useContext(ResumeScope);
  const connection = useContext(ResumeConnection);
  const { locale } = useTranslations();
  const { refreshStatus } = useStatusCache();

  useEffect(() => {
    if (!scope) return;
    const controller = new AbortController();
    let cleanup: (() => void) | null = null;

    void waitForNimiShell({ signal: controller.signal })
      .then((shell) => {
        if (controller.signal.aborted) return;
        const onSlotChange = () => {
          void refreshStatus();
        };
        shell.addEventListener('nimi:slot-change', onSlotChange);
        cleanup = () => {
          shell.removeEventListener('nimi:slot-change', onSlotChange);
        };
      })
      .catch(() => undefined);

    return () => {
      controller.abort();
      cleanup?.();
    };
  }, [scope, refreshStatus]);

  if (!scope) return null;

  return (
    <section className="border border-ink bg-white p-4 shadow-sw-nested space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="font-mono text-xs font-bold uppercase tracking-wider text-ink-soft">
            {locale === 'zh' ? 'Nimi 文本模型' : 'Nimi Text Model'}
          </p>
          <p className="text-sm text-ink-soft">
            {locale === 'zh'
              ? '用于简历解析、岗位定制、写作检查、求职信与面试准备。'
              : 'Used for resume parsing, tailoring, writing checks, cover letters and interview prep.'}
          </p>
        </div>
        <nimi-model-pill slot-id="main" />
      </div>
      {connection !== 'desktop' && (
        <p className="text-sm text-ink-soft">
          {locale === 'zh'
            ? '同一 Nimi 账号在网页版和桌面版共用 Resume Matcher 的默认文本模型，可在任一端设置。解析和定制在主电脑上运行。'
            : 'The web and desktop apps share a default text model for your Nimi account. Choose it in either app. Your primary PC runs parsing and tailoring.'}
        </p>
      )}
    </section>
  );
}
