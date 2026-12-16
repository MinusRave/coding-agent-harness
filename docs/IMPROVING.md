# Improving the harness

The harness grows only when a real mistake shows it should, and shrinks when a rule stops earning its place. Automation may tighten the harness and fix R0 problems. Anything that loosens a guard, or reaches R1, waits for the person.

Put each defense as low as it can hold: a type, then a lint rule, then a test, then a hook or an automatic check, then a written instruction, then review. Each step down this list is weaker and costlier.

## Every mistake becomes a defense

1. Every confirmed problem goes in `docs/quality/FINDINGS.md` with a short stable category, lowercase with hyphens (`ledger-mutation`, `missing-tenant-check`), whoever found it: review, the checks, a test, production, a user.
2. Ask at once where it could have been stopped earlier. An endpoint URL written in the code instead of an environment variable becomes a lint rule now, without waiting for it to happen again. `doctor` flags every category without a defense (`findings.promoteAfter`, 1 by default), on your machine and in every pull request summary.
3. The `promote-finding` skill adds the strongest defense that fits, with a test showing it fires on the bad case and passes on the current code. If no automatic check can hold the mistake, such as a misunderstood request, the category goes under *Promoted* with Defense `none` and why.
4. If a category comes back after that, the defense missed part of the mistake: widen it. Never switch it off.

A rule that fires by mistake is a finding too. Narrow the rule and keep the innocent example as a test.

## The checks caught what your machine missed

When the pull request checks fail on something that passed locally, fix the code, then find out why the local checks missed it and fix them too. A type error or a broken test is a finding. A failure that comes and goes is run again, and recorded if it happens again.

An agent set up to fix failing checks is limited to pull request branches, R0 fixes, two attempts per pull request, and a spending limit. The level is computed again on its fix, so a "fix" that switches off a rule comes out R1 and shows up to whoever merges.

## The periodic review

Every few weeks, or every so many merged pull requests, the `harness-review` skill reads the findings, the history of the checks, the guard log through `doctor`, and the agent docs. It opens one pull request with:

- new defenses for what came back;
- narrower rules where the guard interrupted too often;
- docs brought back in line with the code;
- removals where a rule, step or instruction now costs more than it protects: in interruptions, words read on every task, upkeep. One a newer model no longer needs is a typical case. A rule is not removed just because it never fired: a guard against a rare, costly mistake can be worth keeping, and a review may remove nothing. Protected rules are never removed. What is removed comes back if a finding shows it would have stopped something.

Numbers to compare between reviews: problems found after merge, by level; categories that came back; the guard's questions and refusals per 30 days; failures the checks caught that passed locally; cost per merged pull request, when telemetry is on (`docs/AGENT_RUNTIMES.md`).

## Updating coding-agent-harness

The shared parts come from upstream and have versions: `.harness/harness.mjs`, `core.json`, its tests, skills, agents, settings, workflow and the shared docs (`RISK`, `IMPROVING`, `WRITING`, `AGENT_RUNTIMES`, `INSTALL`). The project's parts are its own and an update never overwrites them: `policy.json`, `cases.json`, `AGENTS.md`, the docs about the system, findings and decisions.

The person only says "update coding-agent-harness".

1. Run `node .harness/harness.mjs update`. It fetches upstream into `.git/harness/upstream`, prints what changed since the installed version and lists the files that differ. It changes nothing.
2. On a branch (`harness/update-vX.Y`), run `node .harness/harness.mjs update --apply`. It replaces only the command, `core.json`, its tests and `VERSION`, and refuses on `main` or over uncommitted changes to those files.
3. Merge the rest by hand: compare each listed file with the copy in `.git/harness/upstream` and keep the project's changes. Compare the project's rules with the recipes in `.git/harness/upstream/docs/policy-recipes/` and propose the differences, with their examples.
4. Run `check` and `doctor`, then open the pull request. It changes the harness, so it is R1. It is judged with the rules of the branch it goes into, which still hold every old rule.

Improvements that are not specific to your project are welcome upstream as pull requests.
