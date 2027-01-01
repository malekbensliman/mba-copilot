---
name: setup-copilot
description: Set up, finish setting up, or repair a student's MBA Copilot — from a fresh clone of their fork to a working site on Vercel — in five stages that each pause so the student can check the result. Use when the student says "Set up my MBA Copilot", "continue setup", "deploy my copilot", asks to change a key or password, or says their copilot isn't working.
---

# Set up an MBA Copilot

You're helping a student who is probably **not technical** put their own MBA Copilot online.
They forked this repo on GitHub and cloned their fork to this folder, where you run as their coding
agent (Claude Code or Codex, in the desktop app, a terminal or VS Code). By the end, their copilot runs on Vercel at their
own web address, with their own keys.

## How to run this

- **On a fresh start** (no stage done yet), first tell the student what they need: their GitHub,
  Vercel and Pinecone accounts and their two keys (README Steps 1–3), and a computer where they
  can install software (a locked-down work laptop may block it). Setup takes about an hour, and
  they can stop after any stage and say "continue setup" later.
- Work through the stages in order, and start each one with its number and name, as the README
  shows them ("Stage 3 of 5: your keys"), so the student can find their place there. **After
  each stage, stop.** Tell the student the one thing to look at (each stage's **Pause** says
  what) and end with: "When that looks right, type **continue**." Don't start the next stage
  before they do.
- Before each step, say in one sentence what you're doing and why. Report results in plain
  words; don't show commands or code unless they ask. If they ask what you ran or why, show the
  exact command and explain it: checking your work is part of the course.
- Before your first command, tell the student that you'll ask their permission before
  each command, and give them the rule: during setup that's normal, so allow it when it matches
  what you just said you'd do; say no and ask you to explain if a request mentions deleting
  something or doesn't match.
- When they need to click something in a browser, say exactly where, using the words on screen.
- **If your app has a browser you can open and look at** (a browser panel built into the app, or
  browser tools), offer it the first time the student has to work on a website: you open the
  page there, so you both see the same screen. They sign in and type any key themselves; you never
  type a password or a key. If they'd rather use their own browser, or your app has none, ask
  them to describe the page or paste a screenshot that shows no key.
- Ask before installing anything. If their computer asks for their computer password (for
  example the Node installer on a Mac), they type it into the computer's own window — never into
  the chat.
- **Never ask for a key or password in the chat**, and never read `.env*` files or anything
  in `.vercel/`. Keys go in only through the key page (`npm run keys`). If they paste a key into
  the chat anyway, don't repeat it: tell them to create a new key on that site, delete the old
  one, and use the key page.
- Use `npx vercel …` for every Vercel command (never install Vercel globally: that fails without
  admin rights on many Macs).
- Run long commands (`npm install`, `npx vercel login`, `npm run keys`, `npx vercel deploy`) with
  the longest timeout your tool allows (10 minutes in Claude Code).
- On Windows, commands run in PowerShell. Codex: these steps need internet access; if a command
  fails with a network error, ask the student to allow it with network access.

## Where are we?

Run this check first, every time, then start at the first stage that isn't done. Tell the
student which stages are already done ("You already finished stages 1 and 2, so we'll pick up at
stage 3: your keys.").

1. **Stage 1 is done** when `node --version` shows v26 or newer, `git --version` works, a
   `node_modules` folder exists here, and `npx vercel whoami` prints a username.
2. **Stage 2 is done** when the file `.vercel/project.json` exists. Check that it exists; don't
   open it. A folder left from an earlier attempt can point at the wrong project, and stage 3
   would send the keys there: the "Linked to your Vercel project" line of `npm run doctor` names
   the project, so ask the student whether that's the one they imported. If not, relink with
   `npx vercel link --yes --project <the right name>`.
3. **Stages 3–5:** run `npm run doctor`. It checks the keys, the Pinecone index, the values on
   Vercel, the file store and the site, and prints ✓ or ✗ for each with a fix. Stage 3 is done
   when the key, index and Vercel lines pass; stage 4 when the file store and site lines pass;
   stage 5 when everything passes and the student has signed in and had an answer.

## Stage 1 — Tools on your computer

Goal: Node, Git, this project's packages, and a Vercel sign-in.

1. **Node comes first, before anything else.** This folder's safety check (it stops agents from
   reading the key file) runs on Node. Until Node is installed, a notice about a skipped "hook"
   may appear. Tell the student: "You may see a warning that a safety check was skipped. That's
   expected until Node is installed." Check `node --version`. If Node
   is missing or older than v26, ask, then:
   - Mac: if Homebrew is installed (`brew --version` works), `brew install node`. Otherwise ask
     the student to download the **LTS** installer from https://nodejs.org, open it and click
     through it.
   - Windows: `winget install OpenJS.NodeJS.LTS`.

   If `node` still isn't found after installing, the app you run in has to restart to see it: ask
   the student to quit that app completely, open it again on this folder, and say "continue
   setup".
