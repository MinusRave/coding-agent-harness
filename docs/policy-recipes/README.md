# Policy recipes

This folder is for the agent. The core (`.harness/core.json`) holds only what is the same in every project: git history, the git hooks, secrets, and the harness itself. Every other rule belongs to the project, and these recipes are tested examples to start from.

A recipe is a set of tested rules for one language, tool or service. The command never reads this folder: the agent copies what fits into the project's `.harness/policy.json`, adapts it, and copies the examples (`cases`) into `.harness/cases.json`.

| Recipe | Covers |
|---|---|
| `node.json` | npm/pnpm/yarn/bun: dependencies, lint/type/test config loosening, disabled checks and skipped tests in code, auth files, publishing, deploy scripts, generated folders |
| `python.json` | requirements and pyproject dependencies, ruff/flake8/mypy/pytest config, `noqa`/`type: ignore`, skipped tests, publishing, caches |
| `go.json` | `go.mod`, golangci config, `nolint`, skipped tests |
| `rust.json` | `Cargo.toml`, `allow`/`ignore` attributes, `cargo publish`, `target/` |
| `ruby.json` | Gemfile and gemspec, rubocop disables, `gem push` |
| `sql-databases.json` | migration files (destructive SQL, dropped protections, `NOT NULL` on existing rows, deleted migrations), destructive statements through database clients, applying migrations |
| `domains.json` | folders that usually hold money, access, public contracts and infrastructure, and hints for such code where no rule looks. The folder names are guesses: point them at the project's real layout |
| `shell.json` | recursive deletes outside generated folders, discarding uncommitted work (asks), writes to outside APIs with `curl` or `wget` (asks) |
| `github.json` | deleting, archiving or publishing a repository, releases, GitHub secrets and variables |
| `railway.json`, `vercel.json`, `paas.json` | platform config files, deploys and production variables (always ask), deleting services, volumes and projects (denied) |
| `iac.json` | Terraform/OpenTofu, Pulumi, Kubernetes, Helm, Dockerfiles and compose, pushing images |
| `stripe.json` | Stripe code, commands that move money (denied), commands on the live account (ask) |

## Using a recipe

1. During setup (`adopt-harness`), list the project's languages and tools, the services it deploys to, and what in it cannot be undone.
2. For each, copy the recipe's `rules`, `commands` and `guard` lists into `.harness/policy.json`, and its `cases` into `.harness/cases.json`. Keep the ids. If the project uses the sandbox, add the recipe's `sandbox.allowedDomains` (where packages are downloaded from) to `policy.sandbox.allowedDomains` and run `node .harness/harness.mjs sandbox --write`.
3. Point the file patterns (`glob`) at where the project really keeps things (a repository with several apps may need `apps/*/package.json`). If you change a rule, change its examples too. Give every R2 or R3 file rule a `motive`: the risk it stands for in a few plain words, shared by the rules that guard the same thing.
4. Run `node .harness/harness.mjs check`. It fails if an example gives the wrong result, or a rule lacks an example where it fires or one where it stays quiet.
5. Tell the person in plain words what will now be refused or asked first: "I will ask you before every deploy to Railway; I will never delete a Railway volume". Never show them regexes.

## When a rule blocks honest work

Change the work and keep the rule. The guard cannot tell a throwaway database from production, so `DROP SCHEMA` on a local test database is refused like any other. Do not add an exception: one that trusts a host name or a variable is the easiest way for a mistake to slip through. Change the workflow so the dangerous command is never needed.

Example, from the first project using coding-agent-harness:
- the test helper creates one test database for each version of the migration files (named after a hash of them);
- a test database that is out of date is never deleted and recreated: a new one gets a new name, and a person removes the old ones from time to time, or they go away with the container.

The same idea fits other blocks: build into a fresh folder instead of deleting a shared one, and create a resource with a new name instead of destroying the old one.

## Writing rules where no recipe exists

The same steps, from scratch. For each service or tool, look up in its docs (never from memory) the commands that:

- delete live resources (services, databases, disks, storage, domains, projects): R3;
- move money or publish: R3;
- deploy, or change production settings and secrets outside a pull request: R2 with `"ask": true`;
- change a database's structure: R2, with `"ask": true` when they run against the configured, possibly live, database.

