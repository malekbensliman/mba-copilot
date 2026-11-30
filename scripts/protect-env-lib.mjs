/**
 * Decides whether a shell command a coding agent wants to run would read or reveal
 * the app's secret keys: the `.env` files, secret environment variables, or env vars
 * pulled from Vercel. The Claude Code hook in `.claude/hooks/protect-env.mjs` uses it;
 * it is pure so `node --test` covers it.
 *
 * It looks at what each sub-command does, not at the words in it: `.env` handed to a
 * command that reads files is blocked, `.env` in a commit message or an `echo` is not.
 * It is one layer of several (permission rules, AGENTS.md, the key page); a determined
 * command can still get past a pattern list.
 */

const HINT =
  'Use `npm run keys` to add or change keys, `npm run doctor` to check them, ' +
  'and `npm run env:push` to send them to Vercel. None of these show the values.';
const FILE_REASON = `This command would read or copy the secret keys file (.env). ${HINT}`;
const ENV_REASON = `This command would print secret keys from the environment. ${HINT}`;
const SEARCH_REASON =
  `This search would open the secret keys file (.env) and could print keys. ` +
  `Use rg without --no-ignore/-uu (it skips .env) or your own search tool. ${HINT}`;
const VERCEL_REASON =
  `Keys reach Vercel only through this project's scripts, never typed in or pulled into files. ${HINT}`;

/** Ways of naming a secret file that don't expose it: loaders, the template copy, existence checks. */
const HARMLESS = [
  /--env-file[= ]\S+/g,
  /\bcp\s+(\.[\\/])?\.env\.example\s+\S+/g,
  /\btest\s+-[efs]\s+\S+/g,
  /\[\s+-[efs]\s+\S+\s+\]/g,
];

