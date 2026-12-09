# Changelog

## 0.11.1

First public release.

- Four levels, R0 to R3, from how hard a change is to undo, computed from the changes in every pull request and from each shell command before it runs.
- The `harness.mjs` command, Node 20 or later with no dependencies: `classify`, `guard`, `observe`, `post-edit`, `check`, `doctor`, `sandbox`, `wait-ci`, `update`.
- A small core (`.harness/core.json`): git history, the git hooks, secrets and the harness itself. Every other rule is the project's (`.harness/policy.json`), written at setup, each with an example where it fires and an innocent one.
- Tested recipes to start from: Node, Python, Go, Rust, Ruby, SQL databases, Railway, Vercel, Fly, Netlify, Heroku, infrastructure as code, Stripe, GitHub, shell commands and the usual places for money and access code.
- Before and after launch (`pre-live`, `post-live`).
- Work split by risk: an R2 or R3 pull request carries one thing that is hard to undo (each rule names its `motive`), and the checks stop one that mixes two unless a `## Why together` section explains why.
- Messages from the checks and the guard in plain words.
- Few instructions for the agent: `AGENTS.md` says what the levels are and what the checks cannot see; everything a check enforces is said by its message when it stops something. `docs/RISK.md` explains the reasons and is not read on every task.
- Two layers: safety (guard, levels, pull request checks, git hooks, runbooks, an optional sandbox) and an optional way of working (`process: false` turns it off).
- The code is the spec; a shared spec, if any, stays outside the repository (`specs`). Plans, how to split tasks, subagents and the sandbox are the agent's choice; a project can require a plan. The journal is off by default.
- Settings for Claude Code and Codex CLI: guard hooks, sandbox, six skills and two reviewer agents.
- Tests that run unchanged inside an installed project.
