# CLAUDE.md — MBA Copilot

Personal RAG copilot for MBA students: upload course documents, chat with them.
Each student **self-deploys their own instance** (fork → Vercel) with their own
OpenAI + Pinecone keys. Built for a Columbia Business School GenAI course.

## Stack & layout

- **Frontend:** Next.js 16.4 (App Router, React 19), Tailwind, NextAuth v5. Code in `app/`;
  small shared helpers in `lib/` (unit-tested with `node --test`).
- **Backend:** FastAPI, Python 3.12 — single module `serverless/backend/index.py`
  (chunking, embeddings, Pinecone ops, RAG, routes).
- **Vector DB:** Pinecone **serverless**, index dimension **1024**, cosine
  (matches OpenAI `text-embedding-3-large` requested at 1024 dims).
- **LLM/embeddings:** OpenAI, or CBS's OpenAI-compatible endpoint via `OPENAI_BASE_URL`.
- **Hosting:** Vercel — Next on `@vercel/next`, Python on `@vercel/python`.
  `vercel.json` routes `/backend/*` to the Python function. `proxy.ts` is Next 16's
  renamed middleware (formerly `middleware.ts`).

## Commands (local dev — works on Windows and macOS)

Needs only **Node 26** + **uv**. `npm run <script>` is the cross-platform entry point;
**mise** is optional (pins versions, loads `.env`); its tasks wrap the main scripts
(`mise run dev-all`, `mise run live-check`, …) and add `format` / `check` / `typecheck` (ruff + ty).

- `npm run setup` — install everything · `npm run dev:all` — both servers · `npm run dev` / `npm run dev:api`
- `npm test` — pytest + `node --test` · `npm run lint` — eslint · `mise run check` — ruff + ty
- `npm run smoke` — boot both dev servers, check they answer, stop them (CI runs it on 3 OSes)
- `npm run check:live` — real chat call + a throwaway vector written, found and deleted in
  Pinecone, using `.env` (prints PASS/FAIL and exception types only); `-- --fresh-index` probes
  a temporary new index
- `npm run requirements` — export `requirements.txt` from `uv.lock` **for Vercel's Python
  build**. Run after any dependency change; CI fails if it drifts from the lock.
- `npm run env:push` — push `.env` values to the linked Vercel project via `vercel env add`
  on stdin, printing names only (keeps keys out of an agent's chat).
- `npm run clean` / `npm run nuke` — remove caches / also `.venv` + `node_modules`.

## Conventions

- Python: ruff (google-style docstrings, line-length 100, mccabe ≤15) for lint/format,
  and `ty` (Astral's type checker) for type checking.
- TypeScript: eslint (no prettier).

## Gotchas (load-bearing — these cause silent failures if ignored)

- **Pinecone serverless does NOT support delete-by-metadata-filter.** Always delete by
  **ID**: chunk IDs are `{document_id}_chunk_{i}`, so list by prefix `{document_id}_` then
  delete those IDs. Query-by-filter is fine; *delete*-by-filter is not. *Update*-by-filter
  works (`index.update(filter=…, set_metadata=…)`, asynchronous, returns `matched_records`):
  moving a document between folders rewrites its `filename` path that way, one call per document.
- **Vercel free tier: 4.5MB request-body limit; functions max 300s** (Fluid compute).
  Large files upload via chunked Blob upload; document processing is batched from the
  browser so each request stays well under the limit.
- **Node 26.x** (`engines`, `.mise.toml`, CI). Vercel no longer offers Node 20 — pinning
  an unavailable major makes every deploy fail.
- **Vercel Blob must be private** — never expose student documents at public URLs. A
  connected store injects `BLOB_STORE_ID` + `VERCEL_OIDC_TOKEN` (`BLOB_READ_WRITE_TOKEN`
  only if opted in), so **never make code depend on `BLOB_READ_WRITE_TOKEN`**: the Next
  upload route (JS SDK, which handles OIDC) presigns short-lived GET links for each part,
  and the Python backend downloads those with no Blob credential at all.
- **Pinecone SDK 10:** `index.list()` yields `ListResponse` pages of `ListItem` objects
  (use `item.id`), not ID strings; use `pc.index(...)` / `pc.indexes.describe(...)`.
- **`/backend/*` must be reached only through the auth-gated Next forwarding route**
  (shared token derived from `AUTH_SECRET`); never leave the Python endpoints open.
- Never return raw tracebacks to clients — log server-side, return clean messages.

## Environment variables

`AUTH_SECRET`, `AUTH_PASSWORD`, `OPENAI_API_KEY`, `OPENAI_BASE_URL`, `PINECONE_API_KEY`,
`PINECONE_INDEX`. Students fill a blank `.env` and paste it into Vercel's env-var screen.
Connecting a Blob store adds `BLOB_STORE_ID` / `VERCEL_OIDC_TOKEN` automatically.
**Never read or print `.env` values** (they'd land in the chat): move them with
`npm run env:push`, and run secret-needing commands through `uv run --env-file .env …`.

## Deploy model

- **Students:** browser-only — fork the repo, create the Pinecone index (1024 dims),
  web-generate `AUTH_SECRET`, fill + paste `.env` into Vercel, deploy. Doing the setup
  themselves is intentional — it's part of the course. Course updates reach a fork only when
  the student syncs it (GitHub → **Sync fork**), which redeploys; everything committed here
  ships into every fork.
- **Maintainers/instructors:** terminal OK — Node + uv (mise optional) local dev.

## Active work

The 2026-11 rework moves student setup to their coding agents (Claude Code / Codex), in
three pieces: (1) repo cleanup — deployable again, Windows + Mac, current deps
(`docs/superpowers/specs/2026-11-28-repo-cleanup-cross-platform-design.md`, plan in
`docs/superpowers/plans/`); (2) agent-led setup (AGENTS.md, setup skill, secrets moved
file → script → Vercel CLI, never through the chat); (3) "take it further" extras.
