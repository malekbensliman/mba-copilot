# MBA Copilot

Your personal AI assistant for MBA coursework. Upload your course materials and chat with them using RAG (Retrieval-Augmented Generation): for each question, it finds the passages in your documents that match best, answers from them, and shows which ones it used.

**Stack:** Next.js + Python (FastAPI) + Pinecone + OpenAI

---

## Table of Contents

- [Quick Start (For Students)](#quick-start-for-students)
- [Ideas for Extending Your Copilot](#ideas-for-extending-your-copilot)
- [For Instructors: Complete Setup](#for-instructors-complete-setup)
- [Local Development](#local-development)
- [Project Structure](#project-structure)
- [Customization](#customization)
- [Troubleshooting](#troubleshooting)
- [Cost Estimates](#cost-estimates)

---

## Quick Start (For Students)

You'll create a few free accounts and get your keys in your browser. Then choose how to set up your copilot:

- **With a coding agent on your computer,** such as Claude Code or Codex, in the app you like: it does the technical setup with you. Follow all the steps below.
- **In your browser,** with nothing to install: do Steps 1 to 3, then [Set it up in your browser](#set-it-up-in-your-browser-instead-of-steps-4-and-5) instead of Steps 4 and 5.

**No coding required.** It takes about an hour in all, and you can stop at any point and pick up later. Either way, you use your finished copilot in your browser.

### Step 1: Create your accounts (10 minutes)

Start with GitHub: Vercel and Pinecone let you sign up with your GitHub account, so you skip their sign-up forms and have no new password to remember.

1. **GitHub:** create a free account at <a href="https://github.com/signup" target="_blank">github.com</a> if you don't have one.
2. **Vercel** (hosts your site): sign up at <a href="https://vercel.com/signup" target="_blank">vercel.com</a> on the free **Hobby** plan, with **Continue with GitHub**.
3. **Pinecone** (stores your documents' text): sign up at <a href="https://app.pinecone.io" target="_blank">app.pinecone.io</a> with your GitHub account too. You can "Skip" the optional account questions. As soon as your account is ready, Pinecone shows you an API key, and only this once: copy it and save it somewhere private, such as your password manager. That's your Pinecone key for the setup.

### Step 2: Fork the repo

Go to the [MBA Copilot repository](https://github.com/malekbensliman/mba-copilot) and click **Fork** (top right), then **Create fork**. This creates your own copy at `github.com/YOUR_USERNAME/mba-copilot`.

### Step 3: Get your keys (5 minutes)

You'll need two keys for the setup. The course, OpenAI and Pinecone show a new key only once, so save each one somewhere private as soon as you copy it, such as your password manager. If you lose one, make a new one.

**Important:** your keys never go into your agent's chat. With a coding agent, a page on your own computer opens for them; in your browser, you type them in your project's settings on Vercel. Those are the only places for them. If you paste a key into the chat by mistake, create a new key on that site, delete the old one, and enter the new one there.

**Your AI key.** You have two options:

- **Option A — the course's key (the course pays):** sign in on <a href="https://genai-at-cbs.vercel.app/mba-copilot" target="_blank">genai@cbs</a>, open **Your AI key** and click **Get my key**. It has a spending limit and an end date, both shown on that page. **To use your copilot after that, you'll need your own OpenAI key (Option B).** Your questions, your documents' text and their pictures and charts pass through the genai@cbs server, which doesn't store them.
- **Option B — your own OpenAI account,** from the start or when the course's key runs out: go to <a href="https://platform.openai.com/api-keys" target="_blank">platform.openai.com</a>, sign in, click **Create new secret key**, then copy the key and save it. You'll be charged based on usage (~$1–5/semester).

A Claude (Anthropic) API key won't work: besides writing answers, your copilot uses its AI key to search your documents, with a kind of model Anthropic doesn't offer.

**Your Pinecone key.** The one you saved in Step 1. Didn't save it? Pinecone can't show it again, so make a new one: in <a href="https://app.pinecone.io" target="_blank">Pinecone</a>, click **API keys**, then **+ API key**. Type a name (for example *mba-copilot*), click **Create key**, then copy the key it shows and save it.

### Step 4: Copy your fork to your computer

You have three options. Each copies your fork into a new **mba-copilot** folder on your computer. **Pick a place that Dropbox, OneDrive, iCloud or Google Drive doesn't sync:** the setup adds thousands of small files. On many computers, Documents and Desktop are synced.

**Option A — ask your agent (recommended):** in your agent's app, such as Claude Code or Codex, type this, with the address of your own fork:

> Copy my fork https://github.com/YOUR_USERNAME/mba-copilot into a new folder on my computer that no cloud drive syncs, and tell me where it is.

Then start a new session of your agent in that **mba-copilot** folder.

**Option B — VS Code's menus,** if you use VS Code:

1. In VS Code, click **File → New Window**. On the Welcome page that opens, click **Clone Git Repository…** (if the Welcome page doesn't open, click **Help → Welcome**).
2. In the box that appears at the top of VS Code, click **Clone from GitHub**. If VS Code says *The extension 'GitHub' wants to sign in using GitHub*, click **Allow**, sign in to GitHub in the browser page that opens (and authorize VS Code if asked), then come back to VS Code.
3. A list of your GitHub repositories appears. Pick **YOUR_USERNAME/mba-copilot**: your own copy, not *malekbensliman/mba-copilot*.
4. A window asks where to put it. Go to the folder where you want it and click **Select as Repository Destination**. Don't create a new folder for it: VS Code creates the **mba-copilot** folder inside the one you pick.
5. When VS Code asks whether to open the repository, click **Open**.
6. When VS Code asks *Do you trust the authors of the files in this folder?*, click **Yes, I trust the authors**. If you see a **Restricted Mode** bar at the top instead, click **Manage**, then **Trust**.

**Option C — a terminal:**

1. Go to the folder where you want it (for example your home folder), then clone your fork, with your GitHub username instead of `YOUR_USERNAME`:

   ```bash
   cd ~
   git clone https://github.com/YOUR_USERNAME/mba-copilot.git
   ```

2. Open the new **mba-copilot** folder in your agent's app.

If **Clone Git Repository…** doesn't appear in VS Code (or the terminal can't find `git`), Git isn't installed yet: ask your agent to *install Git for me*, then quit and reopen the app and start this step again.

### Step 5: Set it up with your agent (about 30 minutes)

In your agent's app, open the **mba-copilot** folder and type:

> Set up my MBA Copilot

Your agent works through the five stages below, one at a time. After each stage, it stops and tells you what to check; when it looks right, type **continue**. Whenever it needs you to do something, it tells you exactly where to click.

Before your agent runs a command, it asks your permission. During setup that's normal: allow it when it matches what your agent just said it would do. Say no, and ask your agent to explain, if a request mentions deleting something or doesn't match what it told you.

#### Stage 1: Tools on your computer

- **What your agent does:** checks which tools your computer is missing (such as Node.js) and installs them, then starts your sign-in to Vercel.
- **What you do:**
  1. Each time your agent asks to install something, reply **yes**. On a Mac, it may ask you to download the Node.js installer instead: open the downloaded file and click through it.
  2. If your computer asks for its own password, type it in your computer's window, never in the chat.
  3. If your agent asks you to restart its app, quit it completely, open it again on the same folder and type *continue setup*.
  4. For Vercel, a page opens in your browser (or your agent gives you a link and a code). Sign in with **Continue with GitHub** and confirm, then go back to your agent.
- **What you check:** your agent tells you your Vercel username. Make sure it's yours.

#### Stage 2: Your Vercel project

- **What your agent does:** gives you a link to Vercel's import page. Once you've imported your fork there, it links your **mba-copilot** folder to your new Vercel project.
- **What you do:**
  1. Open the link (vercel.com/new). Under **Import Git Repository**, find **mba-copilot** and click **Import**. If it isn't listed, click **Adjust GitHub App Permissions** and give Vercel access to your mba-copilot repository.
  2. Leave every setting as it is and click **Deploy**.
  3. The first build may end with an error: that's expected, because your site doesn't have your keys yet. Go back to your agent and say you're done.
- **What you check:** at vercel.com/dashboard, your **mba-copilot** project is listed.

#### Stage 3: Your keys

- **What your agent does:** opens the key page: a new tab in your web browser, titled **Your MBA Copilot keys**. This page comes from your own computer (its address starts with `http://127.0.0.1`), not from a website, and it's the only place you ever type your keys.
- **What you do:** on the key page,
  1. Under **Where does your AI key come from?**, pick **The course's key** or **My own OpenAI key**.
  2. Paste your AI key into the **AI key** box and your Pinecone key into the **Pinecone key** box (see Step 3).
  3. In **Password for your site**, type the password you'll use to sign in to your copilot: at least 8 characters, and not one you use anywhere else.
  4. Click **Save and test my keys** and wait up to a minute. The page tests your keys, creates your Pinecone index and sends everything to your Vercel project.
  5. When it says **All set**, close the tab and go back to your agent. If a line shows ✗ instead, do what it says, then click **Save and test my keys** again (boxes you leave empty keep what you already saved).
- **What you check:** the key page said **All set**. (If you're curious: at app.pinecone.io, under **Database → Indexes**, the key page created an index named **mba-copilot**. That's where your documents' text will be stored.)

#### Stage 4: File storage and access

- **What your agent does:** creates a private file store on Vercel (big PDFs and slide decks upload through it) and connects it to your project. If Vercel's own login screen would keep classmates out of your site, it asks you, then turns that screen off: your copilot has its own password. Then it rebuilds your site with your keys (2–3 minutes).
- **What you do:** reply **yes** if your agent asks to turn off Vercel's login screen.
- **What you check:** at vercel.com, open your **mba-copilot** project and click the **Storage** tab: **mba-copilot-files** is listed.

#### Stage 5: Final check

- **What your agent does:** checks every part of your setup and gives you your site's address (it ends in `.vercel.app`).
- **What you do:**
  1. Open that address in your browser, type your site's password and click **Sign In**.
  2. Start adding your documents: drag them onto the **Drag & drop files** box in the sidebar (or click the box and pick them), and wait until they finish uploading. A file with many pictures and charts can take a minute or two (see the tips in Step 6).
  3. Type a question that one of your documents answers in the chat box and press **Enter**.
- **What you check:** your copilot answers from your documents, and lists them under **Sources Used**.

If you stop halfway, open the **mba-copilot** folder in your agent's app later and type *Set up my MBA Copilot* again. Your agent picks up where you left off.

If something stops working later, tell your agent *my copilot isn't working*. It checks every part of your setup and tells you what to fix.

### Set it up in your browser (instead of Steps 4 and 5)

Nothing to install: everything happens on Vercel's website. Your copilot creates its own Pinecone index, so all you need from Pinecone is the key.

1. **Import your fork.** Go to <a href="https://vercel.com/new" target="_blank">vercel.com/new</a>. Under **Import Git Repository**, find your fork and click **Import**. If it isn't listed, click **Adjust GitHub App Permissions** and give Vercel access to it. Leave the build settings as they are, and **don't click Deploy yet**.
2. **Add five settings.** Open **Environment Variables** and add these, with the names exactly as written:

   | Name | Value |
   | --- | --- |
   | `OPENAI_API_KEY` | Your AI key |
   | `OPENAI_BASE_URL` | For the course's key: `https://genai-at-cbs.vercel.app/api/copilot/v1`. For your own OpenAI key: `https://api.openai.com/v1` |
   | `PINECONE_API_KEY` | Your Pinecone key |
   | `AUTH_PASSWORD` | The password for your site: at least 8 characters, and not one you use anywhere else |
   | `AUTH_SECRET` | A long random text that protects sign-ins (at least 32 characters). The **Your AI key** tab on genai@cbs can make one |

3. Click **Deploy** and wait a few minutes.
4. **Add file storage** for files over 4 MB: in your project on Vercel, click **Storage → Create Storage → Blob**, choose **Private** access, and connect it to this project.
5. **Redeploy,** because Vercel uses new settings only after that: **Deployments**, the **...** menu of the latest one, **Redeploy**.
6. **Open your site** at the address on your project's page (it ends in `.vercel.app`) and sign in with your password. If a **Setup needs attention** banner appears, it names the setting to fix: correct it on Vercel, then redeploy. If Vercel asks visitors to log in before your copilot's own password page, you can turn that off under **Settings → Deployment Protection → Vercel Authentication**: your copilot has its own password.

To change a key or the password later, change that setting on Vercel, then redeploy. Where this guide says *ask your agent*, that's what it means for you.

### Step 6: Use your copilot

1. Go to your site's address. It ends in `.vercel.app`; your agent gives it to you, and it's on your Vercel dashboard.
2. Enter the password you chose on the key page and click **Sign In**. You stay signed in for 30 days after your last visit, until the password changes.

Some tips:

- **What to upload:** PDF, Word, PowerPoint, text, Markdown and CSV files.
- **Pictures and charts:** when you upload a file, the AI model looks at each PDF page that has a picture or chart, and at the pictures in a Word or PowerPoint file, and writes down what it shows. Your copilot searches those descriptions, marked *described by AI* under **Sources Used**. They can be wrong, above all exact numbers read from a chart, so check the page before you rely on one. Icons, and small logos that repeat, are skipped. It doesn't name people from their faces: a name has to be written on the slide. PowerPoint charts are read from their own numbers. **Diagrams drawn with shapes in PowerPoint are not seen: save the deck as a PDF and upload that.** After an upload, your copilot lists what it couldn't read. Files you uploaded before your copilot could do this need to be uploaded again.
- **Ask specific questions.** *What were the three options in the case, and the main risk of each?* gets a better answer than *Tell me about the case.*
- **Choose what it searches.** Each document in the sidebar has a tick box, and so does each folder. Untick what you want left out, for example another course's folder; the chat box then shows what it will search (*Ask about 3 selected documents...*).
- **Check the sources.** Under each answer, **Sources Used** lists the passages it read and how closely each matched your question. If it says no passage reached your **Minimum Relevance**, your documents may not cover the question.
- **Change how it answers** with the **Settings** button (the gear icon at the top of the chat): the model, how many passages it reads, the minimum relevance, and its instructions (for example, *Keep answers under 150 words*). Settings are saved in that browser only. To go back to the course's settings, click **Reset to Defaults**, then **Save Changes**.

### Step 7: Managing Access

**To share access with someone:** give them your site's address and your password (via a secure channel). They get the same access you have:

- They can ask questions, and each question uses your AI key's credit or allowance.
- They see answers drawn from all of your documents, and they can upload and delete documents.

Your documents are sent to outside services: their text goes to your AI provider and to Pinecone, and pages or pictures with charts, photos and drawings go to your AI provider as images. Upload only what you're allowed to send there. Check your course's rules before uploading purchased cases or readings, and don't share a copilot that holds them with anyone outside the course.

**To change your password:** ask your agent to *change my copilot's password*. It opens the key page for the new password, then rebuilds your site. This signs everyone out, you included: from then on, everyone needs the new password to sign in. To stop sharing your copilot, change the password.

**To switch to your own OpenAI key** (you'll have to when the course's key is used up or has ended): make a key at <a href="https://platform.openai.com/api-keys" target="_blank">platform.openai.com</a>, then ask your agent to *change my copilot's AI key*. On the key page, pick **My own OpenAI key** and paste it. Your documents stay: no need to upload them again.

### Step 8: Making Updates (Auto-Deploy)

Vercel automatically rebuilds your site whenever your fork on GitHub changes (2–3 minutes).

**To get updates from the course repo** (fixes and new features):

1. Open your fork on GitHub.
2. Click **Sync fork**, then **Update branch**.
3. Vercel redeploys automatically.

If GitHub reports conflicts, one of your edits overlaps the update. Choose **Open pull request** to resolve them, not **Discard commits**, which deletes your edits.

### Words you'll see

- **Repository (repo):** a project's folder of files, stored on GitHub.
- **Fork:** your own copy of the course's repository, on your GitHub account.
- **Clone:** a copy of your fork on your computer.
- **Deploy (or build):** Vercel putting the latest version of your site online.
- **Key:** a password that lets your copilot use a service on your account.
- **Index:** the place in Pinecone where your documents' text is stored.
- **Passage:** a short piece of a document. Your files are split into passages so your copilot can find the parts that answer your question.
- **Relevance:** how closely a passage matches your question, shown as a percentage under **Sources Used**.

---

## Ideas for Extending Your Copilot

Once your copilot works, you can have your agent add features to your own copy. Describe what you want in plain words; your agent checks its work before anything goes live. Keep each change small: your own changes can conflict with course updates when you click **Sync fork**.

### Sync a Dropbox or Google Drive folder

Instead of dragging files in, your copilot could pick up the documents you already keep in a Dropbox or Google Drive folder. There are three ways to build it, from easiest to hardest:

1. **A "sync my folder" command (start here).** The Dropbox and Google Drive desktop apps already keep a copy of your cloud folder on your computer. Your agent can add a command that uploads the new and changed files in that folder to your copilot, the same way the **Drag & drop files** box does, and skips the ones it already has. It needs no new accounts or keys: you run it, or ask your agent to, after you add files. To start, tell your agent: *Add a command that uploads new and changed files from my Dropbox "MBA" folder to my copilot.*
2. **An "Add from Google Drive" or "Add from Dropbox" button.** You pick files in Google's or Dropbox's own window instead of downloading them first. It needs a developer app, registered with Google or Dropbox, that lists your site's address. Google's setup is the longer one.
3. **Fully automatic sync.** Your site checks the folder on a schedule and adds what's new. This is the hardest: your site has to sign in to Dropbox or Google Drive on its own, remember which files it already has, and run on a schedule, which Vercel's free plan limits. Google also ends a personal app's sign-in after 7 days while the app is in test mode, and taking it out of test mode shows an "unverified app" warning. Dropbox has no such limit.

Whichever you build, everything in the folder goes to your AI provider and Pinecone, so point it at a folder that holds only what you're allowed to upload (see Step 7).

### More ideas

Each idea comes with a request you can give your agent to start.

- **Page numbers in Sources Used,** so you can find a passage in your PDF. *Keep page numbers when you split PDFs into passages, and show them under Sources Used.* It applies to documents you upload after the change.
- **Quiz me:** practice questions on what you're studying. *Add a "Quiz me" button that asks me five questions about the ticked documents and tells me what I got right.*
- **Save a conversation** for your notes. *Add a button that downloads this conversation, with its sources, as a Markdown file.*
- **A guest password** for classmates: they can ask questions, but they can't upload or delete your documents. *Add a second, guest password that can only ask questions.* This changes how sign-in works, so ask your agent to explain how it keeps the two passwords apart, and to test both.
- **See the page behind an answer.** Your copilot keeps a description of each chart, not the picture. *Under Sources Used, show the page a passage comes from as a picture.* This needs a place to store the pages.
- **Test your copilot,** the way companies check an AI system before relying on it. *Help me write ten questions whose answers I know from my documents, then compare how different Settings change the answers.*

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
5. **Deploy your own copy** — open your clone in your agent's app and tell your agent *Set up my MBA Copilot*, as in the student [Quick Start](#quick-start-for-students).
6. **Distribute** — change the fork link in this README's Quick Start to your repository, then share its URL with students; they fork yours and follow the Quick Start.

### Optional: set your course's defaults

`npm run keys` builds each student's `.env` from `.env.example`, so set course-wide defaults there in your fork: for example `OPENAI_BASE_URL` for your school's OpenAI-compatible endpoint (genai@cbs, `genai-at-cbs.vercel.app/api/copilot/v1`, is the default), with a comment saying where students get their key.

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
| `OPENAI_BASE_URL`  | Yes      | OpenAI endpoint: `https://api.openai.com/v1` or `https://genai-at-cbs.vercel.app/api/copilot/v1` (the course's key) |
| `PINECONE_API_KEY` | Yes      | Your Pinecone API key                                                                        |
| `PINECONE_INDEX`   | No       | Index name (default: `mba-copilot`; created if it doesn't exist)                             |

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

### Change the Model, Passages and Minimum Relevance

Anyone using the copilot can change these in its **Settings** panel; their choices are saved in that browser only. Everyone starts from `DEFAULT_SETTINGS` in `app/types.ts`:

```typescript
chat_model: 'gpt-6-luna',   // Model for answers; AVAILABLE_MODELS lists the choices
top_k: 8,                   // Passages the AI reads per question ("Passages to Use")
min_score: 0.3,             // Relevance a passage needs ("Minimum Relevance")
```

Keep the defaults of `ChatSettings` in `serverless/backend/index.py` the same: a test checks that they match. Before adding a model to `AVAILABLE_MODELS`, check that your AI endpoint serves it.

### Customize the System Prompt

Change `system_prompt` in `DEFAULT_SETTINGS` (`app/types.ts`) and `DEFAULT_SYSTEM_PROMPT` in `serverless/backend/index.py` to the same text (a test checks). A browser where someone saved their own prompt in Settings keeps it; everyone else gets the new default.

### Adjust RAG Settings

In the `Config` class in `serverless/backend/index.py` (chunking is token-based):

```python
CHUNK_TOKENS_DOCS = 800          # Tokens per chunk
CHUNK_OVERLAP_TOKENS_DOCS = 150  # Token overlap between chunks
RETRIEVAL_TOP_K = 20             # Candidate passages retrieved from Pinecone per question
```

New chunk sizes apply to documents uploaded afterwards; upload older documents again to re-chunk them.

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

**First step for any problem:** ask your agent to run `npm run doctor`. It checks your keys, your Pinecone index, the values on Vercel, the file store and your site, and says how to fix each problem it finds.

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

- The app's own checks found a misconfigured key, index, or store, and the banner names what to fix. Ask your agent to fix it (for a key, it opens the key page; for the file store, it creates or replaces it) and to rebuild your site. Vercel only uses new values after a rebuild.

**Pinecone errors**

- **Dimension mismatch** — the index must be exactly **1024** dimensions to match `text-embedding-3-large`. Set `PINECONE_INDEX` on Vercel to a new name, such as `my-copilot`, and redeploy: your copilot creates a correct one. An index made in Pinecone's own form is usually the wrong kind, because Pinecone suggests one that makes its own embeddings.
- **Index not found** — `PINECONE_INDEX` is the index's name; your copilot (or `npm run keys`) creates it if it's missing. If that failed, the banner says why.
- **Invalid API key** — create a new key in the Pinecone console, then ask your agent to *change my Pinecone key*: it opens the key page.

**Upload fails**

- Small files (< 4 MB) post to `/api/backend/extract` directly. Large files use chunked uploads through Vercel Blob — confirm the Blob store is connected and **Private** (setup stage 4); the setup banner will flag it if not.
- Supported formats: PDF, DOCX, PPTX, TXT, MD, CSV.
- A flaky part can transiently fail; the browser retries each part up to 3 times. If a file still fails, try a smaller one — very large files (~80 MB+) may exceed Vercel's per-function limits even with chunked uploads.

**API errors**

- Ask your agent to run `npm run doctor`. To replace a key, ask your agent to change it: it opens the key page, then rebuilds your site.
- Check Vercel → Functions logs for the underlying error.

### Authentication Issues

**The sign-in page says your password is wrong**

1. Check you're typing the password you chose in the key page (it's case-sensitive).
2. Changed it recently? The site uses the new one only after a rebuild.
3. Forgot it? Ask your agent to *change my copilot's password*.

**Can't sign in at all, or another error appears**

- Ask your agent to run `npm run doctor`: it checks that `AUTH_SECRET` and `AUTH_PASSWORD` are set on Vercel.
- Clear your browser's cookies for the site and try again.

**Session expires too quickly:**

- Sessions last 30 days by default
- If `AUTH_SECRET` changes, all sessions are invalidated
- Clearing browser cookies will also log you out

### Getting Help

1. Ask your agent to run `npm run doctor`, and send its output to your instructor (it contains no keys or passwords)
2. Check the Vercel function logs for error details
3. Open an issue on this repository, or ask in the course discussion forum

---

## Cost Estimates

| Service         | Free Tier                   | Typical Usage |
| --------------- | --------------------------- | ------------- |
| **Pinecone**    | 2GB storage, 1M reads/month | $0            |
| **OpenAI**      | The course's key, then pay-as-you-go | $1-5/semester |
| **Vercel**      | Hobby plan free             | $0            |
| **Vercel Blob** | 500MB storage               | $0\*          |

**Total estimated cost:** $0 with the course's key, then $1-5/semester (OpenAI usage only)

**\*Vercel Blob:** Upload parts go to a **private** Blob store and are deleted right after the file is processed — well within the free 500 MB tier. Only the text embeddings persist (in Pinecone).

---

## License

MIT - Use and modify freely for your own learning!

---

_Built for Columbia Business School's "Generative AI for Business" course._
