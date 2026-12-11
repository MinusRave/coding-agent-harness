# Architecture

<!-- harness:fill — how the system is built today, and the rules it must follow. Update it in the pull request that changes it.
     Why each choice was made lives in docs/decisions/; if they disagree, this wins: fix the decision.
     Mark each item "exists" or "planned". -->

## In one sentence

## How a request flows

<!-- A diagram of the main path through the system. -->

## Components and boundaries

| Part | Where | What it does | May use | Status |
|---|---|---|---|---|

<!-- Boundaries a machine can check belong in lint rules with tests. -->

## Data

| Table or store | What it holds | Status |
|---|---|---|

## What is hard to undo

<!-- Which parts are R1 or R2, and how they were made safer: database changes in steps, versioned APIs,
     a layer in front of outside providers, switches, money recorded as entries never edited, spending limits. -->

## Rules that must always hold

| Rule | Checked by |
|---|---|

<!-- "Checked by": type, lint, test, pull request check, command guard, reviewer agent, or a person's review.
     A rule checked only by review should get a stronger check (docs/IMPROVING.md). -->
