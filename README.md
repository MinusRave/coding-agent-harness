# 🛡️ coding-agent-harness

[![CI](https://github.com/MinusRave/coding-agent-harness/actions/workflows/harness.yml/badge.svg)](https://github.com/MinusRave/coding-agent-harness/actions/workflows/harness.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

> **As coding models get better, should our harnesses get simpler?**

This project is a harness for Claude Code and Codex: it checks what the agent runs and merges, with care in proportion to how hard a mistake would be to undo. I built it to explore the question above. I'm happy to leave the coding to an agent and spend my time thinking through the solution: if I give the agent a mistaken requirement, it can put the same mistake in the implementation and the test.

I use the cost of undoing a mistake to decide when I need to step in. Most changes are cheap to undo, which leaves me room to try a different design this afternoon if this morning's experiment changes my mind. So the harness asks the agent for one thing: plan every request by risk, with what is hard to undo small, separate and last. The model, the code and how to organize the work are the agent's choice.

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

The level is computed from the changes in every pull request and from each command before it runs, by a 1,500-line Node script with no dependencies. 📦 The model doesn't set the level: the script does. For a pull request it uses the rules of the branch the work goes into, so an agent can't lower the level of its own change. It stops only what it recognizes; the limits are below. Out of the box it knows only what is the same everywhere: git history, the git hooks, secrets and its own files. At setup the agent asks you about the rest (migrations, money code, the deploy command), reads the code and writes those rules, each with an example where it fires and one where it stays quiet.

## 🚀 Quick start

Open your coding agent (Claude Code or Codex) in a project, new or existing, and say:

> Install coding-agent-harness from https://github.com/MinusRave/coding-agent-harness into this project.

The agent follows [docs/INSTALL.md](docs/INSTALL.md). It copies the files without overwriting yours, then asks a few plain questions: whether anyone uses the product yet, the command that checks your project, and what in it can't be undone.

Later, say "update coding-agent-harness". You need git, Node 20 or later, and a GitHub repository with the `gh` command; the main branch is assumed to be called `main` or `master`.

## 🧭 Where this is going

I used this harness to build the chat assistant for [Roomfits](https://roomfits.com/lab/agent). In one case I decided that a bedroom without a wardrobe should fail the assistant's test cases. What if the couple already has a walk-in closet next door? That's the kind of decision I want time to revisit. Those cases test the assistant; they say little about the harness.

Today the agent merges only what a change's level allows (below); the rest waits for me, and so do commands that can't be undone. The harness doesn't deploy, monitor or recover. Eventually I'd like every merge to be automatic, and to delegate deployment, monitoring and recovery too. It has seen limited use, and I don't yet know how it compares with other approaches.

This isn't meant to be the last harness. It is small enough to read in an evening and disagree with.

## 🧱 What you get

🔒 **Protections that work by themselves.** A guard checks every command before the agent runs it. GitHub checks every pull request: it computes the level and stops one that lacks what the level asks for. Git hooks run the same checks before each commit and push. Runbooks give step-by-step instructions for what can't be undone, and Claude Code can run in a sandbox if you want. At setup the agent writes your project's rules from tested recipes (Node, Python, Go, Rust, Ruby, SQL databases, Railway, Vercel, Fly, Netlify, Heroku, infrastructure as code, Stripe, GitHub), and every rule's examples are checked on every run.

🛠️ **A way of working based on risk.** One short page the agent always reads (under 500 words). Docs on how the system is now, records for choices that are hard to change later, a log that turns each mistake into a check, and a periodic review that removes what is not worth keeping. Four skills and a reviewer agent, which the agent picks by itself.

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

The guard reads the text of a command. It understands chained commands, quotes, `sh -c`, `eval` and nested commands, but a script file, `python -c`, an alias or a deliberately disguised command can get past it. The sandbox and the pull request checks are the next barriers. The guard reads its rules from the working copy, so an agent that edits them changes what it checks until the pull request is judged with the rules of `main`. Claude Code asks you before such an edit; Codex doesn't.

Rules match file paths and text, so they can fire by mistake or miss something, and code or a service no rule covers is unprotected: a project that skips setup gets only the git, secret and harness rules. A miss is recorded as a finding and the rule gets fixed.

Your approval is the merge. GitHub's branch protection makes that hard to get around; it is free on public repositories, while private ones need a paid plan. For R2, the guard refuses every such command it recognizes; the guard's limit above says what it can miss.

A pull request can edit the workflow that checks it, but it is judged with the rules and code of the branch it goes into, so it shows up as "changes the harness" to whoever merges.

The pull request check reads the description, so some promises are only written down: that a rollback plan would work, or that a backup was tested before a runbook ran. Only a rehearsal shows that recovery works. `doctor.checks` in the policy turns your own promises into checks.

## 🤝 Contributing

The most useful contributions come from real projects: a mistake an agent made twice and the rule that now catches it, a rule that fired by mistake, a miss. Removing something unused is as welcome as adding. See [CONTRIBUTING.md](CONTRIBUTING.md), and report ways around the guard privately ([SECURITY.md](SECURITY.md)).

📄 MIT licensed.
