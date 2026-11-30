# MBA Copilot

Your personal AI assistant for MBA coursework. Upload your course materials and chat with them using RAG (Retrieval-Augmented Generation).

**Stack:** Next.js + Python (FastAPI) + Pinecone + OpenAI

---

## Table of Contents

- [Quick Start (For Students)](#quick-start-for-students)
- [For Instructors: Complete Setup](#for-instructors-complete-setup)
- [Local Development](#local-development)
- [Project Structure](#project-structure)
- [Customization](#customization)
- [Troubleshooting](#troubleshooting)
- [Cost Estimates](#cost-estimates)

---

## Quick Start (For Students)

You'll set up your own copilot with a coding agent: an AI assistant that runs on your computer and can take actions for you. You create the accounts and enter your own keys; the agent does the rest. It stops after each stage so you can check what it did. You don't need to know how to code. Plan for about 45 minutes.

### Before you start (in your browser)

1. **GitHub.** Create a free account at <a href="https://github.com/signup" target="_blank">github.com</a> if you don't have one.
2. **Fork this repo.** Open <a href="https://github.com/malekbensliman/mba-copilot" target="_blank">github.com/malekbensliman/mba-copilot</a>, click **Fork** (top right), then **Create fork**. This makes your own copy at `github.com/YOUR-NAME/mba-copilot`.
3. **Vercel** (hosts your site). Sign up at <a href="https://vercel.com/signup" target="_blank">vercel.com</a> on the free **Hobby** plan, with **Continue with GitHub**.
4. **Pinecone** (stores your documents' text). Create a free account at <a href="https://app.pinecone.io" target="_blank">app.pinecone.io</a>; you can skip the optional questions.
5. **Your AI key.** Columbia students: get yours at <a href="https://cbsai.business.columbia.edu" target="_blank">cbsai.business.columbia.edu</a>. Otherwise, create an OpenAI key at <a href="https://platform.openai.com/api-keys" target="_blank">platform.openai.com</a> (pay-as-you-go, about $1–5 a semester). Keep the page open; you'll paste the key later, into a secure page, not into the chat.
6. **Your agent.** Install the <a href="https://claude.ai/download" target="_blank">Claude desktop app</a> and sign in; you'll use its **Code** feature. Codex works too.

### Set up with your agent

1. In the app, start a new Code session in your **Documents** folder and type (with your GitHub username instead of YOUR-NAME):

   > Clone https://github.com/YOUR-NAME/mba-copilot for me

2. When it's done, start a **new** session in the new **mba-copilot** folder (inside Documents) and type:

   > Set up my MBA Copilot

3. Follow along. The agent works in five stages and pauses after each one with one thing for you to check. When it looks right, say **continue**. If you stop halfway, open the folder again later and type *Set up my MBA Copilot*: it picks up where you left off. (Before Node is installed you may see a notice about a skipped "hook", a safety check that needs Node. That's expected.)

| Stage | What happens | What you check |
| --- | --- | --- |
| 1. Tools | It installs what's missing (it asks first) and signs you in to Vercel | Your Vercel username |
| 2. Vercel project | You import your fork on vercel.com; the agent links your folder to it | Your project on the Vercel dashboard |
| 3. Keys | A page opens in your browser: paste your two keys and choose a password for your site. It tests the keys, creates your Pinecone index and sends everything to Vercel | Index **mba-copilot** (1024 dimensions) in Pinecone |
| 4. Files & access | You create a private file store in Vercel (for big PDFs); the agent rebuilds your site | The private store in Vercel's **Storage** tab |
| 5. Final check | The agent checks every part; you sign in, upload a PDF and ask a question | Your copilot answers |

**Your keys never go into the chat.** You type them only into the key page, which saves them on your computer and sends them to Vercel. If you paste a key into the chat by mistake, create a new key on that site, delete the old one, and enter the new one in the key page.

**If something goes wrong,** ask your agent to run `npm run doctor`. It checks every part of your setup and says how to fix what's wrong. Its output contains no keys or passwords, so you can send it to your instructor.

> No agent? Every step is written out in [`.agents/skills/setup-copilot/SKILL.md`](.agents/skills/setup-copilot/SKILL.md); you can follow it yourself in a terminal.

### Signing in and sharing

- Open your site's address (it ends in `.vercel.app`; your agent gives it to you, and it's on your Vercel dashboard). Type your password, and you stay signed in for 30 days.
- To share your copilot, give someone the address and the password.
- To change the password (which signs everyone else out), ask your agent: *Change my copilot's password*. It opens the key page again, then rebuilds your site.

### Getting course updates

Fixes and new features reach your copy only when you sync it:

1. Open your fork on GitHub.
2. Click **Sync fork**, then **Update branch**.
3. Vercel rebuilds your site by itself (2–3 minutes).

If GitHub reports conflicts, one of your own edits overlaps the update. Choose **Open pull request** to resolve them, not **Discard commits**, which deletes your edits.

Changes you make to your fork on GitHub (or that you publish from your computer) also rebuild your site automatically.

---

## For Instructors: Complete Setup

The [Quick Start](#quick-start-for-students) above is written for **students** forking your published copy. If you want to **adopt this template for your own course** — rename, customize, distribute to students — here's the short version.

### Adopt this template

1. **Fork** this repository on GitHub to your account or course organization.
2. **Clone** your fork locally to test and customize:
   ```bash
   git clone https://github.com/YOUR_USERNAME/mba-copilot.git
   cd mba-copilot
   ```
3. **Set up local development** — follow [Local Development](#local-development) below to install Node + uv (Windows or macOS), enter your keys with `npm run keys`, and run `npm run dev:all` to verify everything works locally.
4. **Customize** as needed — see [Customization](#customization) for the AI model, system prompt, RAG settings, and colors.
5. **Deploy your own copy** — open your clone with your coding agent and say *Set up my MBA Copilot*, as in the student [Quick Start](#quick-start-for-students).
6. **Distribute** — change the fork link in this README's Quick Start to your repository, then share its URL with students; they fork yours and follow the Quick Start.

### Optional: set your course's defaults

`npm run keys` builds each student's `.env` from `.env.example`, so set course-wide defaults there in your fork: for example `OPENAI_BASE_URL` for your school's OpenAI-compatible endpoint (Columbia's `cbsai.business.columbia.edu` is the default), with a comment saying where students get their key.

> ⚠️ **Never put an `AUTH_SECRET` in a shared file.** `npm run keys` generates a separate one for every student. A shared secret would let anyone who has it forge a session cookie on another student's deployment and bypass `AUTH_PASSWORD`.

---

## Local Development

### Prerequisites

Works on **Windows and macOS**. You need two tools:

- <a href="https://nodejs.org/" target="_blank">Node.js 26</a> (the current LTS) — runs the Next.js frontend and the project scripts
- <a href="https://docs.astral.sh/uv/" target="_blank">uv</a> — installs Python 3.12 and the backend's dependencies for you

```bash
# macOS (Homebrew)
brew install node uv
```

```powershell
# Windows (PowerShell)
winget install OpenJS.NodeJS.LTS
powershell -ExecutionPolicy ByPass -c "irm https://astral.sh/uv/install.ps1 | iex"
```

<a href="https://mise.jdx.dev/" target="_blank">mise</a> is optional: it pins the same versions, auto-loads `.env`, and its tasks wrap the main npm scripts below (`mise run dev-all` for `npm run dev:all`, and so on) plus Python-only `format`, `check` and `typecheck`; `mise tasks` lists them.

### Quick Start

```bash
# One-time setup: installs Node packages, then Python 3.12 + backend deps (via uv)
npm run setup

# Enter your keys in the page that opens; it writes .env (and creates AUTH_SECRET)
npm run keys

# Start both servers (frontend on :3000, backend on :8000); Ctrl+C stops both
npm run dev:all
```

Or run them separately, in two terminals: `npm run dev:api` (backend) and `npm run dev` (frontend). You can also copy `.env.example` to `.env` and fill it in by hand.

> **Large uploads locally:** files over 4 MB go through Vercel Blob, so they need Blob credentials on your machine — run `npx vercel link`, then `npx vercel env pull` in your own terminal (this repo blocks agents from pulling keys; it writes short-lived credentials to `.env.local`; the store's connection must include the **Development** environment — Storage → your store → Projects), or add a `BLOB_READ_WRITE_TOKEN` to `.env`. Smaller files work without it.

### Tasks

The same commands work in PowerShell and in macOS/Linux shells:

```bash
npm run setup         # Install Node (npm) + Python (uv) dependencies
npm run keys          # Key page: enter your keys; writes .env, creates the index, updates Vercel
npm run doctor        # Check every part of the setup and say how to fix what's wrong
npm run dev:all       # Start frontend (:3000) and backend (:8000) together
npm run dev           # Frontend only (Next.js)
npm run dev:api       # Backend only (FastAPI)
npm run build         # Build the Next.js app for production
npm test              # Python tests (pytest) + script tests (node --test)
npm run lint          # Lint TypeScript (eslint)
npm run smoke         # Start both servers, check they answer, then stop them
npm run check:live    # Live check with your .env: one chat call + a throwaway vector in Pinecone
npm run requirements  # Export requirements.txt from uv.lock for Vercel (after dep changes)
npm run env:push      # Push .env values to your linked Vercel project (prints names only)
npm run clean         # Remove build artifacts and caches
npm run nuke          # Full reset (removes .venv + node_modules), then run npm run setup
```

Python formatting and type checks run through uv: `uv run ruff format .`, `uv run ruff check .`, `uv run ty check` (or `mise run format` / `mise run check`).

### How Local Development Works

```
┌─────────────────────────────────────────┐
│         http://localhost:3000           │
│              (Next.js)                  │
│                                         │
│  Your browser talks to Next.js, which   │
│  gates /api/backend/* with the session  │
│  and forwards to the Python backend     │
└─────────────────────────────────────────┘
                    │
                    │ /api/backend/* (authenticated)
                    ▼
┌─────────────────────────────────────────┐
│         http://localhost:8000           │
│            (FastAPI/Python)             │
│                                         │
│  Handles all backend logic:             │
│  • Document processing                  │
│  • Embeddings                           │
│  • Pinecone operations                  │
│  • Chat completions                     │
└─────────────────────────────────────────┘
```

In development the Next.js `/api/backend/*` route verifies the session and forwards requests to FastAPI on `localhost:8000`. In production, `vercel.json` routes `/backend/*` to the Python serverless function, and that same `/api/backend/*` route forwards to it with an internal-auth header.

### Environment Variables

`npm run keys` fills these in for you. By hand, copy `.env.example` to `.env`.

| Variable           | Required | Description                                                                                  |
| ------------------ | -------- | -------------------------------------------------------------------------------------------- |
| `AUTH_SECRET`      | Yes      | Server-side key that signs login sessions. `npm run keys` generates it; by hand: `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"` |
| `AUTH_PASSWORD`    | Yes      | Password for accessing the app                                                               |
| `OPENAI_API_KEY`   | Yes      | Your OpenAI API key (from OpenAI or instructor)                                              |
| `OPENAI_BASE_URL`  | Yes      | OpenAI endpoint: `https://api.openai.com/v1` or `https://cbsai.business.columbia.edu/api/v1` |
| `PINECONE_API_KEY` | Yes      | Your Pinecone API key                                                                        |
| `PINECONE_INDEX`   | No       | Index name (default: `mba-copilot`; `npm run keys` creates it)                               |

---

## Project Structure

```
mba-copilot/
├── serverless/
│   └── backend/
│       └── index.py          # Python backend (FastAPI): chunking, embeddings, Pinecone, RAG
├── app/
│   ├── layout.tsx            # Next.js layout
│   ├── page.tsx              # Main chat UI
│   ├── components/           # DocumentTree, SettingsModal, PasswordGate, ...
│   ├── api/backend/[...path]/ # Authenticated proxy to the Python backend
│   ├── api/upload-chunk/     # Chunked large-file upload
│   └── types.ts              # TypeScript types
├── lib/                      # Shared helpers: backend proxy headers, Blob signed links (+ tests)
├── scripts/                  # Cross-platform scripts: keys, doctor, env:push, clean, smoke test (+ tests)
├── auth.ts, proxy.ts         # NextAuth (proxy.ts is Next 16's renamed middleware)
├── tests/                    # Python tests (pytest)
├── AGENTS.md                 # Instructions for coding agents (Claude Code reads it through CLAUDE.md)
├── .agents/skills/           # The setup-copilot skill your agent follows
├── .claude/                  # Claude Code settings + a pointer to the setup skill
├── docs/superpowers/         # Maintainers' design history (agents never run these plans)
├── .mise.toml                # Optional: tool versions + .env loading; tasks wrap the npm scripts
├── pyproject.toml            # Python dependencies (uv)
├── requirements.txt          # Exported from uv.lock for Vercel's Python build (npm run requirements)
├── package.json              # Node dependencies + the cross-platform npm scripts
├── vercel.json               # Vercel config (routes /backend/* to Python)
├── .env.example              # Environment template
└── README.md
```

---

## Customization

You can make any of these changes yourself, or ask your agent to (for example: *make the answers shorter*).

### Change the AI Model

In `serverless/backend/index.py`, find the `Config` class:

```python
CHAT_MODEL = "gpt-4o-mini"    # Default: good balance
# CHAT_MODEL = "gpt-4o"       # More capable, higher cost
# CHAT_MODEL = "gpt-3.5-turbo"  # Fastest, lowest cost
```

### Customize the System Prompt

Edit the default `system_prompt` in `app/types.ts` (`DEFAULT_SETTINGS`), or change it per-session in the in-app Settings panel:

```typescript
system_prompt: `You are an intelligent assistant for MBA students...`
```

### Adjust RAG Settings

In the `Config` class in `serverless/backend/index.py` (chunking is token-based):

```python
CHUNK_TOKENS_DOCS = 800          # Tokens per chunk
CHUNK_OVERLAP_TOKENS_DOCS = 150  # Token overlap between chunks
RETRIEVAL_TOP_K = 20             # Candidate chunks retrieved from Pinecone
CONTEXT_MAX_CHUNKS = 8           # Best chunks passed to the LLM
MIN_SCORE = 0.25                 # Minimum similarity (0-1)
```

### Change Colors

Edit `tailwind.config.ts` to change the Columbia Blue palette:

```typescript
colors: {
  columbia: {
    500: '#0c87f2',  // Primary
    600: '#006fcf',  // Darker
    // ...
  },
},
```

---

## Troubleshooting

**First step for any problem:** ask your agent to run `npm run doctor` (or run it yourself in the project folder). It checks your keys, your Pinecone index, the values on Vercel, the file store and your site, and says how to fix each problem it finds.

### Local Development Issues

**"node" or "uv" not found, or the wrong Node version**

- Install Node 26 (LTS) and uv — see [Prerequisites](#prerequisites) — then open a new terminal so your `PATH` picks them up.
- Using mise instead? `mise install` installs the pinned versions.

**Windows: "running scripts is disabled on this system"**

- PowerShell is blocking npm's launcher. Use `npm.cmd` / `npx.cmd` instead of `npm` / `npx`, or allow local scripts once: `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned`.

**"Cannot connect to backend"**

- Make sure you ran `npm run dev:all` or `npm run dev:api`
- Check that port 8000 is free: `lsof -i :8000` (macOS) or `netstat -ano | findstr :8000` (Windows)
- Verify `.env` exists with valid API keys (`npm run doctor` checks them)

**"Module not found" in Python**

```bash
npm run nuke
npm run setup
```

**"CORS error"**

- Access via `localhost:3000`, not `127.0.0.1:3000`

### Deployment Issues

**A "Setup needs attention" banner appears after you sign in**

- The app's own checks found a misconfigured key, index, or store, and the banner names what to fix. Fix it (keys: `npm run keys`; file store: Vercel → **Storage**), then rebuild: `npx vercel deploy --prod --yes`, or **Redeploy** the latest deployment in Vercel. Vercel only uses new values after a rebuild.

**Pinecone errors**

- **Dimension mismatch** — the index must be exactly **1024** dimensions to match `text-embedding-3-large`. Delete the index in the Pinecone console, then run `npm run keys` again: it creates a correct one.
- **Index not found** — `PINECONE_INDEX` must match the index name exactly (case-sensitive); `npm run keys` creates `mba-copilot` if it's missing.
- **Invalid API key** — create a new key in the Pinecone console and enter it with `npm run keys`.

**Upload fails**

- Small files (< 4 MB) post to `/api/backend/extract` directly. Large files use chunked uploads through Vercel Blob — confirm the Blob store is connected and **Private** (setup stage 4); the setup banner will flag it if not.
- Supported formats: PDF, DOCX, PPTX, TXT, MD, CSV.
- A flaky part can transiently fail; the browser retries each part up to 3 times. If a file still fails, try a smaller one — very large files (~80 MB+) may exceed Vercel's per-function limits even with chunked uploads.

**API errors**

- Run `npm run doctor`. To replace a key, run `npm run keys`, then rebuild (`npx vercel deploy --prod --yes`).
- Check Vercel → Functions logs for the underlying error.

### Authentication Issues

**The sign-in page says your password is wrong**

1. Check you're typing the password you chose in the key page (it's case-sensitive).
2. Changed it recently? The site uses the new one only after a rebuild.
3. Forgot it? Ask your agent to *change my copilot's password*.

**Can't sign in at all, or another error appears**

- Run `npm run doctor`: it checks that `AUTH_SECRET` and `AUTH_PASSWORD` are set on Vercel.
- Clear your browser's cookies for the site and try again.

**Session expires too quickly:**

- Sessions last 30 days by default
- If `AUTH_SECRET` changes, all sessions are invalidated
- Clearing browser cookies will also log you out

### Getting Help

1. Run `npm run doctor` and send its output to your instructor (it contains no keys or passwords)
2. Check the Vercel function logs for error details
3. Open an issue on this repository, or ask in the course discussion forum

---

## Cost Estimates

| Service         | Free Tier                   | Typical Usage |
| --------------- | --------------------------- | ------------- |
| **Pinecone**    | 2GB storage, 1M reads/month | $0            |
| **OpenAI**      | Pay-as-you-go               | $1-5/semester |
| **Vercel**      | Hobby plan free             | $0            |
| **Vercel Blob** | 500MB storage               | $0\*          |

**Total estimated cost:** $1-5/semester (OpenAI usage only)

**\*Vercel Blob:** Upload parts go to a **private** Blob store and are deleted right after the file is processed — well within the free 500 MB tier. Only the text embeddings persist (in Pinecone).

---

## License

MIT - Use and modify freely for your own learning!

---

_Built for Columbia Business School's "Generative AI for Business" course._
