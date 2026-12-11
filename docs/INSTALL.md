# Installing coding-agent-harness

For the agent. The person only says "install coding-agent-harness into this project". Do the steps below yourself, except where noted, then tell them in plain words what you added.

If `.harness/` already exists, stop: this is an update (`docs/IMPROVING.md`, *Updating*).

## 1. Get the source

```bash
git clone --depth 1 https://github.com/MinusRave/coding-agent-harness "$TMPDIR/coding-agent-harness"
git -C "$TMPDIR/coding-agent-harness" rev-parse --short HEAD
```

## 2. Ask one question

"Do you want only the safety layer, or also the way of working?"

- Safety only: the guard on commands, the level on every pull request, the automatic checks and the git hooks. No docs to fill in, but still ask what in the project cannot be undone, to write its rules.
- Full: also the docs on how the system is now, the skills and the log of mistakes.

## 3. Copy, never overwrite

Work on a new branch (`harness/install`). Copy each path only if it does not exist; if it does, follow the second column.

Safety layer (always):

| Path | If it already exists |
|---|---|
| `.harness/harness.mjs`, `core.json`, `test/`, `VERSION` | (see the top of this page) |
| `template/.harness/policy.json` and `cases.json` → `.harness/` | the project's own policy; with safety only, set `"process": false` |
| `docs/RISK.md`, `docs/runbooks/` | keep the project's runbooks; add the missing ones |
| `CLAUDE.md` | make sure it contains `@AGENTS.md` |
| `.claude/settings.json` | merge: keep the existing permissions and hooks; add the `PreToolUse` guard (with `"onFailure": "block"`), the `PermissionRequest` observe hook, the `PostToolUse` post-edit hook, the deny rules and the `sandbox` block (`adopt-harness` asks about it) |
| `.codex/config.toml`, `.codex/hooks.json` | merge the keys, keeping the stricter of two values |
| `.github/workflows/harness.yml`, `.github/pull_request_template.md`, `.github/dependabot.yml` | add the workflow; merge the template's sections and Dependabot's ecosystems |
| `lefthook.yml` | merge the jobs, or add the same commands to the project's hook manager |
| `.gitignore` | add the missing secret patterns |

With safety only, write a short `AGENTS.md` (or add to the existing one): the levels table and the rules from `template/AGENTS.md`, *What the harness cannot check*.

Way of working (full install):

| Path | If it already exists |
|---|---|
| `template/AGENTS.md` → `AGENTS.md` | keep the project's text; add the template's sections after it |
| `template/docs/*` → `docs/*` | the docs to fill in, the log of mistakes and the README of `decisions/`. Keep the project's own (an architecture doc, decision records) and point `AGENTS.md` at them |
| `docs/IMPROVING.md`, `docs/WRITING.md`, `docs/AGENT_RUNTIMES.md` and the template `decisions/0000-template.md` | copy the missing ones |
| `.claude/skills/*`, `.claude/agents/*`, `.agents/skills` | copy the missing ones; never replace the project's own. If `.agents/skills` is a real folder, copy the skills into it |

Never copy the files about coding-agent-harness itself: the root `AGENTS.md`, the root `.harness/policy.json`, `README.md`, `LICENSE`, `CHANGELOG.md`, `CONTRIBUTING.md`, `CODE_OF_CONDUCT.md`, `SECURITY.md`, `.github/ISSUE_TEMPLATE/`, `docs/policy-recipes/` (read the recipes from this clone during setup) and `template/` itself.

Write the installed commit to `.harness/VERSION`.

## If you find a real secret

If a file in git holds what looks like a real key, stop. Tell the person which file, never the value. Ask them to move it into `.env` (git ignores it and you cannot read it) and into their platform's secret settings. If it was pushed, follow `docs/runbooks/secret-leak.md`: the key must be replaced.

## 4. Check, set up, open the pull request

```bash
node .harness/harness.mjs check
node .harness/harness.mjs classify --base <main branch>
npx lefthook install
```

Then follow the `adopt-harness` skill. Until the person says whether anyone uses the product yet, treat it as post-live: an existing product may already have users.

The pull request changes the harness, so it is R1. Tell the person what the harness will now do for them, that merging the pull request is their approval, and that Codex, if they use it, will ask once to trust the project and its hooks.
