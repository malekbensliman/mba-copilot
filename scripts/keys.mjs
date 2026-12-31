#!/usr/bin/env node
// `npm run keys` — a page on this computer where a student pastes their keys,
// so nobody edits a hidden .env file and no key ever passes through a coding
// agent's chat. Saving writes .env, makes AUTH_SECRET, tests both keys,
// creates the Pinecone index, and (once the folder is linked to Vercel) sends
// everything to Vercel through scripts/push-env-to-vercel.mjs.
//
// The page is served on 127.0.0.1 only, behind a random token, and checks the
// Host and Origin headers. This script prints names and statuses only, never
// a value; check messages are redacted before they are shown anywhere.
//
// Usage: npm run keys [-- --no-open]
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { parseArgs, parseEnv } from 'node:util';
import { redact } from './env-push-lib.mjs';
import {
  BASE_URLS,
  checkAiKey,
  DEFAULT_INDEX,
  ensureIndex,
  formatReport,
  INDEX_DIMENSION,
  KEY_SOURCES,
  mergeEnvText,
  needsAuthSecret,
  savedNames,
  validateForm,
} from './setup-lib.mjs';

const { values: options } = parseArgs({ options: { 'no-open': { type: 'boolean', default: false } } });

const ENV_PATH = fileURLToPath(new URL('../.env', import.meta.url));
const EXAMPLE_PATH = fileURLToPath(new URL('../.env.example', import.meta.url));
const VERCEL_LINK = fileURLToPath(new URL('../.vercel/project.json', import.meta.url));
const PUSH_SCRIPT = fileURLToPath(new URL('./push-env-to-vercel.mjs', import.meta.url));
const IDLE_MS = 15 * 60 * 1000;
const MAX_BODY = 16 * 1024;

const token = randomBytes(18).toString('base64url');
const exampleText = readFileSync(EXAMPLE_PATH, 'utf8');
const readEnv = () => (existsSync(ENV_PATH) ? readFileSync(ENV_PATH, 'utf8') : exampleText);

/** Run the env push, capturing its output (it prints names and statuses only). */
function pushToVercel() {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [PUSH_SCRIPT], { cwd: fileURLToPath(new URL('..', import.meta.url)) });
    let output = '';
    child.stdout.on('data', (chunk) => (output += chunk));
    child.stderr.on('data', (chunk) => (output += chunk));
    child.on('error', (error) => resolve({ ok: false, output: error.message }));
    child.on('close', (code) => resolve({ ok: code === 0, output }));
  });
}

/**
 * Validate the form, write .env, and run every check.
 *
 * @param {{ provider: string, aiKey: string, pineconeKey: string, password: string }} form
 */
