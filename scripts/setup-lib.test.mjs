import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseEnv } from 'node:util';
import {
  BASE_URLS,
  checkAiKey,
  classifySite,
  createIndexBody,
  ensureIndex,
  formatEnvValue,
  formatReport,
  indexProblem,
  mergeEnvText,
  needsAuthSecret,
  parseStoreAccess,
  savedNames,
  storesForProject,
  validateForm,
} from './setup-lib.mjs';

const EXAMPLE = [
  '# AUTH_SECRET: random key',
  'AUTH_SECRET=your-random-secret-here',
  'AUTH_PASSWORD=your-secure-password-here',
  'OPENAI_API_KEY=your-instructor-provided-key',
  'OPENAI_BASE_URL=https://genai-at-cbs.vercel.app/api/copilot/v1',
  '# OPENAI_API_KEY=sk-xxxxxxxxxxxx',
  'PINECONE_API_KEY=xxxxxxxxxxxx',
  'PINECONE_INDEX=mba-copilot',
  '',
].join('\n');

test('formatEnvValue leaves key-like values bare and quotes anything a parser could change', () => {
  assert.equal(formatEnvValue('sk-abc_123.def/ghi:jk@lm+n'), 'sk-abc_123.def/ghi:jk@lm+n');
  assert.equal(formatEnvValue('pa ss#1$x'), "'pa ss#1$x'");
  assert.equal(formatEnvValue("it's"), '"it\'s"');
  assert.throws(() => formatEnvValue(`both ' and "`));
  assert.throws(() => formatEnvValue('two\nlines'));
});

test('mergeEnvText replaces assignments, keeps comments, appends new names, and round-trips', () => {
  const merged = mergeEnvText(EXAMPLE, {
    OPENAI_API_KEY: 'sk-new',
    AUTH_PASSWORD: 'pa ss#1$x',
    EXTRA_NAME: 'added',
    PINECONE_API_KEY: '',
  });
  const parsed = parseEnv(merged);
  assert.equal(parsed.OPENAI_API_KEY, 'sk-new');
  assert.equal(parsed.AUTH_PASSWORD, 'pa ss#1$x');
  assert.equal(parsed.EXTRA_NAME, 'added');
  assert.equal(parsed.PINECONE_API_KEY, 'xxxxxxxxxxxx', 'blank updates keep the old value');
  assert.ok(merged.includes('# OPENAI_API_KEY=sk-xxxxxxxxxxxx'), 'commented lines are left alone');
  assert.ok(merged.includes('# AUTH_SECRET: random key'));
});

test('mergeEnvText drops later duplicate assignments so the new value wins', () => {
  const merged = mergeEnvText('OPENAI_API_KEY=old\nOTHER=1\nOPENAI_API_KEY=older\n', {
    OPENAI_API_KEY: 'sk-new',
  });
  assert.equal(parseEnv(merged).OPENAI_API_KEY, 'sk-new');
  assert.equal(merged.match(/OPENAI_API_KEY=/g).length, 1);
});

test('mergeEnvText keeps Windows line endings', () => {
  const merged = mergeEnvText(EXAMPLE.replaceAll('\n', '\r\n'), { OPENAI_API_KEY: 'sk-new' });
  assert.ok(!/[^\r]\n/.test(merged), 'every newline stays CRLF');
  assert.equal(parseEnv(merged).OPENAI_API_KEY, 'sk-new');
});

test('savedNames lists only filled, non-placeholder required names', () => {
  assert.deepEqual(savedNames(EXAMPLE, EXAMPLE), ['OPENAI_BASE_URL', 'PINECONE_INDEX']);
  const filled = mergeEnvText(EXAMPLE, { OPENAI_API_KEY: 'sk-real', AUTH_PASSWORD: 'longenough' });
  assert.deepEqual(savedNames(filled, EXAMPLE), [
    'AUTH_PASSWORD',
    'OPENAI_API_KEY',
    'OPENAI_BASE_URL',
    'PINECONE_INDEX',
  ]);
  assert.deepEqual(savedNames('', EXAMPLE), []);
});

