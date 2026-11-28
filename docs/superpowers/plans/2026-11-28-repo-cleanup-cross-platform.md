# Repo Cleanup (Deployable Again, Windows + Mac, Current Deps) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make mba-copilot deploy again on Vercel Hobby, fix large uploads on Blob stores connected the default (OIDC) way, make local dev work on Windows and macOS with only Node + uv, and refresh dependencies, proven by multi-OS CI and a throwaway Vercel project set up the way a student's is today.

**Architecture:** npm scripts become the cross-platform entry point and mise tasks delegate to them; small dependency-free Node scripts replace shell-isms. The Next upload route hands the Python backend short-lived presigned GET links, so Python holds no Blob credential. Pure helpers in `lib/` and `scripts/` get `node --test` unit tests (Node 26 runs `.ts` directly); Python keeps pytest.

**Tech Stack:** Next.js 16.4, React 19.3, NextAuth v5 beta, `@vercel/blob` 2.9, FastAPI + uvicorn on Python 3.12 (uv), `openai`, `pinecone` 10.x, Vercel CLI via `npx vercel`, GitHub Actions.

**Spec:** `docs/superpowers/specs/2026-11-28-repo-cleanup-cross-platform-design.md`

## Global Constraints

- Node `26.x` everywhere: `package.json` `engines.node: "26.x"`, `.mise.toml` `node = "26"`, CI `node-version: "26"`, `@types/node` 26.
- Python comes from uv via `.python-version` = `3.12`; `.mise.toml` has no `python` key (Pattern B).
- The Blob store is **Private**; uploads use `access: 'private'`; the Python backend never reads a Blob credential. Signed tokens: `operations: ['get']`, `validUntil` ≤ now + 10 minutes.
- Pinecone: delete by ID only (IDs `{document_id}_chunk_{i}`, listed by prefix `{document_id}_`); index 1024 dims, cosine.
- `/backend/*` is reachable only through the auth-gated Next routes sending `X-Internal-Auth`.
- Never read or print `.env` values. Commands that need secrets run via `uv run --env-file .env …` or repo scripts that print names/status only.
- Vercel Hobby: 4.5 MB request body; `maxDuration` 300.
- Skipped majors: Tailwind 4, ESLint 10, TypeScript 7, lucide-react 1, react-markdown 10, react-dropzone majors, PyMuPDF 2. `next-auth` stays on 5.x beta.
- Python: ruff (google docstrings, line length 100, mccabe ≤ 15) + ty. TypeScript: eslint, no prettier.
- Every outward action (pushing, creating/deleting Vercel resources, the live Pinecone write, opening/merging PRs, closing #18) is confirmed with Malek at the time it happens.
- Every commit message ends with `Claude-Session: https://claude.ai/code/session_012SG5mpyJzUDvXMn6fWZ4dB`.

## Review Focus

1. A `.env` saved on Windows with CRLF line endings: values pushed to Vercel must not carry a trailing `\r` (Task 3 test).
2. A `.env` still holding `.env.example` placeholder values: the push script refuses, names them, and pushes nothing (Task 3 test).
3. Passwords with spaces, `#` or quotes (quoted in `.env`): pushed exactly as the app reads them (Task 3 test).
4. A Public or unconnected Blob store: the part upload fails with a message telling the student to use a Private store connected to the project (Task 8 test).
5. A signed link that has expired or is rejected (403): extract fails with the existing clean message; neither a traceback nor the signed URL reaches the client (Task 6 test).

---

### Task 1: Fold in PR #18 (guardrails + ty)

**Files:** cherry-picked from `origin/chore/guardrails-ty-rollout`: `.github/dependabot.yml`, `.github/workflows/ci.yml`, `.gitignore`, `.mise.toml`, `.worktreeinclude`, `pyproject.toml`, `tests/test_pinecone_ops.py`, `uv.lock`

**Interfaces:**
- Produces: `uv run ty check` (whole project, no path argument) as the type-check command for every later task.

- [ ] **Step 1:** On branch `chore/repo-cleanup`, run `git cherry-pick 48c0783f f20786c8`. Expected: both commits apply without conflicts.
- [ ] **Step 2:** Run `uv sync && uv run ty check && uv run pytest -q`. Expected: `All checks passed!` and `20 passed`.

(The cherry-picks are the commits; keep #18's messages.)

### Task 2: W0 — find why Vercel builds fail; move to Node 26

**Files:**
- Modify: `package.json` (`engines.node`, devDependency `@types/node`), `package-lock.json`, `.mise.toml` (`[tools] node`), `.github/workflows/ci.yml` (both `node-version`)

- [ ] **Step 1:** Ask Malek to run `! npx vercel login` in this session.
- [ ] **Step 2:** Run `npx vercel inspect dpl_7eR33NBgoACidh9PqMStZZht5zvu --logs`. Record the error line in the task report. Expected per the hypothesis: an unsupported Node.js `20.x` error. If the cause differs, fix it in this task. **If the fix requires leaving the legacy `builds` array in `vercel.json`, STOP and ask Malek.**
- [ ] **Step 3:** Set `engines.node` to `"26.x"`, `.mise.toml` `node = "26"`, CI `node-version: "26"`; run `mise install && npm install -D @types/node@^26`. Expected: `node --version` prints `v26.x`.
- [ ] **Step 4:** Run `npm ci && npm run lint && npm run build`. Expected: build succeeds.
- [ ] **Step 5:** Commit: `fix: move to Node 26 (Vercel no longer offers Node 20)`.

The deploy proof is Task 4's first deployment.

### Task 3: Script that pushes `.env` values to Vercel without printing them

**Files:**
- Create: `scripts/env-push-lib.mjs`, `scripts/env-push-lib.test.mjs`, `scripts/push-env-to-vercel.mjs`
- Modify: `package.json` (scripts `env:push`, `test:js`)

**Interfaces:**
- Produces, in `scripts/env-push-lib.mjs`:
  - `REQUIRED_ENV_NAMES = ['AUTH_SECRET', 'AUTH_PASSWORD', 'OPENAI_API_KEY', 'OPENAI_BASE_URL', 'PINECONE_API_KEY', 'PINECONE_INDEX']`
  - `PLACEHOLDER_CHECKED_NAMES = ['AUTH_SECRET', 'AUTH_PASSWORD', 'OPENAI_API_KEY', 'PINECONE_API_KEY']`. `OPENAI_BASE_URL` and `PINECONE_INDEX` have real defaults in `.env.example`, so they are not placeholder-checked.
  - `planEnvPush(envText: string, exampleText: string) → { values: Record<string, string>, missing: string[], placeholders: string[] }`. Both texts are parsed with `util.parseEnv`. `missing` lists required names that are absent or empty. `placeholders` lists checked names whose value equals the `.env.example` value, in `PLACEHOLDER_CHECKED_NAMES` order.
  - `vercelEnvAddArgs(name: string, environments: string[]) → string[]`, which returns `['vercel', 'env', 'add', name, '--environment', environments.join(','), '--force', '--yes']`.
  - `redact(text: string, secrets: string[]) → string`, which replaces every occurrence of each non-empty secret with `***`.
- Produces: CLI `node scripts/push-env-to-vercel.mjs [--env-file .env] [--environment production,preview]` (npm: `npm run env:push -- …`).

- [ ] **Step 1: Write the failing tests** in `scripts/env-push-lib.test.mjs`:

```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planEnvPush, vercelEnvAddArgs, redact } from './env-push-lib.mjs';

const EXAMPLE = [
  'AUTH_SECRET=your-random-secret-here', 'AUTH_PASSWORD=your-secure-password-here',
  'OPENAI_API_KEY=your-instructor-provided-key',
  'OPENAI_BASE_URL=https://cbsai.business.columbia.edu/api/v1',
  'PINECONE_API_KEY=xxxxxxxxxxxx', 'PINECONE_INDEX=mba-copilot', '',
].join('\n');
const FILLED = [
  'AUTH_SECRET=s3cr3t', 'AUTH_PASSWORD="my pass#1"', 'OPENAI_API_KEY=sk-abc',
  'OPENAI_BASE_URL=https://cbsai.business.columbia.edu/api/v1',
  'PINECONE_API_KEY=pc-abc', 'PINECONE_INDEX=mba-copilot', '',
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
  assert.deepEqual(planEnvPush(EXAMPLE, EXAMPLE).placeholders,
    ['AUTH_SECRET', 'AUTH_PASSWORD', 'OPENAI_API_KEY', 'PINECONE_API_KEY']);
});
test('missing and empty names are reported', () => {
  const plan = planEnvPush('AUTH_SECRET=\nAUTH_PASSWORD=x\n', EXAMPLE);
  assert.deepEqual(plan.missing,
    ['AUTH_SECRET', 'OPENAI_API_KEY', 'OPENAI_BASE_URL', 'PINECONE_API_KEY', 'PINECONE_INDEX']);
});
test('vercel args carry the name, never a value', () => {
  assert.deepEqual(vercelEnvAddArgs('OPENAI_API_KEY', ['production', 'preview']),
    ['vercel', 'env', 'add', 'OPENAI_API_KEY', '--environment', 'production,preview', '--force', '--yes']);
});
test('redact hides every occurrence', () => {
  assert.equal(redact('bad key sk-abc (sk-abc)', ['sk-abc', '']), 'bad key *** (***)');
});
```

- [ ] **Step 2:** Run `node --test scripts/`. Expected: FAIL (cannot find `env-push-lib.mjs`).
- [ ] **Step 3: Implement `scripts/env-push-lib.mjs`** with the Interfaces above (no npm dependencies).
- [ ] **Step 4:** Run `node --test scripts/`. Expected: 6 tests PASS.
- [ ] **Step 5: Implement the CLI `scripts/push-env-to-vercel.mjs`.**
  - Read `--env-file` (default `.env`) and `.env.example`, then call `planEnvPush`.
  - If anything is missing or still a placeholder, print `Fill in these values in <file> first: NAME, NAME` and exit 1 without contacting Vercel.
  - Otherwise, for each required name, spawn `npx` with `vercelEnvAddArgs(name, environments)` (`shell: process.platform === 'win32'`). Write the value to the child's **stdin**, capture its output, and print `✓ NAME` or `✗ NAME: ` + `redact(stderr, Object.values(values))`. Exit 1 if any push failed.
  - Never print a value.
- [ ] **Step 6:** Run `node scripts/push-env-to-vercel.mjs --env-file .env.example`. Expected: `Fill in these values in .env.example first: AUTH_SECRET, AUTH_PASSWORD, OPENAI_API_KEY, PINECONE_API_KEY`, exit code 1, no `npx` call.
- [ ] **Step 7:** Add the package.json scripts `"env:push": "node scripts/push-env-to-vercel.mjs"` and `"test:js": "node --test \"scripts/**/*.test.mjs\""`. Then commit: `feat: script that pushes .env values to Vercel without printing them`.

### Task 4: Throwaway Vercel test project and first deploy (proves W0)

**Files:** none committed (`.vercel/` is gitignored).

**Interfaces:**
- Consumes: `npm run env:push` (Task 3); the Node 26 fix (Task 2).
- Produces: local `.vercel/project.json` linked to project `mba-copilot-cleanup-test`; a Private Blob store `mba-copilot-cleanup-test-blob` connected via OIDC only; the six app env vars in production + preview; a deployment URL.

- [ ] **Step 1:** Confirm with Malek: create project `mba-copilot-cleanup-test` and Private Blob store `mba-copilot-cleanup-test-blob` on his Vercel account (deleted in Task 14).
- [ ] **Step 2:** Run `npx vercel project create mba-copilot-cleanup-test`, then `npx vercel link --yes --project mba-copilot-cleanup-test`. Add `--scope <team-slug>` if the CLI asks; `npx vercel teams ls` lists the slug. Expected: `.vercel/project.json` exists.
- [ ] **Step 3:** Run `npx vercel project protection disable mba-copilot-cleanup-test --sso`. Expected: Vercel Authentication shown as disabled (`npx vercel project protection mba-copilot-cleanup-test`).
- [ ] **Step 4:** Run `npx vercel blob create-store mba-copilot-cleanup-test-blob --access private --yes`. Expected: store created and connected to all environments.
- [ ] **Step 5:** Run `npx vercel env ls` (names only). Expected: `BLOB_STORE_ID` is listed.
  - If `BLOB_READ_WRITE_TOKEN` is also listed, remove it from every environment with `npx vercel env rm BLOB_READ_WRITE_TOKEN <env> --yes` (for production, preview and development). This makes the project match a store connected from the dashboard with default settings.
  - Re-run `env ls`. Expected: no `BLOB_READ_WRITE_TOKEN`.
- [ ] **Step 6:** Run `npm run env:push -- --environment production,preview`. Expected: six `✓` lines, no values.
- [ ] **Step 7:** Run `npx vercel deploy`. Expected: build succeeds and the URL prints. This is W0's proof. If it fails, read `npx vercel inspect <url> --logs`, fix it under Task 2's scope, and redeploy.
- [ ] **Step 8 (optional, Malek's hands):** Malek opens the URL and signs in. Expected *before the fix*: the setup banner shows the Vercel Blob check failing on this OIDC-only store, confirming spec finding 2. Record the outcome.

### Task 5: Spike — can Python GET a presigned private-blob URL? (throwaway)

**Files:** create and then delete (never committed): `scripts/spike-presign.mjs`

- [ ] **Step 1:** Run `npx vercel env pull .env.vercel-test.local` (Development environment: `BLOB_STORE_ID` + `VERCEL_OIDC_TOKEN`). Never print it. Then run `git check-ignore .env.vercel-test.local`. Expected: the path prints (covered by `.env*.local`).
- [ ] **Step 2: Write the spike.**
  1. `put('spike/hello.txt', 'hello spike', { access: 'private', addRandomSuffix: true })`.
  2. `issueSignedToken({ pathname: '*', operations: ['get'], validUntil: Date.now() + 10 * 60 * 1000 })`.
  3. `presignUrl(token, { operation: 'get', pathname: blob.pathname, access: 'private' })`.
  4. Pass the presigned URL to `uv run python -c "import sys, httpx; r = httpx.get(sys.argv[1]); print('signed', r.status_code, r.text)"`.
  5. Do the same for the unsigned `blob.url`.
  6. Print only those two lines. In `finally`, `del(blob.url)`.
- [ ] **Step 3:** Run `node --env-file=.env.vercel-test.local scripts/spike-presign.mjs`. Expected: `signed 200 hello spike`, and the unsigned GET gives 401 or 403 (proving the store is private).
- [ ] **Step 4:** Delete `scripts/spike-presign.mjs` and `.env.vercel-test.local` with `node -e "for (const f of ['scripts/spike-presign.mjs','.env.vercel-test.local']) require('fs').rmSync(f,{force:true})"`.
- [ ] **Step 5:** Report the result. PASS → Tasks 6 and 8 as written. FAIL → **STOP**, tell Malek, and amend Tasks 6 and 8 to the spec §7 fallback (credential forwarded per request) before continuing.

### Task 6: Backend — fetch parts without credentials; diagnostics accept OIDC stores

**Files:**
- Modify: `serverless/backend/index.py`: `extract_from_urls` (~L877–919) and the Blob check in `diagnostics` (~L1013–1021)
- Test: `tests/test_batched_ingestion.py`, `tests/test_diagnostics.py`

**Interfaces:**
- Consumes: request shape unchanged, `{"urls": [<presigned GET URL>, …], "filename": str}` (sent by Task 8).
- Produces: module-level `_is_vercel_blob_url(url: str) -> bool` in `index.py`.

- [ ] **Step 1: Write the failing tests.**
  - In `tests/test_batched_ingestion.py`, replace `test_extract_from_urls_authenticates_with_blob_token`. Reuse its `FakeClient`/`FakeResponse` pattern, but make `FakeClient.get` append each URL to a `calls` list.

```python
SIGNED = "https://abc.private.blob.vercel-storage.com/p1?vercel-blob-signature=x"

def test_extract_from_urls_sends_no_auth_header(monkeypatch) -> None:
    monkeypatch.setenv("BLOB_READ_WRITE_TOKEN", "vercel_blob_rw_secret")
    ...  # FakeClient records headers; fake _extract_and_dedupe as today
    asyncio.run(backend.extract_from_urls({"urls": [SIGNED], "filename": "f.pdf"}))
    assert not (captured["headers"] or {}).get("Authorization")

@pytest.mark.parametrize("url", [
    "https://evil.example.com/p1",
    "http://abc.private.blob.vercel-storage.com/p1",
    "https://blob.vercel-storage.com.evil.com/p1",
])
def test_extract_from_urls_rejects_non_blob_urls(monkeypatch, url: str) -> None:
    ...  # FakeClient appends to `calls`
    with pytest.raises(HTTPException) as exc:
        asyncio.run(backend.extract_from_urls({"urls": [url], "filename": "f.pdf"}))
    assert exc.value.status_code == 400
    assert calls == []

def test_extract_from_urls_rejected_signed_link_returns_clean_error(monkeypatch) -> None:
    ...  # FakeResponse.raise_for_status raises httpx.HTTPStatusError(
         #   "403 Forbidden", request=httpx.Request("GET", SIGNED),
         #   response=httpx.Response(403, request=httpx.Request("GET", SIGNED)))
    with pytest.raises(HTTPException) as exc:
        asyncio.run(backend.extract_from_urls({"urls": [SIGNED], "filename": "f.pdf"}))
    assert exc.value.status_code == 500
    assert exc.value.detail == "Failed to extract the document."
```

  - In `tests/test_diagnostics.py`:
    - `test_diagnostics_ok_when_index_dimension_matches`: set `BLOB_STORE_ID=store_abc` and delete `BLOB_READ_WRITE_TOKEN`. Expected: `ok is True`.
    - Add `test_diagnostics_blob_ok_with_read_write_token_only`: token set, `BLOB_STORE_ID` deleted. Expected: the Blob check has `ok is True`.
    - `test_diagnostics_flags_missing_blob_storage`: delete both variables. Expected: the Blob check has `ok is False` and `"Private" in detail`.
- [ ] **Step 2:** Run `uv run pytest tests/test_batched_ingestion.py tests/test_diagnostics.py -q`. Expected: the new and changed tests FAIL.
- [ ] **Step 3: Implement.**
  - `_is_vercel_blob_url`: `urllib.parse.urlparse`; `scheme == "https"` and hostname ends with `.blob.vercel-storage.com`.
  - `extract_from_urls`:
    - If any URL fails `_is_vercel_blob_url`, raise `HTTPException(status_code=400, detail="Invalid upload part URL")` before any fetch.
    - `client.get(url)` with no headers; delete the `BLOB_READ_WRITE_TOKEN` read.
    - Update the comment: parts arrive as short-lived signed links.
  - `diagnostics`: the store is connected when `BLOB_STORE_ID` **or** `BLOB_READ_WRITE_TOKEN` is set. Failure detail, exact copy: `No Blob store is connected. In Vercel → Storage, create a Private Blob store, connect it to this project, then redeploy (required for files larger than 4 MB).`
- [ ] **Step 4:** Run `uv run pytest -q && uv run ruff check . && uv run ty check`. Expected: all pass.
- [ ] **Step 5:** Commit: `fix: backend downloads upload parts via signed links; diagnostics accept OIDC-connected stores`.

### Task 7: Node dependency refresh

**Files:** Modify: `package.json`, `package-lock.json`, plus any `.ts`/`.tsx` files the type upgrade breaks.

- [ ] **Step 1:** Run `npm install next@16.4.6 eslint-config-next@16.4.6 @vercel/blob@^2.9.0 react@^19.3.1 react-dom@^19.3.1 && npm install -D @types/react@^19 @types/react-dom@^19 && npm update`.
- [ ] **Step 2:** Run `npm ls next-auth && npm outdated`.
  - Expected: `next-auth@5.0.0-beta.32`.
  - Only the skipped majors remain in `outdated`: tailwindcss, eslint, @eslint/js, typescript, lucide-react, react-markdown, react-dropzone. Ignore `next-auth`'s v4 "latest".
- [ ] **Step 3:** Run `npm run lint && npm run build`. Expected: both pass. Fix React 19 type errors where they appear (e.g. the global `JSX` namespace is gone; use `React.JSX`).
- [ ] **Step 4:** Run `npm audit --omit=dev` and record the summary in the task report. Fix only high/critical findings that have non-major fixes.
- [ ] **Step 5:** Commit: `chore: refresh Node dependencies (Next 16.4, React 19.3 types, Blob SDK 2.9)`.

### Task 8: Upload route uses signed links; shared backend headers

**Files:**
- Create: `lib/blob.ts`, `lib/blob.test.ts`, `lib/backend.test.ts`
- Modify:
  - `lib/backend.ts`
  - `app/api/upload-chunk/route.ts`
  - `app/api/backend/[...path]/route.ts`
  - `tsconfig.json` (add `"allowImportingTsExtensions": true`, so the tests can `import … from './blob.ts'`)
  - `package.json` (`"test:js": "node --test \"lib/**/*.test.ts\" \"scripts/**/*.test.mjs\""`)
  - `README.md` (Step 6 paragraph)

**Interfaces:**
- Consumes: Task 6's backend (accepts presigned URLs, no auth header).
- Produces:
  - `lib/blob.ts`:
    - `blobPathnameFromUrl(url: string): string`. Throws `Error('Not a Vercel Blob URL')` unless the URL is https on a `.blob.vercel-storage.com` host; otherwise returns the decoded pathname without its leading `/`.
    - `PART_LINK_TTL_MS = 10 * 60 * 1000`.
    - `blobUploadErrorMessage(err: unknown): string`.
  - `lib/backend.ts`: `backendHeaders(contentType?: string): Record<string, string>`. Returns `Content-Type` (default `application/json`), `X-Internal-Auth: internalAuthToken()`, and `x-vercel-protection-bypass` only when `VERCEL_AUTOMATION_BYPASS_SECRET` is set.

- [ ] **Step 1: Write the failing tests** (`node:test` + `node:assert/strict`):

```ts
// lib/blob.test.ts
test('blobPathnameFromUrl returns the pathname of a private blob URL', () => {
  assert.equal(blobPathnameFromUrl('https://abc.private.blob.vercel-storage.com/chunk-part-1-123-xyz'),
    'chunk-part-1-123-xyz');
});
test('blobPathnameFromUrl rejects other hosts and plain http', () => {
  for (const url of ['https://evil.example.com/x', 'http://abc.private.blob.vercel-storage.com/x',
    'https://blob.vercel-storage.com.evil.com/x']) assert.throws(() => blobPathnameFromUrl(url));
});
test('blobUploadErrorMessage tells the student to use a Private, connected store', () => {
  const message = blobUploadErrorMessage(new Error('Access denied'));
  assert.match(message, /Private/);
  assert.match(message, /connect/i);
  assert.match(message, /Access denied/);
});
// lib/backend.test.ts
test('backendHeaders sends the internal-auth token derived from AUTH_SECRET', () => {
  process.env.AUTH_SECRET = 's';
  assert.equal(backendHeaders()['X-Internal-Auth'], createHash('sha256').update('s').digest('hex'));
  assert.equal(backendHeaders()['Content-Type'], 'application/json');
});
test('backendHeaders adds the protection-bypass header only when configured', () => {
  delete process.env.VERCEL_AUTOMATION_BYPASS_SECRET;
  assert.equal(backendHeaders()['x-vercel-protection-bypass'], undefined);
  process.env.VERCEL_AUTOMATION_BYPASS_SECRET = 'b';
  assert.equal(backendHeaders()['x-vercel-protection-bypass'], 'b');
});
```

- [ ] **Step 2:** Run `npm run test:js`. Expected: FAIL (`lib/blob.ts` missing, `backendHeaders` not exported).
- [ ] **Step 3: Implement `lib/blob.ts` and `backendHeaders`.** `blobUploadErrorMessage` copy: `Could not store this part of the upload. Make sure your Vercel Blob store is Private and connected to this project, then redeploy.` followed by ` (<err.message>)` when `err` is an `Error`.
- [ ] **Step 4:** Run `npm run test:js`. Expected: all PASS.
- [ ] **Step 5: Wire up the routes.**
  - `handlePart`: wrap `put` in try/catch. Log the full error server-side and return `{ error: blobUploadErrorMessage(err) }` with status 500.
  - `handleExtract`:
    - Call `issueSignedToken({ pathname: '*', operations: ['get'], validUntil: Date.now() + PART_LINK_TTL_MS })` once.
    - Build `urls` with `presignUrl(token, { operation: 'get', pathname: blobPathnameFromUrl(u), access: 'private' })` for each sorted part URL. Each URL is signed for one file and the signing secret never leaves Node, so a wildcard read token still limits Python to exactly these parts.
    - POST `{ urls, filename }` with `backendHeaders()`. Never log presigned URLs.
    - Keep `del()` of the original part URLs in `finally`.
  - `[...path]` route: `headers: backendHeaders(request.headers.get('Content-Type') || 'application/json')`.
- [ ] **Step 6: Update README Step 6.** Replace `Vercel adds the \`BLOB_READ_WRITE_TOKEN\` variable automatically. The store **must be Private** — the backend reads upload parts with that token, so your documents are never exposed at a public URL.` with `Vercel connects the store to your project automatically — there's no token to copy. The store **must be Private**: the app hands the backend short-lived signed links to each upload part, so your documents are never exposed at a public URL.`
- [ ] **Step 7:** Run `npm run lint && npm run build`. Expected: pass.
- [ ] **Step 8: Early check on the test project.**
  - Run `npx vercel deploy`. Malek signs in and uploads a PDF larger than 4 MB. Expected: upload completes and the setup banner is gone.
  - Run `npx vercel logs <url>`. Expected: no errors from `/api/upload-chunk` or `/backend/extract-from-urls`.
  - If Malek is unavailable, defer this check to Task 14.
- [ ] **Step 9:** Commit: `fix: upload route hands the backend signed links; one helper for backend headers`.

### Task 9: Python dependency refresh (pinecone rename, explicit httpx)

**Files:**
- Modify:
  - `pyproject.toml`, `uv.lock`, `requirements.txt`
  - `package.json` (script `requirements`), `.mise.toml` (task `requirements` → `npm run requirements`)
  - `serverless/backend/index.py` and `tests/test_diagnostics.py`, only where Step 2's decision rules require it

- [ ] **Step 1: Pin new versions.**
  - Set `[project].dependencies`:
    - `fastapi>=0.165.0,<0.166.0`
    - `uvicorn[standard]>=0.55.0,<0.56.0`
    - `openai>=3.60.0,<4.0.0`
    - `pinecone>=10.3.0,<11.0.0`
    - `httpx>=0.29.0,<0.30.0` (openai 3.x no longer installs `httpx`, and the backend imports it)
    - `python-multipart>=0.0.34,<0.0.35`
    - `pymupdf>=1.27.1,<2.0.0`
    - `python-docx>=1.2.0,<2.0.0`
    - `python-dotenv>=1.2.4,<2.0.0`
    - `python-pptx>=1.0.2,<2.0.0`
    - `tiktoken>=0.14.0,<1.0.0`
  - Remove `pinecone-client`.
  - Dev group: `ruff>=0.17.6`, `pytest>=9.2.0`, `ty>=0.0.112`.
  - Run `uv lock --upgrade && uv sync`.
- [ ] **Step 2: Apply the Pinecone decision rules.** Run `uv run python -c "import pinecone; from pinecone import Pinecone; print(pinecone.__version__, hasattr(pinecone, 'Index'), hasattr(Pinecone, 'indexes'))"`.
  - (a) If `pinecone.Index` is missing, change the `TYPE_CHECKING` import to the module path `ty` resolves (the 10.x docs list `pinecone.data`).
  - (b) If `Pinecone` has `indexes`, diagnostics uses `pc.indexes.describe(config.PINECONE_INDEX).dimension`, and the diagnostics tests mock `fake_pc.indexes.describe.return_value.dimension`. Otherwise keep `describe_index`.
- [ ] **Step 3:** Run `uv run ruff format . && uv run ruff check . && uv run ty check && uv run pytest -q`. Expected: all pass. Fix any new ruff/ty findings.
- [ ] **Step 4: Regenerate `requirements.txt`.**
  - Add `"requirements": "uv export --format requirements-txt --no-dev --no-hashes --no-emit-project -o requirements.txt"` to package.json, and point the mise `requirements` task at it.
  - Run `npm run requirements`. Expected: `requirements.txt` contains `pinecone==10.3.` and `httpx==0.29.`, and no `pinecone-client` or `-e .`.
- [ ] **Step 5:** Commit: `chore: refresh Python dependencies (pinecone rename, explicit httpx, FastAPI/uvicorn/multipart)`.

### Task 10: Live check against CBS + Pinecone

**Files:**
- Create: `scripts/live_check.py`
- Modify: `package.json` (`"check:live": "uv run --env-file .env python scripts/live_check.py"`), `.mise.toml` (task `live-check` → `npm run check:live`)

**Interfaces:**
- Consumes, from `serverless.backend.index`:
  - `generate_answer(question, context) -> str`
  - `generate_embedding(text) -> list[float]`
  - `_embed_and_store(document_id, filename, uploaded_at, total_chunks, structured_chunks) -> int` (chunks need `text`, `chunk_index`)
  - `query_similar(embedding, top_k, document_ids) -> list[dict]`
  - `delete_document(document_id) -> None`
  - `get_pinecone_index()`, `config`
- Produces: `run_checks(index_name: str | None) -> bool` and `main() -> int` (exit code).

- [ ] **Step 1: Write the script.**
  - Print the endpoint host (`urlparse(config.OPENAI_BASE_URL).hostname`) and the index name.
  - Then print `PASS <check>` or `FAIL <check>: <ExceptionType>[ status=<code>]` for each check below. **Never print `str(exception)`**: OpenAI auth errors quote part of the key.
  1. **chat:** `generate_answer("Reply with the single word OK.", "")` returns non-empty.
  2. **ingest:** with `doc_id = f"livecheck_{uuid4().hex[:12]}"`, `_embed_and_store(doc_id, "live-check.txt", <utc iso now>, 1, [{"text": "MBA Copilot live check sentence about pineapple logistics.", "chunk_index": 0}]) == 1`.
  3. **query:** poll for up to 30 s until `query_similar(generate_embedding("pineapple logistics"), top_k=5, document_ids=[doc_id])` returns a match whose `document_id == doc_id`.
  4. **delete** (in `finally`): `delete_document(doc_id)`, then poll for up to 30 s until `get_pinecone_index().list(prefix=f"{doc_id}_")` yields no IDs.
  - `--fresh-index` mode: create a temporary serverless index `livecheck-<hex>` (dimension 1024, cosine, AWS us-east-1). Point `config.PINECONE_INDEX` at it and reset the cached `_pinecone_index`, run checks 2–4, then delete the index in `finally`.
- [ ] **Step 2:** Confirm with Malek: the script writes and then deletes one throwaway vector in his real index.
- [ ] **Step 3:** Run `npm run check:live`. Expected: host `cbsai.business.columbia.edu`, then `PASS chat`, `PASS ingest`, `PASS query`, `PASS delete`, exit 0.
- [ ] **Step 4: Decide the openai version.**
  - If a check fails for an SDK reason on openai 3.x, set `openai>=2.0.0,<3.0.0` and rerun. If it still fails, use `openai>=1.109.1,<2.0.0`.
  - If a failure is not SDK-related (network, keys), stop and report.
  - Run `npm run requirements` after any bound change and record the major that passed.
- [ ] **Step 5: (Added during planning; confirm with Malek, skip if he declines.)** Run `npm run check:live -- --fresh-index`.
  - This tells piece 2 whether a *newly created* index still accepts this app's vector upserts. Pinecone 10.x notes say indexes created with API `2026-07` may refuse them.
  - Record the result; a failure here doesn't block this plan.
- [ ] **Step 6:** Run `uv run ruff check . && uv run ty check && uv run pytest -q`, then commit: `feat: live check against the OpenAI-compatible endpoint and Pinecone`.

### Task 11: Cross-platform scripts (npm is the entry point; mise delegates)

**Files:**
- Create: `scripts/clean.mjs`, `scripts/clean.test.mjs`, `scripts/smoke-dev.mjs`, `.gitattributes`
- Modify:
  - `package.json` (scripts; devDependency `concurrently@^10`)
  - `.mise.toml`
  - `.python-version` (`3.12`)
  - `.claude/settings.json` (becomes `{}`; the Unix-only hooks return cross-platform in piece 2)

**Interfaces:**
- Produces: the final npm scripts, which CI (Task 12) and the docs (Task 13) use: `setup, dev, dev:api, dev:all, build, start, lint, test, test:py, test:js, smoke, check:live, requirements, env:push, clean, nuke`.
- Produces: `scripts/clean.mjs` exports `findPycacheDirs(root: string): string[]` (skips `node_modules`, `.venv`, `.git`) and `cleanTargets(root: string, options: { all: boolean }): string[]`. It runs as a CLI when executed directly (`--all` = nuke).

- [ ] **Step 1: Write the failing test** in `scripts/clean.test.mjs`.
  - Fixture: a temp dir (`fs.mkdtempSync`) containing `a/__pycache__`, `node_modules/x/__pycache__` and `.venv/y/__pycache__`.
  - `findPycacheDirs` returns only `<tmp>/a/__pycache__`.
  - `cleanTargets(tmp, { all: false })` contains `.next` and `.pytest_cache` paths but not `.venv` or `node_modules`.
  - `cleanTargets(tmp, { all: true })` contains both.
- [ ] **Step 2:** Run `npm run test:js`. Expected: FAIL (`clean.mjs` missing).
- [ ] **Step 3: Implement `scripts/clean.mjs`.**
  - `fs.rmSync(path, { recursive: true, force: true })` on each target, plus `*.pyc` files outside the skipped dirs.
  - Targets: `.next`, `node_modules/.cache`, `.ruff_cache`, `.mypy_cache`, `.pytest_cache`, and every `__pycache__`.
  - `all` adds `.venv` and `node_modules`.
- [ ] **Step 4:** Run `npm run test:js`. Expected: PASS.
- [ ] **Step 5: Implement `scripts/smoke-dev.mjs`.**
  - Spawn `npm run dev:all` (`shell` on win32, `detached` elsewhere).
  - Every 2 s, for up to 180 s, GET `http://127.0.0.1:8000/health` (expect 200) and `http://localhost:3000/` with `redirect: 'manual'` (expect status < 500).
  - Stop the process tree: `taskkill /pid <pid> /T /F` on win32, `process.kill(-pid)` elsewhere.
  - Print `dev servers up: api <status>, web <status>` and exit 0, or exit 1 with the last error.
- [ ] **Step 6: Set the npm scripts.**
  - `"setup": "npm install && uv sync"`
  - `"dev:api": "uv run uvicorn serverless.backend.index:app --reload --port 8000"`
  - `"dev:all": "concurrently -k -n web,api -c cyan,magenta \"npm:dev\" \"npm:dev:api\""`
  - `"test": "npm run test:py && npm run test:js"`
  - `"test:py": "uv run pytest"`
  - `"smoke": "node scripts/smoke-dev.mjs"`
  - `"clean": "node scripts/clean.mjs"`
  - `"nuke": "node scripts/clean.mjs --all"`
  - Keep `dev`, `build`, `start`, `lint`, `check:live`, `requirements`, `env:push`, `test:js`.
  - Run `npm install -D concurrently@^10`.
- [ ] **Step 7: Rewrite `.mise.toml`.**
  - `setup`, `dev`, `dev-api`, `dev-all`, `build`, `test`, `requirements`, `live-check`, `smoke`, `clean` and `nuke` run `npm run <script>`.
  - `format`, `lint`, `typecheck` and `check` stay uv/npm one-liners, using `ruff … .` (whole project) and `ty check`.
  - Keep `[env] _.file = ".env"`, `python.uv_venv_auto`, `node = "26"`.
- [ ] **Step 8:** Set `.python-version` to `3.12`. Write `.gitattributes`:

```
* text=auto eol=lf
*.png binary
*.jpg binary
*.ico binary
*.pdf binary
```

  Then run `git add --renormalize . && git status --short`. Expected: only this task's files change.
- [ ] **Step 9:** Run `uv sync && uv run python --version && npm run test:js && npm run smoke && mise run test`. Expected: Python `3.12.x`, tests PASS, `dev servers up: api 200, web 3xx/200`.
- [ ] **Step 10:** Commit: `feat: cross-platform dev scripts (npm entry point, mise delegates, LF line endings)`.

### Task 12: CI on Linux, Windows and macOS

**Files:** Modify: `.github/workflows/ci.yml`

- [ ] **Step 1: Write the workflow** with two jobs.
  - **`checks`** (ubuntu-latest):
    1. Set up: checkout; `astral-sh/setup-uv@v10.3.0` (cache); `actions/setup-node` with Node 26 (npm cache).
    2. Python checks: `uv sync`; `uv run ruff format --check .`; `uv run ruff check .`; `uv run ty check`.
    3. Requirements drift: `npm run requirements && git diff --exit-code requirements.txt`.
    4. Lint: `npm ci`; `npm run lint`.
  - **`platforms`**: matrix `os: [ubuntu-latest, windows-latest, macos-latest]`, `fail-fast: false`.
    - Steps: the same setup, then `npm ci`, `uv sync`, `npm test`, `npm run build`, `npm run smoke`.
    - Job-level `env`: the six placeholders from today's CI build step.
- [ ] **Step 2:** Commit: `ci: test, build and smoke-run dev on Linux, Windows and macOS`.
- [ ] **Step 3:** Confirm with Malek, then `git push -u origin chore/repo-cleanup`. Note: this also triggers a Vercel preview on his existing project, which should now build.
- [ ] **Step 4:** Run `gh run watch` on the new run. Expected: all 4 jobs green. Fix any OS-specific failure in the owning task's files, commit, push, and re-watch.

### Task 13: Leftovers and docs

**Files:**
- Delete: `app/api/test/route.ts`
- Modify: `next.config.js`, `CLAUDE.md`, `README.md`

- [ ] **Step 1: Remove the unused server-action limit.** Run `grep -rn "use server" app lib`. Expected: no output. Then remove the `experimental.serverActions` block from `next.config.js`.
- [ ] **Step 2:** Delete `app/api/test/route.ts`, then run `npm run build`. Expected: passes, and the route list has no `/api/test`.
- [ ] **Step 3: Update CLAUDE.md** (it stays CLAUDE.md until piece 2):
  - Stack: Next.js 16.4.
  - Commands: npm scripts as the cross-platform entry point (`setup`, `dev:all`, `test`, `lint`, `requirements`, `check:live`, `env:push`), with "`mise run <task>` mirrors these for maintainers".
  - Gotchas:
    - Functions max 300 s (Fluid), not 60 s.
    - Node 26.x (Vercel no longer offers 20).
    - Blob: connected stores get `BLOB_STORE_ID` + `VERCEL_OIDC_TOKEN`; the Next upload route presigns short-lived GET links, and the Python backend holds no Blob credential.
    - `requirements.txt` is exported from `uv.lock`, and CI fails on drift.
- [ ] **Step 4: Update README.md.**
  - Local Development:
    - Prerequisites: Node 26 LTS and uv; mise optional.
    - Install commands: macOS `brew install node uv`; Windows `winget install OpenJS.NodeJS.LTS` and `powershell -ExecutionPolicy ByPass -c "irm https://astral.sh/uv/install.ps1 | iex"`.
    - Quick start: `npm run setup`, copy `.env.example` to `.env`, `npm run dev:all`.
    - A Tasks table of npm scripts, noting `mise run <same name>`.
    - A note that large uploads locally need Blob credentials (`npx vercel env pull` or a `BLOB_READ_WRITE_TOKEN` in `.env`).
  - Env-var table: generate `AUTH_SECRET` with `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"`.
  - For Instructors step 3: Node + uv and `npm run dev:all`.
  - Project Structure: add `scripts/`.
  - Troubleshooting:
    - mise is optional.
    - Port check: `lsof -i :8000` (macOS) / `netstat -ano | findstr :8000` (Windows).
    - `npm run nuke` then `npm run setup`.
- [ ] **Step 5:** Run `grep -n "Node 20\|3\.12\.2\|make requirements\|60s\|60-second" README.md CLAUDE.md`. Expected: no output.
- [ ] **Step 6:** Commit: `docs: README and CLAUDE.md match the cross-platform setup; remove leftovers`.

### Task 14: Final verification on the test project, then teardown

- [ ] **Step 1:** Run `npx vercel deploy` from the final branch state. Expected: build succeeds.
- [ ] **Step 2: Malek's checklist** on that URL. He signs in; Claude never types the password.
  - Expected: no setup banner.
  - Upload a PDF under 4 MB and one over 4 MB; both complete.
  - Ask a question that cites the large one; the answer cites it.
  - Delete that document; it disappears.
  - Record each result.
- [ ] **Step 3:** Run `npx vercel logs <url>`. Expected: no errors from `/api/upload-chunk`, `/api/backend/*` or `/backend/*`.
- [ ] **Step 4: Teardown** (confirm with Malek first).
  - Run `npx vercel remove mba-copilot-cleanup-test --yes`.
  - Malek runs `! npx vercel blob delete-store <store-id>`. It is interactive; get the store id from the CLI's blob store listing or the dashboard.
  - Then run `node -e "require('fs').rmSync('.vercel',{recursive:true,force:true})"`.
- [ ] **Step 5:** Run `git status --short`. Expected: clean.

### Task 15: PR, merge, production

- [ ] **Step 1: Open the PR** after confirming with Malek.
  - `gh pr create --title "Repo cleanup: deployable again, Windows + Mac, current deps"`.
  - The body summarizes W0–W5 and the evidence (build-log cause, spike, live check, test-project checklist, CI matrix), and ends with `https://claude.ai/code/session_012SG5mpyJzUDvXMn6fWZ4dB`.
- [ ] **Step 2: Wait for checks.**
  - Wait for every check on the latest commit to finish green, including any review check.
  - Read what reviewers posted and address blocking findings (commit, push, re-wait).
- [ ] **Step 3:** Merge only on Malek's go-ahead, with squash, as the repo's history does: `gh pr merge --squash`.
- [ ] **Step 4:** Run `gh api repos/malekbensliman/mba-copilot/deployments --jq '.[0] | {environment, ref}'`, and check that deployment's status. Expected: a Production deployment for the merge commit with state `success`.
- [ ] **Step 5:** With Malek's OK, close PR #18 with the comment `Folded into #<new PR>.`
