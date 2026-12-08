'use client';
import type { NimiAppScope } from '@nimiplatform/app-shell';

let activeScope: NimiAppScope | null = null;
let desktopApiUrl: string | null = null;

/** Bind the active Nimi scope and optional desktop loopback API base URL. */
export function bindResumeScope(scope: NimiAppScope | null, apiUrl: string | null = null): void {
  activeScope = scope;
  desktopApiUrl = apiUrl ? apiUrl.replace(/\/+$/u, '') : null;
}

function requireScope(): NimiAppScope {
  if (!activeScope || activeScope.signal.aborted) {
    throw new Error('RESUME_SESSION_ENDED');
  }
  return activeScope;
}

/**
 * Same App business API on native desktop (direct loopback with Electron-injected
 * X-Resume-Process) and hosted web (same-origin /api/resume/* routed by shell-preload.js
 * over pc-app-tunnel).
 */
export async function resumeFetch(url: string, options: RequestInit = {}): Promise<Response> {
  const scope = requireScope();
  const signal = options.signal
    ? AbortSignal.any([scope.signal, options.signal])
    : scope.signal;
  const endpoint = new URL(url, 'https://resume.local');
  if (endpoint.origin !== 'https://resume.local' || !endpoint.pathname.startsWith('/api/v1/')) {
    throw new Error('RESUME_OPERATION_UNAVAILABLE');
  }
  const pathAndQuery = `${endpoint.pathname}${endpoint.search}`;
  if (desktopApiUrl) {
    return window.fetch(`${desktopApiUrl}${pathAndQuery}`, { ...options, signal });
  }
  const rewrittenUrl = `/api/resume/${pathAndQuery.slice('/api/v1/'.length)}`;
  return window.fetch(rewrittenUrl, { ...options, signal });
}
