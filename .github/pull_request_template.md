<!-- The agent fills this in; the person reads it and approves by merging. Write so they understand it at first reading. -->

## What changes

<!-- What and why, in plain words. -->

## How hard to undo

<!-- R0 a revert or a little work undoes it · R1 slow, costly or visible to users · R2 cannot be undone (docs/RISK.md).
     The checks compute the level; state it here, and say if you think they are wrong. -->

Level:

## Review

<!-- Who or what reviewed it (reviewer agent, review command, CI review), what was looked at, what was found.
     R1 and R2: what the review found about security. -->

## Rollback

<!-- R1 and R2: how to undo this, step by step, and how long it takes.
     If it cannot be undone, what protects us: a tested backup, a switch to turn it off, a runbook. -->

## Why together

<!-- Only if the checks say this mixes two hard-to-undo things that really cannot be separated: why. Delete otherwise. -->

## Before running it (R2 only)

<!-- e.g. backup taken and restore tested on <date>; runbook docs/runbooks/<name>.md; who runs it. -->

## Checks

- [ ] `node .harness/harness.mjs check` passes
- [ ] The docs describing what changed are updated
- [ ] A real problem found by review or checks is noted in docs/quality/FINDINGS.md
