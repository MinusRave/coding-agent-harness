# Changelog

## Unreleased

- The harness installs whole: the way of working is based on risk like the protections, so the "safety layer only" choice and the `process` policy key are gone. A policy that still sets `process` keeps working; the key is ignored.
- The periodic review removes what costs more than it protects, with no quota of one removal per review. A rule is not removed just because it never fired, and a review may remove nothing.

## 0.12.0

- Three levels instead of four: R0 is what a revert or a little work undoes (the old R0 and R1), R1 is hard to undo (the old R2), R2 cannot be undone (the old R3). `guard.r2` is now `guard.r1`. A policy at `"version": 2` (and its cases) is read on the new scale until the project renumbers it and sets `"version": 3`; in a version-3 policy the old names are refused. Rules that only marked the old R1 are gone: `core.action-bump` and the recipes' dependency and `db.migration` rules.
- Planning by risk: every request starts with a short plan in the conversation (pull requests, their level and order, parallel agents only when it pays), and every pull request leaves the product ready for production. The `plan-work` skill is gone; `docs/RISK.md` says it.
- Every mistake becomes a defense the first time (`findings.promoteAfter` is 1 by default). One that no automatic check can hold is listed under *Promoted* with Defense `none`.
- Every pull request is reviewed: CI asks for a `## Review` section at every level, and from R1 the review covers security. How to review is the agent's choice. `adopt-harness` puts a dependency audit in `check`.
- The project docs are guarantees the agent fills from the templates and keeps true; "the code is the spec" is gone. `doctor` shows how many words the agent reads on every task.
- Safety fixes from an outside review: the guard asks the person before merging a pull request whose level needs them (Codex refuses instead); the project root comes from Claude Code, so a policy planted in a subfolder cannot replace it; Edit and Write on the harness files ask; more ways around the git hooks and force pushes are caught (`LEFTHOOK=0`, `lefthook uninstall`, `--no-verif`, `-fu`, `"+main"`, `--admin`, `gh workflow disable`); `--force-with-lease` to your own branch and `git commit -uno` are allowed; renames are judged on the old path; swapping a GitHub Action is R1; R2 pull requests link their runbook; dependency bots need no Review section; `classify` finds the remote default branch.
- Less machinery: the sandbox is set only in `.claude/settings.json` (no `policy.sandbox`, no `sandbox` command; `doctor` reads the mode from the settings); the check that agent docs agree with the guard is a plain self-test in English (no `instructionChecks`); no `decision` requirement or `references`, so `classify` has no warnings; no journal; recipes stay upstream, read from the install clone or `.git/harness/upstream`.
- Less to read: one `reviewer` agent replaces `fresh-reviewer` and `risk-reviewer`; the written-plan option, `docs/FEATURES.md` and `examples/` are gone; every doc, skill and template is shorter. The README carries the six beliefs the harness is built on.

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
