# Contributing

coding-agent-harness is built with its own rules. In short:

- Open an issue, or a pull request with a short description of what you plan to change. Changes to `.harness/`, the workflows or the core rules are R2: they need a Rollback section, and a maintainer approves by merging.
- Every rule comes with tests in `.harness/test/` (core rules) or examples in the recipe: one where it fires and an innocent one where it stays quiet.
- `node .harness/harness.mjs check` must pass.
- The command stays free of dependencies: only what Node 20 and later ship with.
- Everything a person may read is in plain words (`docs/WRITING.md`).

What helps most:

- Evidence from real projects: a mistake an agent made twice, the rule that now catches it, a runbook that saved you.
- Rules that fired by mistake, and things the harness let through, with the command or the changes (there are issue forms for both). A rule that fires by mistake is a bug: the fix narrows the rule and keeps your case as a test.
- Removals. A rule that never fires, a skill nobody picks, an instruction a newer model no longer needs: each one costs attention and tokens. A pull request that deletes something, with evidence it was unused, is as good as one that adds.

What we will probably decline: new core rules that do not hold in every project (a command, a folder name or a service belongs in a recipe), and new skills, steps or documents that every project would have to carry for a case few of them have. Put them in a recipe, a runbook, or your own project.
