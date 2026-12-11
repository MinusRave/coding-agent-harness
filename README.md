# 🛡️ coding-agent-harness

[![CI](https://github.com/MinusRave/coding-agent-harness/actions/workflows/harness.yml/badge.svg)](https://github.com/MinusRave/coding-agent-harness/actions/workflows/harness.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

> **A risk-based coding agent harness for frontier models.**

Coding agents get better every few months; the rules written to steer them don't. So the harness asks the agent for one thing: plan every request by risk, so what is hard to undo comes small, separate and last. The model, the code, whether to run agents in parallel: the agent decides. The harness checks the result in proportion to what a mistake would cost. Most changes can be undone with a revert and go ahead. The few that can't stop for you.

```
agent> git push --force origin main
coding-agent-harness: this cannot be undone (R2): force push rewrites shared history. The agent never runs it.

agent> npm test                       runs
agent> a 200-line refactor            runs, merged once the checks pass
agent> a migration that drops a column   R2: the agent prepares it, you run it
```

| Level | If it is a mistake | Example | Who acts |
|---|---|---|---|
| 🟢 R0 | a revert or a little work fixes it | a refactor, tests, a new dependency, a new database column | 🤖 the agent |
| 🟡 R1 | slow, costly or visible to users | logins, money code, an API others use, servers | 👤 you, by merging |
| 🔴 R2 | can't be undone | deleting data, moving money, publishing | 🤖 the agent prepares it, 👤 you run it |

When a request touches something R1 or R2, the agent tells you once, at the start, which pieces will need you, and gives each its own small pull request; the checks stop one that mixes two. The details are in [docs/RISK.md](docs/RISK.md).

The level is computed from the changes in every pull request and from each command before it runs, by a 1,500-line Node script with no dependencies. 📦 The agent can't overrule it. Out of the box it knows only what is the same everywhere: git history, the git hooks, secrets and its own files. Where your migrations live, which code moves money, what your deploy command is: at setup the agent asks you, reads the code, and writes those rules, each with an example where it fires and one where it stays quiet.

## 💡 What I believe

🧭 **Risk is the compass.** For every change I ask: if it turns out wrong, what does it cost to go back? Rewriting code is cheap; undoing what it did to data, money or the people using the product can cost a great deal. The answer sets how much care the work gets, how strict the checks are, how the work is split, and when a person has to say yes.

⚡ **Quality and speed go together.** Code that is well written, secure and reliable is what lets you go fast again tomorrow. Productivity is a balance between speed, quality and cost, judged by whoever knows the business.

🚀 **Always ready for production.** Every step leaves the product in a state that could ship. Work moves in small increments that each stand on their own, and what is safe goes ahead without waiting for anyone.

🔁 **Every mistake happens once.** A mistake is information. When something gets through, I ask where it could have been stopped earlier and put an automatic check there, as early as possible: a type, then a lint rule, then a test, then a hook. A check that no longer earns its place is removed. The harness tightens where the project goes wrong and loosens where it doesn't, so it learns from the project it runs in.

🔍 **Trust the model, verify the result.** Models improve faster than any rule written for them, so I leave the work to them, within the compass of risk. What I guarantee is that the result was checked, with care in proportion to what is at stake.

🧑‍💻 **Developers work as they always have.** A system you have to study is a system you will skip. You talk to your agent as usual, you are called only when it matters, and you understand at once why. Quality and safety arrive almost without you noticing.

This isn't meant to be the last harness. It is small enough to read in an evening and disagree with.

## 🚀 Quick start

Open your coding agent (Claude Code or Codex) in a project, new or existing, and say:

> Install coding-agent-harness from https://github.com/MinusRave/coding-agent-harness into this project.

The agent follows [docs/INSTALL.md](docs/INSTALL.md). It asks whether you want only the safety layer or the way of working too, copies the files without overwriting yours, then asks a few plain questions: whether anyone uses the product yet, the command that checks your project, and what in it can't be undone.

Later, say "update coding-agent-harness". You need git, Node 20 or later, and a GitHub repository with the `gh` command; the main branch is assumed to be called `main` or `master`.

## 🧱 Two layers

🔒 **The safety layer** works alone. A guard checks every command before the agent runs it. The checks on every pull request (CI, run by GitHub) compute its level and stop what is missing. Git hooks run the same checks before each commit and push. Runbooks give step-by-step instructions for what can't be undone, and Claude Code can run in a sandbox if you want it. Your project's rules are written by the agent from tested recipes (Node, Python, Go, Rust, Ruby, SQL databases, Railway, Vercel, Fly, Netlify, Heroku, infrastructure as code, Stripe, GitHub), and every rule's examples are checked on every run.

🛠️ **The way of working** is optional: one short page the agent always reads (under 500 words: what the checks do and what they cannot see), docs that say how the system is now, records only for choices that are hard to change later, a log that turns each mistake into a check, a periodic review that removes what never fired, and rules for how the agent writes and talks to you. Four skills and a reviewer agent, which the agent picks by itself.

🌱 **Before launch**, the agent merges R1 work itself once the checks pass; after the first real user it waits for you: the guard asks you before it merges a pull request that needs you. Changes to the harness itself always wait for you, so an agent can't loosen its own guard.

## ⚙️ Under the hood

You don't run anything: you talk to your agent, and the harness works by itself. One Node script, `.harness/harness.mjs`, does the work, called from these places:

| Command | What it does | Who runs it |
|---|---|---|
| 🛡️ `guard` | checks a shell command before the agent runs it | Claude Code and Codex, before every command |
| 🏷️ `classify` | gives the level of the changes, R0 to R2, and says why | GitHub on every pull request; git on every commit; the agent when it plans |
| ✅ `check` | tests the rules against their examples, then runs your project's checks | git on every push; GitHub on every pull request; the agent before handing work over |
| 🩺 `doctor` | reports what the harness can't check by itself, and how often it interrupted you | GitHub, in every pull request's summary; the agent in its periodic review |
| ⏳ `wait-ci` | waits until a pull request's checks have really passed | the agent, before it merges |
| 🔄 `update` | fetches a new version and replaces only what no project edits | the agent, when you say "update coding-agent-harness" |

## ⚠️ Limits

The guard reads the text of a command. It understands chained commands, quotes, `sh -c`, `eval` and nested commands, but a script file, `python -c`, an alias or a deliberately disguised command can get past it. The sandbox and the pull request checks are the next barriers.

Rules match file paths and text, so they can fire by mistake or miss something, and code or a service no rule covers is unprotected: a project that skips setup gets only the git, secret and harness rules. A miss is recorded as a finding and the rule gets fixed.

Your approval is the merge. GitHub's branch protection makes that hard to get around; it is free on public repositories, while private ones need a paid plan. For R2 the guarantee is that the agent never runs the command.

A pull request can edit the workflow that checks it, but it is judged with the rules and code of the branch it goes into, so it shows up as "changes the harness" to whoever merges.

Some promises are only written down, such as that a backup was tested before a runbook ran. `doctor.checks` in the policy turns your own into checks.

## 🤝 Contributing

The most useful contributions come from real projects: a mistake an agent made twice and the rule that now catches it, a rule that fired by mistake, a miss. Removing something unused is as welcome as adding. See [CONTRIBUTING.md](CONTRIBUTING.md), and report ways around the guard privately ([SECURITY.md](SECURITY.md)).

📄 MIT licensed.
