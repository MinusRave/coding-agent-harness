---
name: harness-review
description: Periodic review of the harness — repeated mistakes, check health, rules that never fire or fire too often, stale docs, instructions a newer model no longer needs — ending in one pull request that tightens what failed and removes what is not worth keeping. Use every few weeks or so many merged pull requests, after an incident, or when the user asks how the process is working.
---

# Harness review

How the harness improves is in `docs/IMPROVING.md`.

## Look at

- Findings (`docs/quality/FINDINGS.md`): categories due for a defense, categories that came back after one, R1 or R2 problems found after merge.
- The pull request checks (`gh run list`, `gh pr list --state merged`): failures that passed locally, flaky failures, time until the checks pass.
- The rules: run `classify` on recently merged pull requests. Which rules never fire, which fire on most pull requests, which tools and services in use have no rule, which recipes changed upstream (`node .harness/harness.mjs update` fetches them into `.git/harness/upstream/docs/policy-recipes/`).
- Interruptions: `doctor` prints, per rule, how often the guard asked or refused in the last 30 days, and the permission prompts. Each one pulled the person back in. A rule at the top is doing its job, or fires by mistake and needs narrowing. A site that keeps coming back may belong in the sandbox's `network.allowedDomains` in `.claude/settings.json`.
- The instructions: `AGENTS.md`, the docs and the skills. What a current model does well untold, what contradicts the settings, what nobody follows, what a person would not understand at first reading. In Claude Code, `/doctor prompt-audit` flags some of this.
- The system docs, against the code.
- Cost per merged pull request, if telemetry is on (`docs/AGENT_RUNTIMES.md`).

## Change

- Add a defense for what is due (`promote-finding`). Narrow rules that fire by mistake, fix rules that never fire, add rules for what got through.
- Close gaps between the local checks and the pull request checks.
- Remove what now costs more than it protects: a rule, instruction or step, never a protected rule. Never firing alone does not decide it; a guard against a rare, costly mistake can stay. Removing nothing is a valid result. Say in the pull request what each removal was for. It comes back only if a finding shows it would have stopped something.

## Deliver

One pull request (`harness/review-YYYY-MM-DD`) with the changes and a short plain report: the numbers before and after, and what was left alone on purpose. It is R1: the person approves.
