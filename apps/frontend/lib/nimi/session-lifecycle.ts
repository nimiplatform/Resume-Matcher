import type {
  NimiAppScope,
  NimiAppSessionIssue,
  NimiAppSessionSnapshot,
  NimiScopeChangeReason,
} from '@nimiplatform/app-shell';

/**
 * Canonical revocation / source-pause reason codes from `@nimiplatform/app-shell@0.27.0`.
 */
export const REVOCATION_REASON_CODES: ReadonlySet<string> = new Set([
  'RUNTIME_CLIENT_SOURCE_PAUSED',
  'RUNTIME_CLIENT_NOT_ADMITTED',
  'SOURCE_NOT_ALLOWED',
  'RUNTIME_CLIENT_CONTEXT_INVALID',
  'PRIMARY_RUNTIME_BINDING_CHANGED',
  'RUNTIME_CLIENT_SOURCE_CHANGED',
]);

export type ResumeShellCarrier = 'desktop' | 'web';

export type ResumeSessionPhase =
  | 'checking'
  | 'guest'
  | 'pc-offline'
  | 'connecting'
  | 'connected'
  | 'reconnecting'
  | 'revoked';

export type ScopeChangeDetail = Readonly<{
  scope: NimiAppScope | null;
  viewKey: string | null;
  retained: boolean;
  reason: NimiScopeChangeReason;
}>;

export type ResumeSessionState = Readonly<{
  phase: ResumeSessionPhase;
  scope: NimiAppScope | null;
  viewKey: string | null;
  identityStatus: NimiAppSessionSnapshot['identity']['status'];
  userDisplayName: string | null;
  runtimeStatus: NimiAppSessionSnapshot['runtime']['status'];
  runtimeReason: 'manual-disconnect' | 'signed-out' | null;
  issue: NimiAppSessionIssue | null;
  revocationReasonCode: string | null;
  retained: boolean;
  shouldPurgePrivateCaches: boolean;
}>;

/**
 * Unified `viewKey` precedence required by `@nimiplatform/app-shell@0.27.0`:
 * `ev.detail.viewKey ?? snapshot?.webView?.viewKey ?? scope?.viewKey ?? null`.
 * Never compare `scope.viewKey` (`connection-*`) against `webView.viewKey` (`web-*-*`)
 * or `identity.viewKey` (`identity-*`).
 */
export function resolveNimiViewKey(
  snapshot: NimiAppSessionSnapshot | null | undefined,
  scope: NimiAppScope | null | undefined,
  eventViewKey?: string | null
): string | null {
  return eventViewKey ?? snapshot?.webView?.viewKey ?? scope?.viewKey ?? null;
}

export function isRevocationReasonCode(reasonCode: string | null | undefined): boolean {
  return Boolean(reasonCode && REVOCATION_REASON_CODES.has(reasonCode));
}

export function isExplicitSignedOutSnapshot(snapshot: NimiAppSessionSnapshot): boolean {
  return snapshot.runtime.status === 'disconnected' && snapshot.runtime.reason === 'signed-out';
}

export function isManualDisconnectSnapshot(snapshot: NimiAppSessionSnapshot): boolean {
  return (
    snapshot.runtime.status === 'disconnected' && snapshot.runtime.reason === 'manual-disconnect'
  );
}

export function createInitialSessionState(carrier: ResumeShellCarrier): ResumeSessionState {
  return Object.freeze({
    phase: carrier === 'desktop' ? 'connecting' : 'checking',
    scope: null,
    viewKey: null,
    identityStatus: 'checking',
    userDisplayName: null,
    runtimeStatus: 'disconnected',
    runtimeReason: null,
    issue: null,
    revocationReasonCode: null,
    retained: false,
    shouldPurgePrivateCaches: false,
  });
}

/**
 * Tracks `@nimiplatform/app-shell@0.27.0` session transitions consistently across
 * `nimi:ready`, `nimi:scope-change`, `nimi:state-change`, and `nimi:revoked`.
 */
export class ResumeSessionLifecycle {
  private readonly carrier: ResumeShellCarrier;
  private hadPrivateSession = false;
  private revokedLatch = false;
  private revocationReasonCode: string | null = null;
  private previousIdentityStatus: NimiAppSessionSnapshot['identity']['status'] | null = null;
  private state: ResumeSessionState;

  constructor(carrier: ResumeShellCarrier) {
    this.carrier = carrier;
    this.state = createInitialSessionState(carrier);
  }

  get current(): ResumeSessionState {
    return this.state;
  }

