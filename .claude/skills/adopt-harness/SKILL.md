---
name: adopt-harness
description: Sets up coding-agent-harness in a project after install, or re-checks a setup — launch stage, check command, project rules, optional sandbox, system docs, hooks. Use after docs/INSTALL.md, when the user says "set up the harness", or asks whether it is complete.
---

# Set up coding-agent-harness

The person need not know this skill, the levels or any command. Ask one plain question at a time (`docs/WRITING.md`) and do the rest yourself. Read `docs/RISK.md` first.

## Ask

1. The product, in one paragraph. Only if the team keeps a written spec elsewhere, record its link in `specs` in `.harness/policy.json` and in `AGENTS.md`; never copy it into the repository.
2. Whether anyone uses it: "Does anyone outside the team use it yet: real users, payments, personal data, a public site, or another system calling it?" No means `pre-live`, yes `post-live`. Never set `pre-live` without this answer. Explain it in one sentence: "until launch I merge changes that are hard to undo myself once the checks pass; the harness itself and anything that cannot be undone still wait for you".
3. What cannot be undone: walk through the project with them. Money, deleting data, messages to users, publishing, regulated data. Each becomes a rule.
4. Only the safety layer? If they want the guard and pull request checks without the docs, set `process: false` and skip the docs below.

## Set up

- `check` in the policy: one command running format, lint, types, tests, build and a dependency audit that fails on known vulnerabilities, with the audit tool for the stack. `editHooks.formatFile` and `lintFile` for the project's languages.
- The project's rules. The core guards only git history, the git hooks, secrets and the harness itself; write every other rule now. List the languages, tools and services, and find the code doing the things from step 3: where money moves, who gets access, the API others use, the database changes. Start from the matching recipes in the clone you installed from, `"$TMPDIR/coding-agent-harness/docs/policy-recipes/"` (clone it again as in `docs/INSTALL.md` if it is gone): `domains`, `shell`, `github` and those for the project's tools. Point their file patterns at the real paths, drop what does not apply, and write what no recipe covers from the service's docs (the recipes' `README.md`). Rules go in `.harness/policy.json`, examples in `.harness/cases.json`.
- Every rule has an `id` and two examples: one where it fires, and the closest innocent one where it stays quiet. Every R1 or R2 file rule has a `motive`: the risk it stands for in a few plain words (`money`, `the database`), the same for rules guarding the same thing. Never edit `.harness/core.json`.
- Sandbox, optional: explain it in one sentence (commands write only inside the project and reach only allowed sites; anything else asks) and let the person choose. It is the `sandbox` block of `.claude/settings.json`, on by default. If yes, add the sites the project's commands call to its `network.allowedDomains` (each recipe lists its package registries under `sandbox.allowedDomains`). If no, set its `enabled` to `false`.
- System docs (unless `process: false`): fill `AGENTS.md`, `docs/STATUS.md`, `docs/ARCHITECTURE.md` with the rules that must always hold, `docs/TECH_STACK.md` and `docs/CODE_STANDARDS.md` from the code as it is. Record only choices hard to change later (database, hosting, logins, an API others use, how money is stored) with `new-decision`.
- Pull request checks: add the setup of the project's tools to the `check` job in `.github/workflows/harness.yml`.
- Git hooks: run `npx lefthook install` (or add the same commands to the project's hook manager). Suggest installing gitleaks. For Codex, tell the person it will ask once to trust the project and its hooks.

Tell the person in plain words what will now be refused, asked first, or run freely ("I will ask before every deploy; I will never delete a database disk"). Never show them patterns or rule ids.

Run `check` and `doctor`, then open a pull request. It creates the harness, so it is R1: the person approves by merging.

## Re-checking a setup

Run `doctor` and walk the list above. Report what is missing in plain words: an empty `check`, unfilled placeholders in the docs, a tool or service with no rules, a pull request check that does not set up the project's tools, settings missing for the agents the person uses.