async function save(form) {
  const envText = readEnv();
  const saved = savedNames(envText, exampleText);
  const errors = validateForm(form, saved, exampleText);
  if (Object.keys(errors).length > 0) return { errors };

  const updates = { OPENAI_BASE_URL: BASE_URLS[form.provider] };
  if (form.aiKey.trim()) updates.OPENAI_API_KEY = form.aiKey.trim();
  if (form.pineconeKey.trim()) updates.PINECONE_API_KEY = form.pineconeKey.trim();
  if (form.password) updates.AUTH_PASSWORD = form.password;
  if (needsAuthSecret(envText, exampleText)) updates.AUTH_SECRET = randomBytes(32).toString('base64url');
  if (!parseEnv(envText).PINECONE_INDEX) updates.PINECONE_INDEX = DEFAULT_INDEX;

  const merged = mergeEnvText(envText, updates);
  writeFileSync(ENV_PATH, merged, { mode: 0o600 });
  const values = parseEnv(merged);
  const secrets = [values.OPENAI_API_KEY, values.PINECONE_API_KEY, values.AUTH_PASSWORD, values.AUTH_SECRET];
  const indexName = values.PINECONE_INDEX || DEFAULT_INDEX;

  /** @type {{ label: string, status: 'ok' | 'fail' | 'skip', detail?: string, fix?: string }[]} */
  const checks = [];
  const ai = await checkAiKey(values.OPENAI_BASE_URL, values.OPENAI_API_KEY);
  checks.push(ai.ok ? { label: 'Your AI key works', status: 'ok' } : { label: 'Your AI key works', status: 'fail', fix: ai.problem });

  let index;
  try {
    index = await ensureIndex(values.PINECONE_API_KEY, indexName);
  } catch (error) {
    index = {
      ok: false,
      problem: `Couldn't reach Pinecone (${error?.name ?? 'network error'}). Check your internet connection, then press Save again.`,
    };
  }
  if (index.ok) {
    checks.push({ label: 'Your Pinecone key works', status: 'ok' });
    checks.push({
      label: `Your Pinecone index "${indexName}" is ready`,
      status: 'ok',
      detail: index.created ? `just created, ${INDEX_DIMENSION} dimensions` : `${INDEX_DIMENSION} dimensions`,
    });
  } else if (index.keyRefused) {
    checks.push({ label: 'Your Pinecone key works', status: 'fail', fix: index.problem });
    checks.push({ label: `Your Pinecone index "${indexName}"`, status: 'skip', detail: 'checked once the key works' });
  } else if (index.listed) {
    checks.push({ label: 'Your Pinecone key works', status: 'ok' });
    checks.push({ label: `Your Pinecone index "${indexName}" is ready`, status: 'fail', fix: index.problem });
  } else {
    checks.push({ label: 'Your Pinecone key works', status: 'fail', fix: index.problem });
    checks.push({ label: `Your Pinecone index "${indexName}"`, status: 'skip', detail: 'checked once Pinecone answers' });
  }

  const label = 'Your keys are on Vercel';
  if (checks.some((check) => check.status === 'fail')) {
    checks.push({ label, status: 'skip', detail: 'sent once everything above works' });
  } else if (!existsSync(VERCEL_LINK)) {
    checks.push({ label, status: 'skip', detail: 'this folder isn’t linked to Vercel yet — your agent does that next' });
  } else {
    const pushed = await pushToVercel();
    checks.push(
      pushed.ok
        ? { label, status: 'ok' }
        : {
            label,
            status: 'fail',
            fix: `Sending to Vercel failed: ${pushed.output.trim().split('\n').slice(-1)[0] ?? ''}. Ask your agent to sign in to Vercel (npx vercel login), then press Save again.`,
          },
    );
  }

  const clean = checks.map((check) => ({
    ...check,
    label: redact(check.label, secrets),
    detail: check.detail && redact(check.detail, secrets),
    fix: check.fix && redact(check.fix, secrets),
  }));
  const changed = Object.keys(updates).sort();
  console.log(`\nSaved to .env: ${changed.join(', ')}${updates.AUTH_SECRET ? ' (AUTH_SECRET newly generated)' : ''}`);
  console.log(formatReport(clean));
  return {
    checks: clean,
    saved: savedNames(merged, exampleText),
    allOk: clean.every((check) => check.status !== 'fail'),
  };
}

/**
 * The page. It shows which names are saved, never their values. Everything
 * interpolated here is a constant of this script (or the nonce); results are
 * drawn by the page's script with textContent, so nothing needs HTML escaping.
 */
