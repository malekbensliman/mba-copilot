#!/usr/bin/env node
// `npm run doctor` — checks every piece of a student's MBA Copilot and says,
// in plain English, how to fix what isn't working. Read-only: it never creates,
// changes, or deletes anything. Its output holds no secret (every line is
// redacted), so a student can paste it to an instructor or their agent.
//
// Usage: npm run doctor [-- --project <name-or-id> --scope <team>]
import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { planEnvPush, redact, REQUIRED_ENV_NAMES } from './env-push-lib.mjs';
import {
  BASE_URLS,
  checkAiKey,
  classifySite,
  DEFAULT_INDEX,
  ensureIndex,
  formatReport,
  INDEX_DIMENSION,
  parseStoreAccess,
  storesForProject,
} from './setup-lib.mjs';

const { values: options } = parseArgs({
  options: {
    project: { type: 'string' },
    scope: { type: 'string' },
  },
});

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const ENV_PATH = resolve(ROOT, '.env');
const EXAMPLE_PATH = fileURLToPath(new URL('../.env.example', import.meta.url));
const VERCEL_LINK = fileURLToPath(new URL('../.vercel/project.json', import.meta.url));
const VERCEL_TIMEOUT_MS = 90_000;

/** @type {{ label: string, status: 'ok' | 'fail' | 'skip', detail?: string, fix?: string }[]} */
const checks = [];
const ok = (label, detail) => checks.push({ label, status: 'ok', detail });
const fail = (label, fix) => checks.push({ label, status: 'fail', fix });
const skip = (label, detail) => checks.push({ label, status: 'skip', detail });
let secrets = [];

/** Run `npx vercel …`, capturing output; never hangs past the timeout. */
function vercel(args, scope) {
  const full = ['--yes', 'vercel', ...args, ...(scope ? ['--scope', scope] : [])];
  return new Promise((resolve) => {
    // Windows can only launch npx.cmd through a shell. Every argument here is
    // our own constant or a project/team name or ID; no secret is ever passed.
    const child =
      process.platform === 'win32'
        ? spawn(['npx', ...full].join(' '), { shell: true, cwd: ROOT })
        : spawn('npx', full, { cwd: ROOT });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => child.kill(), VERCEL_TIMEOUT_MS);
    child.stdout.on('data', (chunk) => (stdout += chunk));
    child.stderr.on('data', (chunk) => (stderr += chunk));
    child.on('error', (error) => {
      clearTimeout(timer);
      resolve({ code: -1, stdout, stderr: error.message });
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({ code, stdout, stderr });
    });
  });
}

/** `npx vercel …` whose stdout is JSON, or null. */
async function vercelJson(args, scope) {
  const { code, stdout } = await vercel(args, scope);
  if (code !== 0) return null;
  try {
    return JSON.parse(stdout);
  } catch {
    return null;
  }
}

// --- On this computer -------------------------------------------------------

async function checkLocal() {
  const exampleText = readFileSync(EXAMPLE_PATH, 'utf8');
  if (!existsSync(ENV_PATH)) {
    fail('Your keys are saved on this computer', 'No .env file yet. Run "npm run keys" and paste your keys into the page that opens.');
    skip('Your AI key works', 'needs your keys');
    skip('Your Pinecone key and index work', 'needs your keys');
    return;
  }
  const { values, missing, placeholders } = planEnvPush(readFileSync(ENV_PATH, 'utf8'), exampleText);
  // Only real secrets: the index name and AI address stay readable in the report.
  secrets = [values.OPENAI_API_KEY, values.PINECONE_API_KEY, values.AUTH_PASSWORD, values.AUTH_SECRET];
  const unfilled = [...missing, ...placeholders];
  if (unfilled.length > 0) {
    fail('Your keys are saved on this computer', `Still missing: ${unfilled.join(', ')}. Run "npm run keys" to add them.`);
  } else {
    ok('Your keys are saved on this computer');
  }

  if (values.OPENAI_API_KEY && !unfilled.includes('OPENAI_API_KEY')) {
    const ai = await checkAiKey(values.OPENAI_BASE_URL ?? BASE_URLS.course, values.OPENAI_API_KEY);
    if (ai.ok) ok('Your AI key works');
    else fail('Your AI key works', `${ai.problem} Then run "npm run keys" to save the new key.`);
  } else {
    skip('Your AI key works', 'no key saved yet');
  }

  const indexName = values.PINECONE_INDEX || DEFAULT_INDEX;
  if (values.PINECONE_API_KEY && !unfilled.includes('PINECONE_API_KEY')) {
    let index;
    try {
      index = await ensureIndex(values.PINECONE_API_KEY, indexName, { create: false, timeoutMs: 0 });
    } catch (error) {
      index = { ok: false, problem: `Couldn't reach Pinecone (${error?.name ?? 'network error'}). Check your internet connection.` };
    }
    if (index.ok || index.listed) ok('Your Pinecone key works');
    else fail('Your Pinecone key works', `${index.problem} Then run "npm run keys" to save the new key.`);
    if (index.ok) ok(`Your Pinecone index "${indexName}" is ready`, `${INDEX_DIMENSION} dimensions`);
    else if (index.listed) fail(`Your Pinecone index "${indexName}" is ready`, index.problem);
  } else {
    skip('Your Pinecone key works', 'no key saved yet');
  }
}

