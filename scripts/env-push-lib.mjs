// Pure helpers for push-env-to-vercel.mjs. No dependencies, no I/O, so they
// can be unit-tested with `node --test` and reused by the CLI unchanged.
import { parseEnv } from 'node:util';

/** Every variable the app needs on Vercel. */
export const REQUIRED_ENV_NAMES = [
  'AUTH_SECRET',
  'AUTH_PASSWORD',
  'OPENAI_API_KEY',
  'OPENAI_BASE_URL',
  'PINECONE_API_KEY',
  'PINECONE_INDEX',
];

/**
 * Variables whose `.env.example` value is a dummy. OPENAI_BASE_URL and
 * PINECONE_INDEX are excluded: their example values are real defaults.
 */
export const PLACEHOLDER_CHECKED_NAMES = [
  'AUTH_SECRET',
  'AUTH_PASSWORD',
  'OPENAI_API_KEY',
  'PINECONE_API_KEY',
];

/**
 * Every value `.env.example` shows for each name, including on commented-out
 * assignment lines (`# OPENAI_API_KEY=sk-xxxxxxxxxxxx` is the template's Option 2):
 * a student who uncomments a line without filling it in still holds a placeholder.
 *
 * @param {string} exampleText
 * @returns {Map<string, Set<string>>}
 */
function examplePlaceholderValues(exampleText) {
  const values = new Map();
  const add = (entries) => {
    for (const [name, value] of Object.entries(entries)) {
      if (!values.has(name)) values.set(name, new Set());
      values.get(name).add(value);
    }
  };
  add(parseEnv(exampleText));
  for (const line of exampleText.split(/\r?\n/)) {
    const commented = line.match(/^\s*#\s*([A-Za-z_][A-Za-z0-9_]*\s*=.*)$/);
    if (commented) add(parseEnv(commented[1]));
  }
  return values;
}

/**
 * Decide what can be pushed: the required values, which are missing, and
 * which still hold the `.env.example` placeholder.
 *
 * @param {string} envText - contents of the student's `.env`
 * @param {string} exampleText - contents of `.env.example`
 * @returns {{ values: Record<string, string>, missing: string[], placeholders: string[] }}
 */
export function planEnvPush(envText, exampleText) {
  // parseEnv treats CRLF like LF, so Windows-edited files don't leak "\r" into values.
  const parsed = parseEnv(envText);
  const example = examplePlaceholderValues(exampleText);

  const values = {};
  const missing = [];
  for (const name of REQUIRED_ENV_NAMES) {
    const value = parsed[name];
    if (value === undefined || value === '') missing.push(name);
    else values[name] = value;
  }

  const placeholders = PLACEHOLDER_CHECKED_NAMES.filter(
    (name) => values[name] !== undefined && (example.get(name)?.has(values[name]) ?? false),
  );

  return { values, missing, placeholders };
}

/**
 * Arguments for `npx` to add one variable. The value is never an argument:
 * the CLI reads it from stdin, so it can't show up in a process list.
 *
 * @param {string} name
 * @param {string[]} environments
 * @returns {string[]}
 */
export function vercelEnvAddArgs(name, environments) {
  return ['vercel', 'env', 'add', name, '--environment', environments.join(','), '--force', '--yes'];
}

/**
 * Replace every occurrence of each non-empty secret with `***`.
 *
 * @param {string} text
 * @param {string[]} secrets
 * @returns {string}
 */
export function redact(text, secrets) {
  let result = text;
  for (const secret of secrets) {
    if (secret) result = result.split(secret).join('***');
  }
  return result;
}
