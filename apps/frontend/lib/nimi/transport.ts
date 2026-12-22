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
  const callerSignal = options.signal;
  const signal = callerSignal ? AbortSignal.any([scope.signal, callerSignal]) : scope.signal;
  const endpoint = new URL(url, 'https://resume.local');
  if (endpoint.origin !== 'https://resume.local' || !endpoint.pathname.startsWith('/api/v1/')) {
    throw new Error('RESUME_OPERATION_UNAVAILABLE');
  }
  const pathAndQuery = `${endpoint.pathname}${endpoint.search}`;
  const targetUrl = desktopApiUrl
    ? `${desktopApiUrl}${pathAndQuery}`
    : `/api/resume/${pathAndQuery.slice('/api/v1/'.length)}`;
  try {
    return await window.fetch(targetUrl, { ...options, signal });
  } catch (error) {
    // Distinguish a dropped Nimi scope / tunnel disconnect from a caller abort or request timeout.
    if (scope.signal.aborted && !callerSignal?.aborted) {
      throw new Error('RESUME_SESSION_ENDED', { cause: error });
    }
    throw error;
  }
}
