import js from "@eslint/js";
import { defineConfig, globalIgnores } from "eslint/config";
import tseslint from "typescript-eslint";

// Invariants from docs/ARCHITECTURE.md, enforced by the machine instead of by review.
// Each rule has a test in tooling/guardrails.test.ts that proves it fires.

export default defineConfig([
  globalIgnores(["node_modules/**", "dist/**"]),
  js.configs.recommended,
  tseslint.configs.recommended,
  { rules: { "@typescript-eslint/no-explicit-any": "error" } },
  {
    // Boundary: decisions are pure. Domain code never touches I/O.
    files: ["src/domain/**"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["**/infra/**", "node:fs", "node:fs/*", "node:net", "node:http", "node:https", "pg", "postgres"],
              message: "src/domain is pure (docs/ARCHITECTURE.md): no database, network or file system.",
            },
          ],
        },
      ],
    },
  },
  {
    // Money: the ledger is append-only. Promoted from a recurring finding (docs/quality/FINDINGS.md).
    files: ["src/**"],
    rules: {
      "no-restricted-syntax": [
        "error",
        {
          selector: "CallExpression[callee.property.name=/^(update|delete)$/][arguments.0.name='ledger']",
          message: "The ledger is append-only: compensate with a new entry, never update or delete.",
        },
      ],
    },
  },
]);