  handleRevoked(
    snapshot: NimiAppSessionSnapshot | null | undefined,
    reasonCode?: string
  ): ResumeSessionState {
    const resolvedReason =
      reasonCode ??
      snapshot?.issue?.reasonCode ??
      this.revocationReasonCode ??
      'RUNTIME_CLIENT_SOURCE_PAUSED';
    this.revokedLatch = true;
    this.revocationReasonCode = resolvedReason;
    this.hadPrivateSession = false;
    if (snapshot) {
      this.previousIdentityStatus = snapshot.identity.status;
    }
    this.state = Object.freeze({
      phase: 'revoked',
      scope: null,
      viewKey: null,
      identityStatus: snapshot?.identity.status ?? this.state.identityStatus,
      userDisplayName:
        snapshot?.identity.status === 'signed-in' ? (snapshot.identity.user?.displayName ?? null) : null,
      runtimeStatus: snapshot?.runtime.status ?? 'disconnected',
      runtimeReason:
        snapshot?.runtime.status === 'disconnected' || snapshot?.runtime.status === 'unavailable'
          ? (snapshot.runtime.reason ?? null)
          : null,
      issue: snapshot?.issue ?? this.state.issue,
      revocationReasonCode: resolvedReason,
      retained: false,
      shouldPurgePrivateCaches: true,
    });
    return this.state;
  }

