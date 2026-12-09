---
name: harness-review
description: Periodic review of the harness — mistakes that came back, the health of the pull request checks, rules that never fire or fire too often, docs out of date, and what a newer model no longer needs — ending in one pull request that tightens what failed and removes one thing that never fired. Use every few weeks or every so many merged pull requests, after an incident, or when the user asks how the process is working.
---

# Harness review

How the harness improves is in `docs/IMPROVING.md`.

## Look at

- Findings (`docs/quality/FINDINGS.md`): categories due for a defense, categories that came back after one, and R2 or R3 problems found after merge.
- The pull request checks (`gh run list`, `gh pr list --state merged`): failures that passed locally, failures that came and went, time until the checks pass.
- The rules: run `classify` on recently merged pull requests. Which rules never fire, which fire on most pull requests, which tools and services in use have no rule, which recipes changed upstream.
- Interruptions: `doctor` prints, per rule, how often the guard asked or refused in the last 30 days, and the permission prompts. Each question pulled the person back into the work. A rule at the top is doing its job, or fires by mistake and needs narrowing. A site that keeps coming back may belong in `sandbox.allowedDomains`.
- The instructions: `AGENTS.md`, the docs and the skills. What a current model does well without being told, what contradicts the settings, what nobody follows, what a person would not understand at first reading. In Claude Code, `/doctor prompt-audit` flags some of this.
- The docs about the system, against the code.
- Cost per merged pull request, if telemetry is on (`docs/AGENT_RUNTIMES.md`).

## Change

- Add a defense for what is due (`promote-finding`). Narrow rules that fire by mistake, fix rules that never fire, add rules for what got through.
- Close gaps between the local checks and the pull request checks.
- Remove one thing: a rule, instruction or step that never fired since the last review, never a protected rule. Say in the pull request what it was for. It comes back only if a finding shows it would have stopped something.

## Deliver

One pull request (`harness/review-YYYY-MM-DD`) with the changes and a short report in plain words: the numbers before and after, and what was left alone on purpose. It is R2: the person approves.
