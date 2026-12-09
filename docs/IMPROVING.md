# Improving the harness

The harness grows only when a real mistake shows it should, and shrinks when a rule has stopped earning its place. Automation may tighten the harness and fix R0 and R1 problems. Anything that loosens a guard, or reaches R2, waits for the person.

The best place for a defense is the lowest one that can hold it: a type, then a lint rule, then a test, then a hook or an automatic check, then a written instruction, then review. The further down this list, the weaker and costlier it is.

## A mistake seen twice becomes a defense

1. Every confirmed problem goes in `docs/quality/FINDINGS.md` with a short stable category, lowercase with hyphens (`ledger-mutation`, `missing-tenant-check`). Who found it does not matter: review, the checks, a test, production, a user.
2. When a category reaches `findings.promoteAfter` occurrences (2 by default), `doctor` flags it, on your machine and in every pull request summary.
3. The `promote-finding` skill proposes the strongest defense that fits, with a test showing it fires on the bad case and passes on the current code. The person approves it.
4. If a category comes back after that, the defense missed part of the mistake: widen it. Never switch it off.

A rule that fires by mistake is a finding too. Narrow the rule and keep the innocent example as a test.

## The checks caught what your machine missed

When the checks on a pull request fail on something that passed locally, fix the code, then find out why the local checks missed it and fix them too. A type error or a broken test is a finding. A failure that comes and goes is run again, and noted if it happens again.

If an agent is set up to fix failing checks, keep it to pull request branches, to R0 and R1 fixes, to two attempts per pull request, and to a spending limit. The level is computed again on its fix, so a "fix" that switches off a rule comes out R2 and shows up to whoever merges.

## The periodic review

Every few weeks, or every so many merged pull requests, the `harness-review` skill reads the findings, the history of the checks, the guard log through `doctor`, and the agent docs. It opens one pull request with:

- new defenses for what came back;
- narrower rules where the guard interrupted too often;
- docs brought back in line with the code;
- one removal: a rule, step or instruction that never fired, or that a newer model no longer needs. It comes back if a finding shows it would have stopped something. Protected rules are never removed.

Numbers worth comparing between reviews: problems found after merge, by level; categories that came back; the guard's questions and refusals per 30 days; failures the checks caught that passed locally; cost per merged pull request, when telemetry is on (`docs/AGENT_RUNTIMES.md`).

## Updating coding-agent-harness

The harness has two parts. The shared parts come from upstream and have versions: `.harness/harness.mjs`, `core.json`, its tests, the recipes, skills, agents, settings, workflow and the shared docs (`RISK`, `IMPROVING`, `WRITING`, `AGENT_RUNTIMES`, `INSTALL`). The project's parts are its own: `policy.json`, `cases.json`, `AGENTS.md`, the docs about the system, findings, decisions and journal. An update never overwrites them.

1. Run `node .harness/harness.mjs update`. It fetches upstream into `.git/harness/upstream`, prints what changed since the installed version and lists the files that differ. It changes nothing. The person only says "update coding-agent-harness".
2. On a branch (`harness/update-vX.Y`), run `node .harness/harness.mjs update --apply`. It replaces only the command, `core.json`, its tests and `VERSION`, and refuses on `main` or over uncommitted changes to those files.
3. Merge the rest by hand: compare each listed file with the copy in `.git/harness/upstream` and keep the project's changes. For recipes, propose the differences in the project's rules, with their examples.
4. Run `check` and `doctor`, then open the pull request. It changes the harness, so it is R2. It is judged with the rules of the branch it goes into, which still hold every old rule.

Improvements that are not specific to your project are welcome upstream as pull requests.
