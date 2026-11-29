import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { backendHeaders } from './backend.ts';

test('backendHeaders sends the internal-auth token derived from AUTH_SECRET', () => {
  process.env.AUTH_SECRET = 's';
  assert.equal(backendHeaders()['X-Internal-Auth'], createHash('sha256').update('s').digest('hex'));
  assert.equal(backendHeaders()['Content-Type'], 'application/json');
});

test('backendHeaders keeps a caller-supplied content type (multipart uploads)', () => {
  const type = 'multipart/form-data; boundary=x';
  assert.equal(backendHeaders(type)['Content-Type'], type);
});

test('backendHeaders adds the protection-bypass header only when configured', () => {
  delete process.env.VERCEL_AUTOMATION_BYPASS_SECRET;
  assert.equal(backendHeaders()['x-vercel-protection-bypass'], undefined);
  process.env.VERCEL_AUTOMATION_BYPASS_SECRET = 'b';
  assert.equal(backendHeaders()['x-vercel-protection-bypass'], 'b');
});
