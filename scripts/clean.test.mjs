import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { cleanTargets, findPycacheDirs } from './clean.mjs';

/** A throwaway project tree with caches inside and outside the protected dirs. */
function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'clean-test-'));
  for (const dir of ['a/__pycache__', 'node_modules/x/__pycache__', '.venv/y/__pycache__']) {
    mkdirSync(join(root, dir), { recursive: true });
  }
  return root;
}

test('findPycacheDirs skips node_modules, .venv and .git', (t) => {
  const root = fixture();
  t.after(() => rmSync(root, { recursive: true, force: true }));
  assert.deepEqual(findPycacheDirs(root), [join(root, 'a', '__pycache__')]);
});

test('clean keeps the virtualenv and node_modules', (t) => {
  const root = fixture();
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const targets = cleanTargets(root, { all: false });
  assert.ok(targets.includes(join(root, '.next')));
  assert.ok(targets.includes(join(root, '.pytest_cache')));
  assert.ok(targets.includes(join(root, 'a', '__pycache__')));
  assert.ok(!targets.includes(join(root, '.venv')));
  assert.ok(!targets.includes(join(root, 'node_modules')));
});

test('nuke (all) also removes the virtualenv and node_modules', (t) => {
  const root = fixture();
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const targets = cleanTargets(root, { all: true });
  assert.ok(targets.includes(join(root, '.venv')));
  assert.ok(targets.includes(join(root, 'node_modules')));
});
