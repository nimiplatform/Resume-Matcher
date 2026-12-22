import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NimiAppScope, NimiAppSessionSnapshot } from '@nimiplatform/app-shell';
import {
  ResumeSessionLifecycle,
  resolveNimiViewKey,
} from '@/lib/nimi/session-lifecycle';
import {
  clearDraftWorkspace,
  selectDraftWorkspace,
  workspaceKey,
} from '@/lib/nimi/draft-scope';
import { bindResumeScope, resumeFetch } from '@/lib/nimi/transport';

function makeScope(viewKey: string): { scope: NimiAppScope; controller: AbortController } {
  const controller = new AbortController();
  const scope = {
    client: {} as NimiAppScope['client'],
    features: { modelSettings: true } as NimiAppScope['features'],
    signal: controller.signal,
    viewKey,
  } as NimiAppScope;
  return { scope, controller };
}

function makeSnapshot(
  overrides: Partial<NimiAppSessionSnapshot> = {}
): NimiAppSessionSnapshot {
  return {
    webView: null,
    pendingRevocation: false,
    identity: { status: 'signed-out' },
    runtime: { status: 'disconnected' },
    busy: 'none',
    issue: null,
    revoked: false,
    view: null,
    ...overrides,
  };
}

function signedInIdentity(displayName = 'Robin Vale') {
  return {
    status: 'signed-in' as const,
    user: { displayName, accountId: 'acct-1' },
    viewKey: 'identity-acct-1',
    signal: new AbortController().signal,
  };
}

