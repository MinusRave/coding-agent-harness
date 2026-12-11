# Agent runtimes

coding-agent-harness ships settings for Claude Code and Codex CLI. Both read `AGENTS.md` and call the same guard (`.harness/harness.mjs guard`). These tools change often: check the facts below against their docs at each harness review. Last checked on 2026-12-02.

Subagents, parallel sessions, worktrees and model choice are left to the agent and to you.

## What each one enforces

| | Claude Code | Codex CLI |
|---|---|---|
| Instructions | `CLAUDE.md` imports `AGENTS.md` | `AGENTS.md`, read directly |
| Settings | `.claude/settings.json` | `.codex/config.toml`, once the project is trusted |
| Guard | `PreToolUse` hook: R2 refused, rules marked `ask` ask first. With `onFailure: "block"` (Claude Code 2.1.295 or later) a guard that crashes or times out blocks the command | `PreToolUse` hook in `.codex/hooks.json`: R2 refused; `ask` rules fall back to Codex's own approval prompts. No option to block when the guard fails |
| Sandbox | optional, the `sandbox` block of `.claude/settings.json`; see below | `workspace-write`: edits only in the project, `.git` and `.codex` read-only, no network |
| Permission prompts counted | `PermissionRequest` hook (`harness.mjs observe`), without their text | no |
| Format and lint per edit | `PostToolUse` hook (`harness.mjs post-edit`) | no; the pre-commit hook and the pull request checks cover it |
| Skills | `.claude/skills/` | `.agents/skills/`, a link to `.claude/skills/` |
| Reviewer agents | `.claude/agents/`, using the session's model | not shipped |
| First run | nothing to do | Codex asks once to trust the project and its hooks: say yes |

## The sandbox (Claude Code)

It is set in the `sandbox` block of `.claude/settings.json`. With `enabled: true` (soft, the default shipped), Bash commands write only inside the project and reach only the sites in `network.allowedDomains`; a command that needs more asks once. Adding `failIfUnavailable: true` and `allowUnsandboxedCommands: false` makes it strict: no way out, and Claude Code will not start without the sandbox. `enabled: false` turns it off. Linux and WSL2 need `bubblewrap` and `socat`; on native Windows commands run without it.

It covers Bash commands only, not hooks, MCP servers or the file tools. An allowed site allows everything on it, so name hosts instead of wide wildcards such as `*.com`. Keep `autoAllowBashIfSandboxed: false`, so the sandbox never removes a permission prompt. Editing the block is R1, like every change to the settings. `doctor` shows the mode and how many prompts it cost.

## What none of this guarantees

Hooks and permission rules read the text of a command, so a script file, `python -c`, an alias or a disguised command can get around them. The guard reads chained commands, wrappers, nested commands and heredocs, but it is only a first barrier; the sandbox limits what a missed command can reach. The guarantees for what cannot be undone live outside the agent: the git hooks, the pull request checks, the person's merge, and the rule that the agent never runs R2.

## Measuring cost

Claude Code exports cost and token metrics with OpenTelemetry. Set these in your user environment; project settings cannot:

```bash
export CLAUDE_CODE_ENABLE_TELEMETRY=1
export OTEL_METRICS_EXPORTER=otlp            # or prometheus, console
export OTEL_EXPORTER_OTLP_ENDPOINT=http://localhost:4317
```

`claude_code.cost.usage` (USD) and `claude_code.token.usage` carry `model`, `query_source` (`main` or `subagent`) and `agent.name`. Codex exports token usage per model, without dollar cost, through an `[otel]` section in `~/.codex/config.toml`.

Watch cost per accepted change: spend divided by pull requests merged without rework.
