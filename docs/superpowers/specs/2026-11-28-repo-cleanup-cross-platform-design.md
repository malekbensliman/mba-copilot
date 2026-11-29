# Repo cleanup: deployable again, Windows + Mac, current deps — design

- **Date:** 2026-11-28
- **Status:** approved by Malek on 2026-11-28; implemented on `chore/repo-cleanup` (PR #19)
- **Piece 1 of 3.** (1) this cleanup → (2) agent-led student setup (AGENTS.md, setup skill,
  Vercel MCP/CLI, README rewrite) → (3) "take it further" skills/subagents. Each piece gets
  its own design; this one is the foundation the other two build on.

## 1. Intent

This year every student starts the course with VS Code and a coding agent (Claude Code or
Codex). Piece 2 will have the student's agent take them from zero to a deployed app, with the
student creating accounts, getting keys, approving steps and checking results — "directing an
agent through real infrastructure, and checking what it did." The course goals are unchanged:
(1) exposure to the steps from code to a deployed product, (2) a useful tool for the rest of
their studies.

That only works if the repo itself is sound. Today it isn't: it no longer deploys, large uploads
break on stores connected the default way, local dev assumes a Unix shell, and several
dependencies are past end-of-life. This piece fixes the base so an agent (or a person) following
the docs on Windows or macOS gets a working app.

## 2. Findings that drive this work

1. **Vercel deploys are failing.** Every deployment through 2026-05-30 succeeded; every one since
   at least 2026-09-08 failed — including the previews for PR #17, which only touched docs. So
   the cause is environmental and `main` would almost certainly fail if redeployed today. Cause
   not yet confirmed (the log needs a Vercel login). Leading hypothesis: Vercel no longer offers
   Node 20 (its docs list `26.x` (default), `24.x`, `22.x`) while `package.json` pins
   `engines.node: "20.x"`. Failed deployment to inspect: `dpl_7eR33NBgoACidh9PqMStZZht5zvu`.
2. **Blob credential gap.** Connecting a Blob store now injects `BLOB_STORE_ID` +
   `VERCEL_OIDC_TOKEN`; `BLOB_READ_WRITE_TOKEN` is added only if the "Add a read-write token env
   var" box is ticked. The Node upload route uses the JS SDK, which falls back to OIDC (it uses
   OIDC only when `BLOB_STORE_ID` is set), so it *should* work — unverified, since nothing has
   deployed since September. The Python download in `serverless/backend/index.py` (`extract_from_urls`, ~line 898)
   and the diagnostics check (~line 1013) read **only** `BLOB_READ_WRITE_TOKEN` → large uploads
   fail with 401/403 and the setup banner falsely reports Blob as unconnected.
   (History: in Feb the code wrote `access: 'public'` and students who made Private stores hit a
   mismatch; in May (#13) the code switched to `access: 'private'`. Private is correct now; a
   store's access mode is fixed at creation.)
3. **Windows breaks local dev.** `.mise.toml` tasks use POSIX shell (`trap 'kill 0'`, `rm -rf`,
   `find`); the `.claude/settings.json` hooks need `jq` and `sh`, and still say `make requirements`.
4. **Stale dependencies.** Node 20 (EOL 2026-04-30); `python-multipart` 0.0.6 (known security
   fixes since); `fastapi` 0.109 / `uvicorn` 0.27; `pinecone-client` (deprecated package name,
   now `pinecone`); `openai` 1.x; `@vercel/blob` 2.4; `next` 16.1; `@types/react` 18 against
   React 19.
5. **Leftovers / misleading config and docs.** `app/api/test/route.ts`; `next.config.js` sets a
   2 GB server-action body limit although the app has no server actions and Vercel caps bodies
   anyway; CLAUDE.md says "60s function cap" (Hobby with Fluid compute: 300 s default and max);
   README says mise pins Python (uv does); `.python-version` pins an old patch (3.12.2);
   `requirements.txt` is produced by re-resolving `pyproject.toml` (`uv pip compile`) instead of
   exporting the lock, so it can drift from `uv.lock`.
6. **Open PRs.** #18 (guardrails + ty rollout) and #17 (AGENTS.md) are both unmerged.

## 3. Goals

- **G1** A fresh fork deploys successfully on Vercel Hobby (preview and production).
- **G2** Large-file upload works with a **Private** Blob store connected the default way — no
  extra checkbox, no extra env var.
- **G3** Local dev works on Windows (PowerShell) and macOS with only **Node + uv** installed:
  install, run both servers, run tests, build. mise stays available, optional.
- **G4** Dependencies current where it matters (security, end-of-life, correctness);
  `uv.lock`, `requirements.txt` and `package-lock.json` in sync, enforced by CI.
- **G5** CI proves G3 on `windows-latest`, `macos-latest` and `ubuntu-latest`.
- **G6** README (local dev + factual fixes) and CLAUDE.md match reality.

## 4. Non-goals

- The student Quick Start rewrite, agent-led setup, AGENTS.md, skills, MCP config (piece 2).
  README Quick Start gets only the factual corrections G1/G2 require.
- "Take it further" skills and subagents (piece 3).
- Cosmetic major upgrades: Tailwind 4, ESLint 10, TypeScript 7, lucide-react 1,
  react-markdown 10, react-dropzone majors, PyMuPDF 2.
- Leaving the legacy `builds` array in `vercel.json` — unless the deploy failure's root cause
  requires it (see W0).
- Reworking the 4.5 MB chunked-upload design (a 20 MiB request-body beta exists but is unconfirmed).

## 5. Anti-goals (would make this a failure even if it "works")

- Any fix that requires a student to tick a setting or add an env var by hand — the February
  lesson.
- Windows as a second-class path ("use WSL").
- Breaking the maintainer's `mise run …` workflow.
- Python holding a *standing* store-wide Blob credential (in its env or config). (The
  per-request fallback in §7 is allowed only if signed links fail verification.)

## 6. Constraints

- Vercel Hobby: 4.5 MB request body for server uploads; functions max 300 s with Fluid compute
  (default for new projects since 2025-04-23 — not confirmed for legacy `builds` projects);
  Blob free tier (1 GB, 2,000 advanced ops/month); Python runtime 3.12 (default), 3.13, 3.14.
- Pinecone serverless: delete by **ID** only; index is 1024-dim cosine with external (OpenAI)
  embeddings.
- The CBS endpoint is OpenAI-compatible; any `openai` SDK upgrade must still work against it for
  `chat.completions.create` and `embeddings.create(dimensions=1024)`.
- `/backend/*` stays reachable only through the auth-gated Next route (`X-Internal-Auth`).
- Never read or print `.env`; anything needing secrets runs through the loader
  (`mise run …` / `uv run --env-file .env …`).
- Machine conventions: uv provides Python via `.python-version` (mise "Pattern B"); ruff + ty;
  eslint, no prettier.

## 7. Approaches (decided with Malek)

**Blob credential for the Python download**
- **Chosen — signed links.** The Node route (already authenticated via OIDC or token) issues a
  short-lived, get-only signed token (`issueSignedToken`) and presigns each part URL
  (`presignUrl({ operation: 'get', access: 'private', … })`). Python receives those URLs and does
  plain GETs — it holds no Blob credential at all. Works whichever way the store was connected.
  Unverified: that a non-JS client can GET a presigned private URL (docs show only JS `fetch`;
  the CDN verifies the signature, so it should) — verify on the preview deploy.
- **Fallback — forward the credential per request.** Node passes the credential the SDK resolved
  (read-write token or OIDC token) to Python on the existing internal call; Python uses it as
  `Authorization: Bearer …` (Vercel's private-storage docs show this working with
  `$VERCEL_OIDC_TOKEN` as well as `$BLOB_READ_WRITE_TOKEN`). A credential crosses Node→Python
  per request, but Python never stores one. Use only if the W1 signed-link spike fails, and tell
  Malek before switching.
- Rejected — require `BLOB_READ_WRITE_TOKEN` / the checkbox: a fragile student-side step.

**Cross-platform local dev**
- **Chosen — cross-platform core, mise as a thin layer.** npm scripts are the source of truth for
  everything a student runs (Node is required anyway); `concurrently` runs both servers; a small
  Node script replaces `rm -rf`/`find`. mise tasks call the npm scripts. Students need only Node
  + uv.
- Rejected — mise-only with Windows-safe tasks: every Windows student must install and activate
  mise in PowerShell.
- Rejected — npm-only, drop mise: breaks the maintainer convention.

## 8. Design

### W0 — Restore a passing Vercel build (do first)

- Read the failed build log (`npx vercel inspect dpl_7eR33NBgoACidh9PqMStZZht5zvu --logs` after
  `vercel login`, or the dashboard) and confirm or reject the Node 20 hypothesis.
- Move to **Node 26.x** everywhere: `package.json` `engines.node: "26.x"`, `.mise.toml`
  `node = "26"`, CI `node-version: 26`, `@types/node` 26. *(Claude's call, changed from "24" in
  the conversation: 26 is Vercel's default and the current LTS a student downloads from
  nodejs.org, so local, CI and deploy all match.)*
- If the root cause is something else, fix it. **If it requires moving off the legacy `builds`
  config, stop and check with Malek first** — that's a structural change.
- Done when a preview deploy of this branch builds and serves.

### W1 — Blob: signed links, no credential in Python

- **Start with a spike** (throwaway, before the real change): put a private blob, presign a get
  URL with `issueSignedToken` + `presignUrl`, and GET it from Python `httpx` with no auth header.
  Run it locally against the test project's store (credentials via `vercel env pull`). Pass →
  proceed; fail → the §7 fallback, after telling Malek.
- `app/api/upload-chunk/route.ts`
  - Parts keep `access: 'private'`. On `extract`, issue one get-only signed token scoped as
    narrowly as practical (ideally a per-upload pathname prefix; the client would send an upload
    id with each part), expiring in ≤10 minutes; presign each part URL; send those URLs to Python.
  - If `put` fails because the store isn't Private (e.g. a Public store), return a clear message:
    "Your Blob store must be Private — create a Private store in Vercel → Storage, connect it,
    redeploy." (The exact error the SDK throws for an access mismatch is undocumented; match what
    it actually throws.)
  - Cleanup of parts (`del`) unchanged.
- `lib/backend.ts` + `app/api/backend/[...path]/route.ts`: build the backend-call headers in one
  helper (internal auth + `x-vercel-protection-bypass` when `VERCEL_AUTOMATION_BYPASS_SECRET` is
  set) and use it in both forwarding routes. Today only `upload-chunk` sends the bypass header,
  so the general proxy fails on deployments that have Vercel Authentication on.
- `serverless/backend/index.py`
  - `extract_from_urls`: remove the `Authorization` header and the `BLOB_READ_WRITE_TOKEN` read;
    plain GET; keep `raise_for_status`. Accept only `https://*.blob.vercel-storage.com` URLs
    (cheap SSRF guard on an endpoint that fetches caller-supplied URLs).
  - `/diagnostics` Blob check: pass when `BLOB_STORE_ID` **or** `BLOB_READ_WRITE_TOKEN` is set;
    failure text says to create a **Private** store, connect it, redeploy.
- README Step 6: replace "Vercel adds the `BLOB_READ_WRITE_TOKEN` variable automatically" with
  wording that doesn't name a specific variable.
- Local dev: small files need no Blob. Large files locally need Blob credentials on the Node side
  (`vercel env pull` for a short-lived OIDC token, or a `BLOB_READ_WRITE_TOKEN` in `.env`) —
  document in README local dev.
- Tests: update `extract_from_urls` tests (no auth header; non-Blob hosts rejected) and the
  diagnostics test.

### W2 — Cross-platform local dev

- `package.json` scripts (the cross-platform source of truth):
  `setup` (`npm install` + `uv sync`), `dev` (Next), `dev:api`
  (`uv run uvicorn serverless.backend.index:app --reload --port 8000`), `dev:all` (`concurrently`,
  kill-others on exit, labelled `web`/`api`), `build`, `start`, `lint`, `test` (`uv run pytest`),
  `requirements` (see W3), `clean` / `nuke` (`node scripts/clean.mjs [--all]`).
- `scripts/clean.mjs`: `fs.rmSync(…, { recursive: true, force: true })` for build/cache dirs;
  walk for `__pycache__` / `*.pyc`, skipping `node_modules` and `.venv`; `--all` also removes
  `.venv` and `node_modules`.
- `.mise.toml`: tasks that touched the shell delegate to the npm scripts; single-command tasks
  (`format`, `lint`, `typecheck`, `check`, `test`) stay as-is (they're already cross-platform).
  `node = "26"`. Keep `[env] _.file = ".env"` and `python.uv_venv_auto`.
- `.gitattributes`: `* text=auto eol=lf` so Windows checkouts don't get CRLF.
- `.python-version`: `3.12` (latest 3.12 patch; matches Vercel's default runtime).
- `.claude/settings.json`: remove the two Unix-only hooks (piece 2 brings back cross-platform
  ones). Python already loads `.env` itself (`load_dotenv()`), and Next does natively, so the npm
  path needs no mise.

### W3 — Dependencies

- **Python:** `fastapi`, `uvicorn[standard]`, `python-multipart`, `tiktoken`, `python-dotenv`,
  `python-docx`, `python-pptx` → latest; `pymupdf` → latest 1.x; `pinecone-client` → `pinecone`
  (latest); `openai` → the newest major in which the code's `chat.completions.create` and
  `embeddings.create(dimensions=…)` still work against both api.openai.com and the CBS endpoint
  (if the newest major breaks that, use the last compatible one and note why). Keep the existing
  "below next major" upper-bound style. Dev: `ruff`, `ty`, `pytest` → latest.
- **Node:** `next` + `eslint-config-next` 16.4.x, `@vercel/blob` 2.9.x (needs the presign APIs),
  `react`/`react-dom` 19.3.x, `@types/react`/`@types/react-dom` 19 (fix any type errors),
  `@types/node` 26, minor/patch bumps for the rest. `next-auth` stays on the v5 beta line (npm's
  `latest` tag is v4 — do not downgrade). Add `concurrently`.
- **`requirements.txt`** is exported from the lock:
  `uv export --format requirements-txt --no-dev --no-hashes --no-emit-project -o requirements.txt`
  (Vercel's docs don't state precedence between `requirements.txt`, `pyproject.toml` and
  `uv.lock`, so all three must agree). CI fails if it's out of date.

### W4 — CI

- Fold in PR #18: `setup-uv` current major, `ty check` on the whole project, the `FakeIndex.list`
  shadowing fix in `tests/test_pinecone_ops.py`, `.github/dependabot.yml` (grouped ruff/ty +
  Actions), `.worktreeinclude`, `.gitignore` `.claude/worktrees/`.
- Keep the Linux lint/format/types job.
- New matrix job on `ubuntu-latest`, `windows-latest`, `macos-latest`: Node 26 + uv; `npm ci`;
  `uv sync`; `uv run pytest`; `npm run build` (placeholder env vars, as today); start
  `npm run dev:all` in the background, poll `http://localhost:8000/health` (200) and
  `http://localhost:3000` (200 or redirect) until up or ~120 s, then stop it.
- `requirements.txt` drift check.

### W5 — Leftovers and docs

- Delete `app/api/test/route.ts`. Remove the `serverActions.bodySizeLimit` block from
  `next.config.js` (confirm no `'use server'` usage first).
- `vercel.json`: keep `builds`; keep `maxDuration: 300` (the Hobby max).
- CLAUDE.md: update the facts (Node 26, 300 s limit, Blob OIDC + signed links, npm scripts as the
  cross-platform entry point, mise for maintainers, `requirements.txt` exported from the lock).
  It stays `CLAUDE.md` for now; the AGENTS.md move (#17) lands in piece 2.
- README: Local Development rewritten for Windows + macOS (install Node LTS + uv; `npm run setup`;
  `npm run dev:all`; mise optional for maintainers); Troubleshooting port check for both OSes
  (`lsof -i :8000` / `netstat -ano | findstr :8000`); Step 6 fix (W1); Tasks and Project
  Structure updated.

## 9. Verification (definition of done)

1. CI green on all three operating systems.
2. Locally on macOS: `uv run pytest`, `mise run check`, `npm run lint`, `npm run build`.
3. Live check against the real services using Malek's `.env` through the loader (values never
   printed): one short `chat.completions.create`, then embed → upsert → query → delete-by-ID of
   a throwaway document with a unique ID, in Malek's real Pinecone index, then confirm it's gone.
   **Endpoint: CBS only** (decided with Malek — it's the students' default; the `openai` library
   targets api.openai.com natively, so CBS is the riskier side). `openai` is upgraded only if
   this passes against CBS.
4. **Throwaway Vercel test project** (decided with Malek), mirroring a student's setup today:
   - Malek runs `vercel login` once (`! npx vercel login`); the builder does the rest with the
     Vercel CLI, including reading the W0 build log.
   - A temporary project on Malek's Vercel account (e.g. `mba-copilot-cleanup-test`), deployed
     from this branch; a **fresh Private Blob store connected with default settings** (no
     read-write-token checkbox); Vercel Authentication **off**.
   - Env vars loaded by a small script that reads `.env` and pipes each value to
     `vercel env add` on stdin, printing only names/status — a first version of piece 2's script
     (§11), so Malek's keys never enter the chat.
   - The W1 spike runs locally against this project's store (`vercel env pull` into a dedicated,
     gitignored file that is deleted afterwards and never printed).
   - On the deployment: build succeeds; sign in; setup banner clean; upload a small file (<4 MB)
     and a large one (>4 MB, exercising Blob + signed links); ask a question that cites it;
     delete the document.
   - Afterwards: delete the test project and its store.
5. After merge: production deploy of Malek's existing project succeeds.

Actions that reach outside the machine — creating/deleting the test project and store, pushing
the branch, the live Pinecone write, closing PR #18 after merge — are confirmed with Malek at
the time.

## 10. Left to the builder

- Exact signed-token scoping and expiry (within: get-only, ≤10 min, narrowest practical scope).
- `concurrently` flags/colours; `clean.mjs` details.
- Whether `npm run build` runs on all three OSes or only Linux.
- Commit granularity (suggested: one commit per workstream, W0 first).

## 11. Carried into piece 2 (decided 2026-11-28, recorded here so it isn't lost)

**Secrets never pass through the coding agent's chat.** Students put keys into `.env`
themselves; scripts move them file → tool:
- Env vars reach Vercel through a cross-platform script that reads `.env` and pipes each value to
  `vercel env add NAME <environment>` on stdin, printing only names and success/failure — never
  values, not even masked. Vercel MCP's env-var tool is **not** used: its value is a tool
  parameter, so the agent would have to read and emit the key (sent to the model provider, kept
  in the local transcript).
- `AUTH_SECRET` is generated by a script directly into `.env` (no website step).
- The Pinecone index is created by a script that reads `PINECONE_API_KEY` from the environment.
- Vercel MCP is used only for non-secret work (project creation, deploy status, build/runtime
  logs).
- Defense in depth: permission rules denying `.env` reads, plus a Claude Code hook that blocks
  them (also a good teaching example for piece 2's hooks).

**Risk found during planning — newly created Pinecone indexes.** Pinecone's v10 SDK migration
notes say indexes created with API version `2026-07` get a document schema and refuse
vectors-API upserts ("This index has a document schema, so writes must go through the documents
API"); the notes are inconsistent about whether the deprecated `create_index(dimension=…)` form
still yields a classic vector index. Existing indexes are unaffected. Piece 1's live check
optionally probes a fresh index (plan Task 10, Step 5); piece 2's index-creation script — and
today's README console instructions — must be checked against a freshly created index.
*Probed 2026-11-28:* an index created with pinecone 10.3's `pc.indexes.create(name,
dimension=1024, metric="cosine", spec=ServerlessSpec("aws", "us-east-1"))` accepted this app's
upserts, queries and deletes (`npm run check:live -- --fresh-index`), so a setup script can use
that call. An index made in the Pinecone console is still unchecked.

**Found during implementation — Next.js writes `AGENTS.md`.** Next 16.4's `next dev`, when it
detects an AI coding agent, creates/updates `AGENTS.md` with a managed
`<!-- BEGIN:nextjs-agent-rules -->` block (telling agents to read the bundled Next docs in
`node_modules/next/dist/docs/` before writing code) and re-adds it if removed; opt out with
`agentRules: false` in `next.config`. Piece 1 neither commits nor disables it. Piece 2's
`AGENTS.md` must decide: keep that block (it's useful guidance for students' agents) or opt out.

**Requested 2026-11-28 — students' agents set up Vercel with Vercel's own playbook.** Vercel
publishes an agent playbook at `https://vercel.com/get-started.md` (the student tells their agent
"Set up Vercel for me. Fetch https://vercel.com/get-started.md and follow it"). Per machine and
agent it: installs the CLI globally (`npm install --global vercel@latest`) and signs in
(`vercel login`, or `vercel signup` — the student does the browser step); installs the Vercel
plugin (`npx plugins add vercel/vercel-plugin`, standalone skills as fallback) — the same plugin as
`vercel@claude-plugins-official`, which for Claude Code bundles the Vercel MCP server
(`https://mcp.vercel.com`, OAuth); and connects MCP (Codex: `codex mcp add vercel --url
https://mcp.vercel.com`, then `codex mcp login vercel`). It deliberately creates and links no
project. Piece 2 must reconcile:
- Order: the playbook is the agent's Vercel onboarding; the repo's setup skill then creates and
  links the student's project (`vercel link`) and runs `npm run env:push`.
- The secrets rule above still wins: the plugin and MCP expose env-var tools, so `AGENTS.md` and
  the setup skill must route env vars through `npm run env:push` only.
- The plugin's telemetry is on by default (daily ping, random install ID, agent type, names of its
  own skills; no prompts, commands or paths); `VERCEL_PLUGIN_TELEMETRY=off` disables it. Decide
  whether to tell students or set it.
- Scope: the playbook installs at user level — fine for students. Maintainer machines keep the
  plugin per-repo (dotfiles context-cost rule); Malek's runs at `--scope local`.
- Check on Windows (PowerShell) and with Codex: the global install, `npx plugins add` (does it
  support Codex?), and the MCP OAuth step.

**Reminded 2026-11-28 — students start from a fork.** Each student forks the course repo (README
Step 2) and imports the fork into Vercel (Step 5). Their agent therefore works in a clone of their
own fork, and their Vercel project is Git-connected: pushes to the fork's `main` deploy to
production, other branches to preview. Piece 2 must account for:
- Linking: the setup skill links the clone to the project the student imported (`vercel link
  --project <name>`), never a second one. If the agent creates the project itself, it connects
  the fork (`vercel git connect`); a project's first CLI deploy goes to production.
- Order: env vars reach only new deployments, so `npm run env:push` is followed by a redeploy (or
  runs before the first deploy); it replaces the paste step of the import screen.
- Updates reach a fork only when the student syncs it (GitHub → Sync fork, or `gh repo sync`),
  which redeploys. README Step 9 says so from piece 1 on: this merge's Node 26 fix needs it.
- A fork of a public repo is public: `.env*` and `.vercel/` stay git-ignored, and agents never
  commit or push them.
- Everything committed ships into every fork and every student's agent context: `CLAUDE.md`
  (maintainer-facing, its "Active work" points to this plan), the `docs/superpowers/` specs and
  plans (whose tasks create and delete Vercel resources), `.claude/settings.json`. Piece 2
  decides what students' agents read (`AGENTS.md`) and keeps maintainer plans from steering them.
- Imported projects start with Vercel Authentication on. README Step 6 has students turn it off;
  the setup skill can check it (`vercel project protection <project>`) instead of trusting it.
- GitHub Actions stay off in a fork until the student enables them, so CI is an upstream check.
- Piece 1's evidence for the fork path: the CLI test deploy built from the tracked files (plus
  tool caches the build ignores), and PR #19's Vercel preview is the Git build a fork uses.
