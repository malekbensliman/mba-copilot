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

/**
 * Split a command line into the sub-commands the shell would run. Separators inside
 * quotes are text, except that `$(` and backticks run a command even inside double quotes.
 */
function segmentsOf(command) {
  const segments = [];
  let current = '';
  let quote = null;
  const cut = () => {
    segments.push(current);
    current = '';
  };
  for (let i = 0; i < command.length; i += 1) {
    const ch = command[i];
    const pair = command.slice(i, i + 2);
    const escaped = command[i - 1] === '\\';
    if (quote === "'") {
      if (ch === "'") quote = null;
      current += ch;
    } else if (pair === '$(' && !escaped) {
      cut();
      i += 1;
    } else if (ch === '`' && !escaped) {
      cut();
    } else if (quote === '"') {
      if (ch === '"' && command[i - 1] !== '\\') quote = null;
      current += ch;
    } else if (ch === "'" || ch === '"') {
      quote = ch;
      current += ch;
    } else if (pair === '&&' || pair === '||') {
      cut();
      i += 1;
    } else if (ch === ';' || ch === '|' || ch === '\n' || ch === '\r') {
      cut();
    } else {
      current += ch;
    }
  }
  cut();
  return segments.map((segment) => segment.replace(/^[\s({]+/, ''));
}

/** Split on whitespace the way the shell does: a quoted string is one word (quotes kept). */
function splitWords(text) {
  const words = [];
  let current = '';
  let quote = null;
  for (const ch of text) {
    if (quote) {
      if (ch === quote) quote = null;
      current += ch;
    } else if (ch === "'" || ch === '"') {
      quote = ch;
      current += ch;
    } else if (/\s/.test(ch)) {
      if (current) words.push(current);
      current = '';
    } else {
      current += ch;
    }
  }
  if (current) words.push(current);
  return words;
}

/** The words of a sub-command, without leading `sudo`, `VAR=value` or `env …` wrappers. */
function wordsOf(segment) {
  let rest = segment.trim();
  for (let previous = ''; previous !== rest; ) {
    previous = rest;
    rest = rest.replace(PREFIXES, '').replace(ASSIGNMENTS, '').replace(ENV_RUNNER, '');
  }
  return splitWords(rest);
}

/** `/usr/bin/cat`, `cat.exe` and `Cat` are all `cat`. */
const verbOf = (word = '') => (word.split(/[\\/]/).pop() ?? '').toLowerCase().replace(/\.exe$/, '');

const SECRET_NAMES = ['.env', '.env.local', '.env.production', '.env.development'];

/** True when a wildcard argument such as `.e*` or `[.]env` would expand to a secret file. */
function globReachesSecret(arg) {
  const word = arg.replace(/^['"]|['"]$/g, '');
  const base = word.split(/[\\/]/).pop() ?? '';
  // `*` and `?` never match a leading dot, so only `.…` and `[…]…` patterns can reach `.env`.
  if (!/[*?[]/.test(base) || !/^[.[]/.test(base)) return false;
  try {
    const source = base.replace(/[.+^${}()|\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.');
    const pattern = new RegExp(`^${source}$`);
    return SECRET_NAMES.some((name) => pattern.test(name));
  } catch {
    return false;
  }
}

/** An argument that names a secret file, directly or through a wildcard. */
const namesSecret = (arg) => SECRET_FILE.test(arg) || globReachesSecret(arg);

/** Interpreters, and the ways their code reads the environment. */
const INTERPRETERS = new Set(['node', 'python', 'python3', 'py', 'deno', 'bun', 'ruby', 'perl', 'php']);
const ENV_ACCESS = /process\.env|os\.environ|getenv|\bENV\[|Deno\.env/;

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
  if (searchPaths(args).some(namesSecret)) return SEARCH_REASON;
  const recursive = args.some(
    (arg, i) =>
      /^-\w*[rR]\w*$/.test(arg) ||
      arg === '--recursive' ||
      arg === '--directories=recurse' ||
      (arg === '-d' && args[i + 1] === 'recurse'),
  );
  if ((verb === 'grep' || verb === 'egrep' || verb === 'fgrep') && recursive) {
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
  if (READERS.has(verb) && args.some(namesSecret)) return FILE_REASON;
  if (INTERPRETERS.has(verb) && args.some((arg) => ENV_ACCESS.test(arg))) return ENV_REASON;
  if (verb === 'npm' && /^run(-script)?$/.test(args[0] ?? '') && args[1] === 'env') {
    return ENV_REASON;
  }
  if (verb === 'env' && args.every((arg) => arg.startsWith('-') || /^[A-Za-z_]\w*=/.test(arg))) {
    return ENV_REASON;
  }
  if (verb === 'printenv' || (verb === 'set' && args.length === 0)) return ENV_REASON;
  if ((verb === 'export' || verb === 'declare') && args.includes('-p')) return ENV_REASON;
  if (verb === 'mise' && args[0] === 'env') return ENV_REASON;
  if (['get-childitem', 'gci', 'dir', 'ls'].includes(verb) && /^env:/i.test(args[0] ?? '')) {
    return ENV_REASON;
  }
  // Wherever the Vercel CLI appears (`vercel`, `npx -y vercel@latest`, …), check what it is told to do.
  const at = words.findIndex((word) => /^vercel(@[\w.^~-]+)?$/.test(verbOf(word)));
  if (at !== -1 && /^(env\s+(pull|add)|pull)\b/.test(words.slice(at + 1).join(' '))) {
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
  // The shell never expands `$NAME` inside single quotes, so only the rest can leak.
  if (SECRET_VARIABLE.test(command.replace(/'[^']*'/g, "''"))) return ENV_REASON;
  const rest = HARMLESS.reduce((text, pattern) => text.replace(pattern, ' '), command);
  // Quoted text with spaces is prose (a commit message, a note), not a redirect; a quoted
  // file name such as ".env" has no spaces, so `cat < ".env"` is still caught.
  const unquotedProse = rest.replace(/'[^']*\s[^']*'/g, "''").replace(/"(?:[^"\\]|\\.)*\s(?:[^"\\]|\\.)*"/g, '""');
  if (SECRET_REDIRECT.test(unquotedProse)) return FILE_REASON;
  for (const segment of segmentsOf(rest)) {
    const reason = segmentReason(segment);
    if (reason) return reason;
  }
  return null;
}
