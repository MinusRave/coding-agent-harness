# coding-agent-harness

[![CI](https://github.com/MinusRave/coding-agent-harness/actions/workflows/harness.yml/badge.svg)](https://github.com/MinusRave/coding-agent-harness/actions/workflows/harness.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

Stop the coding agent where a mistake can't be undone. Leave it alone everywhere else.

Coding agents get better every few months. The rules we write to steer them don't. So this harness doesn't tell the agent how to work: how to split a task, when to plan, when to run agents in parallel, which model to use. The agent decides.

What it does is check the result, in proportion to what a mistake would cost. Most changes can be undone with a revert, and the agent goes ahead. A few can't, and those stop for you.

```
agent> git push --force origin main
coding-agent-harness: this cannot be undone (R3): force push rewrites shared history. The agent never runs it.

agent> npm test                       runs
agent> a 200-line refactor            runs, merged once the checks pass
agent> a migration that drops a column   R3: the agent prepares it, you run it
```

| Level | If it is a mistake | Example | Who acts |
|---|---|---|---|
| R0 | a revert fixes it | a refactor, wording on a page, tests | the agent |
| R1 | some work to undo | a new dependency, a new database column | the agent, saying what undoing it costs |
| R2 | slow, costly or visible to users | logins, money code, an API others use, servers | you, by merging |
| R3 | can't be undone | deleting data, moving money, publishing | the agent prepares it, you run it |

The harder a change is to undo, the smaller and more separate it has to be. When a request touches something R2 or R3, the agent separates that piece first, does what makes it safer on its own, and tells you once, at the start, which pieces will need you. Each R2 or R3 pull request carries one thing that is hard to undo, so you can check it on its own; the checks stop one that mixes two, unless its description explains why they can't be separated.

The harness ships with almost no rules. Out of the box it knows only what is the same everywhere: git history, the git hooks, secrets and its own files. Where your migrations live, which code moves money, what your deploy command is: the agent asks you at setup, reads the code, and writes those rules for your project, each with an example where it fires and one where it stays quiet. From then on the level is computed from the changes in every pull request and from each command before it runs, by a 1,500-line Node script with no dependencies. The agent can't overrule it.

## What I believe

The code is the spec. A spec written in the repository before the code goes stale by the second commit. If a team needs a shared description of the product, it lives outside the project, where people already write, and the agent reads it there.

More output is not the goal. Thousands of pull requests a month or millions of lines make sense for very few projects. For the rest, an agent that goes fast is a risk only if you stop knowing what is in your own code. Being asked only about the few changes that matter, one at a time, is how you keep up.

The agent gets the freedom; the result gets the checks. How to plan, split, run agents in parallel or use a sandbox can be suggested, but it is the agent's call, and newer models make better calls than the rules written for older ones. What the harness decides is how hard a change is to undo, and who must look at it before it lands.

A harness you have to study is a harness you will skip. You talk to your agent as usual: it picks its own skills, asks you plain yes/no questions, and your approval is the merge. Everything it shows you, from questions to the messages of the checks, is in plain words.

Rules come from your project. Beyond the few written at setup, a rule is added when the same mistake happens twice, as a test or a check rather than a paragraph, and each periodic review proposes removing one that never fired.

This isn't meant to be the last harness. It is small enough to read in an evening and disagree with.

## Quick start

Open your coding agent (Claude Code or Codex) in a project, new or existing, and say:

> Install coding-agent-harness from https://github.com/MinusRave/coding-agent-harness into this project.

The agent follows [docs/INSTALL.md](docs/INSTALL.md). It asks whether you want only the safety layer or the way of working too, copies the files without overwriting yours, then asks a few plain questions: whether anyone uses the product yet, the command that checks your project, and what in it can't be undone.

Later, say "update coding-agent-harness". You need git, Node 20 or later, and a GitHub repository with the `gh` command; the main branch is assumed to be called `main` or `master`.

## Two layers

The safety layer works alone. A guard checks every command before the agent runs it. The checks on every pull request (CI, run by GitHub) compute its level and stop what is missing. Git hooks run the same checks before each commit and push. Runbooks give step-by-step instructions for what can't be undone, and Claude Code can run in a sandbox if you want it. The rules are your project's, written by the agent from tested examples (Node, Python, Go, Rust, Ruby, SQL databases, Railway, Vercel, Fly, Netlify, Heroku, infrastructure as code, Stripe, GitHub). Every rule comes with an example where it fires and one where it stays quiet, checked on every run.

The way of working is optional: one short page the agent always reads (about 400 words: what the checks do, and what they cannot see), docs that say how the system is now, records only for choices that are hard to change later, a plan only when the agent wants one, a log that turns repeated mistakes into tests, a periodic review that removes what never fired, and rules for how the agent writes and talks to you. Six skills and two reviewer agents, which the agent picks by itself.

Before launch, the agent merges R2 work itself once the checks pass; after the first real user it waits for you. Changes to the harness itself always wait for you, so an agent can't loosen its own guard.

The full list is in [docs/FEATURES.md](docs/FEATURES.md); the reasons behind the checks are in [docs/RISK.md](docs/RISK.md).

## The command

`node .harness/harness.mjs <command>`

| Command | What it does |
|---|---|
| `classify` | gives the level of your changes, R0 to R3, and says why |
| `guard` | checks a shell command before the agent runs it (used by the hook) |
| `check` | tests your rules against their examples, then runs your project's checks |
| `doctor` | reports what the harness can't check by itself, and how often it interrupted you |
| `sandbox` | writes Claude Code's sandbox settings from the policy |
| `wait-ci` | waits until a pull request's checks have really passed |
| `update` | fetches a new version and replaces only what no project edits |

## Limits

The guard reads the text of a command. It understands chained commands, quotes, `sh -c`, `eval` and commands nested inside others, but a script file, `python -c`, an alias or a deliberately disguised command can get past it. The sandbox and the checks on pull requests are the next barriers.

Rules match file paths and text. They can fire by mistake or miss something, and code or a service no rule covers is unprotected: a project that skips setup gets only the git, secret and harness rules. A miss is noted as a finding, and the rule gets fixed.

Your approval is the merge. GitHub's branch protection makes that hard to get around; it is free on public repositories, while private ones need a paid plan. For R3 the guarantee is that the agent never runs the command at all.

A pull request can edit the workflow that checks it. It is still judged with the rules and the code of the branch it goes into, so it shows up as "changes the harness" to whoever merges.

Some promises are only written down: that a plan was followed, that a backup was tested before a runbook ran. `doctor.checks` in the policy turns your own into checks.

## Contributing

The most useful contributions come from real projects: a mistake an agent made twice and the rule that now catches it, a rule that fired by mistake, a miss. A pull request that removes something unused is as welcome as one that adds. See [CONTRIBUTING.md](CONTRIBUTING.md), and report ways around the guard privately ([SECURITY.md](SECURITY.md)).

MIT licensed.
