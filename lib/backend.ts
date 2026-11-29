import { createHash } from 'node:crypto';
import type { NextRequest } from 'next/server';

/**
 * Shared token the Next.js layer sends to the Python backend, derived from
 * AUTH_SECRET. The backend rejects any request without it, so the Python
 * endpoints can't be hit directly — only through the authenticated proxy.
 */
export function internalAuthToken(): string {
  return createHash('sha256')
    .update(process.env.AUTH_SECRET ?? '')
    .digest('hex');
}

/**
 * Headers for every request the Next.js layer makes to the Python backend: the
 * internal-auth token, plus Vercel's protection-bypass secret when the project
 * has Protection Bypass for Automation on (without it, Deployment Protection
 * blocks the server's call to its own /backend/* on protected previews).
 */
export function backendHeaders(contentType = 'application/json'): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': contentType,
    'X-Internal-Auth': internalAuthToken(),
  };
  const bypass = process.env.VERCEL_AUTOMATION_BYPASS_SECRET;
  if (bypass) headers['x-vercel-protection-bypass'] = bypass;
  return headers;
}

/**
 * Base URL of the Python backend: localhost in dev, the deployment's own origin
 * in prod (where vercel.json routes /backend/* to the Python function).
 */
export function backendBase(request: NextRequest): string {
  if (process.env.BACKEND_URL) return process.env.BACKEND_URL;
  const host = request.headers.get('host') ?? '';
  const proto = request.headers.get('x-forwarded-proto') ?? 'https';
  const isLocal = host.startsWith('localhost') || host.startsWith('127.0.0.1');
  return isLocal ? 'http://localhost:8000' : `${proto}://${host}`;
}
