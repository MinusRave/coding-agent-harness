import { ESLint } from "eslint";
import { describe, expect, it } from "vitest";

// Guards the guardrails: if a rule stops firing, the guardrails have silently loosened.
const eslint = new ESLint({ cwd: new URL("..", import.meta.url).pathname });

async function ruleIds(code: string, filePath: string) {
  const [result] = await eslint.lintText(code, { filePath });
  return (result?.messages ?? []).map((m) => m.ruleId);
}

describe("architecture guardrails", () => {
  it("keeps the domain free of I/O", async () => {
    const code = 'import { readFileSync } from "node:fs";\nexport const x = readFileSync;\n';
    expect(await ruleIds(code, "src/domain/x.ts")).toContain("no-restricted-imports");
    expect(await ruleIds(code, "src/infra/x.ts")).not.toContain("no-restricted-imports");
  });

  it("forbids updating or deleting ledger entries", async () => {
    const code = "declare const db: { update(t: unknown): void }; declare const ledger: unknown;\ndb.update(ledger);\n";
    expect(await ruleIds(code, "src/infra/x.ts")).toContain("no-restricted-syntax");
  });

  it("allows appending to the ledger", async () => {
    const code = "declare const db: { insert(t: unknown): void }; declare const ledger: unknown;\ndb.insert(ledger);\n";
    expect(await ruleIds(code, "src/infra/x.ts")).not.toContain("no-restricted-syntax");
  });
});
