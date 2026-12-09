# Plan: <name>

Optional, for work where a plan helps the person decide. The same headings work as a `## Plan` section in a pull request description.

Level: R2 | R3, because <reason>.

## Steps

The risky piece separated from the rest, and the steps that make it safer first.

1. <what it builds>, checked by <a test, a command and its output, a page>.
2. …

The step that cannot be undone, if any, comes last, in its own pull request.

## What can break

What each step could break, and for whom.

## Rollback

How to undo each step, and how long it takes. A database change that is already applied is undone with a new change, never by deleting the old one: reverting the code must keep the migration file and what it created.

## Runbook (R3)

The runbook in `docs/runbooks/`, and what the person checks before running it.