// --- On Vercel --------------------------------------------------------------

/** The project to check: --project/--scope, else the folder's Vercel link. */
function projectTarget() {
  if (options.project) return { project: options.project, scope: options.scope };
  if (!existsSync(VERCEL_LINK)) return null;
  try {
    const link = JSON.parse(readFileSync(VERCEL_LINK, 'utf8'));
    return link.projectId ? { project: link.projectId, scope: options.scope ?? link.orgId } : null;
  } catch {
    return null;
  }
}

async function checkVercel() {
  const later = (label) => skip(label, 'checked once the step above works');
  const rest = ['Connected to your GitHub fork', 'Your keys are on Vercel', 'Private file storage is connected', 'Your site is up'];

  const who = await vercel(['whoami']);
  if (who.code !== 0) {
    fail('Signed in to Vercel', 'Run "npx vercel login" and finish signing in in the browser window that opens.');
    later('Linked to your Vercel project');
    rest.forEach(later);
    return;
  }
  ok('Signed in to Vercel');

  const target = projectTarget();
  if (!target) {
    fail(
      'Linked to your Vercel project',
      'This folder isn’t linked yet. Import your fork at vercel.com/new if you haven’t, then run "npx vercel link --yes --project mba-copilot".',
    );
    rest.forEach(later);
    return;
  }
  const project = await vercelJson(['api', `/v9/projects/${encodeURIComponent(target.project)}`], target.scope);
  if (!project?.id) {
    fail(
      'Linked to your Vercel project',
      `Couldn't open the Vercel project "${target.project}". Check its name on vercel.com, then run "npx vercel link --yes --project <its name>".`,
    );
    rest.forEach(later);
    return;
  }
  ok('Linked to your Vercel project', project.name);

  if (project.link?.type) ok('Connected to your GitHub fork', 'updates deploy by themselves');
  else {
    fail(
      'Connected to your GitHub fork',
      'On vercel.com, open your project → Settings → Git → Connect Git Repository, and pick your fork of mba-copilot.',
    );
  }

  const env = await vercelJson(['api', `/v9/projects/${project.id}/env`], target.scope);
  if (!env?.envs) {
    fail('Your keys are on Vercel', 'Couldn’t read the project’s environment variables. Run this again in a minute.');
  } else {
    const names = new Set(
      env.envs.filter((e) => [].concat(e.target ?? []).includes('production')).map((e) => e.key),
    );
    const absent = REQUIRED_ENV_NAMES.filter((name) => !names.has(name));
    if (absent.length === 0) ok('Your keys are on Vercel');
    else fail('Your keys are on Vercel', `Vercel is missing: ${absent.join(', ')}. Run "npm run keys" and press Save, then redeploy.`);
  }

  const stores = await vercelJson(['blob', 'list-stores', '--json'], target.scope);
  const connected = storesForProject(stores, { name: project.name, id: project.id });
  if (connected.length === 0) {
    fail(
      'Private file storage is connected',
      'Ask your agent to run "npx vercel blob create-store mba-copilot-files --access private --yes": it creates a private store and connects it to this project.',
    );
  } else {
    const access = await Promise.all(
      connected.map(async (id) => {
        const { stdout, stderr } = await vercel(['blob', 'get-store', id], target.scope);
        return parseStoreAccess(`${stdout}\n${stderr}`);
      }),
    );
    if (access.includes('private')) ok('Private file storage is connected');
    else {
      fail(
        'Private file storage is connected',
        'Your connected Blob store is public, so uploaded documents could be opened by anyone with a link. Ask your agent to run "npx vercel blob create-store mba-copilot-private --access private --yes", then disconnect the public store on vercel.com (your project → Storage).',
      );
    }
  }

  const domain = project.targets?.production?.alias?.[0];
  if (!domain) {
    fail('Your site is up', 'There is no live version yet. Ask your agent to run "npx vercel deploy --prod --yes".');
    return;
  }
  let response;
  try {
    response = await fetch(`https://${domain}/auth/signin`, { redirect: 'manual', signal: AbortSignal.timeout(15_000) });
  } catch (error) {
    fail('Your site is up', `Couldn't reach https://${domain} (${error?.name ?? 'network error'}). Try again in a minute.`);
    return;
  }
  const site = classifySite(response.status, response.headers.get('location'));
  if (site === 'open') ok('Your site is up', `https://${domain}`);
  else if (site === 'wall') {
    fail(
      'Your site is up',
      `Vercel’s login wall is on, so classmates can’t reach your sign-in page. Your copilot has its own password, so ask your agent to run "npx vercel project protection disable ${project.name} --sso".`,
    );
  } else if (site === 'missing') {
    fail('Your site is up', 'There is no live version yet. Ask your agent to run "npx vercel deploy --prod --yes".');
  } else {
    fail('Your site is up', `The site answered with an error (HTTP ${response.status}). Ask your agent to look at the Vercel logs.`);
  }
}

console.log('MBA Copilot check-up\n');
await checkLocal();
await checkVercel();
const report = redact(formatReport(checks), secrets);
console.log(report);
process.exit(checks.some((check) => check.status === 'fail') ? 1 : 0);
