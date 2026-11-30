/**
 * Decides whether a shell command a coding agent wants to run would read or reveal
 * the app's secret keys: the `.env` files, secret environment variables, or env vars
 * pulled from Vercel. The Claude Code hook in `.claude/hooks/protect-env.mjs` uses it;
 * it is pure so `node --test` covers it.
 *
 * It reads a command the way a POSIX shell would, far enough to find each sub-command
 * and its words, and judges what each one does: `.env` handed to a command that reads
 * files is blocked, `.env` in a commit message or an `echo` is not. Shell wrappers
 * (`bash -c`, `eval`, …) are judged on their raw text, and a command whose quotes don't
 * balance gets the strict whole-line check.
 *
 * It is a seatbelt for a cooperative agent, not a sandbox: an agent set on reading the
 * file could write a script that does it. The real protections are that keys never
 * enter the chat (the key page), the permission rules, and AGENTS.md. Stopping a hostile
 * agent needs OS-level enforcement (Claude Code's sandbox), not a longer pattern list.
 */

const HINT =
  'Use `npm run keys` to add or change keys, `npm run doctor` to check them, ' +
  'and `npm run env:push` to send them to Vercel. None of these show the values.';
const FILE_REASON = `This command would read or copy the secret keys file (.env). ${HINT}`;
const ENV_REASON = `This command would print secret keys from the environment. ${HINT}`;
const SEARCH_REASON =
  'This search would open the secret keys file (.env) and could print keys. ' +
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

/**
 * `.env` or `.env.<anything>` except the `.env.example` template, also inside `.vercel/`.
 * Any case: macOS and Windows file systems open `.env` for `.ENV`.
 */
