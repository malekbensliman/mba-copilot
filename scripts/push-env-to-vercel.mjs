#!/usr/bin/env node
// Push the app's environment variables from a local .env file to the linked
// Vercel project WITHOUT printing any value. Each value travels to the Vercel
// CLI on stdin only — never as an argument, never to this script's output —
// so a coding agent can run this without the keys entering its chat.
//
// Usage: node scripts/push-env-to-vercel.mjs [--env-file .env] [--environment production,preview]
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { planEnvPush, redact, REQUIRED_ENV_NAMES, vercelEnvAddArgs } from './env-push-lib.mjs';

const VALID_ENVIRONMENTS = new Set(['production', 'preview', 'development']);

const { values: options } = parseArgs({
  options: {
    'env-file': { type: 'string', default: '.env' },
    environment: { type: 'string', default: 'production,preview' },
  },
});

const envFile = options['env-file'];
const environments = options.environment.split(',').map((e) => e.trim()).filter(Boolean);
if (environments.length === 0 || !environments.every((e) => VALID_ENVIRONMENTS.has(e))) {
  console.error('--environment must be a comma-separated list of: production, preview, development');
  process.exit(1);
}

let envText;
try {
  envText = readFileSync(envFile, 'utf8');
} catch {
  console.error(`Could not read ${envFile}. Create it from .env.example first.`);
  process.exit(1);
}
const exampleText = readFileSync(new URL('../.env.example', import.meta.url), 'utf8');

const { values, missing, placeholders } = planEnvPush(envText, exampleText);
const unfilled = [...missing, ...placeholders];
if (unfilled.length > 0) {
  console.error(`Fill in these values in ${envFile} first: ${unfilled.join(', ')}`);
  process.exit(1);
}

const secrets = Object.values(values);

/** Run `npx vercel env add NAME …`, feeding the value on stdin. */
function pushOne(name) {
  return new Promise((resolve) => {
    const args = vercelEnvAddArgs(name, environments);
    // Windows can only launch npx.cmd through a shell. The command string is
    // built from our own constants and validated environment names; the value
    // never appears in it.
    const child =
      process.platform === 'win32'
        ? spawn(['npx', ...args].join(' '), { shell: true })
        : spawn('npx', args);
    let output = '';
    child.stdout.on('data', (chunk) => (output += chunk));
    child.stderr.on('data', (chunk) => (output += chunk));
    child.on('error', (error) => resolve({ ok: false, output: error.message }));
    child.on('close', (code) => resolve({ ok: code === 0, output }));
    child.stdin.end(values[name]);
  });
}

let failed = 0;
for (const name of REQUIRED_ENV_NAMES) {
  const { ok, output } = await pushOne(name);
  if (ok) {
    console.log(`✓ ${name}`);
  } else {
    failed += 1;
    console.log(`✗ ${name}: ${redact(output, secrets).trim()}`);
  }
}

console.log(
  failed === 0
    ? `Pushed ${REQUIRED_ENV_NAMES.length} variables to: ${environments.join(', ')}.`
    : `${failed} variable(s) failed — see above.`,
);
process.exit(failed === 0 ? 0 : 1);
