#!/usr/bin/env node
// Claude Code PreToolUse hook for Bash (wired in .claude/settings.json). It stops commands
// that would read or reveal the student's secret keys. Exit code 2 blocks the command and
// shows the reason to the agent; exit code 0 lets it run.
import { blockReason } from '../../scripts/protect-env-lib.mjs';

let input = '';
process.stdin.setEncoding('utf8');
for await (const chunk of process.stdin) input += chunk;

let command;
try {
  command = JSON.parse(input)?.tool_input?.command;
} catch {
  process.exit(0); // Not a tool call this hook understands: Claude Code's own rules decide.
}

const reason = typeof command === 'string' ? blockReason(command) : null;
if (reason) {
  process.stderr.write(`Blocked by this project's safety rule: ${reason}\n`);
  process.exit(2);
}
