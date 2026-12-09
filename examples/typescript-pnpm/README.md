# Example: TypeScript + pnpm

Architecture invariants as **tested** ESLint rules — the strongest defense after types (`docs/IMPROVING.md`).

- `eslint.config.mjs`: two invariants:
  - domain code is pure (no I/O imports);
  - the ledger is append-only (no `update`/`delete` on it).
- `tooling/guardrails.test.ts`: proves each rule fires on the bad case and stays quiet on the good one. If someone loosens a rule, this test fails, and the diff to `eslint.config.mjs` is classified R2 by the harness.
- `src/domain/price.ts`: a pure decision with a branded unit type.

## Wire it into the harness

In `.harness/policy.json` of your project:

```json
"check": "pnpm check",
"editHooks": {
  "formatFile": "pnpm exec prettier --write --ignore-unknown {file}",
  "lintFile": "pnpm exec eslint --no-warn-ignored {file}"
}
```

and add `pnpm/action-setup` plus `pnpm install --frozen-lockfile` to the `check` job in `.github/workflows/harness.yml`.

```bash
pnpm install
pnpm check
```