/** `.env` or `.env.<anything>` except the `.env.example` template, also inside `.vercel/`. */
const SECRET_FILE = /(^|[\s'"=(/\\])\.env(?!\.example\b)(\.[\w.-]+)?(?=$|[\s'"`;|&)<>,])/;

/** Input redirected from a secret file: `… < .env`. */
const SECRET_REDIRECT = /(^|[^<])<\s*['"]?(\.[\\/])?\.env(?!\.example\b)(\.[\w.-]+)?(?=$|[\s'"`;|&)<>,])/;

/** A shell or PowerShell reference to a variable whose name marks it as secret. */
const SECRET_VARIABLE = /\$\{?(env:)?\w*(KEY|SECRET|PASSWORD|TOKEN)\w*/i;

/** Commands that open the files named in their arguments (or run code that could). */
const READERS = new Set([
  'cat', 'less', 'more', 'head', 'tail', 'bat', 'batcat', 'nl', 'tac', 'awk', 'gawk', 'mawk',
  'sed', 'cut', 'sort', 'uniq', 'diff', 'cmp', 'comm', 'paste', 'strings', 'xxd', 'hexdump',
  'od', 'base64', 'openssl', 'jq', 'yq', 'type', 'get-content', 'gc', 'select-string', 'sls',
  'source', '.', 'cp', 'copy', 'copy-item', 'mv', 'move', 'scp', 'rsync', 'tee', 'dd', 'tar',
  'zip', 'gzip', 'curl', 'wget', 'python', 'python3', 'py', 'node', 'deno', 'bun', 'ruby',
  'perl', 'php', 'uv', 'npx', 'dotenv', 'open', 'code', 'vim', 'vi', 'nano', 'emacs', 'xargs',
  'sh', 'bash', 'zsh', 'fish', 'pwsh', 'powershell', 'cmd',
]);

/** Search tools: their first positional argument is a search term, not a file to open. */
const SEARCHERS = new Set(['grep', 'egrep', 'fgrep', 'rg', 'ag', 'ack']);

/** Search-tool options that take a value in the next word. */
const VALUE_OPTIONS = new Set([
  '-e', '-f', '-g', '-t', '-T', '-A', '-B', '-C', '-m', '-j', '-M', '-d',
  '--regexp', '--file', '--glob', '--iglob', '--type', '--type-not', '--max-count',
  '--context', '--after-context', '--before-context', '--max-depth', '--threads',
]);

const PREFIXES = /^(sudo|command|exec|time|nohup|then|do|else|if|while|until|!)\s+/;
const ASSIGNMENTS = /^([A-Za-z_]\w*=\S*\s+)+/;
/** `env NAME=value cmd` or `env -u NAME cmd` runs `cmd`; a bare `env` prints everything. */
const ENV_RUNNER = /^env\s+((-\w\s+\S+|-\S+|[A-Za-z_]\w*=\S*)\s+)+(?=\S)/;

/** Split a command line into the sub-commands the shell would run. */
function segmentsOf(command) {
  return command.split(/\r?\n|;|&&|\|\||\||\$\(|`/).map((segment) => segment.replace(/^[\s({]+/, ''));
}

/** The words of a sub-command, without leading `sudo`, `VAR=value` or `env …` wrappers. */
function wordsOf(segment) {
  let rest = segment.trim();
  for (let previous = ''; previous !== rest; ) {
    previous = rest;
    rest = rest.replace(PREFIXES, '').replace(ASSIGNMENTS, '').replace(ENV_RUNNER, '');
  }
  return rest.split(/\s+/).filter(Boolean);
}

/** `/usr/bin/cat`, `cat.exe` and `Cat` are all `cat`. */
const verbOf = (word = '') => (word.split(/[\\/]/).pop() ?? '').toLowerCase().replace(/\.exe$/, '');

/** A search tool's file arguments: everything except options and the search term. */
function searchPaths(args) {
  const paths = [];
  let termSeen = false;
  let afterDashes = false;
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (!afterDashes && arg === '--') {
      afterDashes = true;
    } else if (!afterDashes && VALUE_OPTIONS.has(arg)) {
      if (arg === '-e' || arg === '--regexp' || arg === '-f' || arg === '--file') termSeen = true;
      i += 1;
    } else if (!afterDashes && arg.startsWith('-')) {
      // A flag, or `--regexp=…`-style option carrying its own value.
    } else if (!termSeen) {
      termSeen = true;
    } else {
      paths.push(arg);
    }
  }
  return paths;
}

/** Why this search could print lines of `.env`, or null. */
function searchReason(verb, args) {
  if (searchPaths(args).some((arg) => SECRET_FILE.test(arg))) return SEARCH_REASON;
  if ((verb === 'grep' || verb === 'egrep' || verb === 'fgrep') &&
      args.some((arg) => /^-\w*[rR]\w*$/.test(arg) || arg === '--recursive')) {
    return SEARCH_REASON;
  }
  if (verb === 'rg' && args.some((arg) => /^-u{2,}$/.test(arg) || arg === '--no-ignore')) {
    return SEARCH_REASON;
  }
  return null;
}

/** Why this one sub-command must not run, or null. */
function segmentReason(segment) {
  const words = wordsOf(segment);
  const verb = verbOf(words[0]);
  const args = words.slice(1);
  if (SEARCHERS.has(verb)) return searchReason(verb, args);
  if (READERS.has(verb) && args.some((arg) => SECRET_FILE.test(arg))) return FILE_REASON;
  if (verb === 'env' && args.every((arg) => arg.startsWith('-') || /^[A-Za-z_]\w*=/.test(arg))) {
    return ENV_REASON;
  }
  if (verb === 'printenv' || (verb === 'set' && args.length === 0)) return ENV_REASON;
  if ((verb === 'export' || verb === 'declare') && args.includes('-p')) return ENV_REASON;
  if (verb === 'mise' && args[0] === 'env') return ENV_REASON;
  if (['get-childitem', 'gci', 'dir', 'ls'].includes(verb) && /^env:/i.test(args[0] ?? '')) {
    return ENV_REASON;
  }
  const vercelArgs = verb === 'npx' || verb === 'bunx' ? args.slice(1) : args;
  const vercelVerb = verb === 'npx' || verb === 'bunx' ? verbOf(args[0]) : verb;
  if (/^vercel(@\S+)?$/.test(vercelVerb) && /^(env\s+(pull|add)|pull)\b/.test(vercelArgs.join(' '))) {
    return VERCEL_REASON;
  }
  return null;
}

/**
 * Why `command` must not run, or `null` when it may.
 * @param {string} command A shell command line, as the agent's Bash tool would run it.
 * @returns {string | null}
 */
export function blockReason(command) {
  if (SECRET_VARIABLE.test(command)) return ENV_REASON;
  const rest = HARMLESS.reduce((text, pattern) => text.replace(pattern, ' '), command);
  if (SECRET_REDIRECT.test(rest)) return FILE_REASON;
  for (const segment of segmentsOf(rest)) {
    const reason = segmentReason(segment);
    if (reason) return reason;
  }
  return null;
}