describe('Nimi 0.27.0 session lifecycle & viewKey precedence', () => {
  beforeEach(() => {
    localStorage.clear();
    clearDraftWorkspace({ purgeStorage: true });
    bindResumeScope(null, null);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    bindResumeScope(null, null);
  });

  it('enforces unified viewKey precedence without comparing scope.viewKey to view.viewKey or identity.viewKey', () => {
    const { scope } = makeScope('connection-9');
    const snap = makeSnapshot({
      webView: null,
      pendingRevocation: false,
      revoked: false,
      identity: signedInIdentity(),
      runtime: { status: 'connected', scope },
      view: { viewKey: 'web-acct-1-view-1', scope },
    });

    expect(resolveNimiViewKey(snap, scope, 'web-event-override')).toBe('web-event-override');
    expect(resolveNimiViewKey(snap, scope, null)).toBe('web-acct-1-view-1');
    expect(resolveNimiViewKey({ ...snap, view: null }, scope, null)).toBe('connection-9');
    expect(resolveNimiViewKey({ ...snap, view: null }, null, null)).toBeNull();
  });

  it('keeps Desktop (scope-backed view) identical across nimi:scope-change and same-tick nimi:state-change', () => {
    const lifecycle = new ResumeSessionLifecycle('desktop');
    const { scope } = makeScope('connection-desktop-1');
    const snap = makeSnapshot({
      webView: null,
      pendingRevocation: false,
      revoked: false,
      identity: signedInIdentity('Desktop User'),
      runtime: { status: 'connected', scope },
      view: { viewKey: scope.viewKey, scope },
    });

    const fromScopeEvent = lifecycle.applySnapshot(snap, {
      scope,
      viewKey: scope.viewKey,
      retained: false,
      reason: 'connected',
    });
    const fromStateEvent = lifecycle.applySnapshot(snap);

    expect(fromScopeEvent.phase).toBe('connected');
    expect(fromScopeEvent.viewKey).toBe('connection-desktop-1');
    expect(fromStateEvent.phase).toBe('connected');
    expect(fromStateEvent.viewKey).toBe('connection-desktop-1');
    expect(fromStateEvent.scope).toBe(fromScopeEvent.scope);
  });

  it('distinguishes signed-out vs signed-in-but-PC-offline vs transient-disconnect retained view', () => {
    const lifecycle = new ResumeSessionLifecycle('web');

    // Cold visit: signed out -> auth-required signed-out phase (no guest track)
    const signedOut = lifecycle.applySnapshot(makeSnapshot());
    expect(signedOut.phase).toBe('signed-out');
    expect(signedOut.scope).toBeNull();
    expect(signedOut.viewKey).toBeNull();

    // Signed in, PC offline (no view, disconnected) -> pc-offline (NOT signed-out!)
    const offline = lifecycle.applySnapshot(
      makeSnapshot({
        webView: null,
        pendingRevocation: false,
        revoked: false,
        identity: signedInIdentity('Robin Vale'),
        runtime: { status: 'disconnected' },
        view: null,
      })
    );
    expect(offline.phase).toBe('pc-offline');
    expect(offline.identityStatus).toBe('signed-in');
    expect(offline.userDisplayName).toBe('Robin Vale');

    // Connected -> mounted workspace under view.viewKey
    const { scope: s1 } = makeScope('connection-1');
    const connected = lifecycle.applySnapshot(
      makeSnapshot({
        webView: null,
        pendingRevocation: false,
        revoked: false,
        identity: signedInIdentity('Robin Vale'),
        runtime: { status: 'connected', scope: s1 },
        view: { viewKey: 'web-session-1', scope: s1 },
      })
    );
    expect(connected.phase).toBe('connected');
    expect(connected.viewKey).toBe('web-session-1');

    // Transient disconnect -> retained view stays mounted, scope becomes null, no cache purge
    const transient = lifecycle.applySnapshot(
      makeSnapshot({
        webView: null,
        pendingRevocation: false,
        revoked: false,
        identity: signedInIdentity('Robin Vale'),
        runtime: { status: 'recovering' },
        view: { viewKey: 'web-session-1', scope: null },
      }),
      {
        scope: null,
        viewKey: 'web-session-1',
        retained: true,
        reason: 'transient-disconnect',
      }
    );
    expect(transient.phase).toBe('reconnecting');
    expect(transient.retained).toBe(true);
    expect(transient.viewKey).toBe('web-session-1');
    expect(transient.scope).toBeNull();
    expect(transient.shouldPurgePrivateCaches).toBe(false);

    const retainedView = { viewKey: 'web-session-1', scope: null };
    const offlineWithIssue = lifecycle.applySnapshot(
      makeSnapshot({
        identity: signedInIdentity('Robin Vale'),
        runtime: { status: 'disconnected' },
        view: retainedView,
        webView: retainedView,
        revoked: false,
        issue: { area: 'runtime', reasonCode: 'DIRECT_CONNECTION_UNAVAILABLE', message: 'PC offline' },
      })
    );
    expect(offlineWithIssue.phase).toBe('reconnecting');
    expect(offlineWithIssue.viewKey).toBe('web-session-1');
    expect(offlineWithIssue.retained).toBe(true);
    expect(offlineWithIssue.scope).toBeNull();
    expect(offlineWithIssue.shouldPurgePrivateCaches).toBe(false);
  });

  it.each(['SHELL_ACCESS_REVOKED'])(
    'honors the Shell revocation flag even for an unknown issue %s and latches across unexpected sign-out',
    (reasonCode) => {
      const lifecycle = new ResumeSessionLifecycle('web');
      const { scope } = makeScope('connection-1');
      lifecycle.applySnapshot(
        makeSnapshot({
          webView: null,
          pendingRevocation: false,
          revoked: false,
          identity: signedInIdentity(),
          runtime: { status: 'connected', scope },
          view: { viewKey: 'web-1', scope },
        })
      );

      const revoked = lifecycle.applySnapshot(
        makeSnapshot({
          revoked: true,
          webView: null,
          pendingRevocation: false,
          identity: signedInIdentity(),
          runtime: { status: 'disconnected' },
          issue: { area: 'runtime', message: 'Revoked', reasonCode },
          view: { viewKey: 'web-1', scope: null },
        })
      );
      expect(revoked.phase).toBe('revoked');
      expect(revoked.revocationReasonCode).toBe(reasonCode);
      expect(revoked.scope).toBeNull();
      expect(revoked.viewKey).toBeNull();
      expect(revoked.shouldPurgePrivateCaches).toBe(true);

      // Unexpected sign-out (without runtime.reason === 'signed-out') stays latched as revoked!
      const unexpectedSignOut = lifecycle.applySnapshot(
        makeSnapshot({
          webView: null,
          pendingRevocation: false,
          revoked: false,
          identity: { status: 'signed-out' },
          runtime: { status: 'disconnected' },
          issue: null,
          view: null,
        })
      );
      expect(unexpectedSignOut.phase).toBe('revoked');
      expect(unexpectedSignOut.viewKey).toBeNull();
    }
  );

  it('latches revoked and clears latch + private caches on nimi:state-change-only explicit signed-out', () => {
    const lifecycle = new ResumeSessionLifecycle('web');
    const { scope } = makeScope('connection-1');
    lifecycle.applySnapshot(
      makeSnapshot({
        webView: null,
        pendingRevocation: false,
        revoked: false,
        identity: signedInIdentity(),
        runtime: { status: 'connected', scope },
        view: { viewKey: 'web-1', scope },
      })
    );

    const pending = lifecycle.applySnapshot(
      makeSnapshot({
        webView: null,
        pendingRevocation: false,
        identity: signedInIdentity(),
        runtime: { status: 'connected', scope },
        revoked: true,
        view: { viewKey: 'web-1', scope },
      })
    );
    expect(pending.phase).toBe('revoked');
    expect(pending.scope).toBeNull();
    expect(pending.shouldPurgePrivateCaches).toBe(true);

    // Explicit signed-out via nimi:state-change only (no scope-change) clears latch and purges caches!
    const explicitSignOut = lifecycle.applySnapshot(
      makeSnapshot({
        webView: null,
        pendingRevocation: false,
        identity: { status: 'signed-out' },
        runtime: { status: 'disconnected', reason: 'signed-out' },
        revoked: false,
        issue: null,
        view: null,
      })
    );
    expect(explicitSignOut.phase).toBe('signed-out');
    expect(explicitSignOut.revocationReasonCode).toBeNull();
    expect(explicitSignOut.shouldPurgePrivateCaches).toBe(true);
  });

  it('clears private caches on nimi:state-change-only explicit signed-out after manual-disconnect', () => {
    const lifecycle = new ResumeSessionLifecycle('web');
    const { scope } = makeScope('connection-1');
    lifecycle.applySnapshot(
      makeSnapshot({
        webView: null,
        pendingRevocation: false,
        revoked: false,
        identity: signedInIdentity(),
        runtime: { status: 'connected', scope },
        view: { viewKey: 'web-1', scope },
      })
    );

    const manual = lifecycle.applySnapshot(
      makeSnapshot({
        webView: null,
        pendingRevocation: false,
        revoked: false,
        identity: signedInIdentity(),
        runtime: { status: 'disconnected', reason: 'manual-disconnect' },
        view: null,
      }),
      {
        scope: null,
        viewKey: null,
        retained: false,
        reason: 'manual-disconnect',
      }
    );
    expect(manual.phase).toBe('pc-offline');
    expect(manual.shouldPurgePrivateCaches).toBe(false);

    // Scope is already null, so only nimi:state-change fires when user signs out.
    const signedOut = lifecycle.applySnapshot(
      makeSnapshot({
        webView: null,
        pendingRevocation: false,
        revoked: false,
        identity: { status: 'signed-out' },
        runtime: { status: 'disconnected', reason: 'signed-out' },
        view: null,
      })
    );
    expect(signedOut.phase).toBe('signed-out');
    expect(signedOut.shouldPurgePrivateCaches).toBe(true);
  });

  it('purges workspace-scoped localStorage drafts on clearDraftWorkspace({ purgeStorage: true })', () => {
    selectDraftWorkspace('11111111-2222-3333-4444-555555555555');
    localStorage.setItem(workspaceKey('tailor-job-draft'), 'Private JD');
    localStorage.setItem(workspaceKey('master_resume_id'), 'master-1');
    localStorage.setItem('unrelated-pref', 'keep');

    clearDraftWorkspace({ purgeStorage: false });
    expect(
      localStorage.getItem('resume-workspace:11111111-2222-3333-4444-555555555555:tailor-job-draft')
    ).toBe('Private JD');

    clearDraftWorkspace({ purgeStorage: true });
    expect(
      localStorage.getItem('resume-workspace:11111111-2222-3333-4444-555555555555:tailor-job-draft')
    ).toBeNull();
    expect(
      localStorage.getItem('resume-workspace:11111111-2222-3333-4444-555555555555:master_resume_id')
    ).toBeNull();
    expect(localStorage.getItem('unrelated-pref')).toBe('keep');
  });

  it('maps aborted Nimi scope signals to RESUME_SESSION_ENDED instead of a timeout error', async () => {
    const { scope, controller } = makeScope('connection-1');
    bindResumeScope(scope, null);

    vi.spyOn(window, 'fetch').mockImplementation(
      (_input, init) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            reject(new DOMException('The operation was aborted.', 'AbortError'));
          });
        })
    );

    const request = resumeFetch('/api/v1/resumes/improve/preview', { method: 'POST' });
    controller.abort();
    await expect(request).rejects.toThrow('RESUME_SESSION_ENDED');
  });
});
