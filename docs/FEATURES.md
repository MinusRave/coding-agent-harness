# Features

Everything coding-agent-harness does. The safety layer works alone. The way of working is optional: `process: false` in the policy turns it off.

## Safety layer

### A guard on every command the agent runs

A hook for Claude Code and Codex checks each shell command before it runs. It reads the real command, including chained commands, quotes, `sh -c`, `eval`, `$(…)`, backticks, `find -exec`, `xargs` and heredocs (text fed to a command).

Out of the box it guards only what is the same in every project. It refuses force pushes, deleting the main branch, rewriting git history and skipping the git hooks. It asks first before pushing straight to the main branch, merging without the commit the checks passed on, and moving the git hooks.

Everything else is a rule the project writes at setup, from tested examples: deleting folders, throwing away uncommitted work, writing to outside services, deploys, production settings, database changes on live data, deleting cloud resources, moving money.

In Claude Code, if the guard crashes or times out, the command is blocked. Every refusal and question is logged on your machine without the command text, and `doctor` tells you which rule interrupts you most.

### An optional sandbox for Claude Code

Written from the policy: `soft` (commands write only inside the project and reach only allowed sites; anything else asks once), `strict` or `off`.

### A level on every pull request

The checks on every pull request (CI, run by GitHub) compute its level from the changes, with the rules and the code of the branch it goes into, so a pull request cannot loosen the rules it is judged by. Out of the box they recognize secrets and values in env files, changes to the harness, removed instructions for the agent, and decision records. The project's rules add the rest: database changes that lose data, money and access code, APIs others use, servers. A hint points at code that looks like it moves money or changes access in a file no rule covers, without changing the level.

R2 and R3 pull requests need a Rollback section that says how to undo them; the checks stop them without it. A plan is optional; a project can make it required.

### Work split by risk

The harder a change is to undo, the smaller and more separate it is. When a request touches something R2 or R3, the agent separates that piece first, does what makes it safer on its own, and tells you once, at the start, which pieces will need you. Each R2 or R3 pull request carries one thing that is hard to undo (the database, money, who can access what, an API others use, the servers, the harness). The checks stop one that mixes two, unless a `## Why together` section explains why they can't be separated. Before it reaches you, a reviewer agent that did not write it checks that you can understand it and decide.

Before launch (`pre-live`), the agent merges R2 work itself once the checks pass. After launch it waits for you. Changes to the harness and to secrets always wait.

### Messages in plain words

What the checks and the guard print says what happens and what to do, in plain words: "This change mixes things that are hard to undo: money, who can access what. Split it into one pull request for each."

### Checks that run by themselves

- On every pull request: the harness's own tests, the level with the `doctor` report in the summary, a scan of the whole history for secrets (gitleaks), and your project's check on a clean copy of the code.
- Git hooks (lefthook): a secret scan and a preview of the level before each commit; the harness's tests and the full check before each push.
- Format and lint of every file the agent edits, with your commands.
- `wait-ci`: waits until the checks have really run and passed; "no checks yet" means waiting.
- A pull request template with a Rollback section and an optional Plan; Dependabot for the workflow's actions.

### Rules with examples

Every project rule has an example where it fires and an innocent one where it stays quiet, checked on every run. Tested starting points cover Node, Python, Go, Rust, Ruby, SQL databases, Railway, Vercel, Fly, Netlify, Heroku, infrastructure as code, Stripe, GitHub, common shell commands and the usual places for money and access code. The core rules have their own tests, which also run unchanged inside your project.

## Way of working

- One page the agent always reads (`AGENTS.md`): the levels, the rules, how to talk to you, where things are. The rest is read only when a task needs it.
- The code is the spec. No spec files in the repository; if a team keeps one elsewhere, the agent reads it there.
- Docs that say how the system is now: status, architecture with the rules that must hold, tools, code standards.
- Decision records only for choices that are hard to change later, with what changing course would cost.
- A plan when the agent finds it useful, never required unless the project asks.
- Runbooks, step-by-step instructions for what can't be undone: database changes that lose data, moving money, publishing, a leaked secret.
- Findings: a mistake seen twice becomes a type, lint rule, test or hook, with a test proving it fires.
- A periodic review that tightens what failed and removes one thing that never fired.
- Writing rules: everything you read is in plain words.
- Outside services: how their code is tested is your choice, made once; tests that spend money or reach real people never run in the automatic checks.
- An optional journal, in the language you choose.
- Skills the agent picks by itself (setup, plan, decision, promote a finding, review the harness, journal) and two reviewer agents that did not write the code, for R2 and R3 work.

## Updates

`node .harness/harness.mjs update` fetches a new version, shows what changed since yours, and replaces only the parts no project edits: the command, the core rules and their tests. Everything a project may have adapted is listed for review, never overwritten.
