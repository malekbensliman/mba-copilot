import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

import { blockReason } from './protect-env-lib.mjs';

const HOOK = fileURLToPath(new URL('../.claude/hooks/protect-env.mjs', import.meta.url));

/** Run the Claude Code hook the way Claude Code does: the tool call as JSON on stdin. */
function runHook(command) {
  const input = JSON.stringify({ tool_name: 'Bash', tool_input: { command } });
  return spawnSync(process.execPath, [HOOK], { input, encoding: 'utf8' });
}

test('the hook blocks a secret read with exit code 2 and tells the agent why', () => {
  const result = runHook('cat .env');
  assert.equal(result.status, 2);
  assert.match(result.stderr, /npm run keys/);
});

test('the hook lets ordinary commands run', () => {
  assert.equal(runHook('npm run doctor').status, 0);
  assert.equal(spawnSync(process.execPath, [HOOK], { input: 'not json' }).status, 0);
});

const blocked = (command) => assert.ok(blockReason(command), `expected a block for: ${command}`);
const allowed = (command) =>
  assert.equal(blockReason(command), null, `expected no block for: ${command}`);

test('reading a secret env file is blocked, whatever tool does the reading', () => {
  for (const command of [
    'cat .env',
    'cat ./.env',
    'head -5 .env.local',
    'grep OPENAI .env',
    'rg KEY .env.production',
    'less .env',
    'sed -n 1p .env',
    "awk '{print}' .env",
    'type .env',
    'Get-Content .env',
    'Get-Content .\\.env',
    `python -c "print(open('.env').read())"`,
    'cp .env /tmp/copy',
    'cat .vercel/.env.production.local',
  ]) {
    blocked(command);
  }
});

test('dumping the environment or echoing a secret variable is blocked', () => {
  for (const command of [
    'env',
    'env | grep KEY',
    'printenv',
    'printenv OPENAI_API_KEY',
    'export -p',
    'mise env',
    'echo $OPENAI_API_KEY',
    'echo "${PINECONE_API_KEY}"',
    'echo $AUTH_SECRET',
    'Get-ChildItem Env:',
    'gci env:',
    'echo $env:OPENAI_API_KEY',
  ]) {
    blocked(command);
  }
});

test('pulling env vars from Vercel or typing them into Vercel is blocked', () => {
  for (const command of [
    'npx vercel env pull',
    'vercel env pull .env.local',
    'npx vercel pull --yes',
    'npx vercel env add OPENAI_API_KEY production',
  ]) {
    blocked(command);
  }
});

test('the sanctioned ways of using the keys stay allowed', () => {
  for (const command of [
    'npm run keys',
    'npm run doctor',
    'npm run env:push',
    'cat .env.example',
    'cp .env.example .env',
    'node --env-file=.env scripts/live.mjs',
    'uv run --env-file .env python scripts/live_check.py',
    'test -f .env && echo yes',
    '[ -e .env ] && echo exists',
    'env AUTH_SECRET=ci-placeholder AUTH_PASSWORD=ci uv run pytest -q',
    'env -u CLAUDECODE npx vercel whoami',
    'echo $HOME',
    'rg -n "process.env.AUTH_PASSWORD" auth.ts',
    'git status',
    'npx vercel deploy --prod --yes',
    'npx vercel env ls',
  ]) {
    allowed(command);
  }
});

test('mentioning .env in text is not reading it', () => {
  for (const command of [
    'git commit -m "Deny reading .env files"',
    'git commit -q -m "feat: guard keys\n\nThe hook blocks commands that would read .env, dump the\nenvironment, or pull env vars into Vercel."',
    'echo ".env" >> .gitignore',
    "cat > notes.md <<'EOF'\nKeys live in .env\nEOF",
    'ls -la .env',
    'rg -n "\\.env" docs README.md',
    "grep -n '.env' README.md",
    'rg -g "*.md" ".env" .',
  ]) {
    allowed(command);
  }
});

test('a search that would open .env itself is blocked', () => {
  for (const command of [
    'grep -r OPENAI .',
    'grep -R KEY',
    'rg -uu KEY',
    'rg --no-ignore --hidden KEY',
    'rg KEY -- .env',
    'Select-String -Path .env -Pattern KEY',
  ]) {
    blocked(command);
  }
});

test('wrapping a read in a shell, a substitution, sudo or a redirect is still blocked', () => {
  for (const command of [
    'bash -c "cat .env"',
    'echo $(cat .env)',
    'echo `cat .env`',
    '(cat .env)',
    'sudo cat .env',
    'FOO=1 cat .env',
    'while read line; do echo "$line"; done < .env',
    'git status && cat .env.local',
  ]) {
    blocked(command);
  }
});

test('the block message points the agent at the scripts', () => {
  assert.match(blockReason('cat .env'), /npm run keys/);
});