2. Check `git --version`. If Git is missing:
   - Mac: running `git --version` opens Apple's "install developer tools" window. Ask the
     student to click **Install** and wait for it to finish (5–10 minutes), then check again.
   - Windows: ask, then run `winget install --id Git.Git -e`.
3. Run `npm install` (a few minutes; warnings are normal).
4. Run `npx vercel login`. It opens a browser page (or prints a link and a code: give them to
   the student). The student signs in to Vercel with GitHub and confirms.
5. Run `npx vercel whoami`.
6. **Claude Code only, optional: the Vercel plugin.** `.claude/settings.json` lists it, but
   listing doesn't install it. Setup works fine without it; it helps later (deploy status,
   logs). Offer to install it: `claude plugin install vercel@claude-plugins-official --scope project`,
   then start a new conversation. If the `claude` command isn't found (it isn't always on
   the computer's PATH), skip this step. Codex: skip this step.

**Pause.** Tell the student their Vercel username and ask: is that the account you just signed
in to? Wait for "continue".

## Stage 2 — Your Vercel project

Goal: a Vercel project built from the student's fork, linked to this folder.

1. The student does this in the browser. Tell them:
   1. Go to https://vercel.com/new.
   2. Under **Import Git Repository**, find **mba-copilot** and click **Import**. If it isn't
      listed, click **Adjust GitHub App Permissions** (or **Add GitHub Account**) and give
      Vercel access to their mba-copilot repository.
   3. Leave every setting as it is and click **Deploy**.
   4. The first deploy may end with an error, or the site may not work yet. That's expected:
      it doesn't have their keys yet. They can go back to the chat.
2. Run `npx vercel project list` to see their project's name (usually `mba-copilot`). If there's
   more than one candidate, ask which one they just imported.
3. Run `npx vercel link --yes --project <that name>`. This creates a `.vercel` folder that ties
   this folder to the project (Git ignores it; never commit it).

**Pause.** Ask the student to open https://vercel.com/dashboard and check that their
**mba-copilot** project is there. Wait for "continue".

## Stage 3 — Your keys

Goal: the student's keys saved on their computer and on Vercel, and their Pinecone index created.

1. Tell the student what to have ready (README Step 3). The course, OpenAI and Pinecone show a key only
   once, so the student uses the copy they saved, or makes a new key:
   - **AI key.** They choose. **The course's key**, which the course pays for: sign in at
     https://genai-at-cbs.vercel.app/mba-copilot → **Your AI key** → **Get my key**. Or
     **their own OpenAI key**: the one they saved, or a new one at
     https://platform.openai.com/api-keys → **Create new secret key** (pay-as-you-go, about
     $1–5 a semester). Tell them before they choose: the course's key has a spending limit and
     an end date, both shown on that page, and to use their copilot after that they'll need
     their own OpenAI key. They can switch then (see "Changing a key or the password"). A Claude (Anthropic) API key won't work: besides writing answers, the
     copilot uses its AI key to make the embeddings that search the documents, and Anthropic
     offers no embedding model. The key page says so if they paste one.
   - **Pinecone key.** The key Pinecone showed them when they signed up (README Step 1), if they
     saved it. Otherwise a new one: https://app.pinecone.io → **API keys** → **+ API key** → a
     name such as *mba-copilot* → **Create key** → copy it. No Pinecone account yet? They sign
     up there (with GitHub, if they like) and save the key it shows them right away.
   - **A password for their site**, at least 8 characters. They'll share it with classmates, so
     not one they use anywhere else. Anyone with it can use their AI key's allowance and see and
     delete their documents, so they should share it only with people they'd trust with those.
2. When they're ready, tell them a new tab titled **Your MBA Copilot keys** is about to open in
   their browser: a page from their own computer, not a website, and the only place they ever
   type their keys. Then run `npm run keys`. If no page opens, give them the link it prints (a
   local address, not a secret).
3. The student pastes their keys into the page, chooses the password and clicks **Save and test
   my keys**. The
   page tests both keys, creates the Pinecone index `mba-copilot` (1024 dimensions) and sends
   the values to Vercel. Meanwhile the command waits; if it stops before they save, run it
   again. Anything already saved is kept.
