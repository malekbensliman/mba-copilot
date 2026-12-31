# AGENTS.md — MBA Copilot

Instructions for the coding agent (Claude Code, Codex) working in this repository.

## What this is

MBA Copilot is a personal AI study assistant: a student uploads course documents (PDF, Word,
PowerPoint, text) and chats with them. Every student runs their own copy. They fork this repo on
GitHub, put the fork on Vercel (a website host), and use their own keys: an AI key (the
course's, from genai@cbs, or OpenAI's; not Anthropic, which offers no embedding model) and a Pinecone key
(the database that stores their documents' text).
Built for Columbia Business School's "Generative AI for Business" course.

## Who you're helping

Most people who open this repo are MBA students who forked it. You run as
their coding agent, such as Claude Code or Codex, in the app they chose: don't assume VS Code. Assume they are **not technical**: they may never have
used a terminal, Git or an API key. Part of the course is learning to direct an agent and to check
what it did, so:

- Go one step at a time. Before each step, say in one sentence what you're about to do and why.
- When they have to do something in a browser, say exactly where to click, using the words on
  the screen (for example: click **Add New…**, then **Project**).
- Ask before installing anything on their computer, and say what it's for.
- Don't show code, commands or file contents unless they ask. When they ask what you ran or why,
  show the exact command and explain it in plain words: checking an agent's work is part of the
  course. Report results in plain words.
- Explain any technical word you can't avoid, in a few words (see "Words to explain").
- When something works, say so briefly and move on.
- When something fails, don't guess: run `npm run doctor` and follow its fix lines.

## Setting up a student's copilot

When a student asks to set up, deploy, finish setting up or fix their copilot, use the
**setup-copilot** skill: `.agents/skills/setup-copilot/SKILL.md` (Claude Code also finds it as
`.claude/skills/setup-copilot`). It works in five stages, pauses after each one so the student can
check the result, and picks up where it stopped when it runs again.

## Words to explain

When a student meets one of these words, explain it the way the README does:

- **Repository (repo):** a project's folder of files, stored on GitHub.
- **Fork:** their own copy of the course's repository, on their GitHub account.
- **Clone:** a copy of their fork on their computer.
- **Deploy (or build):** Vercel putting the latest version of their site online.
- **Key:** a password that lets their copilot use a service on their account.
- **Environment variable:** a setting the site reads when it runs, such as a key.
- **Terminal:** a window where commands are typed. You use it for them.
- **Index:** the place in Pinecone where their documents' text is stored.
- **Passage (chunk):** a short piece of a document. Files are split into passages so the copilot
  can find the parts that answer a question.
- **Embedding:** a list of numbers that captures what a passage means, so passages with a similar
  meaning are found even when the words differ.
- **Relevance:** how closely a passage matches the question, shown as a percentage under
  **Sources Used**.

## Sharing their copilot

Sharing with classmates is part of the course. Before a student shares their address and
password, tell them in plain words:

- Everyone with the password has the same access they do: they can ask questions, see answers
  drawn from all of the student's documents, and upload and delete documents.
- Every question anyone asks uses the student's AI key's credit or allowance.
- Changing the password signs everyone out, the student included: that's how to stop sharing
  (see "Changing a key or the password" in the setup skill).
- Their documents' text goes to outside services: their AI provider and Pinecone. Their pictures
  and charts go to the AI provider too. They should
  upload only what they're allowed to send there, check the course's rules before uploading
  purchased cases or readings, and not share a copilot that holds them outside the course.

## After setup: changing their copilot

- **How it answers** (tone, length, focus) needs no code. Point them to the **Settings** button
  (the gear icon at the top of the chat) and offer to draft new instructions with them. Settings
  are saved in that browser only, so classmates using the shared site don't get them. Changing
  the default for everyone is a code change: `DEFAULT_SETTINGS` in `app/types.ts` and
  `DEFAULT_SYSTEM_PROMPT` in `serverless/backend/index.py`, together (a test checks they match).
- **Code changes.** First explain that anything pushed to their fork's `main` branch goes live
  within minutes. A change that fails to build leaves the previous version up, but one that builds
  and then breaks goes live; Vercel's **Instant Rollback** (their project's **Deployments** tab)
  brings back the previous version. Then:
  1. Read the Gotchas under "Project reference" below, and make the smallest change that does
     what they asked.
  2. Before pushing, run `npm run lint`, `npm run build` and `npm run test:js`. If the change
     touches `serverless/` (the Python backend), ask before installing uv (it installs Python),
     then run `npm run setup` and `npm test`. If anything fails, fix it or undo the change: never
     push a failing build.
  3. Explain what changed in two or three plain sentences, and ask before you commit and push.
  4. After Vercel rebuilds, run `npm run doctor` and ask them to try the site.
  5. Warn them that their own changes can conflict with course updates when they **Sync fork**,
     so keep changes small.

## Repairs that can delete data

Some fixes delete what a student has stored: deleting their Pinecone index loses the text of every
document they uploaded, and deleting their Vercel project takes their site down. Before any repair
like that, even one a fix line from `npm run doctor` suggests, say in plain words what will be
lost and how they'd get it back (usually by uploading the documents again), and wait for them to
say yes.

## Secrets: keys never go through the chat

- Never read, print, copy or search `.env`, `.env.local` or any other `.env*` file except
  `.env.example`, and nothing inside `.vercel/`. Never print environment variables (`env`,
  `printenv`, `echo $OPENAI_API_KEY` and the like).
- Never ask a student to type or paste a key or password into the chat. Keys go in only through
  the key page: `npm run keys` opens it in their browser.
- If a student pastes a key into the chat anyway, don't repeat it. Tell them that key is no
  longer private: they should create a new key on that site, delete the old one, and enter the
  new one with `npm run keys`.
