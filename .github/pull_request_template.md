<!-- The agent fills this in. The person reads it and approves by merging. Write so they understand it at first reading. -->

## What changes

<!-- What changes and why, in plain words. -->

## How hard to undo

<!-- R0 a revert fixes it · R1 some work to undo · R2 slow, costly or visible to users · R3 cannot be undone (docs/RISK.md).
     The checks compute the level from the changes; say it here, and say if you think they are wrong. -->

Level:

## Plan

<!-- Optional: if it helps the person, the steps, what each could break, how it was checked. Delete otherwise. -->

## Rollback

<!-- R2 and R3: how to undo this, step by step, and how long it takes.
     If it cannot be undone, say what protects us: a tested backup, a switch to turn it off, a runbook. -->

## Why together

<!-- Only if the checks say this mixes two things that are hard to undo, and they really cannot be separated: why. Delete otherwise. -->

## Before running it (R3 only)

<!-- e.g. backup taken and restore tested on <date>; runbook docs/runbooks/<name>.md; who runs it. -->

## Checks

- [ ] `node .harness/harness.mjs check` passes
- [ ] The docs that describe what changed are updated
- [ ] A real problem found by review or by the checks is noted in docs/quality/FINDINGS.md