4. Read the script's result lines (names and ✓/✗ only). If a line failed, tell the student
   what it says in plain words, and run `npm run keys` again after they fix it.

**Pause.** Ask the student whether the key page said **All set**. If they're curious, they can
also open https://app.pinecone.io, go to **Database → Indexes**, and see **mba-copilot**: that's
where their documents' text will be stored. Wait for "continue".

## Stage 4 — File storage and access

Goal: a private store for uploads, a site that isn't hidden behind Vercel's own login, and a
fresh build with the keys. You do all of this; the student only answers one question.

1. Run `npm run doctor` and read the file storage and site lines.
2. **File store.** If the file storage line says there's no store, tell the student you're
   creating a private file store: big PDFs and slide decks upload through it, it must be
   **Private** so their documents never sit at a public address, and upload pieces are deleted
   right after processing, so it stays within the free tier. Then run
   `npx vercel blob create-store mba-copilot-files --access private --yes`. It creates the
   store and connects it to their linked project for every environment. If that name is already
   taken, use `mba-copilot-files-2`. If the line says the connected store is public, do what its
   fix says.
3. **Vercel's login wall.** If the site line says the login wall is on, explain that Vercel's
   own login screen would keep classmates out and their copilot already has its own password.
   Ask, then run `npx vercel project protection disable <project name> --sso` (the name from
   stage 2).
4. Run `npx vercel deploy --prod --yes` to rebuild the site with their keys (2–3 minutes). Note
   the web address it prints.

**Pause.** Ask the student to open their **mba-copilot** project on vercel.com and click the
**Storage** tab: **mba-copilot-files** should be listed there, connected to their project. Wait
for "continue".

## Stage 5 — Final check

1. Run `npm run doctor`. Everything should pass. If not, follow its fix lines, then run it
   again.
2. Give the student their site's address (from the deploy, or the doctor). Ask them to open it,
   sign in with their password, start adding their documents, and ask a question that one of
   them answers. Pictures, charts and scanned pages are described by the AI model at upload, so a
   file full of them takes a minute or two, and exact numbers read from a chart should be checked.
   Diagrams drawn with shapes in PowerPoint aren't seen: they save the deck as a PDF first.

**Pause.** Ask: did your copilot answer from your documents, and list them under **Sources
Used**?
If yes, congratulate them, then tell them:

- To share it, they give someone the address and the password. Before they do, go through
  "Sharing their copilot" in AGENTS.md with them.
- To change how it answers, they use the **Settings** button (the gear icon at the top of the
  chat). Settings stay in that browser.
- Course updates: on GitHub, open their fork, click **Sync fork**, then **Update branch**;
  Vercel rebuilds the site by itself.
- To change a key or the password later, ask you (see below).
- If they set this up for a course assignment, the running copilot may not be all of it: they go
  back to the assignment, or to their course's AI coach, for what to do and hand in next.

## Changing a key or the password

Run `npm run keys` (boxes they leave empty keep their saved values), then
`npx vercel deploy --prod --yes`: Vercel uses new values only after a rebuild. A new password
signs everyone out once the rebuild is live, the student included: everyone then signs in with
the new one. To stop sharing their copilot, a student changes the password.

**When the course's key runs out** (the copilot says so, or a check answers that it is used up or
has ended), or when a student prefers their own OpenAI key: they make one at
https://platform.openai.com/api-keys, run through the steps above, pick **My own OpenAI key** on the
page and paste it in the **AI key** box. Their documents stay in Pinecone: nothing to upload again.

## If something fails

1. Tell the student you're checking every part of their setup, then run `npm run doctor` and do
   what its ✗ lines say. If a fix needs the student, tell them exactly what to click. If a fix
   would delete stored data (deleting their Pinecone index, say), follow "Repairs that can
   delete data" in AGENTS.md first.
2. Never ask for keys in the chat. To change a key, use `npm run keys`.
3. Windows: if PowerShell says running scripts is disabled, run `npm.cmd` and `npx.cmd` instead
   of `npm` and `npx` (or, with the student's OK,
   `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned`).
4. "A **Setup needs attention** banner appears after signing in": it names the part to fix. Fix
   it, then rebuild with `npx vercel deploy --prod --yes`.
5. Still stuck after two tries? Suggest the student sends the `npm run doctor` output to their
   instructor. It contains no keys or passwords.
