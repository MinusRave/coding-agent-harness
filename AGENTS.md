# coding-agent-harness (contributing)

This file is for agents working on coding-agent-harness itself. Projects receive `template/AGENTS.md`.

Read `README.md` for what the harness is, `CONTRIBUTING.md` for what we accept (its rules apply here too), and `docs/RISK.md` before any change: almost everything here touches the harness, so it is R1. Write with `docs/WRITING.md`.

## Two places

- **Generic parts**, copied into every project and updated from here: `.harness/` (CLI, core rules, self-tests), `.claude/`, `.codex/`, `.agents/`, `.github/` (except `ISSUE_TEMPLATE/`), `lefthook.yml`, `docs/RISK.md`, `IMPROVING.md`, `WRITING.md`, `AGENT_RUNTIMES.md`, `INSTALL.md`, `docs/runbooks/` and the template in `docs/decisions/`. Keep them project-neutral.
- **Recipes** in `docs/policy-recipes/` stay here: agents read them from the clone they install or update from and copy rules into the project's policy.
- **Fill-in parts** in `template/`: `AGENTS.md`, the living docs with placeholders and the empty project policy. Never fill them in.

## Rules

- Every change to `.harness/`, the core rules or the workflows needs a Rollback section and tests.
- Every rule comes with a case where it fires and an innocent case where it stays quiet. A false positive is a bug: narrow the rule and keep the case.
- The core names no stack or platform. Stack rules go in a recipe.
- The CLI stays dependency-free: Node 20 built-ins only.
- Every added line of instruction is read on every task in every project. Add one only when a real mistake calls for it; prefer a test or a rule.
- The harness prescribes one thing about how the agent works: planning by risk (`docs/RISK.md`). The rest (which model, how many agents, how to write, review or remember) is the agent's; the harness checks the result. `template/AGENTS.md` says only what the checks cannot see; what a check enforces, its own message says when it stops something.
- Write files with file tools, not shell heredocs: the guard reads command text.
- Run `node .harness/harness.mjs check` and `doctor` before handing work over.
- Work on a branch and open a PR; a maintainer merges. Never run R2 operations: give the human the command.

Everything in English.
