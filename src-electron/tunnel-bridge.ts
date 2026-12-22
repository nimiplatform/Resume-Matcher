import http, { type IncomingHttpHeaders, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Duplex } from 'node:stream';
import {
  REMOTE_TUNNEL_STREAM_KIND,
  matchTunnelRoute,
  type RemoteTunnelRouteRule,
} from '@nimiplatform/kit/shell/electron/main';

export type ManifestTunnelRouteEntry = Readonly<{
  path: string;
  methods: readonly string[];
  kind: 'http';
}>;

/**
 * Canonical pc-app-tunnel route allowlist for Resume Matcher.
 * Must stay 1:1 with `remote_access.routes` in `nimi.app.yaml`.
 * Incoming `/api/resume/...` paths are rewritten to FastAPI's `/api/v1/...`
 * prefix on the loopback worker after allowlist verification.
 */
export const RESUME_MANIFEST_TUNNEL_ROUTES: readonly ManifestTunnelRouteEntry[] = Object.freeze([
  { path: '/api/resume/workspace', methods: ['GET'], kind: 'http' },
  { path: '/api/resume/resumes/improve/preview', methods: ['POST'], kind: 'http' },
  { path: '/api/resume/resumes/improve/apply-keywords', methods: ['POST'], kind: 'http' },
  { path: '/api/resume/resumes/improve/confirm', methods: ['POST'], kind: 'http' },
  { path: '/api/resume/config/features', methods: ['GET', 'PUT'], kind: 'http' },
  { path: '/api/resume/config/language', methods: ['GET', 'PUT'], kind: 'http' },
  { path: '/api/resume/config/prompts', methods: ['GET', 'PUT'], kind: 'http' },
  { path: '/api/resume/config/feature-prompts', methods: ['GET', 'PUT'], kind: 'http' },
  { path: '/api/resume/config/reset', methods: ['POST'], kind: 'http' },
  { path: '/api/resume/resumes/upload', methods: ['POST'], kind: 'http' },
  { path: '/api/resume/resumes/list', methods: ['GET'], kind: 'http' },
  { path: '/api/resume/resumes/improve', methods: ['POST'], kind: 'http' },
  { path: '/api/resume/jobs/upload', methods: ['POST'], kind: 'http' },
  { path: '/api/resume/jobs/parse-metadata', methods: ['POST'], kind: 'http' },
  { path: '/api/resume/jobs/queue', methods: ['GET', 'POST', 'DELETE'], kind: 'http' },
  { path: '/api/resume/enrichment/enhance', methods: ['POST'], kind: 'http' },
  { path: '/api/resume/enrichment/regenerate', methods: ['POST'], kind: 'http' },
  { path: '/api/resume/applications/bulk', methods: ['PATCH'], kind: 'http' },
  { path: '/api/resume/applications/bulk-delete', methods: ['POST'], kind: 'http' },
  { path: '/api/resume/resume-wizard/turn', methods: ['POST'], kind: 'http' },
  { path: '/api/resume/resume-wizard/finalize', methods: ['POST'], kind: 'http' },
  { path: '/api/resume/ats/parse-check', methods: ['POST'], kind: 'http' },
  { path: '/api/resume/writing/check', methods: ['POST'], kind: 'http' },
  { path: '/api/resume/writing/improve', methods: ['POST'], kind: 'http' },
  { path: '/api/resume/health', methods: ['GET'], kind: 'http' },
  { path: '/api/resume/status', methods: ['GET'], kind: 'http' },
  { path: '/api/resume/resumes', methods: ['GET'], kind: 'http' },
  { path: '/api/resume/applications', methods: ['GET', 'POST'], kind: 'http' },
  { path: '/api/resume/resumes/improve/progress/:progress_id', methods: ['GET'], kind: 'http' },
  { path: '/api/resume/resumes/:resume_id/cover-letter/pdf', methods: ['GET'], kind: 'http' },
  { path: '/api/resume/resumes/:resume_id/pdf', methods: ['GET'], kind: 'http' },
  { path: '/api/resume/resumes/:resume_id/retry-processing', methods: ['POST'], kind: 'http' },
  { path: '/api/resume/resumes/:resume_id/cover-letter', methods: ['PATCH'], kind: 'http' },
  { path: '/api/resume/resumes/:resume_id/outreach-message', methods: ['PATCH'], kind: 'http' },
  { path: '/api/resume/resumes/:resume_id/title', methods: ['PATCH'], kind: 'http' },
  { path: '/api/resume/resumes/:resume_id/template-settings', methods: ['PATCH'], kind: 'http' },
  { path: '/api/resume/resumes/:resume_id/default', methods: ['POST'], kind: 'http' },
  { path: '/api/resume/resumes/:resume_id/duplicate', methods: ['POST'], kind: 'http' },
  { path: '/api/resume/resumes/:resume_id/generate-cover-letter', methods: ['POST'], kind: 'http' },
  { path: '/api/resume/resumes/:resume_id/generate-outreach', methods: ['POST'], kind: 'http' },
  { path: '/api/resume/resumes/:resume_id/generate-interview-prep', methods: ['POST'], kind: 'http' },
  { path: '/api/resume/resumes/:resume_id/ats-score', methods: ['GET', 'POST'], kind: 'http' },
  { path: '/api/resume/resumes/:resume_id/job-description', methods: ['GET'], kind: 'http' },
  { path: '/api/resume/jobs/queue/:item_id', methods: ['DELETE'], kind: 'http' },
  { path: '/api/resume/enrichment/analyze/:resume_id', methods: ['POST'], kind: 'http' },
  { path: '/api/resume/enrichment/apply/:resume_id', methods: ['POST'], kind: 'http' },
  { path: '/api/resume/enrichment/apply-regenerated/:resume_id', methods: ['POST'], kind: 'http' },
  { path: '/api/resume/applications/:application_id/follow-up', methods: ['POST'], kind: 'http' },
  { path: '/api/resume/resumes/:resume_id/parse-check', methods: ['POST'], kind: 'http' },
  { path: '/api/resume/resumes/:resume_id', methods: ['PATCH', 'DELETE'], kind: 'http' },
  { path: '/api/resume/jobs/:job_id', methods: ['GET'], kind: 'http' },
  { path: '/api/resume/applications/:application_id', methods: ['GET', 'PATCH', 'DELETE'], kind: 'http' },
]);

