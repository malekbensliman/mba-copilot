import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { planEnvPush, vercelEnvAddArgs, redact } from './env-push-lib.mjs';

const EXAMPLE = [
  'AUTH_SECRET=your-random-secret-here',
  'AUTH_PASSWORD=your-secure-password-here',
  'OPENAI_API_KEY=your-instructor-provided-key',
  'OPENAI_BASE_URL=https://genai-at-cbs.vercel.app/api/copilot/v1',
  'PINECONE_API_KEY=xxxxxxxxxxxx',
  'PINECONE_INDEX=mba-copilot',
  '',
].join('\n');

const FILLED = [
  'AUTH_SECRET=s3cr3t',
  'AUTH_PASSWORD="my pass#1"',
  'OPENAI_API_KEY=sk-abc',
  'OPENAI_BASE_URL=https://genai-at-cbs.vercel.app/api/copilot/v1',
  'PINECONE_API_KEY=pc-abc',
  'PINECONE_INDEX=mba-copilot',
  '',
].join('\n');

test('CRLF .env yields values without a trailing carriage return', () => {
  const plan = planEnvPush(FILLED.replaceAll('\n', '\r\n'), EXAMPLE);
  assert.deepEqual(plan.missing, []);
  for (const value of Object.values(plan.values)) assert.ok(!value.endsWith('\r'));
});

test('quoted values keep spaces and #', () => {
  assert.equal(planEnvPush(FILLED, EXAMPLE).values.AUTH_PASSWORD, 'my pass#1');
});

test('placeholders are flagged; real defaults are not', () => {
  assert.deepEqual(planEnvPush(EXAMPLE, EXAMPLE).placeholders, [
    'AUTH_SECRET',
    'AUTH_PASSWORD',
    'OPENAI_API_KEY',
    'PINECONE_API_KEY',
  ]);
});

test("a commented-out template value (the template's Option 2) still counts as a placeholder", () => {
  const example = `${EXAMPLE}# OPENAI_API_KEY=sk-xxxxxxxxxxxx\n# OPENAI_BASE_URL=https://api.openai.com/v1\n`;
  const env = FILLED.replace('OPENAI_API_KEY=sk-abc', 'OPENAI_API_KEY=sk-xxxxxxxxxxxx');
  assert.deepEqual(planEnvPush(env, example).placeholders, ['OPENAI_API_KEY']);
});

test('against the real .env.example: unfilled Option 2 is refused, real values pass', () => {
  const template = readFileSync(new URL('../.env.example', import.meta.url), 'utf8');
  const optionTwo = FILLED.replace('OPENAI_API_KEY=sk-abc', 'OPENAI_API_KEY=sk-xxxxxxxxxxxx');
  assert.ok(planEnvPush(optionTwo, template).placeholders.includes('OPENAI_API_KEY'));
  assert.deepEqual(planEnvPush(FILLED, template).placeholders, []);
});

test('missing and empty names are reported', () => {
  const plan = planEnvPush('AUTH_SECRET=\nAUTH_PASSWORD=x\n', EXAMPLE);
  assert.deepEqual(plan.missing, [
    'AUTH_SECRET',
    'OPENAI_API_KEY',
    'OPENAI_BASE_URL',
    'PINECONE_API_KEY',
    'PINECONE_INDEX',
  ]);
});

test('vercel args carry the name, never a value', () => {
  assert.deepEqual(vercelEnvAddArgs('OPENAI_API_KEY', ['production', 'preview']), [
    'vercel',
    'env',
    'add',
    'OPENAI_API_KEY',
    '--environment',
    'production,preview',
    '--force',
    '--yes',
  ]);
});

test('redact hides every occurrence', () => {
  assert.equal(redact('bad key sk-abc (sk-abc)', ['sk-abc', '']), 'bad key *** (***)');
});
