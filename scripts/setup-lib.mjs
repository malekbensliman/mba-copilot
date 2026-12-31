// Shared logic for `npm run keys` (scripts/keys.mjs) and `npm run doctor`
// (scripts/doctor.mjs). Everything here either is pure or takes `fetch` as a
// parameter, so `node --test` covers it without a network. Nothing here prints:
// the callers decide what to show, and they show names and statuses, never values.
import { parseEnv } from 'node:util';
import { planEnvPush, REQUIRED_ENV_NAMES } from './env-push-lib.mjs';

/** The two places students get an AI key, and the API each one serves. */
export const BASE_URLS = {
  course: 'https://genai-at-cbs.vercel.app/api/copilot/v1',
  openai: 'https://api.openai.com/v1',
};

/** Where to get each key, for the page's links and the fix lines. */
export const KEY_SOURCES = {
  course: 'https://genai-at-cbs.vercel.app/mba-copilot',
  openai: 'https://platform.openai.com/api-keys',
  pinecone: 'https://app.pinecone.io (API keys → + API key)',
};

/**
 * Anthropic's keys start with this. The copilot can't use one: besides writing
 * answers, its AI key makes the embeddings that search the documents, and
 * Anthropic offers no embedding model.
 */
const CLAUDE_KEY_PREFIX = 'sk-ant-';
/** The course's copilot keys start with this. */
const COURSE_KEY_PREFIX = 'cp_';

export const INDEX_DIMENSION = 1024;
export const INDEX_METRIC = 'cosine';
export const DEFAULT_INDEX = 'mba-copilot';

/**
 * Pinecone's API version. It must match the Python SDK this app uses
 * (pinecone 10.x sends "2026-07"): an index created through that version with
 * the SDK's legacy dense-vector body accepts this app's vector upserts.
 */
export const PINECONE_API_VERSION = '2026-07';
export const PINECONE_API = 'https://api.pinecone.io';

const MIN_PASSWORD = 8;
const MIN_KEY = 8;

/**
 * Write a value so every .env reader here (Node's parseEnv, mise and uv's
 * dotenv parsers, the Vercel CLI) reads it back unchanged: bare when it holds
 * only key-like characters, single-quoted (literal, no `$` expansion) otherwise,
 * double-quoted only when it contains a single quote.
 *
 * @param {string} value
 * @returns {string}
 */
