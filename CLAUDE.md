@AGENTS.md

## Claude Code notes

- `.claude/settings.json` applies to everyone who opens this repo: it lists the Vercel plugin
  (installing it is a separate step), sets the model to `sonnet` (Sonnet 5.5 today; the alias
  moves to newer Sonnets on its own) at `medium` reasoning effort, and keeps agents away from
  secret files. Maintainers override any of it for themselves in `.claude/settings.local.json`
  (git-ignored), which outranks the shared file. `/model` changes the model for one session
  only: the shared file wins again at the next launch.
- The setup skill is `.claude/skills/setup-copilot`; it points to
  `.agents/skills/setup-copilot/SKILL.md`, the copy Codex reads, so both agents follow one text.
  Keep it a real file, not a symlink: Git on Windows usually checks symlinks out as text files.