test('needsAuthSecret is true when missing or still the placeholder', () => {
  assert.equal(needsAuthSecret('', EXAMPLE), true);
  assert.equal(needsAuthSecret(EXAMPLE, EXAMPLE), true);
  assert.equal(needsAuthSecret(mergeEnvText(EXAMPLE, { AUTH_SECRET: 'abc123' }), EXAMPLE), false);
});

test('validateForm needs every key the first time and accepts blanks once saved', () => {
  const blank = { provider: 'course', aiKey: '', pineconeKey: '', password: '' };
  const first = validateForm(blank, []);
  assert.deepEqual(Object.keys(first).sort(), ['aiKey', 'password', 'pineconeKey']);
  const saved = ['OPENAI_API_KEY', 'PINECONE_API_KEY', 'AUTH_PASSWORD'];
  assert.deepEqual(validateForm(blank, saved), {});
});

test('validateForm rejects pasted whitespace, short passwords, quotes and unknown providers', () => {
  const errors = validateForm(
    { provider: 'other', aiKey: 'sk-ab cd', pineconeKey: 'pc-ok-123456', password: 'short' },
    [],
  );
  assert.ok(errors.provider);
  assert.ok(errors.aiKey);
  assert.equal(errors.pineconeKey, undefined);
  assert.ok(errors.password);
  assert.ok(validateForm({ provider: 'course', aiKey: '', pineconeKey: '', password: 'has"quote' }, [
    'OPENAI_API_KEY',
    'PINECONE_API_KEY',
  ]).password);
  assert.ok(validateForm({ provider: 'course', aiKey: 'xxxxxxxxxxxx', pineconeKey: '', password: '' }, [
    'PINECONE_API_KEY',
    'AUTH_PASSWORD',
  ]).aiKey, 'the example placeholder is not a key');
});