function page(nonce) {
  const envText = readEnv();
  const saved = savedNames(envText, exampleText);
  const provider = parseEnv(envText).OPENAI_BASE_URL === BASE_URLS.openai ? 'openai' : 'course';
  const savedNote = (name) =>
    saved.includes(name) ? '<span class="saved">Already saved. Leave blank to keep it.</span>' : '';
  const field = (id, name, label, hint) => `
    <div class="field">
      <label for="${id}">${label}</label>
      <p class="hint" id="${id}-hint">${hint} ${savedNote(name)}</p>
      <div class="row">
        <input id="${id}" name="${id}" type="password" autocomplete="off" spellcheck="false"
               aria-describedby="${id}-hint ${id}-error">
        <button type="button" class="show" aria-controls="${id}" aria-pressed="false">Show</button>
      </div>
      <p class="error" id="${id}-error" role="alert"></p>
    </div>`;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>MBA Copilot — your keys</title>
<style>
  :root { color-scheme: light dark; --accent: #1d4f91; --ok: #1a7f37; --bad: #c62828; --muted: #5f6368; }
  * { box-sizing: border-box; }
  body { margin: 0; font: 16px/1.5 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; background: Canvas; color: CanvasText; }
  main { max-width: 40rem; margin: 2rem auto; padding: 0 1.25rem 3rem; }
  h1 { font-size: 1.6rem; margin: 0 0 .25rem; }
  .lead { color: var(--muted); margin: 0 0 1.5rem; }
  fieldset, .field { border: 1px solid color-mix(in srgb, CanvasText 18%, transparent); border-radius: .75rem; padding: 1rem 1.1rem; margin: 0 0 1rem; }
  legend, label { font-weight: 600; }
  .hint { margin: .2rem 0 .6rem; color: var(--muted); font-size: .92rem; }
  .saved { color: var(--ok); font-weight: 600; }
  .row { display: flex; gap: .5rem; }
  input[type=password], input[type=text] { flex: 1; font: inherit; padding: .55rem .7rem; border-radius: .5rem; border: 1px solid color-mix(in srgb, CanvasText 30%, transparent); background: Field; color: FieldText; }
  input:focus-visible, button:focus-visible { outline: 3px solid var(--accent); outline-offset: 2px; }
  .choice { display: block; margin: .35rem 0; font-weight: 400; }
  button { font: inherit; border-radius: .5rem; cursor: pointer; }
  .show { padding: .5rem .8rem; border: 1px solid color-mix(in srgb, CanvasText 30%, transparent); background: transparent; color: inherit; }
  .save { width: 100%; padding: .8rem; border: 0; background: var(--accent); color: #fff; font-weight: 600; font-size: 1.05rem; }
  .save[disabled] { opacity: .6; cursor: progress; }
  .error { color: var(--bad); margin: .4rem 0 0; font-size: .92rem; min-height: 0; }
  .error:empty { display: none; }
  #status { margin: 1rem 0; font-weight: 600; }
  #checks { list-style: none; padding: 0; margin: 0; }
  #checks li { padding: .55rem 0; border-top: 1px solid color-mix(in srgb, CanvasText 12%, transparent); }
  #checks .fix { display: block; color: var(--muted); font-size: .92rem; margin-left: 1.6rem; }
  .mark { display: inline-block; width: 1.6rem; font-weight: 700; }
  .mark.ok { color: var(--ok); } .mark.fail { color: var(--bad); } .mark.skip { color: var(--muted); }
  #done { display: none; border: 2px solid var(--ok); border-radius: .75rem; padding: 1rem 1.1rem; margin-top: 1rem; }
  a { color: var(--accent); }
  @media (prefers-color-scheme: dark) { :root { --accent: #8ab4f8; --ok: #81c995; --bad: #f28b82; --muted: #a8abaf; } .save { color: #0b1a33; } }
</style>
</head>
<body>
<main>
  <h1>Your MBA Copilot keys</h1>
  <p class="lead">Paste your keys here. They are saved on this computer and sent only to your own Vercel project — never into the chat with your agent.</p>
  <form id="keys" novalidate>
    <fieldset>
      <legend>Where does your AI key come from?</legend>
      <label class="choice"><input type="radio" name="provider" value="course" ${provider === 'course' ? 'checked' : ''}> The course's key — get it on <a href="${KEY_SOURCES.course}" target="_blank" rel="noopener">genai@cbs</a>, under <strong>Your AI key</strong></label>
      <label class="choice"><input type="radio" name="provider" value="openai" ${provider === 'openai' ? 'checked' : ''}> My own OpenAI key — get it at <a href="${KEY_SOURCES.openai}" target="_blank" rel="noopener">platform.openai.com/api-keys</a></label>
      <p class="hint">The course's key has a spending limit and an end date, both shown on genai@cbs. To use your copilot after that, come back here with your own OpenAI key.</p>
      <p class="error" id="provider-error" role="alert"></p>
    </fieldset>
    ${field('aiKey', 'OPENAI_API_KEY', 'AI key', 'Copy it from the site you picked above, or from where you saved it.')}
    ${field('pineconeKey', 'PINECONE_API_KEY', 'Pinecone key', 'The key Pinecone showed you when you signed up. Lost it? At <a href="https://app.pinecone.io" target="_blank" rel="noopener">app.pinecone.io</a>, click <strong>API keys</strong>, then <strong>+ API key</strong>, and copy the new key.')}
    ${field('password', 'AUTH_PASSWORD', 'Password for your site', 'You type this to sign in to your copilot, and you can share it with classmates. Use at least 8 characters, and don’t reuse a personal password.')}
    <button class="save" type="submit">Save and test my keys</button>
  </form>
  <p id="status" role="status" aria-live="polite"></p>
  <ul id="checks" aria-label="Checks"></ul>
  <div id="done" role="status">
    <strong>All set.</strong> You can close this tab and go back to your agent.
  </div>
</main>
<script nonce="${nonce}">
  const form = document.getElementById('keys');
  const statusLine = document.getElementById('status');
  const list = document.getElementById('checks');
  const saveButton = form.querySelector('.save');
  for (const button of document.querySelectorAll('.show')) {
    button.addEventListener('click', () => {
      const input = document.getElementById(button.getAttribute('aria-controls'));
      const showing = input.type === 'text';
      input.type = showing ? 'password' : 'text';
      button.textContent = showing ? 'Show' : 'Hide';
      button.setAttribute('aria-pressed', String(!showing));
    });
  }
  const fields = ['provider', 'aiKey', 'pineconeKey', 'password'];
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    for (const name of fields) document.getElementById(name + '-error').textContent = '';
    list.replaceChildren();
    saveButton.disabled = true;
    statusLine.textContent = 'Saving and testing your keys. This can take up to a minute…';
    const data = {
      provider: (form.querySelector('input[name=provider]:checked') || {}).value || '',
      aiKey: form.aiKey.value,
      pineconeKey: form.pineconeKey.value,
      password: form.password.value,
    };
    let result;
    try {
      const response = await fetch(location.pathname + '/save', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data),
      });
      result = await response.json();
    } catch {
      statusLine.textContent = 'This page lost contact with the setup helper. Ask your agent to run "npm run keys" again.';
      saveButton.disabled = false;
      return;
    }
    saveButton.disabled = false;
    if (result.errors) {
      statusLine.textContent = 'Please fix the fields marked below.';
      let first = null;
      for (const [name, message] of Object.entries(result.errors)) {
        document.getElementById(name + '-error').textContent = message;
        first = first || document.getElementById(name === 'provider' ? 'aiKey' : name);
      }
      if (first) first.focus();
      return;
    }
    if (result.busy) { statusLine.textContent = result.busy; return; }
    form.aiKey.value = ''; form.pineconeKey.value = ''; form.password.value = '';
    for (const check of result.checks) {
      const item = document.createElement('li');
      const mark = document.createElement('span');
      mark.className = 'mark ' + check.status;
      mark.textContent = check.status === 'ok' ? '✓' : check.status === 'fail' ? '✗' : '–';
      mark.setAttribute('aria-label', check.status === 'ok' ? 'Done:' : check.status === 'fail' ? 'Problem:' : 'Not yet:');
      item.append(mark, check.label + (check.detail ? ' — ' + check.detail : ''));
      if (check.fix) {
        const fix = document.createElement('span');
        fix.className = 'fix';
        fix.textContent = check.fix;
        item.append(fix);
      }
      list.append(item);
    }
    if (result.allOk) {
      statusLine.textContent = 'Saved.';
      document.getElementById('done').style.display = 'block';
      saveButton.disabled = true;
    } else {
      statusLine.textContent = 'Saved, but something needs fixing. Follow the notes below, then press Save again (blank boxes keep what you already saved).';
    }
  });
</script>
</body>
</html>`;
}

let port = 0;
let busy = false;
let idleTimer;
const resetIdle = () => {
  clearTimeout(idleTimer);
  idleTimer = setTimeout(() => {
    console.log('\nThe key page closed after 15 minutes without use. Run "npm run keys" to open it again.');
    process.exit(1);
  }, IDLE_MS);
};

const server = createServer(async (req, res) => {
  const send = (status, body, type = 'text/plain; charset=utf-8', extra = {}) => {
    res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', ...extra });
    res.end(body);
  };
  // Only this computer, only this address: blocks DNS-rebinding pages.
  if (req.headers.host !== `127.0.0.1:${port}`) return send(403, 'Forbidden');
  const path = new URL(req.url ?? '/', `http://127.0.0.1:${port}`).pathname;

  if (req.method === 'GET' && path === `/${token}`) {
    resetIdle();
    const nonce = randomBytes(16).toString('base64');
    return send(200, page(nonce), 'text/html; charset=utf-8', {
      'Content-Security-Policy': `default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`,
    });
  }

  if (req.method === 'POST' && path === `/${token}/save`) {
    resetIdle();
    if (req.headers.origin && req.headers.origin !== `http://127.0.0.1:${port}`) return send(403, 'Forbidden');
    if (!String(req.headers['content-type'] ?? '').startsWith('application/json')) return send(415, 'Expected JSON');
    let raw = '';
    for await (const chunk of req) {
      raw += chunk;
      if (raw.length > MAX_BODY) return send(413, 'Too large');
    }
    let form;
    try {
      const parsed = JSON.parse(raw);
      form = {
        provider: String(parsed.provider ?? ''),
        aiKey: String(parsed.aiKey ?? ''),
        pineconeKey: String(parsed.pineconeKey ?? ''),
        password: String(parsed.password ?? ''),
      };
    } catch {
      return send(400, 'Bad JSON');
    }
    if (busy) return send(200, JSON.stringify({ busy: 'Still checking your last save. Wait a moment.' }), 'application/json');
    busy = true;
    let result;
    try {
      result = await save(form);
    } catch (error) {
      result = { checks: [{ label: 'Saving your keys', status: 'fail', fix: `Something went wrong (${error?.name ?? 'error'}). Ask your agent to run "npm run doctor".` }], allOk: false };
    } finally {
      busy = false;
    }
    send(200, JSON.stringify(result), 'application/json');
    if (result.allOk) {
      console.log('\nAll set. The key page is closed; go back to your agent.');
      setTimeout(() => process.exit(0), 300);
    }
    return undefined;
  }

  return send(404, 'Not found');
});

/** Open the page in the default browser; the printed link is the fallback. */
function openBrowser(url) {
  const [command, args, extra] =
    process.platform === 'darwin'
      ? ['open', [url], {}]
      : process.platform === 'win32'
        ? ['cmd', ['/c', 'start', '""', url], { windowsVerbatimArguments: true }]
        : ['xdg-open', [url], {}];
  try {
    const child = spawn(command, args, { stdio: 'ignore', detached: true, ...extra });
    child.on('error', () => {});
    child.unref();
  } catch {
    // The link printed below still works.
  }
}

server.listen(0, '127.0.0.1', () => {
  port = /** @type {import('node:net').AddressInfo} */ (server.address()).port;
  const url = `http://127.0.0.1:${port}/${token}`;
  console.log('Your key page is ready. It opens in your browser; if it doesn’t, go to:');
  console.log(`  ${url}`);
  console.log('Waiting for you to press Save. (The page closes after 15 minutes without use.)');
  resetIdle();
  if (!options['no-open']) openBrowser(url);
});