export const RESUME_TUNNEL_ROUTES: readonly RemoteTunnelRouteRule[] = Object.freeze(
  RESUME_MANIFEST_TUNNEL_ROUTES.map((entry) => Object.freeze({
    path: entry.path,
    methods: Object.freeze([...entry.methods]),
    websocket: false,
  })),
);

export type TunnelAuthForwarder = Readonly<{
  baseUrl: string;
  close: () => Promise<void>;
}>;

const TUNNEL_PREFIX = '/api/resume/';
const WORKER_PREFIX = '/api/v1/';
const REJECTED_BROWSER_HEADERS = new Set(['origin', 'referer', 'cookie', 'authorization']);

function isLoopbackAddress(remoteAddress: string | undefined): boolean {
  return remoteAddress === '127.0.0.1' || remoteAddress === '::ffff:127.0.0.1';
}

function hasForbiddenBrowserHeader(headers: IncomingHttpHeaders): boolean {
  for (const key of Object.keys(headers)) {
    const lower = key.toLowerCase();
    if (REJECTED_BROWSER_HEADERS.has(lower) || lower.startsWith('sec-fetch-')) {
      return true;
    }
  }
  return false;
}

function buildForwardedHeaders(
  incoming: IncomingHttpHeaders,
  targetHost: string,
  token: string,
): Record<string, string | string[]> {
  const out: Record<string, string | string[]> = {};
  for (const [rawKey, value] of Object.entries(incoming)) {
    if (value === undefined) continue;
    const key = rawKey.toLowerCase();
    if (
      key === 'x-resume-process'
      || key === 'host'
      || REJECTED_BROWSER_HEADERS.has(key)
      || key === 'connection'
      || key === 'upgrade'
      || key === 'keep-alive'
    ) {
      continue;
    }
    out[key] = value;
  }
  out.host = targetHost;
  out['x-resume-process'] = token;
  return out;
}

/**
 * Localhost-only reverse proxy used exclusively as the `baseUrl` target of Kit's
 * `startLocalAppTunnel()`. It enforces the exact `/api/resume/...` route allowlist,
 * rejects browser CSRF headers, rewrites `/api/resume/` -> `/api/v1/`, and injects
 * the private per-session `X-Resume-Process` header for the Python worker.
 */
