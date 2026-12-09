---
name: journal-entry
description: Writes a dated entry in docs/journal/ — what was decided and what was dropped, numbers with sources, mistakes — in the language set in .harness/policy.json. Use only when journal.enabled is true in the policy, at the end of a piece of work or after an incident, or when the user asks to write down what happened.
---

# Journal entry

Only when `journal.enabled` is true in `.harness/policy.json`. Write in `journal.language`, in plain words (`docs/WRITING.md`).

1. File: `docs/journal/YYYY-MM-DD-slug.md`, from `docs/journal/ENTRY_TEMPLATE.md`. One entry per theme.
2. Sources: the conversation, `git log` for the period, the pull requests, decisions and findings. Do not invent: every number has a source and a date; if something is missing, say so.
3. Include the mistakes and wrong assumptions, how they were noticed, and the finding they became.
4. Leave out secrets, passwords, personal data and customer names.
5. Add the entry to the table in `docs/journal/README.md`.
