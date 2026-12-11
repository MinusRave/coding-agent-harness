---
name: new-decision
description: Records a technical choice costly to change later — database, hosting, logins, an API others use, how money is stored — in docs/decisions/ with its alternatives and the cost of reversing it, and updates the docs it affects. Use when such a choice is made, approved or replaced. Not for product decisions.
---

# Record a decision

1. Copy `docs/decisions/0000-template.md` to the next `NNNN-short-slug.md`.
2. Fill it in plain words: what had to be decided, the choice, the alternatives with real reasons, what changing course would cost and what in the design makes it cheaper, the assumptions to check, the consequences. No invented numbers: write `[TBD]` and list it as an assumption.
3. A choice costly to change is at least R1. Tell the person in plain words what would be costly to change later, and ask yes or no. Their merge confirms it.
4. In the same pull request, update the docs it changes (`ARCHITECTURE.md`, `TECH_STACK.md`, `STATUS.md`).
5. If it replaces an older decision, add at the top of the old one: `> Superseded by NNNN: <what no longer holds>`. Do not rewrite the old text.