  applySnapshot(
    snapshot: NimiAppSessionSnapshot,
    scopeChange?: ScopeChangeDetail
  ): ResumeSessionState {
    const issueReason = snapshot.issue?.reasonCode ?? null;
    const runtimeReason =
      snapshot.runtime.status === 'disconnected' || snapshot.runtime.status === 'unavailable'
        ? (snapshot.runtime.reason ?? null)
        : null;
    const userDisplayName =
      snapshot.identity.status === 'signed-in' ? (snapshot.identity.user?.displayName ?? null) : null;

    const explicitSignedOut = isExplicitSignedOutSnapshot(snapshot);
    const manualDisconnect =
      isManualDisconnectSnapshot(snapshot) || scopeChange?.reason === 'manual-disconnect';
    const revokedNow =
      snapshot.pendingRevocation ||
      isRevocationReasonCode(issueReason) ||
      scopeChange?.reason === 'revoked';

    const previousIdentity = this.previousIdentityStatus;
    this.previousIdentityStatus = snapshot.identity.status;

    // 1. Revocation-first: pendingRevocation, canonical 6 reason codes, or scope-change revoked.
    if (revokedNow) {
      const resolvedReason =
        issueReason ?? this.revocationReasonCode ?? 'RUNTIME_CLIENT_SOURCE_PAUSED';
      this.revokedLatch = true;
      this.revocationReasonCode = resolvedReason;
      this.hadPrivateSession = false;
      this.state = Object.freeze({
        phase: 'revoked',
        scope: null,
        viewKey: null,
        identityStatus: snapshot.identity.status,
        userDisplayName,
        runtimeStatus: snapshot.runtime.status,
        runtimeReason,
        issue: snapshot.issue,
        revocationReasonCode: resolvedReason,
        retained: false,
        shouldPurgePrivateCaches: true,
      });
      return this.state;
    }

    // 2. Explicit signed-out (including `nimi:state-change`-only explicit `signed-out` after
    // `manual-disconnect` or `revoked`): clear revocation latch and purge private caches.
    if (explicitSignedOut) {
      this.revokedLatch = false;
      this.revocationReasonCode = null;
      this.hadPrivateSession = false;
      this.state = Object.freeze({
        phase: this.carrier === 'desktop' ? 'pc-offline' : 'guest',
        scope: null,
        viewKey: null,
        identityStatus: snapshot.identity.status,
        userDisplayName: null,
        runtimeStatus: snapshot.runtime.status,
        runtimeReason,
        issue: snapshot.issue,
        revocationReasonCode: null,
        retained: false,
        shouldPurgePrivateCaches: true,
      });
      return this.state;
    }

    // 3. Unexpected sign-out while a private session was active (or already latched):
    // latch revocation across unexpected sign-out so stale views never resurrect.
    if (snapshot.identity.status === 'signed-out' && (this.hadPrivateSession || this.revokedLatch)) {
      const resolvedReason =
        issueReason ?? this.revocationReasonCode ?? 'RUNTIME_CLIENT_CONTEXT_INVALID';
      this.revokedLatch = true;
      this.revocationReasonCode = resolvedReason;
      this.hadPrivateSession = false;
      this.state = Object.freeze({
        phase: 'revoked',
        scope: null,
        viewKey: null,
        identityStatus: snapshot.identity.status,
        userDisplayName: null,
        runtimeStatus: snapshot.runtime.status,
        runtimeReason,
        issue: snapshot.issue,
        revocationReasonCode: resolvedReason,
        retained: false,
        shouldPurgePrivateCaches: true,
      });
      return this.state;
    }

    // 4. Keep revocation latched until a fresh clean signed-in connection or fresh sign-in occurs.
    if (this.revokedLatch) {
      const cleanRecovery =
        snapshot.identity.status === 'signed-in' &&
        !snapshot.pendingRevocation &&
        !isRevocationReasonCode(issueReason) &&
        (snapshot.runtime.status === 'connected' ||
          (previousIdentity !== null && previousIdentity !== 'signed-in'));
      if (!cleanRecovery) {
        this.state = Object.freeze({
          phase: 'revoked',
          scope: null,
          viewKey: null,
          identityStatus: snapshot.identity.status,
          userDisplayName,
          runtimeStatus: snapshot.runtime.status,
          runtimeReason,
          issue: snapshot.issue,
          revocationReasonCode: this.revocationReasonCode,
          retained: false,
          shouldPurgePrivateCaches: false,
        });
        return this.state;
      }
      this.revokedLatch = false;
      this.revocationReasonCode = null;
    }

    // 5. Initial checking state.
    if (snapshot.identity.status === 'checking') {
      this.state = Object.freeze({
        phase: this.carrier === 'desktop' ? 'connecting' : 'checking',
        scope: null,
        viewKey: null,
        identityStatus: snapshot.identity.status,
        userDisplayName: null,
        runtimeStatus: snapshot.runtime.status,
        runtimeReason,
        issue: snapshot.issue,
        revocationReasonCode: null,
        retained: false,
        shouldPurgePrivateCaches: false,
      });
      return this.state;
    }

    // 6. Cleanly signed-out / unavailable (never had private session, or already signed out cleanly).
    if (snapshot.identity.status !== 'signed-in') {
      this.state = Object.freeze({
        phase: this.carrier === 'desktop' ? 'pc-offline' : 'guest',
        scope: null,
        viewKey: null,
        identityStatus: snapshot.identity.status,
        userDisplayName: null,
        runtimeStatus: snapshot.runtime.status,
        runtimeReason,
        issue: snapshot.issue,
        revocationReasonCode: null,
        retained: false,
        shouldPurgePrivateCaches: scopeChange?.reason === 'signed-out',
      });
      return this.state;
    }

    // 7. Signed-in state.
    if (manualDisconnect) {
      this.state = Object.freeze({
        phase: 'pc-offline',
        scope: null,
        viewKey: null,
        identityStatus: snapshot.identity.status,
        userDisplayName,
        runtimeStatus: snapshot.runtime.status,
        runtimeReason,
        issue: snapshot.issue,
        revocationReasonCode: null,
        retained: false,
        shouldPurgePrivateCaches: false,
      });
      return this.state;
    }

    const candidateScope =
      scopeChange !== undefined
        ? scopeChange.scope
        : snapshot.runtime.status === 'connected'
          ? snapshot.runtime.scope
          : (snapshot.webView?.scope ?? null);
    const liveScope =
      candidateScope && !candidateScope.signal.aborted ? candidateScope : null;

    if (liveScope !== null) {
      this.hadPrivateSession = true;
      const viewKey = resolveNimiViewKey(snapshot, liveScope, scopeChange?.viewKey);
      this.state = Object.freeze({
        phase: 'connected',
        scope: liveScope,
        viewKey,
        identityStatus: snapshot.identity.status,
        userDisplayName,
        runtimeStatus: snapshot.runtime.status,
        runtimeReason: null,
        issue: snapshot.issue,
        revocationReasonCode: null,
        retained: false,
        shouldPurgePrivateCaches: false,
      });
      return this.state;
    }

    // Signed-in without a live scope: distinguish retained webView (transient disconnect)
    // vs connecting/recovering vs PC offline / unavailable.
    if (this.carrier === 'web') {
      const canRetainWebView =
        snapshot.webView !== null &&
        snapshot.runtime.status !== 'unavailable' &&
        !snapshot.issue &&
        (scopeChange ? scopeChange.retained : true);

      if (canRetainWebView) {
        const viewKey = resolveNimiViewKey(snapshot, null, scopeChange?.viewKey);
        this.state = Object.freeze({
          phase: 'reconnecting',
          scope: null,
          viewKey,
          identityStatus: snapshot.identity.status,
          userDisplayName,
          runtimeStatus: snapshot.runtime.status,
          runtimeReason,
          issue: snapshot.issue,
          revocationReasonCode: null,
          retained: true,
          shouldPurgePrivateCaches: false,
        });
        return this.state;
      }
    }

    if (snapshot.runtime.status === 'connecting' || snapshot.runtime.status === 'recovering') {
      this.state = Object.freeze({
        phase: 'connecting',
        scope: null,
        viewKey: null,
        identityStatus: snapshot.identity.status,
        userDisplayName,
        runtimeStatus: snapshot.runtime.status,
        runtimeReason,
        issue: snapshot.issue,
        revocationReasonCode: null,
        retained: false,
        shouldPurgePrivateCaches: false,
      });
      return this.state;
    }

    this.state = Object.freeze({
      phase: 'pc-offline',
      scope: null,
      viewKey: null,
      identityStatus: snapshot.identity.status,
      userDisplayName,
      runtimeStatus: snapshot.runtime.status,
      runtimeReason,
      issue: snapshot.issue,
      revocationReasonCode: null,
      retained: false,
      shouldPurgePrivateCaches: false,
    });
    return this.state;
  }
}