export function formatEnvValue(value) {
  if (/[\r\n]/.test(value)) throw new Error('A value cannot span several lines.');
  if (/^[A-Za-z0-9_./:@+-]*$/.test(value)) return value;
  if (!value.includes("'")) return `'${value}'`;
  if (!/["\\$`]/.test(value)) return `"${value}"`;
  throw new Error('A value cannot contain both kinds of quote marks.');
}

/**
 * Set some names in a .env text, keeping every other line (comments included).
 * The first uncommented assignment of a name is replaced and any later ones are
 * removed, so the new value wins; names not yet present are appended. Empty or
 * missing values leave the name as it is.
 *
 * @param {string} envText
 * @param {Record<string, string | undefined>} updates
 * @returns {string}
 */
export function mergeEnvText(envText, updates) {
  const eol = envText.includes('\r\n') ? '\r\n' : '\n';
  const lines = envText === '' ? [] : envText.split(/\r?\n/);
  if (lines.length > 0 && lines[lines.length - 1] === '') lines.pop();

  for (const [name, value] of Object.entries(updates)) {
    if (value === undefined || value === '') continue;
    const assignment = new RegExp(`^\\s*(export\\s+)?${name}\\s*=`);
    const line = `${name}=${formatEnvValue(value)}`;
    const first = lines.findIndex((l) => assignment.test(l));
    if (first === -1) {
      lines.push(line);
      continue;
    }
    lines[first] = line;
    for (let i = lines.length - 1; i > first; i -= 1) {
      if (assignment.test(lines[i])) lines.splice(i, 1);
    }
  }
  return lines.join(eol) + eol;
}

/**
 * The required names that already hold a real value (not missing, not the
 * .env.example placeholder). Names only: callers show these, never values.
 *
 * @param {string} envText
 * @param {string} exampleText
 * @returns {string[]} sorted
 */
export function savedNames(envText, exampleText) {
  const { values, placeholders } = planEnvPush(envText, exampleText);
  return Object.keys(values)
    .filter((name) => !placeholders.includes(name))
    .sort();
}

/**
 * True when AUTH_SECRET still needs generating.
 *
 * @param {string} envText
 * @param {string} exampleText
 */
export function needsAuthSecret(envText, exampleText) {
  return !savedNames(envText, exampleText).includes('AUTH_SECRET');
}

/** The .env.example values, which are never real keys. */
function placeholderValues(exampleText) {
  return new Set(Object.values(parseEnv(exampleText)));
}

/** The key doesn't match the place picked for it, or undefined when it does (or the box is empty). */
function wrongChoice(provider, key) {
  if (key === '') return undefined;
  const isCourseKey = key.startsWith(COURSE_KEY_PREFIX);
  if (provider === 'course' && !isCourseKey) {
    return `The course's key starts with "${COURSE_KEY_PREFIX}". Get it at ${KEY_SOURCES.course}, under "Your AI key", or pick "My own OpenAI key" above.`;
  }
  if (provider === 'openai' && isCourseKey) return 'That\'s the course\'s key. Pick "The course\'s key" above, or paste your own OpenAI key.';
  return undefined;
}

/**
 * Check what the student typed on the key page. A field may be left blank when
 * its value is already saved. Returns plain-English messages keyed by field.
 *
 * @param {{ provider: string, aiKey: string, pineconeKey: string, password: string }} form
 * @param {string[]} saved - names already saved (from savedNames)
 * @param {string} [exampleText]
 * @returns {Record<string, string>}
 */
export function validateForm(form, saved, exampleText = '') {
  const errors = {};
  const placeholders = placeholderValues(exampleText);
  placeholders.add('xxxxxxxxxxxx');
  placeholders.add('your-instructor-provided-key');

  if (!Object.hasOwn(BASE_URLS, form.provider)) {
    errors.provider = 'Choose where your AI key comes from.';
  }

  const keyError = (value, savedName, what) => {
    const key = value.trim();
    if (key === '') return saved.includes(savedName) ? undefined : `Paste your ${what}.`;
    if (/\s/.test(key)) return `Your ${what} has a space or line break in it. Copy it again.`;
    if (key.length < MIN_KEY || placeholders.has(key)) {
      return `That doesn't look like a ${what}. Copy it again.`;
    }
    return undefined;
  };
  const aiError =
    keyError(form.aiKey ?? '', 'OPENAI_API_KEY', 'AI key') ??
    ((form.aiKey ?? '').trim().startsWith(CLAUDE_KEY_PREFIX)
      ? "That's a Claude (Anthropic) key. Your copilot needs the course's key or an OpenAI key: it also uses its AI key to search your documents, with a model Anthropic doesn't offer."
      : undefined) ??
    wrongChoice(form.provider, (form.aiKey ?? '').trim());
  if (aiError) errors.aiKey = aiError;
  const pineconeError = keyError(form.pineconeKey ?? '', 'PINECONE_API_KEY', 'Pinecone key');
  if (pineconeError) errors.pineconeKey = pineconeError;

  const password = form.password ?? '';
  if (password === '') {
    if (!saved.includes('AUTH_PASSWORD')) errors.password = 'Choose a password for your site.';
  } else if (password.length < MIN_PASSWORD) {
    errors.password = `Use at least ${MIN_PASSWORD} characters.`;
  } else if (/['"\\\r\n]/.test(password) || password !== password.trim()) {
    errors.password = 'Leave out quote marks, backslashes, and spaces at the start or end.';
  }
  return errors;
}

/**
 * The create-index body pinecone 10.x sends for
 * `pc.indexes.create(name, dimension=1024, metric="cosine", spec=ServerlessSpec("aws", "us-east-1"))`:
 * one dense field under the reserved `_values` name, which the vectors API
 * addresses, so the index takes this app's upserts like a classic index.
 *
 * @param {string} name
 */
export function createIndexBody(name) {
  return {
    schema: {
      fields: {
        _values: { type: 'dense_vector', dimension: INDEX_DIMENSION, metric: INDEX_METRIC },
      },
    },
    name,
    deployment: { deployment_type: 'managed', cloud: 'aws', region: 'us-east-1' },
  };
}

/**
 * Why an existing index won't work for this app, or null when it will.
 * Reads the 2026-07 shape (schema.fields._values) and the older top-level
 * dimension/metric shape.
 *
 * @param {any} index - one entry of Pinecone's list/describe response
 * @returns {string | null}
 */
export function indexProblem(index) {
  const field = index?.schema?.fields?._values;
  const dimension = field?.dimension ?? index?.dimension;
  const metric = field?.metric ?? index?.metric;
  const name = index?.name ?? 'your index';
  const remake = `In the Pinecone console, delete the index "${name}", then save again so it is made correctly.`;
  if (dimension === undefined) {
    return `The index "${name}" isn't a plain vector index, so this app can't store documents in it. ${remake}`;
  }
  if (dimension !== INDEX_DIMENSION) {
    return `The index "${name}" has ${dimension} dimensions; this app needs ${INDEX_DIMENSION}. ${remake}`;
  }
  if (metric !== INDEX_METRIC) {
    return `The index "${name}" uses the "${metric}" metric; this app needs "${INDEX_METRIC}". ${remake}`;
  }
  return null;
}

/** Headers for Pinecone's control plane. */
export function pineconeHeaders(apiKey) {
  return {
    'Api-Key': apiKey,
    'X-Pinecone-Api-Version': PINECONE_API_VERSION,
    'Content-Type': 'application/json',
  };
}

/** Pinecone's own error text, when it sent one (it never contains the key). */
async function errorText(response) {
  try {
    const body = await response.json();
    return body?.error?.message ?? body?.message ?? `HTTP ${response.status}`;
  } catch {
    return `HTTP ${response.status}`;
  }
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Make sure the app's Pinecone index exists, is the right shape and is ready:
 * create it when missing, wait for it, and never delete or change an existing one.
 *
 * @param {string} apiKey
 * @param {string} name
 * With `create: false` (the doctor) a missing index is only reported.
 *
 * @param {{ fetch?: typeof fetch, pollMs?: number, timeoutMs?: number, create?: boolean }} [options]
 * `listed` is true once Pinecone accepted the key (the index may still be wrong).
 *
 * @returns {Promise<{ ok: true, created: boolean, host: string, listed: true }
 *   | { ok: false, listed?: true, keyRefused?: boolean, missing?: boolean, problem: string }>}
 */
export async function ensureIndex(apiKey, name, options = {}) {
  const doFetch = options.fetch ?? fetch;
  const create = options.create ?? true;
  const pollMs = options.pollMs ?? 3000;
  const timeoutMs = options.timeoutMs ?? 90_000;
  const headers = pineconeHeaders(apiKey);
  const call = (path, init = {}) =>
    doFetch(`${PINECONE_API}${path}`, { ...init, headers, signal: AbortSignal.timeout(15_000) });

  const listed = await call('/indexes');
  if (listed.status === 401 || listed.status === 403) {
    return {
      ok: false,
      keyRefused: true,
      problem: `Pinecone refused the key. Paste it again from where you saved it, or make a new one at ${KEY_SOURCES.pinecone}.`,
    };
  }
  if (!listed.ok) {
    return { ok: false, problem: `Pinecone answered: ${await errorText(listed)}` };
  }
  const existing = ((await listed.json())?.indexes ?? []).find((index) => index.name === name);

  let created = false;
  let index = existing;
  if (existing) {
    const problem = indexProblem(existing);
    if (problem) return { ok: false, listed: true, problem };
  } else if (!create) {
    return {
      ok: false,
      listed: true,
      missing: true,
      problem: `The Pinecone index "${name}" doesn't exist yet. Run npm run keys and press Save to create it.`,
    };
  } else {
    const made = await call('/indexes', { method: 'POST', body: JSON.stringify(createIndexBody(name)) });
    if (!made.ok) {
      return {
        ok: false,
        listed: true,
        problem: `Pinecone could not create the index "${name}": ${await errorText(made)}. If you already have other indexes, delete one you don't use in the Pinecone console, then try again.`,
      };
    }
    created = true;
    index = await made.json();
  }

  const deadline = Date.now() + timeoutMs;
  while (!(index?.status?.ready && index?.host)) {
    if (Date.now() > deadline) {
      return {
        ok: false,
        listed: true,
        problem: `The index "${name}" is still starting up. Wait a minute, then try again.`,
      };
    }
    await sleep(pollMs);
    const described = await call(`/indexes/${encodeURIComponent(name)}`);
    if (described.ok) index = await described.json();
  }
  return { ok: true, created, host: index.host, listed: true };
}

/**
 * Check an AI key against `{base}/models`.
 *
 * @param {string} baseUrl
 * @param {string} apiKey
 * @param {{ fetch?: typeof fetch }} [options]
 * @returns {Promise<{ ok: boolean, problem?: string }>}
 */
export async function checkAiKey(baseUrl, apiKey, options = {}) {
  const doFetch = options.fetch ?? fetch;
  // OpenAI shows a key only once, so a refused OpenAI key comes from the
  // student's saved copy or a new key. So does the course, where a new key turns off the old one.
  const again =
    baseUrl === BASE_URLS.openai
      ? `Paste it again from where you saved it, or make a new one at ${KEY_SOURCES.openai}`
      : `Paste it again from where you saved it, or make a new one at ${KEY_SOURCES.course}, under "Your AI key"`;
  let response;
  try {
    response = await doFetch(`${baseUrl.replace(/\/+$/, '')}/models`, {
      headers: { Authorization: `Bearer ${apiKey}` },
      signal: AbortSignal.timeout(10_000),
    });
  } catch (error) {
    return {
      ok: false,
      problem: `Couldn't reach ${new URL(baseUrl).host} (${error?.name ?? 'network error'}). Check your internet connection, then try again.`,
    };
  }
  if (response.ok) return { ok: true };
  if (response.status === 401 || response.status === 403) {
    return {
      ok: false,
      problem: `The AI service refused the key. ${again}, and check you picked the right kind of key.`,
    };
  }
  if (response.status === 402) {
    return {
      ok: false,
      problem: `The course's key is used up or has ended. To keep using your copilot, choose "My own OpenAI key" and paste a key from ${KEY_SOURCES.openai}.`,
    };
  }
  return { ok: false, problem: `The AI service answered HTTP ${response.status}. Try again in a minute.` };
}

/**
 * "Access: Private" → 'private', from `vercel blob get-store` output.
 *
 * @param {string} text
 * @returns {'private' | 'public' | null}
 */
export function parseStoreAccess(text) {
  const match = /^\s*Access:\s*(Private|Public)\b/im.exec(text);
  return match ? /** @type {'private' | 'public'} */ (match[1].toLowerCase()) : null;
}

/**
 * IDs of the Blob stores connected to a project, from
 * `vercel blob list-stores --json` (projects may be names, IDs, or objects).
 *
 * @param {any} storesJson
 * @param {{ name?: string, id?: string }} project
 * @returns {string[]}
 */
export function storesForProject(storesJson, project) {
  const wanted = new Set([project.name, project.id].filter(Boolean));
  return (storesJson?.stores ?? [])
    .filter((store) =>
      (store.projects ?? []).some((p) =>
        typeof p === 'string'
          ? wanted.has(p)
          : [p?.name, p?.projectName, p?.id, p?.projectId].some((v) => wanted.has(v)),
      ),
    )
    .map((store) => store.id);
}

/**
 * What fetching the site's sign-in page says about it.
 *
 * @param {number} status
 * @param {string | null} location - the redirect target, if any
 * @returns {'open' | 'wall' | 'missing' | 'error'}
 */
export function classifySite(status, location) {
  if (status === 401 || status === 403) return 'wall';
  if (status >= 300 && status < 400) {
    return /vercel\.com\/(sso|login)/.test(location ?? '') ? 'wall' : 'open';
  }
  if (status >= 200 && status < 300) return 'open';
  if (status === 404) return 'missing';
  return 'error';
}

/**
 * Lines for a list of checks, then a one-line summary.
 * status: 'ok' (✓), 'fail' (✗, with a fix on the next line), 'skip' (–).
 *
 * @param {{ label: string, status: 'ok' | 'fail' | 'skip', detail?: string, fix?: string }[]} checks
 * @returns {string}
 */
export function formatReport(checks) {
  const lines = checks.map((check) => {
    if (check.status === 'ok') return `✓ ${check.label}${check.detail ? `: ${check.detail}` : ''}`;
    if (check.status === 'skip') return `– ${check.label}${check.detail ? `: ${check.detail}` : ''}`;
    return `✗ ${check.label}${check.fix ? `\n    → ${check.fix}` : ''}`;
  });
  const failed = checks.filter((check) => check.status === 'fail').length;
  lines.push(
    failed === 0
      ? 'Everything checked out.'
      : `${failed} problem${failed === 1 ? '' : 's'} to fix: follow the → lines above, then run this again.`,
  );
  return lines.join('\n');
}

export { REQUIRED_ENV_NAMES };
