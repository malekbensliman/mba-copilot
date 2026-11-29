#!/usr/bin/env node
// Remove build artifacts and caches — the cross-platform replacement for
// `rm -rf … && find … -delete`, so `npm run clean` works in PowerShell too.
//
// Usage: node scripts/clean.mjs          caches and build output
//        node scripts/clean.mjs --all    also .venv and node_modules (then `npm run setup`)
import { readdirSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Directories never searched for __pycache__ (huge, or not ours). */
const SKIP_DIRS = new Set(['node_modules', '.venv', '.git']);

/** Build output and tool caches at the project root. */
const CACHE_DIRS = ['.next', 'node_modules/.cache', '.ruff_cache', '.mypy_cache', '.pytest_cache'];

/**
 * Every `__pycache__` directory under `root`, outside node_modules/.venv/.git.
 * (Python 3 writes .pyc files only inside __pycache__, so these cover them.)
 *
 * @param {string} root
 * @returns {string[]}
 */
export function findPycacheDirs(root) {
  const found = [];
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (!entry.isDirectory() || SKIP_DIRS.has(entry.name)) continue;
      const path = join(dir, entry.name);
      if (entry.name === '__pycache__') found.push(path);
      else walk(path);
    }
  };
  walk(root);
  return found;
}

/**
 * Paths to delete. `all` adds the virtualenv and node_modules.
 *
 * @param {string} root
 * @param {{ all: boolean }} options
 * @returns {string[]}
 */
export function cleanTargets(root, { all }) {
  const targets = [...CACHE_DIRS.map((dir) => join(root, dir)), ...findPycacheDirs(root)];
  if (all) targets.push(join(root, '.venv'), join(root, 'node_modules'));
  return targets;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const all = process.argv.includes('--all');
  const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
  for (const target of cleanTargets(root, { all })) {
    rmSync(target, { recursive: true, force: true });
  }
  console.log(all ? 'Removed caches, .venv and node_modules. Run `npm run setup` next.' : 'Removed caches and build output.');
}