export async function createTunnelAuthForwarder(options: {
  readonly targetOrigin: string;
  readonly token: string;
  readonly routes?: readonly RemoteTunnelRouteRule[];
}): Promise<TunnelAuthForwarder> {
  const target = new URL(options.targetOrigin);
  if (target.protocol !== 'http:' || target.hostname !== '127.0.0.1' || !target.port) {
    throw new Error('Tunnel auth forwarder targetOrigin must be http://127.0.0.1:<port>');
  }
  const routes = options.routes ?? RESUME_TUNNEL_ROUTES;
  const targetPort = Number(target.port);
  const targetHost = target.host;
  let boundHost = '';
  let closed = false;
  const activeUpstreamRequests = new Set<http.ClientRequest>();

  const isAuthorizedTunnelRequest = (req: IncomingMessage): boolean => {
    if (closed) return false;
    if (!isLoopbackAddress(req.socket.remoteAddress)) return false;
    if (!boundHost || req.headers.host !== boundHost) return false;
    if (hasForbiddenBrowserHeader(req.headers)) return false;
    const method = (req.method ?? 'GET').toUpperCase();
    const pathAndQuery = req.url ?? '';
    if (!pathAndQuery.startsWith(TUNNEL_PREFIX)) return false;
    return matchTunnelRoute(routes, REMOTE_TUNNEL_STREAM_KIND.HTTP, method, pathAndQuery);
  };

  const server: Server = http.createServer((req: IncomingMessage, res: ServerResponse) => {
    if (!isAuthorizedTunnelRequest(req)) {
      res.writeHead(403, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
      res.end(JSON.stringify({ error: 'Route forbidden by Nimi tunnel allowlist.' }));
      return;
    }

    const rawUrl = req.url ?? '';
    const upstreamPath = `${WORKER_PREFIX}${rawUrl.slice(TUNNEL_PREFIX.length)}`;
    const upstreamReq = http.request(
      {
        hostname: '127.0.0.1',
        port: targetPort,
        method: req.method,
        path: upstreamPath,
        headers: buildForwardedHeaders(req.headers, targetHost, options.token),
      },
      (upstreamRes) => {
        if (res.destroyed) {
          upstreamRes.destroy();
          return;
        }
        res.writeHead(upstreamRes.statusCode ?? 502, upstreamRes.headers);
        if (typeof res.flushHeaders === 'function') {
          res.flushHeaders();
        }
        upstreamRes.pipe(res);
      },
    );
    activeUpstreamRequests.add(upstreamReq);
    upstreamReq.once('close', () => {
      activeUpstreamRequests.delete(upstreamReq);
    });

    upstreamReq.on('error', () => {
      if (!res.headersSent && !res.destroyed) {
        res.writeHead(502, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
        res.end(JSON.stringify({ error: 'Local workspace backend unavailable.' }));
      } else if (!res.destroyed) {
        res.destroy();
      }
    });
    req.on('aborted', () => upstreamReq.destroy());
    res.on('close', () => {
      if (!res.writableFinished) upstreamReq.destroy();
    });
    req.pipe(upstreamReq);
  });

  server.on('upgrade', (_req: IncomingMessage, socket: Duplex) => {
    socket.end('HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\nConnection: close\r\n\r\n');
  });

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      server.off('error', reject);
      const addr = server.address() as AddressInfo | null;
      if (!addr || addr.port < 1) {
        reject(new Error('Failed to bind tunnel auth forwarder'));
        return;
      }
      boundHost = `127.0.0.1:${addr.port}`;
      resolve();
    });
  });

  return Object.freeze({
    baseUrl: `http://${boundHost}`,
    close: async () => {
      if (closed) return;
      closed = true;
      for (const activeRequest of activeUpstreamRequests) {
        try {
          activeRequest.destroy();
        } catch {
          // ignore already-destroyed upstream requests
        }
      }
      activeUpstreamRequests.clear();
      try {
        server.closeAllConnections();
      } catch {
        // ignore if already closed
      }
      await new Promise<void>((resolve) => {
        try {
          server.close(() => resolve());
        } catch {
          resolve();
        }
      });
    },
  });
}
