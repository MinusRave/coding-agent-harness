# coding-agent-harness (contributing)

This file is for agents working on coding-agent-harness itself. Projects receive `template/AGENTS.md`.

Read `README.md` for what the harness is, `CONTRIBUTING.md` for what we accept, and `docs/RISK.md` before any change: almost everything here touches the harness, so it is R2. Write with `docs/WRITING.md`.

## Two places

- **Generic parts**, copied into every project and updated from here: `.harness/` (CLI, core rules, self-tests), `.claude/`, `.codex/`, `.agents/`, `.github/` (except `ISSUE_TEMPLATE/`), `lefthook.yml`, `docs/RISK.md`, `IMPROVING.md`, `WRITING.md`, `AGENT_RUNTIMES.md`, `INSTALL.md`, `docs/runbooks/`, `docs/policy-recipes/` and the templates in `docs/decisions/`, `docs/plans/` and `docs/journal/`. Keep them project-neutral.
- **Fill-in parts** in `template/`: `AGENTS.md`, the living docs with placeholders and the empty project policy. Never fill them in.

## Rules

- Every change to `.harness/`, the core rules or the workflows needs a Rollback section and tests.
- Every rule comes with a case where it fires and an innocent case where it stays quiet. A false positive is a bug: narrow the rule and keep the case.
- The core names no stack or platform. Stack rules go in a recipe.
- The CLI stays dependency-free: Node 20 built-ins only.
- Every added line of instruction is read on every task in every project. Add one only when a real mistake calls for it; prefer a test or a rule.
- The harness checks results; it does not tell the agent how to work. No feature that decides for the agent how to split, plan, parallelize or remember. `template/AGENTS.md` says only what the checks cannot see; everything a check enforces is said by the check's own message when it stops something.
- Write files with file tools, not shell heredocs: the guard reads command text.
- Run `node .harness/harness.mjs check` and `doctor` before handing work over.
- Work on a branch and open a PR; a maintainer merges. Never run R3 operations: give the human the command.

Everything in English.
