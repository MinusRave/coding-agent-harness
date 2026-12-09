---
name: adopt-harness
description: Sets up coding-agent-harness in a project after it is installed, or re-checks an existing setup — whether anyone uses the product yet, the check command, the rules for the project's tools and for what in it cannot be undone, the optional sandbox, the docs about the system and the hooks. Use after docs/INSTALL.md, when the user says "set up the harness", or asks whether the harness is complete.
---

# Set up coding-agent-harness

The person does not need to know this skill, the levels or any command. Ask one plain question at a time (`docs/WRITING.md`) and do the rest yourself. Read `docs/RISK.md` first.

## Ask

1. The product, in one paragraph. The code is the spec. Only if they say the team keeps a written spec elsewhere, record its link in `specs` in `.harness/policy.json` and in `AGENTS.md`; never copy it into the repository.
2. Whether anyone uses it: "Does anyone outside the team use it yet: real users, payments, personal data, a public site, or another system calling it?" No means `pre-live`, yes means `post-live`. Never set `pre-live` without this answer. Tell them what it means in one sentence: "until launch I merge changes that are hard to undo myself once the checks pass; the harness itself and anything that cannot be undone still wait for you".
3. What cannot be undone: walk through the project with them. Money, deleting data, messages to users, publishing, regulated data. Each becomes a rule.
4. The journal: "Do you want me to keep a written story of the work?" Set `journal.enabled`, and `journal.language` if yes. Default is no.
5. Only the safety layer? If they want the guard and the pull request checks without the docs, set `process: false` and skip the docs below.

## Set up

- `check` in the policy: the one command that runs format, lint, types, tests and build. `editHooks.formatFile` and `lintFile` for the project's languages.
- The project's rules. The core guards only git history, the git hooks, secrets and the harness itself; every other rule is written now, for this project. List the languages, tools and services, and find the code that does the things from step 3: where money moves, who gets access, the API others use, the database changes. Start from the matching examples in `docs/policy-recipes/` (`domains`, `shell`, `github` and the ones for the project's tools), point their file patterns at the real paths, drop what does not apply, and write what no recipe covers from the service's docs (`docs/policy-recipes/README.md`). Rules go in `.harness/policy.json`, examples in `.harness/cases.json`.
- Every rule has an `id` and two examples: one where it fires, and the closest innocent one where it stays quiet. Every R2 or R3 file rule has a `motive`: the risk it stands for in a few plain words (`money`, `the database`), the same for rules that guard the same thing. Never edit `.harness/core.json`.
- Sandbox, optional: explain it in one sentence (commands can write only inside the project and reach only allowed sites; anything else asks) and let the person choose. If yes, add the sites the project's commands call and run `node .harness/harness.mjs sandbox --write`. If no, set `sandbox.mode` to `"off"`.
- Docs about the system (unless `process: false`): fill `AGENTS.md`, `docs/STATUS.md`, `docs/ARCHITECTURE.md` with the rules that must always hold, `docs/TECH_STACK.md` and `docs/CODE_STANDARDS.md` from the code as it is. Record only the choices that are hard to change later (database, hosting, logins, an API others use, how money is stored) with `new-decision`.
- Pull request checks: add the setup of the project's tools to the `check` job in `.github/workflows/harness.yml`.
- Git hooks: run `npx lefthook install` (or add the same commands to the project's hook manager). Suggest installing gitleaks. For Codex, tell the person it will ask once to trust the project and its hooks.

Tell the person in plain words what will now be refused, what will be asked first, and what runs freely ("I will ask before every deploy; I will never delete a database disk"). Never show them patterns or rule ids.

Run `check` and `doctor`, then open a pull request. It creates the harness, so it is R2: the person approves by merging.

## Re-checking a setup

Run `doctor` and walk the list above. Report what is missing, in plain words: an empty `check`, unfilled placeholders in the docs, a tool or service with no rules, a pull request check that does not set up the project's tools, settings missing for the agents the person uses.
