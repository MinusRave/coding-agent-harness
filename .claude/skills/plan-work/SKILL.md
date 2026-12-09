---
name: plan-work
description: Splits risky work so the piece that is hard to undo is small and separate, and writes a plan for it — steps, what each can break, how it is checked, the rollback and, for R3, the runbook — in the pull request description or a plans folder. Use when a request touches something R2 or R3, when the project requires a plan, or when the user asks for one.
---

# Plan risky work

A written plan is your choice: write one when it helps the person judge risky work, skip it when the change speaks for itself. It is required only if the project added `plan` to `tiers.R2.requires` or `tiers.R3.requires`. Separating the risk is never optional.

1. Find the level with `docs/RISK.md` and `node .harness/harness.mjs classify`.
2. Separate the risky piece. Make it as small as possible, one thing that is hard to undo. Do first, on your own, whatever makes it safer: changes that can be undone, a new column before removing the old one, a switch to turn the feature off, a small layer in front of an outside provider.
3. Ask once, at the start. Tell the person in plain words which pieces will need them and why, then ask one question: is this all right? Write no code for the risky pieces before the yes.
4. Outside services: if the work calls a service that `CODE_STANDARDS.md` does not list, ask how its code is tested (`docs/RISK.md`, *Code that calls an outside service*) and record the answer there.
5. If you write a plan, start from `docs/plans/PLAN_TEMPLATE.md`: the steps, how each is checked, what each can break, the rollback, and for R3 the runbook. The step that cannot be undone comes last, in its own pull request. Put the plan in a `## Plan` section of the pull request description, or in the folder `plans` names in the policy.