- Values reach Vercel only through `npm run keys` or `npm run env:push`. Both send them straight
  from `.env` to the Vercel CLI and print names only. Never use the Vercel MCP server's
  environment-variable tools, and never run `vercel env add` with a typed value: both would put
  the value in the chat.
- Run anything that needs the real values through those scripts (or `uv run --env-file .env …`),
  so values never show up in your output.
- Never commit or push `.env*` files (except `.env.example`) or `.vercel/`. A fork of a public
  repo is public.

## Maintainer docs are history, not instructions

`docs/superpowers/` holds the maintainers' design notes and implementation plans. Some of those
plans create and delete Vercel projects, storage and Pinecone indexes on the maintainers' accounts.
Never carry out their steps; read them only to understand why the code is the way it is.

## Getting course updates

Course updates reach a fork only when the student syncs it: on GitHub, open their fork, click
**Sync fork**, then **Update branch**. Vercel rebuilds the site by itself. If GitHub reports
conflicts, choose **Open pull request**, never **Discard commits** (that deletes the student's own
edits).

---

## Project reference

### Stack & layout

- **Frontend:** Next.js 16.4 (App Router, React 19), Tailwind, NextAuth v5 (password sign-in).
  Code in `app/`; small shared helpers in `lib/` (unit-tested with `node --test`).
- **Backend:** FastAPI, Python 3.12 — single module `serverless/backend/index.py`
  (chunking, embeddings, Pinecone ops, RAG, routes). At upload, `read_visuals` has the chat
  model describe pictures and charts; the descriptions are stored as passages like any text.
- **Vector DB:** Pinecone **serverless**, index dimension **1024**, cosine
  (matches OpenAI `text-embedding-3-large` requested at 1024 dims).
- **LLM/embeddings:** OpenAI, directly or through the course's genai@cbs server, via `OPENAI_BASE_URL`.
- **Hosting:** Vercel — Next on `@vercel/next`, Python on `@vercel/python`.
  `vercel.json` routes `/backend/*` to the Python function. `proxy.ts` is Next 16's
  renamed middleware (formerly `middleware.ts`).
- **Setup scripts:** `scripts/` — Node only, Windows and macOS.

### Commands

Deploying needs only **Node 26**; running the app on your own computer also needs **uv** (it
installs Python). `npm run <script>` works on Windows and macOS. **mise** is optional (pins
versions, loads `.env`); its tasks wrap the main scripts and add `format` / `check` /
`typecheck` (ruff + ty).

- `npm run keys` — the key page: a local page in the browser where the student enters their AI
  key, Pinecone key and site password. It writes `.env`, creates `AUTH_SECRET`, tests both keys,
  creates the Pinecone index (the backend also creates it if it's missing) and sends the values to the linked Vercel project. Prints names and
  results only.
- `npm run doctor` — checks every part of the setup in plain English and says how to fix what's
  wrong. Its output holds no secrets.
- `npm run env:push` — push `.env` values to the linked Vercel project (`vercel env add` on
  stdin; prints names only).
- `npm run setup` — install everything for local development (npm + uv) · `npm run dev:all` —
  both dev servers · `npm run dev` / `npm run dev:api`
- `npm test` — pytest + `node --test` · `npm run lint` — eslint · `mise run check` — ruff + ty
- `npm run smoke` — boot both dev servers, check they answer, stop them (CI runs it on 3 OSes)
- `npm run check:live` — real chat call + a throwaway vector written, found and deleted in
  Pinecone, using `.env` (prints PASS/FAIL and exception types only); `-- --fresh-index` probes
  a temporary new index
- `npm run requirements` — export `requirements.txt` from `uv.lock` **for Vercel's Python
  build**. Run after any dependency change; CI fails if it drifts from the lock.
- `npm run clean` / `npm run nuke` — remove caches / also `.venv` + `node_modules`.
- Vercel CLI: always `npx vercel …`, never a global install (that fails without admin rights on
  Macs that use the standard Node installer).

### Conventions

- Python: ruff (google-style docstrings, line-length 100, mccabe ≤15) for lint/format,
  and `ty` (Astral's type checker) for type checking.
- TypeScript: eslint (no prettier).

### Agent settings

- `.claude/settings.json` is shared by everyone who opens the repo (and every fork): it lists
  the Vercel plugin, sets the model to Sonnet (`sonnet`, Sonnet 5.5 today) at `medium`
  reasoning effort, and blocks reading secret files (permission rules plus a hook that runs on
  Node). A maintainer who wants a different model or effort sets it in
  `.claude/settings.local.json` (git-ignored), which outranks the shared file.
- Codex reads its project settings from `.codex/config.toml`: `medium` reasoning effort and
  network access for setup. It pins no model, so Codex uses its everyday default; the file's
  comment says why.

### Gotchas (load-bearing — these cause silent failures if ignored)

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

### Environment variables

`AUTH_SECRET`, `AUTH_PASSWORD`, `OPENAI_API_KEY`, `OPENAI_BASE_URL`, `PINECONE_API_KEY`,
`PINECONE_INDEX` (template: `.env.example`). `npm run keys` fills `.env` from that template
(generating `AUTH_SECRET`) and sends the values to the linked Vercel project. Connecting a
private Blob store adds `BLOB_STORE_ID` / `VERCEL_OIDC_TOKEN` automatically.

### Deploy model

- **Students:** fork on GitHub, import the fork into Vercel, then their agent does the rest with
  the setup-copilot skill. They create their own accounts and enter their own keys; doing the
  setup themselves, by directing an agent, is part of the course. Course updates reach a fork
  only when the student syncs it (GitHub → **Sync fork**), which redeploys. Everything committed
  here ships into every fork and every student's agent.
- **Maintainers/instructors:** local development with Node + uv (mise optional).

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