Then the files: the service's settings files (R2), the list of dependencies (R1), lint and type settings where removing a line loosens a check (R2, `"lines": "removed"`), and the markers that switch off a check or skip a test in that language (R2, only in code files, so docs that mention them do not trigger the rule).

Each rule gets an id (`<tool>.<what>`), a `why` a person understands at first reading, an example where it fires and the closest innocent one where it stays quiet. A rule that later fires by mistake gets that case as a new quiet example, and is narrowed. It is never switched off.

If the rules would help other projects, propose them upstream as a new recipe.

## Rule fields

| Field | For | Meaning |
|---|---|---|
| `id` | all | stable name, used by cases and by `disable` |
| `glob`, `exclude` | file rules | paths the rule applies to, and paths it skips |
| `pattern`, `flags`, `lines` | file rules | a regex on added lines (or `"removed"` lines) |
| `on: "deleted"` | file rules | only when the file is deleted |
| `unless`, `onlyIf` | file rules | skip the rule when every changed line matches `unless`; apply it only when every changed line matches `onlyIf` |
| `pattern`, `flags` | command rules | a regex on the **start** of each command segment |
| `segment` | command rules | the segment must start with this program; `pattern` is then searched anywhere in it |
| `hints` (a list beside `rules`) | `id`, `glob`, `exclude`, `pattern`, `flags`, `why` | a warning, never a tier: added lines matching `pattern` in a file no R2+ rule covered |
| `unless` | command rules | skip a segment that matches. For an exception that must be safe, write an allowlist (what every argument may be), not a list of escapes: see `shell.http-write` |
| `ask` | command rules | R2 only: always ask the person first, even with `guard.r2: "allow"` |
| `sandbox.allowedDomains` (beside `rules`) | the recipe | host names the stack's tools need from inside Claude Code's sandbox, such as its package registry. `*.` allows subdomains |
| `tier`, `why` | all | the level, and the reason shown to the agent and in the pull request checks, in plain words |
| `motive` | R2 and R3 file rules | the risk the rule stands for, in a few plain words (`money`, `the database`, `who can access what`). An R2 or R3 pull request should carry one motive; CI stops one that mixes two. Rules that guard the same risk share a motive. `null` for a change that goes with any other, like a decision record |

Command rules do not search inside quoted text that contains spaces (a commit message, an `echo` argument), unless they use `segment`.

Lists in `guard` (core plus project, concatenated):
- `generatedDirs`: folders a recursive delete may remove; `{generatedDirs}` in a command pattern stands for them;
- `heredocPrograms`: programs whose heredoc body is executed, so each line is checked as a command;
- `runners`: launchers stripped before matching, like `sudo` (`npx`, `bunx`, `uv run`…), so `npx vercel --prod` is checked as `vercel --prod`.

## Adapting the policy

- Add rules, such as `**/prescriptions/**` at R3 for a health app.
- Switch off a core rule that does not fit: `"disable": [{ "id": "core.decision", "why": "we record decisions in the wiki" }]`. The rules that protect the harness and secrets cannot be switched off.
- Change what a tier requires in `tiers.*.requires` (`ci`, `plan`, `decision`, `rollback-plan`, `human-merge`, `runbook`, `human-executes`). A project's entry replaces the core's for that tier only.
- Leave routine changes out with `unless` and `onlyIf`, as the core does for a plain GitHub Action version bump.

## How the guard reads a command

It splits the command on `;`, `&&`, `||`, `|` and `&` outside quotes, strips env assignments, `sudo`, a program's directory, git's global options and the launchers in `guard.runners`, and matches each rule at the start of each piece. It looks inside `sh -c`, `eval`, `$(…)`, backticks, `find -exec` and `xargs`; nesting it cannot read asks. Heredocs are data unless they feed a shell or a program in `guard.heredocPrograms`. Text that only mentions a command, in an `echo`, a `grep` or a commit message, does not trigger it.

Every refusal and question is logged in `.git/harness/guard.jsonl` without the command text. `doctor` counts them and warns when one rule reaches `guard.noisyAfter` (10 in 30 days).