test('validateForm explains that a Claude (Anthropic) key will not work as the AI key', () => {
  const saved = ['PINECONE_API_KEY', 'AUTH_PASSWORD'];
  for (const provider of ['course', 'openai']) {
    const { aiKey } = validateForm(
      { provider, aiKey: 'sk-ant-api03-abcdefghijklmnop', pineconeKey: '', password: '' },
      saved,
    );
    assert.match(aiKey ?? '', /Claude \(Anthropic\) key/);
    assert.match(aiKey ?? '', /the course's key or an OpenAI key/);
  }
  const openaiKey = { provider: 'openai', aiKey: 'sk-proj-abcdefghijklmnop', pineconeKey: '', password: '' };
  assert.deepEqual(validateForm(openaiKey, saved), {}, 'an OpenAI key is still accepted');
});

test('validateForm notices a key that does not match the choice above it', () => {
  const saved = ['PINECONE_API_KEY', 'AUTH_PASSWORD'];
  const form = (provider, aiKey) => validateForm({ provider, aiKey, pineconeKey: '', password: '' }, saved);
  assert.match(form('course', 'sk-proj-abcdefghijklmnop').aiKey, /starts with "cp_"/);
  assert.match(form('openai', 'cp_abcdefghijklmnop').aiKey, /Pick "The course's key"/);
  assert.deepEqual(form('course', 'cp_abcdefghijklmnop'), {});
});

test('BASE_URLS map the two AI choices', () => {
  assert.equal(BASE_URLS.course, 'https://genai-at-cbs.vercel.app/api/copilot/v1');
  assert.equal(BASE_URLS.openai, 'https://api.openai.com/v1');
});

test('createIndexBody mirrors the Python SDK legacy dense-index request', () => {
  assert.deepEqual(createIndexBody('mba-copilot'), {
    schema: { fields: { _values: { type: 'dense_vector', dimension: 1024, metric: 'cosine' } } },
    name: 'mba-copilot',
    deployment: { deployment_type: 'managed', cloud: 'aws', region: 'us-east-1' },
  });
});

const goodIndex = {
  name: 'mba-copilot',
  status: { ready: true, state: 'Ready' },
  schema: { fields: { _values: { type: 'dense_vector', dimension: 1024, metric: 'cosine' } } },
  host: 'mba-copilot-abc.svc.pinecone.io',
};

test('indexProblem accepts a 1024-dim cosine vector index, old or new response shape', () => {
  assert.equal(indexProblem(goodIndex), null);
  assert.equal(indexProblem({ name: 'x', dimension: 1024, metric: 'cosine' }), null);
});

test('indexProblem explains a wrong dimension, metric, or document-style index', () => {
  const wrongDim = structuredClone(goodIndex);
  wrongDim.schema.fields._values.dimension = 1536;
  assert.match(indexProblem(wrongDim), /1536.*1024/);
  const wrongMetric = structuredClone(goodIndex);
  wrongMetric.schema.fields._values.metric = 'dotproduct';
  assert.match(indexProblem(wrongMetric), /dotproduct/);
  const documentIndex = {
    ...goodIndex,
    schema: { fields: { body: { type: 'string', full_text_search: {} } } },
  };
  assert.match(indexProblem(documentIndex), /delete/i);
});

/** A fake fetch that answers from a script of [method, path] → response. */
function fakeFetch(routes) {
  const calls = [];
  const impl = async (url, init = {}) => {
    const method = init.method ?? 'GET';
    const path = new URL(url).pathname;
    calls.push({ method, path, body: init.body ? JSON.parse(init.body) : undefined, init });
    const queue = routes[`${method} ${path}`];
    const next = Array.isArray(queue) ? (queue.length > 1 ? queue.shift() : queue[0]) : queue;
    if (!next) throw new Error(`unexpected ${method} ${path}`);
    return new Response(JSON.stringify(next.body ?? {}), { status: next.status ?? 200 });
  };
  return { impl, calls };
}

test('ensureIndex creates a missing index with the SDK body and waits until it is ready', async () => {
  const notReady = { ...goodIndex, status: { ready: false, state: 'Initializing' } };
  const { impl, calls } = fakeFetch({
    'GET /indexes': { body: { indexes: [] } },
    'POST /indexes': { status: 201, body: notReady },
    'GET /indexes/mba-copilot': [{ body: notReady }, { body: goodIndex }],
  });
  const result = await ensureIndex('pc-key', 'mba-copilot', { fetch: impl, pollMs: 1, timeoutMs: 1000 });
  assert.deepEqual(result, { ok: true, created: true, host: goodIndex.host, listed: true });
  const post = calls.find((c) => c.method === 'POST');
  assert.deepEqual(post.body, createIndexBody('mba-copilot'));
  assert.equal(post.init.headers['Api-Key'], 'pc-key');
  assert.equal(post.init.headers['X-Pinecone-Api-Version'], '2026-07');
});

test('ensureIndex never deletes or recreates an existing wrong index', async () => {
  const wrong = structuredClone(goodIndex);
  wrong.schema.fields._values.dimension = 1536;
  const { impl, calls } = fakeFetch({ 'GET /indexes': { body: { indexes: [wrong] } } });
  const result = await ensureIndex('pc-key', 'mba-copilot', { fetch: impl, pollMs: 1, timeoutMs: 50 });
  assert.equal(result.ok, false);
  assert.equal(result.listed, true, 'the key worked even though the index is wrong');
  assert.match(result.problem, /1024/);
  assert.deepEqual(calls.map((c) => c.method), ['GET']);
});

test('ensureIndex with create:false only reports a missing index (the doctor never creates)', async () => {
  const { impl, calls } = fakeFetch({ 'GET /indexes': { body: { indexes: [] } } });
  const result = await ensureIndex('pc-key', 'mba-copilot', { fetch: impl, create: false });
  assert.equal(result.ok, false);
  assert.equal(result.missing, true);
  assert.match(result.problem, /npm run keys/);
  assert.deepEqual(calls.map((c) => c.method), ['GET']);
});

test('ensureIndex reports a refused key and an index limit in plain words', async () => {
  const refused = await ensureIndex('bad', 'mba-copilot', {
    fetch: fakeFetch({ 'GET /indexes': { status: 401, body: { error: { message: 'Invalid' } } } }).impl,
  });
  assert.equal(refused.ok, false);
  assert.equal(refused.keyRefused, true);
  assert.equal(refused.listed, undefined);
  // Pinecone shows a key only once, so the fix can't be "copy it again from Pinecone".
  assert.match(refused.problem, /from where you saved it, or make a new one/);
  assert.match(refused.problem, /API keys → \+ API key/);
  const limit = await ensureIndex('pc', 'mba-copilot', {
    fetch: fakeFetch({
      'GET /indexes': { body: { indexes: [] } },
      'POST /indexes': { status: 403, body: { error: { message: 'max serverless indexes reached' } } },
    }).impl,
  });
  assert.equal(limit.ok, false);
  assert.match(limit.problem, /max serverless indexes reached/);
});

test('checkAiKey says where to get the key again when the AI service refuses it', async () => {
  const refused = { status: 401, body: { error: { message: 'Invalid' } } };
  const openai = await checkAiKey(BASE_URLS.openai, 'sk-bad-key', {
    fetch: fakeFetch({ 'GET /v1/models': refused }).impl,
  });
  assert.equal(openai.ok, false);
  // OpenAI shows a key only once too: the fix is the saved copy or a new key.
  assert.match(openai.problem, /from where you saved it, or make a new one at https:\/\/platform\.openai\.com\/api-keys/);
  const course = await checkAiKey(BASE_URLS.course, 'cp_bad-key', {
    fetch: fakeFetch({ 'GET /api/copilot/v1/models': refused }).impl,
  });
  assert.equal(course.ok, false);
  assert.match(course.problem, /make a new one at https:\/\/genai-at-cbs\.vercel\.app\/mba-copilot/);
  const usedUp = await checkAiKey(BASE_URLS.course, 'cp_used-up', {
    fetch: fakeFetch({ 'GET /api/copilot/v1/models': { status: 402, body: {} } }).impl,
  });
  assert.equal(usedUp.ok, false);
  assert.match(usedUp.problem, /used up or has ended[\s\S]*My own OpenAI key/);
});

test('parseStoreAccess reads the access line of `vercel blob get-store`', () => {
  assert.equal(parseStoreAccess('Blob Store: x (store_1)\nAccess: Private\nRegion: iad1'), 'private');
  assert.equal(parseStoreAccess('Access: Public'), 'public');
  assert.equal(parseStoreAccess('nothing here'), null);
});

test('storesForProject finds stores connected to a project by name or id', () => {
  const json = {
    stores: [
      { id: 'store_a', projects: [] },
      { id: 'store_b', projects: [{ name: 'mba-copilot', projectId: 'prj_1' }] },
      { id: 'store_c', projects: ['prj_1'] },
    ],
  };
  assert.deepEqual(storesForProject(json, { name: 'mba-copilot', id: 'prj_1' }), ['store_b', 'store_c']);
  assert.deepEqual(storesForProject({}, { name: 'x', id: 'y' }), []);
});

test('classifySite tells an open site from Vercel’s login wall', () => {
  assert.equal(classifySite(200, null), 'open');
  assert.equal(classifySite(401, null), 'wall');
  assert.equal(classifySite(302, 'https://vercel.com/sso-api?url=x'), 'wall');
  assert.equal(classifySite(307, '/auth/signin'), 'open');
  assert.equal(classifySite(404, null), 'missing');
  assert.equal(classifySite(500, null), 'error');
});

test('formatReport prints one line per check and a plain summary', () => {
  const report = formatReport([
    { label: 'AI key works', status: 'ok' },
    { label: 'Vercel', status: 'skip', detail: 'not linked yet' },
    { label: 'Pinecone index', status: 'fail', fix: 'Delete it and save again.' },
  ]);
  assert.match(report, /^✓ AI key works$/m);
  assert.match(report, /^– Vercel: not linked yet$/m);
  assert.match(report, /^✗ Pinecone index\n {4}→ Delete it and save again\.$/m);
  assert.match(report, /1 problem/);
});
