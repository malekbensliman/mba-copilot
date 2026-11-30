@AGENTS.md

## Claude Code notes

- `.claude/settings.json` applies to everyone who opens this repo: it lists the Vercel plugin
  (installing it is a separate step), sets reasoning effort to `medium`, and keeps agents away
  from secret files. Maintainers override any of it for themselves in
  `.claude/settings.local.json` (git-ignored), which outranks the shared file.
- The setup skill is `.claude/skills/setup-copilot`; it points to
  `.agents/skills/setup-copilot/SKILL.md`, the copy Codex reads, so both agents follow one text.