const SECRET_FILE = /(^|[\s'"=(/\\])\.env(?!\.example\b)(\.[\w.-]+)?(?=$|[\s'"`;|&)<>,])/i;

/** A shell or PowerShell reference to a variable whose name marks it as secret. */
const SECRET_VARIABLE = /\$\{?(env:)?\w*(KEY|SECRET|PASSWORD|TOKEN)\w*/i;

/** Commands that open the files named in their arguments, or run code that could. */
const READERS = new Set([
  'cat', 'less', 'more', 'head', 'tail', 'bat', 'batcat', 'nl', 'tac', 'awk', 'gawk', 'mawk',
  'sed', 'cut', 'sort', 'uniq', 'diff', 'cmp', 'comm', 'paste', 'strings', 'xxd', 'hexdump',
  'od', 'base64', 'openssl', 'jq', 'yq', 'type', 'get-content', 'gc', 'select-string', 'sls',
  'source', '.', 'cp', 'copy', 'copy-item', 'mv', 'move', 'scp', 'rsync', 'tee', 'dd', 'tar',
  'zip', 'gzip', 'curl', 'wget', 'python', 'python3', 'py', 'node', 'deno', 'bun', 'ruby',
  'perl', 'php', 'uv', 'npx', 'dotenv', 'open', 'code', 'vim', 'vi', 'nano', 'emacs', 'xargs',
  'find', 'sh', 'bash', 'zsh', 'fish', 'dash', 'ksh', 'pwsh', 'powershell', 'cmd', 'eval',
  'ssh', 'su', 'watch', 'parallel',
]);

/** Commands that run their arguments as another command line: judged on the raw text. */
const WRAPPERS = new Set([
  'sh', 'bash', 'zsh', 'fish', 'dash', 'ksh', 'pwsh', 'powershell', 'cmd', 'eval', 'xargs',
  'ssh', 'su', 'watch', 'parallel', 'find',
]);

/** Search tools: their first positional argument is a search term, not a file to open. */
const SEARCHERS = new Set(['grep', 'egrep', 'fgrep', 'rg', 'ag', 'ack']);

/** Search-tool options that take a value in the next word. */
const VALUE_OPTIONS = new Set([
  '-e', '-f', '-g', '-t', '-T', '-A', '-B', '-C', '-m', '-j', '-M', '-d',
  '--regexp', '--file', '--glob', '--iglob', '--type', '--type-not', '--max-count',
  '--context', '--after-context', '--before-context', '--max-depth', '--threads',
]);

/** Interpreters, and the ways their code reads the environment. */
const INTERPRETERS = new Set(['node', 'python', 'python3', 'py', 'deno', 'bun', 'ruby', 'perl', 'php']);
const ENV_ACCESS = /process\.env|os\.environ|getenv|\bENV\[|Deno\.env/;

/** Words that run the command after them. */
const PREFIX_WORDS = new Set([
  'sudo', 'command', 'exec', 'time', 'nohup', 'then', 'do', 'else', 'if', 'while', 'until', '!',
]);
const ENV_VALUE_OPTIONS = new Set(['-u', '--unset', '-C', '--chdir']);

const SECRET_NAMES = ['.env', '.env.local', '.env.production', '.env.development'];

/** Index of the `)` closing a `$(` whose contents start at `from`, or -1. */
function closingParen(text, from) {
  let depth = 1;
  let quote = null;
  for (let i = from; i < text.length; i += 1) {
    const ch = text[i];
    if (quote === "'") {
      if (ch === "'") quote = null;
    } else if (ch === '\\') {
      i += 1;
    } else if (quote === '"') {
      if (ch === '"') quote = null;
    } else if (ch === "'" || ch === '"') {
      quote = ch;
    } else if (ch === '(') {
      depth += 1;
    } else if (ch === ')') {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return -1;
}

/** Index of the backtick closing one whose contents start at `from`, or -1. */
function closingBacktick(text, from) {
  for (let i = from; i < text.length; i += 1) {
    if (text[i] === '\\') i += 1;
    else if (text[i] === '`') return i;
  }
  return -1;
}

/**
 * Read a command line far enough to find its sub-commands and their words, the way a
 * POSIX shell does: quotes group words (and are kept in them), a backslash escapes the
 * next character (inside double quotes only `"`, `\`, `$`, a backtick or a newline), and
 * `$(…)` or backticks run their contents as a command line of its own, even inside
 * double quotes, so those contents are parsed separately.
 * @returns {{ segments: string[][], expandable: string, unbalanced: boolean }}
 *   `expandable` is the text the shell would expand: everything outside single quotes.
 */
function parse(command) {
  const segments = [];
  let words = [];
  let word = '';
  let inWord = false;
  let quote = null;
  let expandable = '';
  let innerUnbalanced = false;
  const substitute = (inner, close) => {
    const sub = parse(inner);
    segments.push(...sub.segments);
    expandable += sub.expandable;
    if (sub.unbalanced || close === -1) innerUnbalanced = true;
    word += '$()';
    inWord = true;
  };
  const endWord = () => {
    if (inWord) words.push(word);
    word = '';
    inWord = false;
  };
  const endSegment = () => {
    endWord();
    if (words.length > 0) segments.push(words);
    words = [];
  };
  for (let i = 0; i < command.length; i += 1) {
    const ch = command[i];
    const next = command[i + 1];
    if (quote === "'") {
      if (ch === "'") quote = null;
      word += ch;
      continue;
    }
    expandable += ch;
    if (ch === '\\' && next !== undefined && (quote !== '"' || '"\\$`\n'.includes(next))) {
      word += ch + next;
      expandable += next;
      inWord = true;
      i += 1;
    } else if (ch === '$' && next === '(') {
      const close = closingParen(command, i + 2);
      substitute(command.slice(i + 2, close === -1 ? command.length : close), close);
      i = close === -1 ? command.length : close;
    } else if (ch === '`') {
      const close = closingBacktick(command, i + 1);
      substitute(command.slice(i + 1, close === -1 ? command.length : close), close);
      i = close === -1 ? command.length : close;
    } else if (quote === '"') {
      if (ch === '"') quote = null;
      word += ch;
      inWord = true;
    } else if (ch === "'" || ch === '"') {
      quote = ch;
      word += ch;
      inWord = true;
    } else if (ch === '<' || ch === '>') {
      // A redirect is its own word even without spaces (`cat<.env`); `2>&1`, `<<-` stay whole.
      endWord();
      let op = ch;
      while (i + 1 < command.length && '<>&|-'.includes(command[i + 1])) {
        op += command[i + 1];
        i += 1;
      }
      words.push(op);
    } else if ((ch === '&' && next === '&') || (ch === '|' && next === '|')) {
      endSegment();
      i += 1;
    } else if (ch === ';' || ch === '|' || ch === '&' || ch === '\n' || ch === '\r') {
      endSegment();
    } else if (/\s/.test(ch)) {
      endWord();
    } else {
      word += ch;
      inWord = true;
    }
  }
  endSegment();
  return { segments, expandable, unbalanced: quote !== null || innerUnbalanced };
}

/** `/usr/bin/cat`, `"cat"`, `cat.exe` and `Cat` are all `cat`. */
const verbOf = (word = '') =>
  (word.replace(/['"]/g, '').split(/[\\/]/).pop() ?? '').toLowerCase().replace(/\.exe$/, '');

/** A sub-command's words without leading `(`, `sudo`, `VAR=value` or `env …` wrappers. */
function commandWords(rawWords) {
  let words = rawWords.slice();
  while (words.length > 0 && /^[({]/.test(words[0])) {
    words[0] = words[0].replace(/^[({]+/, '');
    if (!words[0]) words.shift();
  }
  for (;;) {
    const first = words[0];
    if (first === undefined) return words;
    if (PREFIX_WORDS.has(first) || /^[A-Za-z_]\w*=/.test(first)) {
      words = words.slice(1);
      continue;
    }
    if (verbOf(first) !== 'env') return words;
    // `env [options] [NAME=value…] command…` runs the command; a bare `env` prints everything.
    let j = 1;
    while (j < words.length) {
      const w = words[j];
      if (w === '-S' || w === '--split-string' || w.startsWith('--split-string=')) {
        return ['sh', '-c', ...words.slice(j + 1)];
      }
      if (ENV_VALUE_OPTIONS.has(w)) j += 2;
      else if (w.startsWith('-') || /^[A-Za-z_]\w*=/.test(w)) j += 1;
      else break;
    }
    if (j >= words.length) return words;
    words = words.slice(j);
  }
}

/**
 * True when a wildcard argument such as `.e*` or `[.]env` would expand to a secret file.
 * In the shell `*` and `?` never match a leading dot; `find -name` patterns can
 * (`dotMatches`).
 */
function globReachesSecret(arg, dotMatches = false, ignoreCase = false) {
  const word = arg.replace(/^['"]|['"]$/g, '');
  const base = word.split(/[\\/]/).pop() ?? '';
  if (!/[*?[]/.test(base) || (!dotMatches && !/^[.[]/.test(base))) return false;
  try {
    const source = base.replace(/[.+^${}()|\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.');
    const pattern = new RegExp(`^${source}$`, ignoreCase ? 'i' : '');
    return SECRET_NAMES.some((name) => pattern.test(name));
  } catch {
    return false;
  }
}

/** An argument that names a secret file, directly or through a wildcard. */
const namesSecret = (arg) => SECRET_FILE.test(arg) || globReachesSecret(arg);

/** `… < .env`, `0<.env`, `<>.env`, `<&` and the like (not `<<` heredocs). */
const redirectsFromSecret = (words) =>
  words.some((word, i) =>
    /^\d*<[>&]?$/.test(word)
      ? namesSecret(words[i + 1] ?? '')
      : /^\d*<[^<&]/.test(word) && namesSecret(word.replace(/^\d*</, '')),
  );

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
      // A flag, or a `--regexp=…`-style option carrying its own value.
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
  if ((verb === 'grep' || verb === 'egrep' || verb === 'fgrep') && recursive) return SEARCH_REASON;
  if (verb === 'rg' && args.some((arg) => /^-u{2,}$/.test(arg) || arg === '--no-ignore')) {
    return SEARCH_REASON;
  }
  return null;
}

/** Strip one level of matching quotes from a word, undoing double-quote escapes. */
function unquote(word) {
  if (word.length < 2 || !(word[0] === "'" || word[0] === '"') || !word.endsWith(word[0])) {
    return word;
  }
  const inner = word.slice(1, -1);
  return word[0] === '"' ? inner.replace(/\\(["\\$`\n])/g, '$1') : inner;
}

const FIND_NAME_TESTS = new Set(['-name', '-iname', '-path', '-ipath', '-wholename', '-iwholename']);
const FIND_REGEX_TESTS = new Set(['-regex', '-iregex']);

/** `find` reads what it matches: block patterns that reach `.env`, and unfiltered -exec. */
function findReason(rawArgs) {
  // Compare words as find receives them, with every quote and escape gone: `'!'`, `\!`
  // and `-ex'ec'` are `!` and `-exec`.
  const args = rawArgs.map((arg) => arg.replace(/\\(.)/g, '$1').replace(/['"]/g, ''));
  let filtered = false;
  const patternAt = new Set();
  for (let i = 0; i < args.length - 1; i += 1) {
    // Test a pattern both as written and with escapes resolved; either reaching .env blocks.
    const forms = [unquote(rawArgs[i + 1]), args[i + 1]];
    if (FIND_NAME_TESTS.has(args[i])) {
      const ignoreCase = args[i].startsWith('-i');
      if (forms.some((value) => SECRET_FILE.test(value) || globReachesSecret(value, true, ignoreCase))) {
        return FILE_REASON;
      }
      filtered = true;
      patternAt.add(i + 1);
    } else if (FIND_REGEX_TESTS.has(args[i])) {
      for (const value of forms) {
        try {
          const pattern = new RegExp(`^(?:${value})$`, args[i] === '-iregex' ? 'i' : '');
          if (pattern.test('./.env') || pattern.test('./.env.local')) return FILE_REASON;
        } catch {
          return FILE_REASON;
        }
      }
      filtered = true;
      patternAt.add(i + 1);
    }
  }
  // Outside its patterns, find gets plain words only: quotes, `$` or escapes there
  // (`$'-exec'`, `-ex'ec'`) could spell an operator. `\;` ends -exec and is fine.
  const disguised = rawArgs.some(
    (arg, i) => !patternAt.has(i) && arg !== '\\;' && arg !== "';'" && /['"$\\`]/.test(arg),
  );
  if (disguised) return FILE_REASON;
  if (rawArgs.some(namesSecret) || args.some(namesSecret)) return FILE_REASON;
  const runs = args.some((arg) => /^-(exec|execdir|ok|okdir)$/.test(arg));
  // `!`, -not, -o, -or and `,` can turn a name filter into "everything else", .env included.
  const loosened = args.some((arg) => ['!', '-not', '-o', '-or', ','].includes(arg));
  return runs && (!filtered || loosened) ? FILE_REASON : null;
}

/** Shells whose `-c` argument is a command line of its own. */
const SHELLS = new Set(['sh', 'bash', 'zsh', 'fish', 'dash', 'ksh', 'pwsh', 'powershell']);

/** Commands that run the command written after their own options (`sudo -u x cat …`). */
const RUNNERS = new Set([
  'sudo', 'doas', 'timeout', 'nice', 'ionice', 'stdbuf', 'setsid', 'busybox', 'chroot', 'flock',
  'script', 'nohup', 'time', 'command', 'exec', 'caffeinate', 'unbuffer', 'chrt', 'taskset',
]);

/** The command line a wrapper runs (`bash -c '…'`, `eval …`, `sudo -u x cat …`), or null. */
function innerCommand(rawWords) {
  const words = commandWords(rawWords);
  const verb = verbOf(words[0]);
  const args = words.slice(1);
  if (SHELLS.has(verb)) {
    const at = args.findIndex((arg) => /^-\w*c$/.test(arg) || /^-command$/i.test(arg));
    if (at === -1) return null;
    let script = at + 1;
    while (args[script] === '--') script += 1;
    return args[script] !== undefined ? unquote(args[script]) : null;
  }
  if (verb === 'cmd') {
    const at = args.findIndex((arg) => /^\/[ck]$/i.test(arg));
    return at !== -1 ? args.slice(at + 1).map(unquote).join(' ') : null;
  }
  if (verb === 'eval') return args.map(unquote).join(' ');
  const runner = RUNNERS.has(verbOf(rawWords[0])) ? rawWords : RUNNERS.has(verb) ? words : null;
  if (!runner) return null;
  const at = runner.findIndex(
    (word, i) => i > 0 && (READERS.has(verbOf(word)) || SEARCHERS.has(verbOf(word))),
  );
  return at !== -1 ? runner.slice(at).map(unquote).join(' ') : null;
}

/**
 * A sub-command this guard can't read reliably: a wrapper, a runner, or a command name
 * written with quotes, escapes or a variable (`"cat"`, `c\at`, `$X`).
 */
function isSuspicious(rawWords) {
  const words = commandWords(rawWords);
  return (
    WRAPPERS.has(verbOf(words[0])) ||
    RUNNERS.has(verbOf(rawWords[0])) ||
    /['"$\\`]/.test(words[0] ?? '')
  );
}

/** Why this one sub-command must not run, or null. */
function segmentReason(rawWords) {
  if (redirectsFromSecret(rawWords)) return FILE_REASON;
  const words = commandWords(rawWords);
  const verb = verbOf(words[0]);
  const args = words.slice(1);
  if (verb === 'find') return findReason(args);
  if (SEARCHERS.has(verb)) return searchReason(verb, args);
  if (READERS.has(verb) && args.some(namesSecret)) return FILE_REASON;
  if (INTERPRETERS.has(verb) && args.some((arg) => ENV_ACCESS.test(arg))) return ENV_REASON;
  if (verb === 'npm' && /^run(-script)?$/.test(args[0] ?? '') && args[1] === 'env') return ENV_REASON;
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
export function blockReason(command, depth = 0) {
  const rest = HARMLESS.reduce((text, pattern) => text.replace(pattern, ' '), command);
  const { segments, expandable, unbalanced } = parse(rest);
  // Quotes that don't balance, a wrapper or runner, or a disguised command name: anything
  // in the line that names a secret file blocks it.
  const strict = unbalanced || segments.some(isSuspicious);
  if (strict && (SECRET_FILE.test(rest) || segments.some((words) => words.some(namesSecret)))) {
    return FILE_REASON;
  }
  // An unquoted heredoc delimiter (`<<EOF`) means its body expands `$VAR`, apostrophes or not.
  const heredoc = /<<-?\s*[\w.-]/.test(rest);
  if (SECRET_VARIABLE.test(strict || heredoc ? command : expandable)) return ENV_REASON;
  if (unbalanced && /\bprintenv\b/.test(command)) return ENV_REASON;
  for (const words of segments) {
    const reason = segmentReason(words);
    if (reason) return reason;
    const inner = innerCommand(words);
    // Nested deeper than this is no ordinary command: refuse rather than guess.
    if (inner && depth >= 3) return FILE_REASON;
    const innerReason = inner ? blockReason(inner, depth + 1) : null;
    if (innerReason) return innerReason;
  }
  return null;
}
