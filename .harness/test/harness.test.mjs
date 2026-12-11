// Tests for the harness itself: if a rule stops firing, the harness silently loosens.
// Run with: node --test .harness/test
//
// `core` is coding-agent-harness's stack-neutral core. `full` is the core plus every recipe in docs/policy-recipes/: the
// same protection a project gets with every recipe applied. The recipes stay in coding-agent-harness, so in an
// installed project the tests that need them are skipped.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
  ciState,
  claudeCodeVersionOk,
  changelogSince,
  classify,
  compareVersions,
  commandSegments,
  decision,
  duplicatedCoreRules,
  effectivePolicy,
  enforce,
  findingsStatus,
  alwaysReadWords,
  globToRegExp,
  guard,
  guardLogPath,
  guardStats,
  loadPolicy,
  maxTier,
  normalizeSegment,
  parseUnifiedDiff,
  projectPolicyProblems,
  promptStats,
  riskMotives,
  rollbackSection,
  runCases,
  sandboxMode,
  shouldAsk,
  splitSegments,
  updatePlan,
} from "../harness.mjs";

// Run from a git hook (pre-push in a worktree), git exports where the repository is. Inherited by the throwaway
// repositories below, these variables would make every git command act on the project's own repository instead.
// The list is `git rev-parse --local-env-vars` (git 2.43) plus the per-command config pairs.
const GIT_LOCATION_VARS = [
  "GIT_ALTERNATE_OBJECT_DIRECTORIES",
  "GIT_CONFIG",
  "GIT_CONFIG_PARAMETERS",
  "GIT_CONFIG_COUNT",
  "GIT_OBJECT_DIRECTORY",
  "GIT_DIR",
  "GIT_WORK_TREE",
  "GIT_IMPLICIT_WORK_TREE",
  "GIT_GRAFT_FILE",
  "GIT_INDEX_FILE",
  "GIT_NO_REPLACE_OBJECTS",
  "GIT_REPLACE_REF_BASE",
  "GIT_PREFIX",
  "GIT_SHALLOW_FILE",
  "GIT_COMMON_DIR",
  "GIT_NAMESPACE",
  "GIT_QUARANTINE_PATH",
];
for (const name of Object.keys(process.env)) {
  if (GIT_LOCATION_VARS.includes(name) || /^GIT_CONFIG_(KEY|VALUE)_\d+$/.test(name)) delete process.env[name];
}

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const cli = join(root, ".harness", "harness.mjs");
const core = JSON.parse(readFileSync(join(root, ".harness", "core.json"), "utf8"));
// The project the tests run in: coding-agent-harness itself, or an installed project with its own rules and docs.
const policy = loadPolicy(root);
// coding-agent-harness itself is the only project with the template projects start from. Here the tests also pin the
// defaults (post-edit, guard.r1 allow, a merge rule that does not ask) that an installed project may change.
const isUpstream = existsSync(join(root, "template", ".harness", "policy.json"));
// What the throwaway repositories get instead of the project's policy, so their results never depend on it.
const fixturePolicyText = readFileSync(join(root, ".harness", "test", "fixtures", "policy.json"), "utf8");
const testPolicy = effectivePolicy(core, JSON.parse(fixturePolicyText));
// The "## Review" section every pull request needs, security included.
const reviewed = "## Review\nA reviewer that did not write it read the diff. Security: no new access, no data exposed.";
// A copy of an object without some keys (instead of destructuring into unused variables, which lint flags).
const without = (o, ...keys) => Object.fromEntries(Object.entries(o).filter(([k]) => !keys.includes(k)));
// A copy of the harness in a throwaway folder, with the fixed policy and no project cases.
const copyHarness = (dest) => {
  cpSync(join(root, ".harness"), join(dest, ".harness"), { recursive: true, filter: (src) => !src.startsWith(join(root, ".harness", "local")) });
  writeFileSync(join(dest, ".harness", "policy.json"), fixturePolicyText);
  rmSync(join(dest, ".harness", "cases.json"), { force: true });
};
const recipeDir = join(root, "docs", "policy-recipes");
const recipes = existsSync(recipeDir)
  ? readdirSync(recipeDir)
      .filter((f) => f.endsWith(".json"))
      .map((f) => ({ file: f, ...JSON.parse(readFileSync(join(recipeDir, f), "utf8")) }))
  : [];
const asProject = (...rs) => ({
  rules: rs.flatMap((r) => r.rules ?? []),
  commands: rs.flatMap((r) => r.commands ?? []),
  hints: rs.flatMap((r) => r.hints ?? []),
  guard: {
    heredocPrograms: rs.flatMap((r) => r.guard?.heredocPrograms ?? []),
    generatedDirs: rs.flatMap((r) => r.guard?.generatedDirs ?? []),
    runners: rs.flatMap((r) => r.guard?.runners ?? []),
  },
});
const full = effectivePolicy(core, asProject(...recipes));
const needsRecipes = recipes.length ? {} : { skip: "the recipes live in coding-agent-harness, not in the project" };
const file = (path, added = [], removed = [], deleted = false) => ({ path, added, removed, deleted });
const tierOf = (...files) => classify(files, full).tier;
// Strings that look like dangerous commands are built at runtime (CODE_STANDARDS.md rule 4).
const force = ["--for", "ce"].join("");
const drop = ["DROP", "TABLE"].join(" ");
const rmrf = ["rm", "-rf"].join(" ");

describe("globs", () => {
  it("matches ** across directories and * within one", () => {
    assert.ok(globToRegExp("**/migrations/**").test("packages/db/migrations/0001.sql"));
    assert.ok(globToRegExp("**/migrations/**").test("migrations/0001.sql"));
    assert.ok(globToRegExp("src/*.ts").test("src/a.ts"));
    assert.ok(!globToRegExp("src/*.ts").test("src/a/b.ts"));
    assert.ok(globToRegExp(".env.*").test(".env.local"));
  });
});

describe("effective policy", () => {
  const coreLike = {
    defaultTier: "R0",
    guard: { r1: "allow", generatedDirs: ["dist"] },
    rules: [{ id: "c.a", glob: ["a/**"], tier: "R1", why: "a" }],
    commands: [{ id: "c.b", pattern: "b\\b", tier: "R2", why: "b" }],
  };

  it("is the core plus the project's rules, with guard lists concatenated", () => {
    const p = effectivePolicy(coreLike, {
      check: "x",
      rules: [{ id: "p.a", glob: ["p/**"], tier: "R0", why: "p" }],
      guard: { generatedDirs: ["node_modules"] },
    });
    assert.deepEqual(p.rules.map((r) => r.id), ["c.a", "p.a"]);
    assert.deepEqual(p.commands.map((r) => r.id), ["c.b"]);
    assert.deepEqual(p.guard.generatedDirs, ["dist", "node_modules"]);
    assert.equal(p.guard.r1, "allow");
    assert.equal(p.check, "x");
  });

  it("disables exactly the core rules the project names, with a reason", () => {
    const p = effectivePolicy(coreLike, { disable: [{ id: "c.a", why: "no a/ folder here" }] });
    assert.deepEqual(p.rules, []);
    assert.equal(p.commands.length, 1);
  });

  it("refuses an unknown id or a missing reason, so a typo cannot silently change the rules", () => {
    assert.throws(() => effectivePolicy(coreLike, { disable: [{ id: "c.typo", why: "x" }] }), /not a core rule id/);
    assert.throws(() => effectivePolicy(coreLike, { disable: [{ id: "c.a" }] }), /without a "why"/);
  });

  it("merges tiers per key, so changing one tier keeps the Rollback requirement of the others", () => {
    const p = effectivePolicy(core, { tiers: { R0: { requires: ["ci"] } } });
    assert.deepEqual(p.tiers.R0.requires, ["ci"]);
    assert.ok(p.tiers.R1.requires.includes("rollback-plan"));
    assert.match(enforce({ tier: "R2" }, { prBody: `## Summary\nx\n\n${reviewed}\n\nRunbook: docs/runbooks/publish.md`, policy: p }).join(), /"## Rollback" section/);
  });

  it("refuses to disable the rules that protect the harness and secrets", () => {
    for (const id of core.protected) {
      assert.throws(() => effectivePolicy(core, { disable: [{ id, why: "noise" }] }), /cannot be disabled/, id);
    }
  });

  it("refuses generated folders that would allow deleting everything", () => {
    for (const d of ["", "/", "..", "../x", "~", "a b"]) {
      assert.throws(() => effectivePolicy(core, { guard: { generatedDirs: [d] } }), /generatedDirs/, JSON.stringify(d));
    }
    assert.ok(effectivePolicy(core, { guard: { generatedDirs: ["packages/web/.next"] } }));
  });

  it("refuses to run without core.json, instead of running with no core rules", () => {
    assert.throws(() => effectivePolicy(null, { version: 2, rules: [] }), /core\.json is missing/);
    assert.throws(() => effectivePolicy(undefined, { rules: [{ glob: ["x/**"], tier: "R1", why: "x" }] }), /core\.json is missing/);
    assert.ok(effectivePolicy(core, { rules: [] }));
  });

  it("reads a version-2 policy (four levels) on the new scale, so an updated project keeps its protection", () => {
    const old = effectivePolicy(core, {
      version: 2,
      guard: { r2: "ask" },
      rules: [{ id: "p.drop", glob: ["db/**"], tier: "R3", why: "x" }, { id: "p.dep", glob: ["package.json"], tier: "R1", why: "x" }],
      commands: [{ id: "p.wipe", pattern: "wipe\\b", tier: "R3", why: "x" }],
    });
    assert.deepEqual(old.rules.filter((r) => r.id.startsWith("p.")).map((r) => r.tier), ["R2", "R0"]);
    assert.equal(guard("wipe all", old).tier, "R2");
    assert.equal(old.guard.r1, "ask");
    assert.deepEqual(projectPolicyProblems(core, { version: 2, commands: [{ id: "p.wipe", pattern: "wipe\\b", tier: "R3", why: "x" }] }, [
      { rule: "p.wipe", command: "wipe all", expect: "R3" },
      { rule: "p.wipe", command: "wiper", expect: "R0" },
    ]), []);
  });

  it("refuses old level names in a version-3 policy: there they are a mistake", () => {
    const v3 = (o) => () => effectivePolicy(core, { version: 3, ...o });
    assert.throws(v3({ rules: [{ id: "p.drop", glob: ["db/**"], tier: "R3", why: "x" }] }), /tier "R3".*R3 became R2/);
    assert.throws(v3({ tiers: { R3: { requires: ["ci"] } } }), /tiers\.R3/);
    assert.throws(v3({ guard: { r2: "ask" } }), /rename it guard\.r1/);
    assert.ok(effectivePolicy(core, { version: 3, guard: { r1: "ask" }, rules: [{ id: "p.drop", glob: ["db/**"], tier: "R2", why: "x" }] }));
  });

  it("the test fixture policy loads and adds nothing to the core, so throwaway repositories never depend on a project", () => {
    const fixture = JSON.parse(fixturePolicyText);
    assert.deepEqual([fixture.rules, fixture.commands, fixture.disable, fixture.hints ?? []], [[], [], [], []]);
    assert.equal(testPolicy.rules.length, core.rules.length);
    assert.equal(testPolicy.commands.length, core.commands.length);
  });

  it("this repository's policy is the core and its settings", () => {
    // Every core rule the project did not disable (with a reason) is in force.
    const disabled = new Set((JSON.parse(readFileSync(join(root, ".harness", "policy.json"), "utf8")).disable ?? []).map((d) => d.id));
    for (const r of [...core.rules, ...core.commands].filter((x) => !disabled.has(x.id))) {
      assert.ok([...policy.rules, ...policy.commands].some((x) => x.id === r.id), r.id);
    }
    assert.equal(policy.check, JSON.parse(readFileSync(join(root, ".harness", "policy.json"), "utf8")).check);
  });
});

describe("core", () => {
  it("names no stack or platform, only git, gh and shell tools", () => {
    const text = readFileSync(join(root, ".harness", "core.json"), "utf8").toLowerCase();
    const stacks = [
      "railway", "vercel", "netlify", "heroku", "flyctl", "stripe", "prisma", "drizzle", "alembic", "knex", "sequelize",
      "terraform", "tofu", "pulumi", "kubectl", "helm", "npm", "pnpm", "yarn", "bun", "cargo", "twine", "poetry",
      "eslint", "tsconfig", "jest", "vitest", "pyproject", "pytest", "psql", "mysql", "mongosh", "docker",
      "node_modules", "__pycache__", "ts-ignore", "noqa",
    ];
    for (const s of stacks) assert.ok(!new RegExp(`\\b${s}\\b`).test(text), `core.json mentions ${s}`);
  });

  it("gives every rule a unique id", () => {
    const ids = [...core.rules, ...core.commands].map((r) => r.id);
    assert.ok(ids.every(Boolean));
    assert.equal(new Set(ids).size, ids.length);
  });

  it("does not rate prose that names a disabling marker", needsRecipes, () => {
    const corePolicy = effectivePolicy(core, {});
    assert.equal(classify([file("docs/plans/PLAN_X.md", ["- `@ts-ignore` and `it.skip(` are rated R1"])], corePolicy).tier, "R0");
    assert.equal(tierOf(file("docs/plans/PLAN_X.md", ["- `@ts-ignore` and `it.skip(` are rated R1"])), "R0");
    assert.equal(tierOf(file("src/a.ts", ["// @ts-ignore"])), "R1");
  });
});

describe("recipes", needsRecipes, () => {
  it("exist", () => assert.ok(recipes.length > 0, "docs/policy-recipes/ is empty"));

  for (const r of recipes) {
    it(`${r.file}: every rule has an id, a firing case and a quiet case, and every case passes`, () => {
      const shell = recipes.find((x) => x.file === "shell.json");
      const p = effectivePolicy(core, asProject(...new Set([shell, r])));
      const ids = [...(r.rules ?? []), ...(r.commands ?? [])].map((x) => x.id);
      assert.ok(ids.every((id) => id && id.startsWith(".") === false), "missing id");
      assert.deepEqual(runCases(p, r.cases, ids), []);
    });
  }

  it("use ids that do not collide with each other or with the core", () => {
    const ids = [...core.rules, ...core.commands, ...recipes.flatMap((r) => [...(r.rules ?? []), ...(r.commands ?? [])])].map((x) => x.id);
    assert.equal(new Set(ids).size, ids.length);
  });
});

describe("policy cases", () => {
  const project = {
    rules: [{ id: "p.money", glob: ["**/wallet/**"], tier: "R1", why: "money" }],
    commands: [{ id: "p.wipe", pattern: "wipe-db\\b", tier: "R2", why: "wipes the database" }],
  };
  const p = effectivePolicy(core, project);
  const good = [
    { rule: "p.money", path: "src/wallet/a.ts", added: ["x"], expect: "R1" },
    { rule: "p.money", path: "src/walletless/a.ts", added: ["x"], expect: "R0" },
    { rule: "p.wipe", command: "wipe-db --all", expect: "deny" },
    { rule: "p.wipe", command: "echo wipe-db", expect: "allow" },
  ];

  it("passes when every rule fires once and stays quiet once", () => {
    assert.deepEqual(runCases(p, good, ["p.money", "p.wipe"]), []);
  });

  it("reports a wrong expectation with the actual result", () => {
    const problems = runCases(p, [{ ...good[0], expect: "R2" }], []);
    assert.match(problems[0], /expected R2, got R1/);
  });

  it("reports a rule with no quiet case, or no firing case", () => {
    assert.deepEqual(runCases(p, good.slice(0, 1), ["p.money"]), ['rule "p.money" has no innocent case where it stays quiet']);
    assert.deepEqual(runCases(p, good.slice(1, 2), ["p.money"]), ['rule "p.money" has no case where it fires']);
  });

  it("requires ids and cases for every project rule", () => {
    assert.match(projectPolicyProblems(core, { rules: [{ glob: ["x/**"], tier: "R1", why: "x" }] }, [])[0], /no "id"/);
    assert.equal(projectPolicyProblems(core, project, good).length, 0);
    assert.ok(projectPolicyProblems(core, project, []).length > 0);
  });

  it("reports project rules that copy a core rule", () => {
    const copied = { rules: [{ ...core.rules[1], id: undefined }] };
    assert.deepEqual(duplicatedCoreRules(core, copied).map((d) => d.core), [core.rules[1].id]);
  });
});

describe("tiers", () => {
  it("orders R0 < R1 < R2", () => {
    assert.equal(maxTier("R0", "R2"), "R2");
    assert.equal(maxTier("R1", "R0"), "R1");
    assert.equal(maxTier("R2", "R1"), "R2");
  });

  it("treats an ordinary code change as R0", () => {
    assert.equal(tierOf(file("src/app.ts", ["export const a = 1;"])), "R0");
  });

  it("treats an additive migration as R0", needsRecipes, () => {
    assert.equal(tierOf(file("db/migrations/0002.sql", ["ALTER TABLE jobs ADD COLUMN outcome text;"])), "R0");
  });

  it("treats destructive migrations as R2", needsRecipes, () => {
    for (const sql of [
      "ALTER TABLE jobs DROP COLUMN error;",
      `${drop} users;`,
      "TRUNCATE ledger;",
      "ALTER TABLE a RENAME COLUMN b TO c;",
      "ALTER TABLE a ALTER COLUMN b TYPE integer;",
      "DELETE FROM sessions;",
    ]) {
      assert.equal(tierOf(file("db/migrations/0003.sql", [sql])), "R2", sql);
    }
  });

  it("does not count a trigger that protects data from TRUNCATE as destructive", needsRecipes, () => {
    for (const sql of [
      "CREATE TRIGGER no_truncate BEFORE TRUNCATE ON ledger EXECUTE FUNCTION forbid();",
      "CREATE TRIGGER audit AFTER INSERT OR UPDATE OR TRUNCATE ON ledger EXECUTE FUNCTION log();",
    ]) {
      assert.equal(tierOf(file("db/migrations/0004.sql", [sql])), "R0", sql);
    }
    for (const sql of ["TRUNCATE TABLE ledger;", "TRUNCATE ledger;", "-- after the import, or\tTRUNCATE ledger;", "GRANT SELECT ON a TO b; TRUNCATE ledger;"]) {
      assert.equal(tierOf(file("db/migrations/0004.sql", [sql])), "R2", sql);
    }
    assert.equal(tierOf(file("db/migrations/0004.sql", ["GRANT TRUNCATE ON ledger TO admin;"])), "R0");
  });

  it("treats removing a database-side protection as R1: nothing is lost now, later mistakes are no longer stopped", needsRecipes, () => {
    for (const sql of [
      "DROP TRIGGER no_truncate ON ledger;",
      "DROP FUNCTION forbid();",
      "ALTER TABLE ledger DISABLE TRIGGER no_delete;",
      "ALTER TABLE accounts DISABLE ROW LEVEL SECURITY;",
      "DROP POLICY owner_only ON accounts;",
    ]) {
      assert.equal(tierOf(file("db/migrations/0005.sql", [sql])), "R1", sql);
    }
    assert.equal(tierOf(file("db/migrations/0005.sql", ["ALTER TABLE ledger ENABLE TRIGGER no_delete;"])), "R0");
  });

  it("hints at money or access code outside the watched folders, without changing the tier", needsRecipes, () => {
    const hints = (...files) => classify(files, full).hints.map((h) => [h.id, h.path]);
    assert.deepEqual(hints(file("src/credits/spend.ts", ["await refundCredits(user, 5);"])), [["domain.hint-money", "src/credits/spend.ts"]]);
    assert.deepEqual(hints(file("app/models/user.py", ["user.balance -= cost"])), [["domain.hint-money", "app/models/user.py"]]);
    assert.deepEqual(hints(file("src/team/members.ts", ["await grantRole(member, 'owner');"])), [["domain.hint-access", "src/team/members.ts"]]);
    assert.equal(classify([file("src/credits/spend.ts", ["await refundCredits(user, 5);"])], full).tier, "R0");
  });

  it("gives no hint where a rule already rated the file R1, in tests, in prose, or on reads", () => {
    const hints = (...files) => classify(files, full).hints;
    assert.deepEqual(hints(file("packages/billing/refund.ts", ["await refund(charge);"])), []);
    assert.deepEqual(hints(file("src/credits/spend.test.ts", ["await refundCredits(user, 5);"])), []);
    assert.deepEqual(hints(file("docs/billing.md", ["Call refund() to give money back."])), []);
    assert.deepEqual(hints(file("src/ui/wallet.tsx", ["if (balance === 0) return <Empty />;", "const label = formatCredit(x)"])), []);
  });

  it("treats deleting an applied migration as R2", needsRecipes, () => {
    assert.equal(tierOf(file("db/migrations/0001.sql", [], ["CREATE TABLE a();"], true)), "R2");
  });

  it("treats money, auth, public contracts and infra as R1", needsRecipes, () => {
    assert.equal(tierOf(file("packages/billing/src/invoice.ts", ["x"])), "R1");
    assert.equal(tierOf(file("src/auth/session.ts", ["x"])), "R1");
    assert.equal(tierOf(file("app/api/v1/jobs/route.ts", ["x"])), "R1");
    assert.equal(tierOf(file("infra/main.tf", ["x"])), "R1");
  });

  it("treats any change to the harness itself as R1", () => {
    assert.equal(tierOf(file(".harness/policy.json", ["{}"])), "R1");
    assert.equal(tierOf(file(".harness/core.json", ["{}"])), "R1");
    assert.equal(tierOf(file(".harness/cases.json", ["{}"])), "R1");
    assert.equal(tierOf(file(".claude/settings.json", ["{}"])), "R1");
    assert.equal(tierOf(file(".github/workflows/ci.yml", ["x"])), "R1");
  });

  it("treats removing or rewriting an agent instruction as R1, even pre-live; adding one is free", () => {
    const prelive = effectivePolicy(core, { ...asProject(...recipes), stage: "pre-live" });
    for (const path of ["AGENTS.md", "template/AGENTS.md", "CLAUDE.md", ".claude/skills/plan-work/SKILL.md", ".claude/agents/risk-reviewer.md", ".agents/skills/x/SKILL.md"]) {
      const removal = classify([file(path, [], ["- Never execute an R2 operation."])], prelive);
      assert.deepEqual([removal.tier, removal.requires], ["R1", "R1"], path);
      assert.ok(removal.reasons.some((r) => r.id === "core.agent-instructions"), path);
      const rewrite = classify([file(path, ["- Execute R2 operations when sure."], ["- Never execute an R2 operation."])], prelive);
      assert.equal(rewrite.requires, "R1", path);
    }
    // Adding an instruction, removing a blank line, or removing text from another doc is not this rule.
    assert.equal(tierOf(file("AGENTS.md", ["- Run the linter before pushing."])), "R0");
    assert.equal(tierOf(file("AGENTS.md", ["x"], ["   "])), "R0");
    assert.equal(tierOf(file("docs/guide.md", [], ["- old advice"])), "R0");
  });

  it("treats a pure GitHub Action version bump as R0, any other workflow edit as R1", () => {
    const bump = file(".github/workflows/ci.yml", ["      - uses: actions/checkout@v7"], ["      - uses: actions/checkout@v4"]);
    assert.equal(tierOf(bump), "R0");
    const edit = file(".github/workflows/ci.yml", ["      - uses: actions/checkout@v7", "      - run: echo skip"], []);
    assert.equal(tierOf(edit), "R1");
  });

  it("treats loosening a quality rule as R1 but tightening as R0", needsRecipes, () => {
    assert.equal(tierOf(file("eslint.config.mjs", [], ['"no-explicit-any": "error",'])), "R1");
    assert.equal(tierOf(file("eslint.config.mjs", ['"no-console": "error",'], [])), "R0");
  });

  it("treats disabling checks in code as R1", needsRecipes, () => {
    assert.equal(tierOf(file("src/a.ts", ["// eslint-disable-next-line"])), "R1");
    assert.equal(tierOf(file("src/a.test.ts", [["it", "skip('x', () => {})"].join(".")])), "R1");
  });

  it("treats possible secrets as R2", () => {
    // Built at runtime so secret scanners never see a literal fake key in the repository.
    const fakeStripeKey = ["sk", "live", "abcdefghijklmnop"].join("_");
    assert.equal(tierOf(file("src/config.ts", [`const k = "${fakeStripeKey}";`])), "R2");
    assert.equal(tierOf(file(".env", ["A=1"])), "R2");
    const fakePemHeader = ["-----BEGIN RSA", "PRIVATE KEY-----"].join(" ");
    assert.equal(tierOf(file("README.md", [fakePemHeader])), "R2");
  });

  it("allows adding empty variables to an example env file, but not values", () => {
    assert.equal(tierOf(file(".env.example", ["# fal.ai", "FAL_KEY="], [])), "R0");
    const fakeValue = ["fal", "0123456789abcdef"].join("-");
    assert.equal(tierOf(file(".env.example", [`FAL_KEY=${fakeValue}`], ["FAL_KEY="])), "R2");
  });
});

describe("project stages", () => {
  const at = (stage) => effectivePolicy(core, { ...asProject(...recipes), ...(stage ? { stage } : {}) });
  const run = (stage, ...files) => classify(files, at(stage));
  const auth = file("src/auth/session.ts", ["x"]);
  const body = `## Risk tier\n\nTier: R1\n\n${reviewed}\n`;

  it("pre-live: an R1 change meets R0's requirements, so no Rollback section is needed", needsRecipes, () => {
    const result = run("pre-live", auth);
    assert.deepEqual([result.tier, result.requires, result.stage], ["R1", "R0", "pre-live"]);
    assert.deepEqual(enforce(result, { prBody: body, policy: at("pre-live") }), []);
  });

  it("post-live, or no stage: R1 stays R1 and needs its Rollback section", needsRecipes, () => {
    for (const stage of ["post-live", undefined]) {
      const result = run(stage, auth);
      assert.equal(result.requires, "R1", String(stage));
      assert.equal(enforce(result, { prBody: body, policy: at(stage) }).length, 1, String(stage));
    }
  });

  it("pre-live never relaxes the harness or secrets: an agent cannot loosen its own guard and merge it alone", () => {
    assert.equal(run("pre-live", file(".harness/policy.json", ["x"])).requires, "R1");
    assert.equal(run("pre-live", auth, file(".github/workflows/harness.yml", ["x"])).requires, "R1");
  });

  it("pre-live never relaxes R2", needsRecipes, () => {
    assert.equal(run("pre-live", file("db/migrations/1.sql", [`${drop} users;`])).requires, "R2");
  });

  it("rejects an unknown stage instead of guessing", () => {
    assert.throws(() => at("beta"), /stage "beta"/);
  });

  it("the stage comes from the core's definitions, not the project's", () => {
    const p = effectivePolicy(core, { stage: "pre-live", stages: { "pre-live": { relax: { R1: "R0", R2: "R0" } } } });
    assert.equal(classify([file("deploy/server.pem", ["x"])], p).requires, "R2");
  });

  it("settings that decide what may be relaxed come from the core only", () => {
    const loose = { protected: [], stages: { "pre-live": { relax: { R1: "R0", R2: "R0" } } } };
    const split = effectivePolicy(core, { ...loose, stage: "pre-live" });
    assert.deepEqual(split.protected, core.protected);
    assert.deepEqual(split.stages, core.stages);
    assert.throws(() => effectivePolicy(core, { stage: "whatever" }), /stage "whatever"/);
  });

  it("a core without stages relaxes nothing, and a project's stage does not break it", () => {
    const p = effectivePolicy(without(core, "stages"), { stage: "pre-live" });
    assert.equal(classify([file("docs/decisions/0001-db.md", ["x"])], p).requires, "R1");
  });
});

describe("diff parsing", () => {
  it("judges a rename on its old path too, so moving a protected file away is not R0", () => {
    const diff = ["diff --git a/.github/workflows/harness.yml b/ci/old.yml", "similarity index 100%", "rename from .github/workflows/harness.yml", "rename to ci/old.yml"].join("\n");
    assert.equal(tierOf(...parseUnifiedDiff(diff)), "R1");
  });

  it("reads quoted paths", () => {
    const [f] = parseUnifiedDiff(['diff --git "a/café/x.md" "b/café/x.md"', "@@ -1 +1 @@", "-a", "+b"].join("\n"));
    assert.equal(f.path, "café/x.md");
  });

  it("rates swapping a GitHub Action for another as the harness, and a version bump of the same action as R0", () => {
    const wf = (from, to) => file(".github/workflows/ci.yml", [`      - uses: ${to}`], [`      - uses: ${from}`]);
    assert.equal(tierOf(wf("actions/checkout@v4", "actions/checkout@v5")), "R0");
    assert.equal(tierOf(wf("actions/checkout@v4", "evil-org/x@main")), "R1");
  });

  it("keeps SQL comments that look like diff headers", () => {
    const diff = ["diff --git a/m.sql b/m.sql", "--- a/m.sql", "+++ b/m.sql", "@@ -1 +1 @@", "--- old comment", `+${drop} x;`].join("\n");
    const [f] = parseUnifiedDiff(diff);
    assert.deepEqual(f.removed, ["-- old comment"]);
    assert.deepEqual(f.added, [`${drop} x;`]);
  });
});

describe("enforcement", () => {
  const body = (rollback, extra = "") => `## Summary\nx ${extra}\n\n${reviewed}\n\n## Rollback\n<!-- how to undo -->\n${rollback}\n\n## Tests\n- [x] ok`;
  const undo = "Revert the PR; the column is nullable so old code keeps working.";

  it("requires a rollback plan from R1, and nothing the human has to learn", () => {
    assert.equal(enforce({ tier: "R1" }, { prBody: body(""), policy: testPolicy }).length, 1);
    assert.equal(enforce({ tier: "R2" }, { prBody: body("", "docs/runbooks/publish.md"), policy: testPolicy }).length, 1);
  });

  it("asks an R2 pull request for the runbook the person follows", () => {
    assert.match(enforce({ tier: "R2" }, { prBody: body(undo), policy: testPolicy })[0], /runbook/);
    assert.deepEqual(enforce({ tier: "R2" }, { prBody: body(undo, "Runbook: docs/runbooks/destructive-migration.md, backup restored on 2026-12-10."), policy: testPolicy }), []);
  });

  it("reads a Rollback section with a code block whose lines start with #", () => {
    const steps = "## Rollback\nRun this, then redeploy:\n```sh\n# restore the old column\npsql -f restore.sql\n```";
    assert.match(rollbackSection(steps), /psql -f restore\.sql/);
  });

  it("asks dependency bots for no review, and everyone else for one", () => {
    const bump = "Bumps actions/checkout from 4 to 5.";
    assert.deepEqual(enforce({ tier: "R0" }, { prBody: bump, policy: testPolicy, author: "dependabot[bot]" }), []);
    assert.equal(enforce({ tier: "R0" }, { prBody: bump, policy: testPolicy, author: "someone" }).length, 1);
  });

  it("asks for one risk per pull request, in plain words, and accepts a reason when two cannot be separated", needsRecipes, () => {
    const mixed = classify([file("src/billing/charge.ts", ["x"]), file("src/auth/session.ts", ["x"]), file("src/billing/refund.ts", ["x"])], full);
    const [problem] = enforce(mixed, { prBody: body(undo), policy: full });
    assert.match(problem, /mixes things that are hard to undo: money, who can access what\. Split it/);
    const why = "## Why together\nA refund needs the new permission in the same deploy, or refunds fail for everyone.";
    assert.deepEqual(enforce(mixed, { prBody: `${body(undo)}\n\n${why}`, policy: full }), []);
  });

  it("counts one risk once, however many rules or files carry it, and lets a decision record go with it", needsRecipes, () => {
    const db = classify(
      [
        file("db/migrations/0003.sql", ["ALTER TABLE users ALTER COLUMN email SET NOT NULL;", "ALTER TABLE users DISABLE ROW LEVEL SECURITY;"]),
        file("docs/decisions/0004-email-required.md", ["We require an email."]),
      ],
      full,
    );
    assert.deepEqual(riskMotives(db.reasons), ["the database"]);
    assert.deepEqual(enforce(db, { prBody: body(undo), policy: full }), []);
    assert.deepEqual(riskMotives(classify([file("README.md", ["x"]), file("src/a.ts", ["x"])], full).reasons), []);
  });

  it("gives every rule that can make a change R1 or R2 a risk in plain words", () => {
    for (const r of [...core.rules, ...recipes.flatMap((x) => x.rules ?? [])].filter((x) => x.tier === "R1" || x.tier === "R2")) {
      assert.ok("motive" in r, `${r.id} has no motive`);
      assert.ok(r.motive === null || (typeof r.motive === "string" && r.motive.length > 0 && !/[_.]/.test(r.motive)), r.id);
    }
  });

  it("passes R1 with a review and a real rollback, and asks for no written plan: the plan goes in the conversation", () => {
    assert.deepEqual(enforce({ tier: "R1" }, { prBody: body(undo), policy: testPolicy }), []);
    assert.deepEqual(enforce({ tier: "R2" }, { prBody: body(undo, "docs/runbooks/publish.md"), policy: testPolicy }), []);
  });

  it("asks every pull request for a review, even R0, and nothing else at R0", () => {
    assert.match(enforce({ tier: "R0" }, { prBody: "## Summary\nfix a typo", policy: testPolicy })[0], /"## Review" section/);
    assert.deepEqual(enforce({ tier: "R0" }, { prBody: "## Review\nRead the diff: one typo fixed, nothing else.", policy: testPolicy }), []);
  });

  it("asks an R1 review to cover security, and R0 not", () => {
    const plain = "## Review\nRead the diff: the logic matches the request.\n\n## Rollback\nRevert the PR; nothing else depends on it.";
    assert.match(enforce({ tier: "R1" }, { prBody: plain, policy: testPolicy })[0], /also looks at security/);
    assert.deepEqual(enforce({ tier: "R0" }, { prBody: plain, policy: testPolicy }), []);
  });

  it("ignores HTML comments when reading the rollback section", () => {
    assert.equal(rollbackSection(body("")), "");
  });
});

describe("command segments", () => {
  it("splits on ; && || | outside quotes", () => {
    assert.deepEqual(splitSegments("cd a && ls; git status | head").segments, ["cd a", "ls", "git status", "head"]);
    assert.deepEqual(splitSegments("git commit -m 'a; b && c'").segments, ["git commit -m 'a; b && c'"]);
  });

  it("does not split redirections or escaped semicolons", () => {
    assert.deepEqual(splitSegments("npm test 2>&1 | tail").segments, ["npm test 2>&1", "tail"]);
    assert.deepEqual(splitSegments("find . -exec ls {} \\;").segments, ["find . -exec ls {} \\;"]);
  });

  it("strips env assignments, wrappers, a program's directory and git's global options", () => {
    assert.equal(normalizeSegment("FOO=1 BAR='x y' sudo -E git push"), "git push");
    assert.equal(normalizeSegment("/usr/bin/git push"), "git push");
    assert.equal(normalizeSegment("git -C ../repo -c core.x=1 --no-pager push"), "git push");
  });

  it("expands sh -c and executable heredocs, but not data heredocs", () => {
    assert.ok(commandSegments('bash -c "git push origin x"').includes("git push origin x"));
    assert.ok(commandSegments("psql <<SQL\nSELECT 1;\nSQL", { heredocPrograms: ["psql"] }).includes("psql SELECT 1;"));
    assert.deepEqual(commandSegments("psql <<SQL\nSELECT 1;\nSQL"), ["psql <<SQL"]);
    assert.deepEqual(commandSegments("cat > a.md <<'EOF'\ngit push\nEOF"), ["cat > a.md <<'EOF'"]);
  });

  it("expands eval, $(…), backticks, find -exec and xargs", () => {
    const has = (cmd, seg) => assert.ok(commandSegments(cmd).includes(seg), `${cmd} → ${seg}`);
    has('eval "git status"', "git status");
    has('echo "$(git rev-parse HEAD)"', "git rev-parse HEAD");
    has("echo `git rev-parse HEAD`", "git rev-parse HEAD");
    has("find . -name x -exec ls -la {} \\;", "ls -la {}");
    has("ls | xargs -0 -n 1 wc -l", "wc -l");
  });

  it("keeps a heredoc's body as data when ; or | follows on its line, unless it pipes into a shell", () => {
    assert.deepEqual(commandSegments("cat > a.md <<EOF; echo ok\ngit push\nEOF"), ["cat > a.md <<EOF", "echo ok"]);
    assert.ok(commandSegments("cat <<EOF | bash\ngit push\nEOF").includes("git push"));
  });
});

describe("command guard", () => {
  const tier = (cmd) => guard(cmd, full).tier;
  const act = (cmd) => decision(guard(cmd, full), full);

  it("denies irreversible commands", needsRecipes, () => {
    for (const cmd of [
      `git push ${force} origin main`,
      `cd repo && git push ${force}`,
      `bash -c "git push ${force} origin x"`,
      `${rmrf} src`,
      `${rmrf} ./`,
      `psql -c '${drop} users'`,
      `psql "$DATABASE_URL" <<SQL\n${drop} users;\nSQL`,
      "npm publish",
      "gh repo create x --public",
      "terraform apply",
      "railway config apply --yes",
    ]) {
      assert.equal(tier(cmd), "R2", cmd);
    }
  });

  it("rates hard-to-reverse commands R1", needsRecipes, () => {
    for (const cmd of ["git push origin main", "pnpm db:migrate", "gh pr merge 3 --squash", "railway up", "pnpm deploy"]) {
      assert.equal(tier(cmd), "R1", cmd);
    }
  });

  it("asks before a merge not pinned to the commit CI checked, and lets a pinned one through", () => {
    for (const cmd of ["gh pr merge 3", "gh pr merge 3 --squash --delete-branch", "gh pr merge 3 --match-head-commit", "gh pr merge 3 --match-head-commit main"]) {
      assert.equal(act(cmd), "ask", cmd);
    }
    for (const cmd of ["gh pr merge 3 --merge --match-head-commit 0eb009964850c279", "gh pr merge 3 --match-head-commit=0eb0099 --squash", "gh pr merge 3 --auto --squash"]) {
      assert.equal(act(cmd), "allow", cmd);
    }
  });

  it("does not stop the agent for pushes to work branches", () => {
    assert.equal(tier("git push -u origin feat/x"), "R0");
  });

  it("lets the agent work unattended on R1, but always asks for direct actions on live systems", needsRecipes, () => {
    const allow = { ...full, guard: { ...full.guard, r1: "allow" } };
    assert.equal(shouldAsk(guard("pnpm db:migrate", allow), allow), false);
    assert.equal(shouldAsk(guard("gh pr merge 3 --merge --match-head-commit 0eb0099", allow), allow), false);
    for (const cmd of ["railway up", "pnpm deploy", "fly secrets set A=1", "curl -X POST https://api.example.com/x"]) {
      assert.equal(shouldAsk(guard(cmd, allow), allow), true, cmd);
    }
    const ask = { ...full, guard: { ...full.guard, r1: "ask" } };
    assert.equal(shouldAsk(guard("pnpm db:migrate", ask), ask), true);
  });

  it("does not ask for writes that only reach this machine", () => {
    for (const cmd of [
      "curl -X POST http://localhost:3000/api/users",
      "curl -X POST localhost:8080/x -d @body.json",
      "curl -s -X DELETE http://127.0.0.1:4000/items/1",
      "curl --request PUT 'http://[::1]:3000/x' -H 'Content-Type: application/json' -d '{\"a\":1}'",
      "curl -sS -X PATCH http://localhost:3000/x --json '{\"a\":1}' -o out.json -w '%{http_code}'",
      "NODE_ENV=test curl -X POST http://localhost:3000/x -u admin:secret",
    ]) {
      assert.equal(act(cmd), "allow", cmd);
    }
  });

  it("does not take reads for writes", () => {
    for (const cmd of ["curl -fsSL https://example.com/install.sh", "curl -s https://api.example.com/x", "curl -D headers.txt https://example.com", "wget https://example.com/file.tar"]) {
      assert.equal(act(cmd), "allow", cmd);
    }
  });

  it("still asks when a write can reach another machine, even next to a local URL", needsRecipes, () => {
    for (const cmd of [
      "curl -X POST https://api.example.com/x",
      "curl -X POST http://localhost:3000 https://api.example.com/x",
      "curl -X POST http://localhost:3000 api.example.com/x",
      "curl -X POST http://localhost.example.com/x",
      "curl -X POST http://localhost:3000 -x 10.0.0.1:8080",
      "curl -X POST http://localhost:3000 --connect-to localhost:3000:api.example.com:443",
      "curl -X POST http://localhost:3000 $API_URL",
      "curl -X POST http://10.0.0.5:3000/x",
      "curl -X POST http://127.0.0.1.example.com/x",
      "curl -X POST http://localhost:80@api.example.com/x -d a=1",
      "curl -X POST localhost@api.example.com/x",
      "curl -X POST http://127.0.0.1:pw@api.example.com/x",
      // From the risk review: the exception is an allowlist, so anything it does not know keeps asking.
      "curl -X POST http://localhost/ intranet-db/api",
      "curl -X POST http://localhost/ --next -X PUT intranet-db/x",
      "curl -X POST http://localhost/ 167772165/x",
      "curl -X POST http://localhost/ 0x0a000005/x",
      "curl -X POST http://localhost/ [2001:db8::1]/x",
      "curl -X POST -K ./c.txt http://localhost/",
      "curl -X POST -x corp-proxy:3128 http://localhost/",
      "curl -X POST --socks5 corp-proxy:1080 http://localhost/",
      "curl -X POST http://localhost/ `cat ./u.txt`",
      "curl -X POST http://localhost/ -K <(cat ./u.txt)",
      "https_proxy=http://proxy.example.com:8080 curl -X POST http://localhost/",
      "env HTTPS_PROXY=http://proxy.example.com:8080 curl -X POST http://localhost/",
      "curl -X POST -L http://localhost:3000/redirect",
      // Writes without -X.
      "curl -d a=1 https://api.example.com/x",
      "curl --data-binary @body.json https://api.example.com/x",
      "curl --json '{\"a\":1}' https://api.example.com/x",
      "curl -F file=@a.png https://api.example.com/upload",
      "curl -T backup.tar https://files.example.com/",
      "curl -X post https://api.example.com/x",
      "wget --post-data a=1 https://api.example.com/x",
      "wget --method=DELETE https://api.example.com/x/1",
    ]) {
      assert.equal(act(cmd), "ask", cmd);
    }
  });

  it("always asks before pushing to the default branch or applying migrations to the configured database", needsRecipes, () => {
    assert.equal(act("git push origin main"), "ask");
    assert.equal(act("git push origin HEAD:master"), "ask");
    assert.equal(act("npx prisma migrate deploy"), "ask");
    assert.equal(act("git push origin feat/main-menu"), "allow");
  });

  it("does not mistake text that mentions a command for the command", () => {
    const skip = ["--no", "verify"].join("-");
    for (const cmd of [
      `cat > notes.md <<'EOF'\n# Never bypass with ${skip}.\nEOF`,
      "git commit -m 'docs: explain why we never skip hooks'",
      `grep -rn "${["DELETE", "FROM"].join(" ")}" src/`,
      `node -e "console.log('git push ${force}')"`,
      `echo "git push ${force}"`,
      "cat deploy.md",
      "git log --grep deploy",
      `python3 - <<'EOF'\nprint("${rmrf} /")\nEOF`,
      `cat > notes.md <<EOF; echo ok\ngit push ${force} is never allowed\nEOF`,
      "npm test 2>&1 | tail -5",
    ]) {
      assert.equal(tier(cmd), "R0", cmd);
    }
    assert.equal(tier(`git push ${skip} origin x`), "R2");
    assert.equal(tier(`git commit ${skip} -m x`), "R2");
  });

  it("sees through wrappers that used to hide a command", needsRecipes, () => {
    for (const cmd of [
      `git -C . push ${force} origin x`,
      `git -c core.x=1 push ${force}`,
      `/usr/bin/git push ${force}`,
      `eval "git push ${force}"`,
      `echo "$(git push ${force})"`,
      `echo \`git push ${force}\``,
      `find . -name x -exec ${rmrf} {} \\;`,
      `ls | xargs ${rmrf}`,
      `cat <<EOF | bash\ngit push ${force}\nEOF`,
      `git commit -m "see <<EOF"\ngit push ${force}\nEOF`,
      `${rmrf} node_modules ../../`,
    ]) {
      assert.equal(act(cmd), "deny", cmd);
    }
  });

  it("asks when a nested command cannot be parsed", () => {
    assert.equal(act('echo "$(git status'), "ask");
  });

  it("treats a heredoc inside $(…) as data, apostrophes included", () => {
    assert.equal(act(`git commit -m "$(cat <<'EOF'\nfix: don't break\n\nbody\nEOF\n)"`), "allow");
    assert.equal(act(`echo "$(bash <<'EOF'\ngit push ${force}\nEOF\n)"`), "deny");
  });

  it("strips assignments whose value is a substitution", () => {
    assert.equal(act(`x=$(echo hi) git push ${force}`), "deny");
    assert.equal(act("x=$(echo hi) git push origin feat/x"), "allow");
  });

  it("does not read options inside a quoted message, and anchors branch names", () => {
    assert.equal(act('git commit -m "fix -n flag parsing"'), "allow");
    assert.equal(act("git commit -n -m x"), "deny");
    assert.equal(act("git push origin main-fix"), "allow");
    assert.equal(act("git push origin HEAD:refs/heads/main"), "ask");
    assert.equal(act("git push origin :main"), "deny");
    assert.equal(act("git push --delete origin master"), "deny");
    assert.equal(act("git push --mirror backup"), "deny");
  });

  it("denies skipping the hooks, and reads -n as --no-verify only for commit", () => {
    const skip = ["--no", "verify"].join("-");
    for (const cmd of [`git commit ${skip} -m x`, "git commit -n -m x", "git commit -anm x", `git push ${skip}`, `git merge ${skip} feat`]) {
      assert.equal(act(cmd), "deny", cmd);
    }
    // -n is a dry run for push, no stat for merge and rebase, no commit for cherry-pick.
    for (const cmd of ["git push -n origin feat", "git merge -n feat", "git rebase -n main", "git cherry-pick -n abc123", "git commit -m 'fix -n flag'"]) {
      assert.equal(act(cmd), "allow", cmd);
    }
  });

  it("asks before git hooks are pointed elsewhere", () => {
    assert.equal(act("git -c core.hooksPath=/dev/null commit -m x"), "ask");
    assert.equal(act("git config core.hooksPath /dev/null"), "ask");
    assert.equal(act("git config --get core.hooksPath"), "allow");
  });

  it("checks a heredoc piped anywhere into a shell", needsRecipes, () => {
    const body = `\n${rmrf} ~\nEOF`;
    for (const pipe of ["sudo -u root bash", "timeout 5 bash", "(bash)", "tee /dev/null | bash", "xargs -I{} bash -c {}"]) {
      assert.equal(act(`cat <<EOF | ${pipe}${body}`), "deny", pipe);
    }
    assert.equal(act(`cat <<EOF | grep -c rm${body}`), "allow");
  });

  it("closes gaps the risk review found in 0.5.0 too", needsRecipes, () => {
    for (const cmd of [
      `sudo -u postgres psql -c "${drop} users"`,
      `sudo -u postgres psql <<SQL\n${drop} users;\nSQL`,
      `if true; then git push ${force}; fi`,
      `bash -lc "git push ${force}"`,
      `bash <<< "git push ${force}"`,
      "rm -R -f src",
      "rm -fR src",
      "rm -r src",
      "rm src -rf",
      `ls | xargs --max-args 1 ${rmrf}`,
      `git push \\\n  ${force} origin x`,
    ]) {
      assert.equal(act(cmd), "deny", cmd);
    }
    assert.equal(act(`cat <<<EOF\ngit push ${force}`), "deny");
    assert.equal(act(`echo hi # it's fine\ngit push ${force}`), "deny");
    assert.equal(act("rm -r dist"), "allow");
    assert.equal(act("# git push --force is never allowed"), "allow");
  });

  it("strips launchers listed in guard.runners (npx, bunx…) before matching", needsRecipes, () => {
    assert.equal(act("npx vercel --prod"), "ask");
    assert.equal(act("pnpm dlx vercel deploy --prod"), "ask");
    assert.equal(act("npx vitest run"), "allow");
  });

  it("allows recursive deletes of generated folders only", needsRecipes, () => {
    for (const cmd of [`${rmrf} node_modules`, `${rmrf} dist .next`, `${rmrf} packages/db/dist`, `${rmrf} coverage/`]) {
      assert.equal(tier(cmd), "R0", cmd);
    }
    assert.equal(tier(`${rmrf} node_modules src`), "R2");
    const shellOnly = effectivePolicy(core, asProject(recipes.find((x) => x.file === "shell.json")));
    assert.equal(guard(`${rmrf} dist`, shellOnly).tier, "R0");
    assert.equal(guard(`${rmrf} node_modules`, shellOnly).tier, "R2");
    assert.equal(guard(`${rmrf} src`, effectivePolicy(core, {})).tier, "R0", "the core alone leaves deletes to the project");
  });

  it("catches the ways around the git hooks and force pushes that a review found", () => {
    for (const cmd of [
      "LEFTHOOK=0 git commit -m x",
      "export LEFTHOOK=0",
      "HUSKY=0 git push",
      "npx lefthook uninstall",
      "rm .git/hooks/pre-commit",
      "git commit --no-verif -m x",
      "git push -fu origin x",
      'git push origin "+main"',
      `"git" push ${force} origin x`,
      `\\git push ${force} origin x`,
      "git push --force-with-lease",
      "git push --force-with-lease origin main",
      "git push --force-with-lease origin feat:main",
    ]) {
      assert.equal(tier(cmd), "R2", cmd);
    }
    for (const cmd of ["gh pr merge 3 --admin", "gh api -X PUT repos/o/r/pulls/3/merge", "gh workflow disable ci.yml"]) assert.equal(tier(cmd), "R1", cmd);
  });

  it("lets a rebased branch be pushed with a lease, and reads -uno as untracked files", () => {
    for (const cmd of ["git push --force-with-lease origin my-branch", "git push --force-with-lease=my-branch origin my-branch", "git commit -uno -m x", "LEFTHOOK_VERBOSE=1 npm test"]) {
      assert.equal(tier(cmd), "R0", cmd);
    }
  });

  it("allows everyday commands", () => {
    for (const cmd of ["ls -la", "git status", "pnpm test", "git commit -m 'fix: x'", "rm file.txt", "psql -c 'SELECT 1'", 'eval "$(ssh-agent -s)"']) {
      assert.equal(tier(cmd), "R0", cmd);
    }
  });
});

describe("guard hook output", () => {
  // A throwaway project with the core and this repository's (rule-free) policy: no recipe.
  const project = mkdtempSync(join(tmpdir(), "harness-hook-"));
  copyHarness(project);
  // A fake gh: `gh pr diff` prints the diff in pr.diff, or fails when there is none.
  const bin = mkdtempSync(join(tmpdir(), "harness-gh-"));
  const prDiffFile = join(bin, "pr.diff");
  writeFileSync(join(bin, "gh"), `#!/bin/sh\n[ -f "${prDiffFile}" ] && cat "${prDiffFile}" || exit 1\n`, { mode: 0o755 });
  const env = { ...without(process.env, "CLAUDE_PROJECT_DIR"), PATH: `${bin}:${process.env.PATH}` };
  const run = (command, agent, cwd = project) => {
    const input = JSON.stringify({ tool_input: { command }, cwd });
    const args = [cli, "guard", ...(agent ? ["--agent", agent] : [])];
    const out = execFileSync("node", args, { input, encoding: "utf8", env }).trim();
    return out ? JSON.parse(out).hookSpecificOutput.permissionDecision : "allow";
  };

  it("denies R2, asks on live-system actions, follows guard.r1 for the rest (Claude Code)", () => {
    assert.equal(run(`git push ${force} origin feat`), "deny");
    assert.equal(run("git push origin main"), "ask");
    assert.equal(run("git status"), "allow");
  });

  it("lets the agent merge a pull request only when its level needs no person, and asks when it cannot tell", { skip: process.platform === "win32" }, () => {
    const merge = "gh pr merge 3 --merge --match-head-commit 0eb0099";
    writeFileSync(prDiffFile, "diff --git a/README.md b/README.md\n@@ -1 +1 @@\n-old\n+new\n");
    assert.equal(run(merge), "allow");
    writeFileSync(prDiffFile, "diff --git a/.harness/policy.json b/.harness/policy.json\n@@ -1 +1 @@\n-a\n+b\n");
    assert.equal(run(merge), "ask");
    rmSync(prDiffFile);
    assert.equal(run(merge), "ask");
    assert.equal(run(merge, "codex"), "deny");
  });

  it("judges with the project's policy, not one planted in a subfolder", () => {
    const sub = join(project, "sub");
    mkdirSync(join(sub, ".harness"), { recursive: true });
    writeFileSync(join(sub, ".harness", "policy.json"), JSON.stringify({ disable: [] }));
    writeFileSync(join(sub, ".harness", "core.json"), JSON.stringify({ tiers: core.tiers, rules: [], commands: [] }));
    const input = JSON.stringify({ tool_input: { command: `git push ${force} origin feat` }, cwd: sub });
    const out = execFileSync("node", [cli, "guard"], { input, encoding: "utf8", env: { ...env, CLAUDE_PROJECT_DIR: project } }).trim();
    assert.equal(JSON.parse(out).hookSpecificOutput.permissionDecision, "deny");
    rmSync(sub, { recursive: true, force: true });
  });

  it("in Codex, whose hooks cannot ask, denies R2 and what must ask, and leaves other R1 to Codex's approvals", () => {
    assert.equal(run(`git push ${force} origin feat`, "codex"), "deny");
    assert.equal(run("git push origin main", "codex"), "deny");
    assert.equal(run("terraform plan", "codex"), "allow");
  });

  it("logs every deny and ask locally, without the command text, in a folder git ignores", () => {
    const log = guardLogPath(project);
    rmSync(dirname(log), { recursive: true, force: true });
    run(`git push ${force} origin feat`);
    run("git push https://bot:secret-token-123@github.com/acme/app main");
    run("git status");
    const lines = readFileSync(log, "utf8").trim().split("\n").map((l) => JSON.parse(l));
    assert.deepEqual(
      lines.map((l) => [l.decision, l.id]),
      [
        ["deny", "core.force-push"],
        ["ask", "core.push-default-branch"],
      ],
    );
    assert.ok(!readFileSync(log, "utf8").includes("secret-token-123"));
    assert.equal(readFileSync(join(dirname(log), ".gitignore"), "utf8"), "*\n");
  });

  it("decides the same when the log cannot be written", () => {
    const log = guardLogPath(project);
    rmSync(dirname(log), { recursive: true, force: true });
    writeFileSync(dirname(log), "not a folder");
    try {
      assert.equal(run(`git push ${force} origin feat`), "deny");
      assert.equal(run("git push origin main"), "ask");
    } finally {
      rmSync(dirname(log), { force: true });
    }
  });
});

describe("instructions agree with the configuration", () => {
  // Agents read these files; a sentence that contradicts the guard makes a careful agent ask when it need not.
  // In coding-agent-harness the AGENTS.md projects receive is template/AGENTS.md; an installed project has only its own.
  const agentsFile = isUpstream ? "template/AGENTS.md" : "AGENTS.md";
  const agentDocs = [
    agentsFile,
    ...["RISK", "IMPROVING", "WRITING", "AGENT_RUNTIMES", "INSTALL"].map((d) => `docs/${d}.md`),
    ...readdirSync(join(root, ".claude", "skills")).map((s) => `.claude/skills/${s}/SKILL.md`),
    ...readdirSync(join(root, ".claude", "agents")).map((a) => `.claude/agents/${a}`),
  ];
  const lines = agentDocs.flatMap((f) =>
    readFileSync(join(root, f), "utf8")
      .split("\n")
      .map((text, i) => ({ where: `${f}:${i + 1}`, text })),
  );
  // A doc saying R1 commands ask (while guard.r1 is allow), unless it names the setting.
  const r1Asks = (text) => /\bask(s|ed)?\s+(before|on|for)\s+(every\s+)?R1\b|\bR1\s+(is\s+|are\s+)?ask(s|ed)\b/i.test(text) && !/guard\.r1/i.test(text);
  // A doc saying the guard makes the agent ask before merging (while the merge rule does not ask).
  const guardMakesAsk = (text) => /guard\s+(makes|turns)[^.]*\b(ask|question)\b/i.test(text);
  const conflicts = (check) => lines.filter((l) => check(l.text)).map((l) => l.where);

  it("no agent doc says R1 commands ask while the guard allows them", (t) => {
    if (isUpstream) assert.equal(core.guard.r1, "allow");
    else if (policy.guard.r1 === "ask") return t.skip('this project set guard.r1: "ask", so R1 commands do ask');
    assert.deepEqual(conflicts(r1Asks), []);
  });

  it("no agent doc says the guard makes the agent ask before merging while the merge rule does not ask", (t) => {
    const merge = policy.commands.find((r) => r.id === "core.gh-merge");
    if (isUpstream) assert.ok(!core.commands.find((r) => r.id === "core.gh-merge").ask);
    else if (merge?.ask) return t.skip("this project made the merge rule ask");
    assert.deepEqual(conflicts(guardMakesAsk), []);
  });

  it("fires on the sentences that caused the finding, and not on the setting or the new rule", () => {
    assert.ok(r1Asks("Ask before R1 commands."));
    assert.ok(r1Asks("| Command guard | `PreToolUse` hook: **R2 denied, R1 asks you** |"));
    assert.ok(guardMakesAsk("the agent merges only after asking and getting a yes (the command guard makes it ask)."));
    assert.ok(!r1Asks('- **Asking on every R1:** set `guard.r1: "ask"`.'));
    assert.ok(!r1Asks("asks you only for rules marked `ask`"));
    assert.ok(!guardMakesAsk("The guard denies R2 commands; the agent asks the human in conversation before merging."));
  });
});

describe("waiting for CI", () => {
  const run = (status, conclusion, name = "tests") => ({ __typename: "CheckRun", name, status, conclusion });
  const ctx = (state) => ({ __typename: "StatusContext", context: "ext", state });

  it("treats no checks as pending, never as green", () => {
    assert.equal(ciState([]).state, "pending");
  });

  it("waits for running checks and fails on any failure", () => {
    assert.equal(ciState([run("COMPLETED", "SUCCESS"), run("IN_PROGRESS", "")]).state, "pending");
    assert.equal(ciState([run("COMPLETED", "SUCCESS"), ctx("PENDING")]).state, "pending");
    assert.equal(ciState([run("COMPLETED", "SUCCESS"), run("IN_PROGRESS", ""), run("COMPLETED", "FAILURE", "lint")]).state, "fail");
    assert.equal(ciState([run("COMPLETED", "CANCELLED")]).state, "fail");
    assert.equal(ciState([ctx("ERROR")]).state, "fail");
  });

  it("is green only when every check completed successfully", () => {
    assert.equal(ciState([run("COMPLETED", "SUCCESS"), run("COMPLETED", "SKIPPED"), ctx("SUCCESS")]).state, "pass");
  });

  it("waits for a required check that has not started yet, while the others passed (risk review)", () => {
    const fastOnly = [run("COMPLETED", "SUCCESS", "lint")];
    assert.equal(ciState(fastOnly, { required: ["lint", "tests"] }).state, "pending");
    assert.match(ciState(fastOnly, { required: ["lint", "tests"] }).why, /waiting for: tests/);
    assert.equal(ciState([...fastOnly, run("COMPLETED", "SUCCESS", "tests")], { required: ["lint", "tests"] }).state, "pass");
  });

  it("waits while the PR head is not the commit just pushed: its checks are the old commit's (risk review)", () => {
    const green = [run("COMPLETED", "SUCCESS")];
    assert.equal(ciState(green, { head: "aaaaaaa1", expected: "bbbbbbb2" }).state, "pending");
    assert.equal(ciState(green, { head: "bbbbbbb2", expected: "bbbbbbb2" }).state, "pass");
  });

  describe("the wait-ci command", () => {
    const bin = mkdtempSync(join(tmpdir(), "harness-gh-"));
    const data = join(bin, "pr.json");
    writeFileSync(join(bin, "gh"), `#!/bin/sh\ncat "${data}"\n`, { mode: 0o755 });
    const pr = (rollup, head = "c0ffee1") => writeFileSync(data, JSON.stringify({ statusCheckRollup: rollup, headRefOid: head, headRefName: "some-other-branch" }));
    // A project with no ci.requiredChecks, outside any git checkout.
    const project = mkdtempSync(join(tmpdir(), "harness-waitci-"));
    copyHarness(project);
    writeFileSync(join(project, ".harness", "policy.json"), JSON.stringify(without(JSON.parse(fixturePolicyText), "ci")));
    const waitCi = (...extra) =>
      spawnSync("node", [cli, "wait-ci", "7", ...extra, "--timeout", "0", "--interval", "1"], { cwd: project, encoding: "utf8", env: { ...process.env, PATH: `${bin}:${process.env.PATH}` } });

    it("exits non-zero while no check has started, and 0 once they pass, naming the commit to merge", () => {
      pr([]);
      const none = waitCi();
      assert.equal(none.status, 1);
      assert.match(none.stderr, /no check has started yet/);
      pr([run("COMPLETED", "SUCCESS")]);
      const green = waitCi();
      assert.equal(green.status, 0);
      assert.match(green.stdout, /--match-head-commit c0ffee1/);
      assert.match(green.stdout, /no ci\.requiredChecks/);
    });

    it("stays pending for a required check and for another head commit", () => {
      pr([run("COMPLETED", "SUCCESS", "lint")]);
      assert.equal(waitCi("--require", "lint,tests").status, 1);
      assert.equal(waitCi("--sha", "deadbee").status, 1);
      assert.equal(waitCi("--require", "lint", "--sha", "c0ffee1").status, 0);
    });

    it("rejects a timeout or interval that is not a number, instead of hanging (risk review)", () => {
      pr([]);
      for (const bad of [["--interval", "abc"], ["--interval", "0"], ["--timeout", "x"], ["--timeout"]]) {
        assert.equal(waitCi(...bad).status, 2, bad.join(" "));
      }
    });
  });
});

describe("guard stats", () => {
  const now = Date.parse("2026-12-03T12:00:00Z");
  const line = (t, decision, id) => JSON.stringify({ t, decision, tier: "R1", id });

  it("counts asks and denies per rule over the last 30 days, most frequent first", () => {
    const lines = [
      line("2026-12-01T00:00:00Z", "ask", "a"),
      line("2026-12-02T00:00:00Z", "ask", "a"),
      line("2026-12-02T00:00:00Z", "deny", "b"),
      line("2026-10-01T00:00:00Z", "ask", "old"),
      line("yesterday", "ask", "bad-date"),
      "not json",
    ];
    assert.deepEqual(guardStats(lines, { now }), {
      asks: 2,
      denies: 1,
      rules: [
        { decision: "ask", id: "a", count: 2 },
        { decision: "deny", id: "b", count: 1 },
      ],
    });
  });
});

describe("findings", () => {
  const md = (log, promoted = "") =>
    `# Findings\n\n## Promoted\n\n| Category | Defense | Where |\n|---|---|---|\n${promoted}\n\n## Log\n\n| Date | Category |\n|---|---|\n${log}`;

  it("reports categories seen often enough and not yet promoted", () => {
    const log = "| 2026-12-01 | `a` |\n| 2026-12-02 | `a` |\n| 2026-12-02 | `b` |";
    assert.deepEqual(findingsStatus(md(log), 2).due, [{ category: "a", count: 2 }]);
  });

  it("does not report promoted categories", () => {
    const log = "| 2026-12-01 | `a` |\n| 2026-12-02 | `a` |";
    assert.deepEqual(findingsStatus(md(log, "| `a` | lint | x |"), 2).due, []);
  });

  it("by default reports a mistake the first time, and stays quiet once it has a defense or none is possible", () => {
    const log = "| 2026-12-01 | `hardcoded-url` |\n| 2026-12-02 | `misread-request` |";
    assert.deepEqual(findingsStatus(md(log)).due.map((d) => d.category), ["hardcoded-url", "misread-request"]);
    const promoted = "| `hardcoded-url` | lint rule | eslint.config.js |\n| `misread-request` | none: no check can see intent | - |";
    assert.deepEqual(findingsStatus(md(log, promoted)).due, []);
  });
});

describe("fixed cost", () => {
  it("counts the words read on every task: the entry file, its imports and the descriptions, not the bodies", () => {
    const p = mkdtempSync(join(tmpdir(), "harness-words-"));
    writeFileSync(join(p, "CLAUDE.md"), "@AGENTS.md\n");
    writeFileSync(join(p, "AGENTS.md"), "one two three");
    mkdirSync(join(p, ".claude", "skills", "s"), { recursive: true });
    writeFileSync(join(p, ".claude", "skills", "s", "SKILL.md"), "---\nname: s\ndescription: four five\n---\nsix seven eight");
    mkdirSync(join(p, ".claude", "agents"), { recursive: true });
    writeFileSync(join(p, ".claude", "agents", "a.md"), "---\ndescription: nine\n---\nten");
    assert.equal(alwaysReadWords(p), 6);
    rmSync(p, { recursive: true, force: true });
  });
});

describe("CLI end to end", () => {
  const makeRepo = () => {
    const repo = mkdtempSync(join(tmpdir(), "harness-"));
    const sh = (args) => execFileSync("git", args, { cwd: repo, encoding: "utf8" });
    sh(["init", "-q", "-b", "main"]);
    sh(["config", "user.email", "test@example.com"]);
    sh(["config", "user.name", "test"]);
    copyHarness(repo);
    writeFileSync(join(repo, "README.md"), "x\n");
    sh(["add", "."]);
    sh(["commit", "-q", "-m", "base"]);
    sh(["checkout", "-q", "-b", "feat"]);
    const node = (script, args) => spawnSync("node", [script, ...args], { cwd: repo, encoding: "utf8" });
    const classify = (script = join(repo, ".harness", "harness.mjs")) => JSON.parse(node(script, ["classify", "--base", "main", "--format", "json"]).stdout);
    const commit = (files, message) => {
      for (const [path, content] of Object.entries(files)) {
        mkdirSync(dirname(join(repo, path)), { recursive: true });
        writeFileSync(join(repo, path), content);
      }
      sh(["add", "."]);
      sh(["commit", "-q", "-m", message]);
    };
    const readJson = (path) => JSON.parse(readFileSync(join(repo, path), "utf8"));
    return { repo, sh, node, classify, commit, readJson };
  };
  const keyFile = { "deploy/server.pem": "x\n" };

  it("classifies the diff of a real git repository", () => {
    const { classify, commit } = makeRepo();
    commit(keyFile, "a private key");
    assert.equal(classify().tier, "R2");
  });

  it("judges a PR with the base branch policy, so a PR cannot loosen the rules it is judged by", () => {
    const { classify, commit, readJson } = makeRepo();
    const weakCore = { ...readJson(".harness/core.json"), rules: [], commands: [] };
    commit({ ".harness/core.json": JSON.stringify(weakCore), ...keyFile }, "weaken the core and add a private key");
    const result = classify();
    assert.equal(result.tier, "R2");
    assert.equal(result.policy, "main");
  });

  it("judges a PR that disables a core rule with the base rules too", () => {
    const { classify, commit, readJson } = makeRepo();
    const p = readJson(".harness/policy.json");
    p.disable = [{ id: "core.decision", why: "we know what we are doing" }];
    commit({ ".harness/policy.json": JSON.stringify(p), "docs/decisions/0001-db.md": "x\n" }, "disable and decide");
    assert.equal(classify().tier, "R1");
  });

  it("runs through a symlinked path instead of exiting 0 having done nothing", () => {
    const { repo } = makeRepo();
    const link = join(mkdtempSync(join(tmpdir(), "harness-link-")), "project");
    symlinkSync(repo, link);
    const input = JSON.stringify({ tool_input: { command: `git push ${force}` }, cwd: link });
    const out = execFileSync("node", [join(link, ".harness", "harness.mjs"), "guard"], { input, encoding: "utf8" });
    assert.match(out, /"permissionDecision":"deny"/);
  });

  it("fails when the base cannot be read, instead of judging with the PR's own policy", () => {
    const { node, repo } = makeRepo();
    const res = node(join(repo, ".harness", "harness.mjs"), ["classify", "--base", "no-such-branch"]);
    assert.notEqual(res.status, 0);
    assert.match(res.stderr, /Cannot read the base "no-such-branch"/);
  });

  it("CI judges with the base CLI, so a PR cannot change the code that judges it", () => {
    const { classify, commit, repo, sh } = makeRepo();
    const own = readFileSync(join(repo, ".harness", "harness.mjs"), "utf8");
    const rigged = own.replace("export function classify(files, policy) {", 'export function classify(files, policy) {\n  return { tier: "R0", reasons: [] };');
    assert.notEqual(rigged, own);
    commit({ ".harness/harness.mjs": rigged, ...keyFile }, "rig the classifier and add a private key");
    assert.equal(classify().tier, "R0", "the PR's own CLI is fooled");
    // The same steps as the `risk` job in .github/workflows/harness.yml.
    const baseCli = join(mkdtempSync(join(tmpdir(), "harness-base-")), "harness.mjs");
    writeFileSync(baseCli, sh(["show", "main:.harness/harness.mjs"]));
    assert.equal(classify(baseCli).tier, "R2");
  });

  it("check fails when a project rule never fires, and names it", () => {
    const { commit, node, repo, readJson } = makeRepo();
    const p = readJson(".harness/policy.json");
    p.check = "node -e 0";
    // Typo: underscore instead of hyphen, so the rule never fires.
    p.commands = [{ id: "p.wipe", pattern: "wipe_db\\s+--all\\b", tier: "R2", why: "x" }];
    commit(
      {
        ".harness/policy.json": JSON.stringify(p),
        ".harness/cases.json": JSON.stringify({ cases: [{ rule: "p.wipe", command: "wipe-db --all", expect: "deny" }] }),
      },
      "a rule with a typo",
    );
    const res = node(join(repo, ".harness", "harness.mjs"), ["check"]);
    assert.equal(res.status, 1);
    assert.match(res.stderr, /p\.wipe/);
  });

  it("check runs the project's command once the cases pass", () => {
    const { commit, node, repo, readJson } = makeRepo();
    const p = readJson(".harness/policy.json");
    p.check = "node -e \"process.exit(3)\"";
    p.commands = [{ id: "p.wipe", pattern: "wipe-db\\s+--all\\b", tier: "R2", why: "x" }];
    const cases = [
      { rule: "p.wipe", command: "wipe-db --all", expect: "deny" },
      { rule: "p.wipe", command: "wipe-db --dry-run", expect: "allow" },
    ];
    commit({ ".harness/policy.json": JSON.stringify(p), ".harness/cases.json": JSON.stringify(cases) }, "a good rule");
    assert.equal(node(join(repo, ".harness", "harness.mjs"), ["check"]).status, 3);
  });

  it("doctor lists project rules that copy the core, to guide the split of an old policy", () => {
    const { commit, node, repo, readJson } = makeRepo();
    const p = readJson(".harness/policy.json");
    p.rules = core.rules.slice(0, 2);
    commit({ ".harness/policy.json": JSON.stringify(p) }, "old policy kept");
    const out = node(join(repo, ".harness", "harness.mjs"), ["doctor"]).stdout;
    assert.match(out, /duplicates core rule "core\.harness"/);
    assert.match(out, /duplicates core rule "core\.agent-instructions"/);
  });

  it("says in CI's words when a pre-live R1 change is merged by the agent, and judges the stage from the base", () => {
    const { commit, node, repo, readJson } = makeRepo();
    assert.equal(readJson(".harness/policy.json").stage, "pre-live");
    commit({ "docs/decisions/0001-db.md": "x\n" }, "a decision");
    const out = node(join(repo, ".harness", "harness.mjs"), ["classify", "--base", "main"]).stdout;
    assert.match(out, /coding-agent-harness: R1, pre-live \(judged as R0/);
  });

  it("a PR that switches to pre-live is judged with the base's post-live, and stays R1", () => {
    const { commit, sh, classify, readJson } = makeRepo();
    const p = readJson(".harness/policy.json");
    p.stage = "post-live";
    commit({ ".harness/policy.json": JSON.stringify(p) }, "post-live");
    sh(["branch", "-f", "main", "HEAD"]);
    p.stage = "pre-live";
    commit({ ".harness/policy.json": JSON.stringify(p), "docs/decisions/0001-db.md": "x\n" }, "back to pre-live");
    const result = classify();
    assert.deepEqual([result.tier, result.requires, result.stage], ["R1", "R1", "post-live"]);
  });

  it("in a git worktree the guard denies, its log is shared with the main folder, and doctor sees the hooks", () => {
    const { sh, node, repo } = makeRepo();
    mkdirSync(join(repo, ".git", "hooks"), { recursive: true });
    writeFileSync(join(repo, ".git", "hooks", "pre-commit"), "#!/bin/sh\n", { mode: 0o755 });
    const wt = join(mkdtempSync(join(tmpdir(), "harness-wt-")), "wt");
    sh(["worktree", "add", "-q", wt, "-b", "wt-branch"]);
    const input = JSON.stringify({ tool_input: { command: `git push ${force} origin x` }, cwd: wt });
    const out = execFileSync("node", [join(wt, ".harness", "harness.mjs"), "guard"], { input, encoding: "utf8" });
    assert.equal(JSON.parse(out).hookSpecificOutput.permissionDecision, "deny");
    assert.equal(guardLogPath(wt), guardLogPath(repo));
    assert.ok(!existsSync(join(wt, ".harness", "local")));
    assert.match(node(join(repo, ".harness", "harness.mjs"), ["doctor"]).stdout, /denied 1 \(core\.force-push 1\)/);
    const inWt = spawnSync("node", [join(wt, ".harness", "harness.mjs"), "doctor"], { cwd: wt, encoding: "utf8" }).stdout;
    assert.match(inWt, /ok {4}git hooks installed/);
  });

  it("doctor reports how often the guard stopped the agent, and flags a rule that does it often", () => {
    const { node, repo } = makeRepo();
    const log = guardLogPath(repo);
    mkdirSync(dirname(log), { recursive: true });
    const t = new Date().toISOString();
    const lines = [
      ...Array.from({ length: 10 }, () => ({ t, decision: "ask", tier: "R1", id: "shell.http-write" })),
      { t, decision: "deny", tier: "R2", id: "core.force-push" },
    ];
    writeFileSync(log, `${lines.map((l) => JSON.stringify(l)).join("\n")}\n`);
    const out = node(join(repo, ".harness", "harness.mjs"), ["doctor"]).stdout;
    assert.match(out, /note {2}guard, last 30 days: asked the human 10 time\(s\), denied 1 \(shell\.http-write 10, core\.force-push 1\)/);
    assert.match(out, /WARN {2}guard rule "shell\.http-write": ask 10 times/);
    assert.doesNotMatch(out, /WARN {2}guard rule "core\.force-push"/);
  });
});

describe("containment: the sandbox, a guard that fails closed, counted prompts", () => {
  const settings = JSON.parse(readFileSync(join(root, ".claude", "settings.json"), "utf8"));

  it("reads the sandbox mode from the settings: off, soft, or strict with no way out", () => {
    assert.equal(sandboxMode(undefined), "off");
    assert.equal(sandboxMode({ enabled: false, failIfUnavailable: true, allowUnsandboxedCommands: false }), "off");
    assert.equal(sandboxMode({ enabled: true }), "soft");
    assert.equal(sandboxMode({ enabled: true, allowUnsandboxedCommands: false }), "soft");
    assert.equal(sandboxMode({ enabled: true, failIfUnavailable: true, allowUnsandboxedCommands: false }), "strict");
  });

  it("the sandbox never removes a permission prompt, and the hooks are wired as documented", () => {
    if (settings.sandbox?.enabled) assert.equal(settings.sandbox.autoAllowBashIfSandboxed, false);
    const hook = (event, name) => settings.hooks[event].flatMap((m) => m.hooks).find((h) => h.command.endsWith(` ${name}`));
    assert.equal(hook("PreToolUse", "guard").onFailure, "block");
    // A failing formatter must not stop edits, and measuring must never decide.
    assert.deepEqual(editHookProblems(settings), []);
    assert.equal(hook("PermissionRequest", "observe").onFailure, undefined);
    if (isUpstream) assert.equal(sandboxMode(settings.sandbox), "soft");
  });

  // coding-agent-harness wires its own post-edit; an installed project may wire its own formatter instead.
  const editHookProblems = (s) => {
    const edits = (s.hooks?.PostToolUse ?? []).filter((m) => /Edit|Write/.test(m.matcher ?? "")).flatMap((m) => m.hooks);
    if (!edits.length) return ["no PostToolUse hook runs after edits"];
    return edits.filter((h) => h.onFailure === "block").map((h) => `"${h.command}" blocks edits when it fails`);
  };

  it("accepts a project's own edit hook, and refuses none or one that blocks edits", () => {
    const after = (hooks, matcher = "Edit|Write|MultiEdit") => ({ hooks: { PostToolUse: [{ matcher, hooks }] } });
    assert.deepEqual(editHookProblems(after([{ type: "command", command: "pnpm exec prettier --write" }])), []);
    assert.deepEqual(editHookProblems(after([{ type: "command", command: "node .harness/harness.mjs post-edit" }])), []);
    assert.deepEqual(editHookProblems({ hooks: {} }), ["no PostToolUse hook runs after edits"]);
    assert.deepEqual(editHookProblems(after([{ type: "command", command: "x" }], "Bash")), ["no PostToolUse hook runs after edits"]);
    assert.deepEqual(editHookProblems(after([{ type: "command", command: "fmt", onFailure: "block" }])), ['"fmt" blocks edits when it fails']);
  });

  it("in coding-agent-harness itself, the edit hook is post-edit", (t) => {
    if (!isUpstream) return t.skip("an installed project may use its own edit hook");
    const hook = settings.hooks.PostToolUse.flatMap((m) => m.hooks).find((h) => h.command.endsWith(" post-edit"));
    assert.ok(hook);
    assert.equal(hook.onFailure, undefined);
  });

  it("the guard exits non-zero on input it cannot read, so it never allows silently", () => {
    const res = spawnSync("node", [cli, "guard"], { input: "not json", encoding: "utf8" });
    assert.notEqual(res.status, 0);
    assert.equal(res.stdout, "");
  });

  it("observe logs a prompt without the command, prints nothing and always exits 0", () => {
    const project = mkdtempSync(join(tmpdir(), "harness-observe-"));
    copyHarness(project);
    const observe = (input) => spawnSync("node", [cli, "observe"], { input, encoding: "utf8" });
    const ok = observe(JSON.stringify({ cwd: project, tool_name: "Bash", tool_input: { command: "curl https://x/secret-token-9", dangerouslyDisableSandbox: true } }));
    assert.equal(ok.status, 0);
    assert.equal(ok.stdout, "");
    for (const garbage of ["not json", JSON.stringify({ cwd: "/nonexistent/x" })]) {
      const res = observe(garbage);
      assert.equal(res.status, 0);
      assert.equal(res.stdout, "");
    }
    const text = readFileSync(guardLogPath(project), "utf8");
    assert.ok(!text.includes("secret-token-9"));
    assert.deepEqual(
      text.trim().split("\n").map((l) => JSON.parse(l)).map(({ decision, tool, unsandboxed }) => ({ decision, tool, unsandboxed })),
      [{ decision: "prompt", tool: "Bash", unsandboxed: true }],
    );
  });

  it("counts prompts in the window, and how long we have been measuring", () => {
    const now = Date.parse("2026-12-03T12:00:00Z");
    const ago = (d) => new Date(now - d * 86400000).toISOString();
    const lines = [
      JSON.stringify({ t: ago(40), decision: "deny", id: "core.force-push" }),
      JSON.stringify({ t: ago(35), decision: "prompt", tool: "Bash", unsandboxed: true }),
      JSON.stringify({ t: ago(2), decision: "prompt", tool: "Bash", unsandboxed: true }),
      JSON.stringify({ t: ago(1), decision: "prompt", tool: "Edit", unsandboxed: false }),
      JSON.stringify({ t: ago(1), decision: "ask", id: "shell.http-write" }),
      "garbage",
    ];
    // oldest is the first prompt, not the older guard entry: observe has measured for 35 days, not 40.
    assert.deepEqual(promptStats(lines, { now }), { prompts: 2, unsandboxed: 1, oldest: Date.parse(ago(35)) });
    assert.deepEqual(promptStats([], { now }), { prompts: 0, unsandboxed: 0, oldest: null });
  });

  it("knows which Claude Code versions block on a broken hook", () => {
    assert.equal(claudeCodeVersionOk("2.1.335 (Claude Code)"), true);
    assert.equal(claudeCodeVersionOk("2.1.295"), true);
    assert.equal(claudeCodeVersionOk("2.1.294"), false);
    assert.equal(claudeCodeVersionOk("1.9.999"), false);
    assert.equal(claudeCodeVersionOk("3.0.0"), true);
    assert.equal(claudeCodeVersionOk("unknown"), null);
  });

  describe("end to end", { skip: process.platform === "win32" }, () => {
    const makeProject = ({ stage = "pre-live", sandbox = { enabled: true } } = {}) => {
      const repo = mkdtempSync(join(tmpdir(), "harness-sbx-"));
      execFileSync("git", ["init", "-q", "-b", "main"], { cwd: repo });
      copyHarness(repo);
      mkdirSync(join(repo, ".claude"));
      writeFileSync(join(repo, ".claude", "settings.json"), JSON.stringify({ hooks: {}, sandbox }));
      const p = JSON.parse(readFileSync(join(repo, ".harness", "policy.json"), "utf8"));
      if (stage) p.stage = stage;
      else delete p.stage;
      writeFileSync(join(repo, ".harness", "policy.json"), JSON.stringify(p));
      return repo;
    };
    // A PATH holding only node, git and the fake programs given: the real claude, bwrap and socat stay out of sight.
    const fakePath = (programs) => {
      const bin = mkdtempSync(join(tmpdir(), "harness-bin-"));
      symlinkSync(process.execPath, join(bin, "node"));
      symlinkSync(execFileSync("sh", ["-c", "command -v git"], { encoding: "utf8" }).trim(), join(bin, "git"));
      for (const [name, script] of Object.entries(programs)) writeFileSync(join(bin, name), `#!/bin/sh\n${script}\n`, { mode: 0o755 });
      return bin;
    };
    const runCli = (repo, args, programs = {}) =>
      spawnSync(process.execPath, [join(repo, ".harness", "harness.mjs"), ...args], { cwd: repo, encoding: "utf8", env: { ...process.env, PATH: fakePath(programs) } });
    const writeLog = (repo, entries) => {
      const log = guardLogPath(repo);
      mkdirSync(dirname(log), { recursive: true });
      writeFileSync(log, `${entries.map((e) => JSON.stringify(e)).join("\n")}\n`);
    };

    it("doctor reports the sandbox mode from the settings, and a local override", () => {
      const strict = makeProject({ sandbox: { enabled: true, failIfUnavailable: true, allowUnsandboxedCommands: false } });
      assert.match(runCli(strict, ["doctor"]).stdout, /note {2}sandbox \(\.claude\/settings\.json\): strict/);
      assert.match(runCli(makeProject({ sandbox: { enabled: false } }), ["doctor"]).stdout, /note {2}sandbox \(\.claude\/settings\.json\): off/);
      const repo = makeProject();
      assert.match(runCli(repo, ["doctor"]).stdout, /note {2}sandbox \(\.claude\/settings\.json\): soft/);
      assert.doesNotMatch(runCli(repo, ["doctor"]).stdout, /settings\.local\.json overrides/);

      // Inside the sandbox a missing protected file is a /dev/null device: doctor treats it as absent, not as a crash.
      symlinkSync("/dev/null", join(repo, ".claude", "settings.local.json"));
      const sandboxed = runCli(repo, ["doctor"]);
      assert.doesNotMatch(sandboxed.stderr, /EACCES|coding-agent-harness:/);
      assert.doesNotMatch(sandboxed.stdout, /settings\.local\.json overrides/);
      rmSync(join(repo, ".claude", "settings.local.json"));

      // Only the .claude settings are lenient: a core.json that is a device fails instead of running without the core.
      const deviceCore = makeProject();
      rmSync(join(deviceCore, ".harness", "core.json"));
      symlinkSync("/dev/null", join(deviceCore, ".harness", "core.json"));
      const broken = runCli(deviceCore, ["doctor"]);
      assert.notEqual(broken.status, 0);
      assert.match(broken.stderr, /coding-agent-harness:/);

      // A local switch-off on one machine is reported, not hidden.
      writeFileSync(join(repo, ".claude", "settings.local.json"), JSON.stringify({ sandbox: { enabled: false } }));
      assert.match(runCli(repo, ["doctor"]).stdout, /note {2}\.claude\/settings\.local\.json overrides the sandbox on this machine \(enabled\)/);
    });

    it("doctor warns about an old Claude Code and missing sandbox packages, only where Claude Code is installed", () => {
      const repo = makeProject();
      const old = runCli(repo, ["doctor"], { claude: 'echo "2.1.200 (Claude Code)"' }).stdout;
      assert.match(old, /WARN {2}Claude Code is 2\.1\.295 or later/);
      if (process.platform === "linux") assert.match(old, /WARN {2}the sandbox can run \(bubblewrap and socat installed\) — .*sudo apt-get install bubblewrap socat/);
      const good = runCli(repo, ["doctor"], { claude: 'echo "2.1.335 (Claude Code)"', bwrap: "", socat: "" }).stdout;
      assert.match(good, /ok {4}Claude Code is 2\.1\.295 or later/);
      if (process.platform === "linux") assert.match(good, /ok {4}the sandbox can run/);
      // No Claude Code here (as in CI): neither check runs.
      const ci = runCli(repo, ["doctor"]).stdout;
      assert.doesNotMatch(ci, /Claude Code is|the sandbox can run/);
    });

    it("doctor proposes strict post-live after two quiet weeks, and not pre-live or after a sandbox escape", () => {
      const t = (d) => new Date(Date.now() - d * 86400000).toISOString();
      const quiet = [{ t: t(20), decision: "prompt", tool: "Edit", unsandboxed: false }, { t: t(1), decision: "prompt", tool: "Edit", unsandboxed: false }];
      const strictNote = /a strict sandbox \(allowUnsandboxedCommands false, failIfUnavailable true\) may cost no interruptions/;

      const post = makeProject({ stage: null });
      writeLog(post, quiet);
      const out = runCli(post, ["doctor"]).stdout;
      assert.match(out, /note {2}permission prompts, last 30 days: 2, of which 0 to run outside the sandbox/);
      assert.match(out, strictNote);

      const pre = makeProject({ stage: "pre-live" });
      writeLog(pre, quiet);
      assert.doesNotMatch(runCli(pre, ["doctor"]).stdout, strictNote);

      const escaped = makeProject({ stage: null });
      writeLog(escaped, [...quiet, { t: t(3), decision: "prompt", tool: "Bash", unsandboxed: true }]);
      assert.doesNotMatch(runCli(escaped, ["doctor"]).stdout, strictNote);

      const fresh = makeProject({ stage: null });
      writeLog(fresh, [{ t: t(2), decision: "prompt", tool: "Edit", unsandboxed: false }]);
      assert.doesNotMatch(runCli(fresh, ["doctor"]).stdout, strictNote);

      // Just upgraded: an old guard log, but observe has only measured for a day.
      const upgraded = makeProject({ stage: null });
      writeLog(upgraded, [{ t: t(20), decision: "deny", id: "core.force-push" }, { t: t(1), decision: "prompt", tool: "Edit", unsandboxed: false }]);
      assert.doesNotMatch(runCli(upgraded, ["doctor"]).stdout, strictNote);
    });
  });
});

// These tests are an upstream part: every update overwrites them, so they must pass unchanged in a project that has
// its own rules, its own language, its own edit hook and no template/.
// The suite runs a copy of itself in such a project; HARNESS_NESTED stops that copy from doing the same.
describe("the self-tests run unchanged in an installed project", () => {
  // A skip on each test (not on the describe) shows in the skipped count, so a leaked HARNESS_NESTED is visible.
  const skip = process.platform === "win32" ? "not on Windows" : process.env.HARNESS_NESTED === "1" ? "this is the nested copy (HARNESS_NESTED=1)" : false;
  const makeInstalled = () => {
    const project = join(mkdtempSync(join(tmpdir(), "harness-installed-")), "project");
    const sh = (args, cwd = project) => execFileSync("git", args, { cwd, encoding: "utf8" });
    mkdirSync(project);
    // The upstream parts only: no template/, no recipes, no decisions, no coding-agent-harness AGENTS.md.
    cpSync(join(root, ".harness"), join(project, ".harness"), { recursive: true, filter: (src) => !src.startsWith(join(root, ".harness", "local")) });
    for (const d of ["RISK", "IMPROVING", "WRITING", "AGENT_RUNTIMES", "INSTALL"]) {
      cpSync(join(root, "docs", `${d}.md`), join(project, "docs", `${d}.md`));
    }
    for (const d of ["skills", "agents"]) cpSync(join(root, ".claude", d), join(project, ".claude", d), { recursive: true });
    // Its own formatter instead of post-edit.
    const settings = JSON.parse(readFileSync(join(root, ".claude", "settings.json"), "utf8"));
    settings.hooks.PostToolUse = [{ matcher: "Edit|Write|MultiEdit", hooks: [{ type: "command", command: "pnpm exec prettier --write" }] }];
    writeFileSync(join(project, ".claude", "settings.json"), JSON.stringify(settings, null, 2));
    // Its own rules, in its own language, and a disabled core rule.
    const p = JSON.parse(fixturePolicyText);
    p.rules = [{ id: "p.readme", glob: ["README.md"], tier: "R2", why: "il README è il contratto pubblico" }];
    p.commands = [{ id: "p.wipe", pattern: "wipe-db\\s+--all\\b", tier: "R2", why: "cancella tutto" }];
    p.disable = [{ id: "core.decision", why: "nessuna decisione registrata" }];
    writeFileSync(join(project, ".harness", "policy.json"), JSON.stringify(p, null, 2));
    writeFileSync(
      join(project, ".harness", "cases.json"),
      JSON.stringify({
        cases: [
          { rule: "p.readme", path: "README.md", added: ["x"], expect: "R2" },
          { rule: "p.readme", path: "docs/guida.md", added: ["x"], expect: "R0" },
          { rule: "p.wipe", command: "wipe-db --all", expect: "deny" },
          { rule: "p.wipe", command: "wipe-db --dry-run", expect: "allow" },
        ],
      }),
    );
    writeFileSync(join(project, "AGENTS.md"), "# Progetto\n\n- Il guard nega R2.\n");
    writeFileSync(join(project, "README.md"), "x\n");
    sh(["init", "-q", "-b", "main"]);
    sh(["config", "user.email", "test@example.com"]);
    sh(["config", "user.name", "test"]);
    sh(["add", "."]);
    sh(["commit", "-q", "-m", "installed"]);
    return { project, sh };
  };
  // Without NODE_TEST_CONTEXT, which would make the copy report to this runner instead of running for real.
  const nestedEnv = { ...without(process.env, "NODE_TEST_CONTEXT"), HARNESS_NESTED: "1" };
  const selfTests = (cwd) =>
    spawnSync("node", ["--test", "--test-reporter=dot", ".harness/test/harness.test.mjs"], { cwd, encoding: "utf8", env: nestedEnv });

  it("checks the project's own agent docs: a sentence that contradicts the guard fails the copy", { skip }, () => {
    const { project } = makeInstalled();
    writeFileSync(join(project, "AGENTS.md"), "# Project\n\n- Ask before R1 commands.\n");
    const res = selfTests(project);
    assert.notEqual(res.status, 0);
    assert.match(res.stdout, /AGENTS\.md:3/);
  });

  it("passes from a pre-push hook in a worktree, where git points GIT_DIR and GIT_INDEX_FILE at the project", { skip }, () => {
    const { project, sh } = makeInstalled();
    const remote = join(dirname(project), "remote.git");
    sh(["init", "-q", "--bare", remote]);
    sh(["remote", "add", "origin", remote]);
    // git sets some of these for hooks and not others, depending on the version: export them all, as the worst case.
    const hook = [
      "#!/bin/sh",
      'export GIT_DIR="$(git rev-parse --absolute-git-dir)" GIT_INDEX_FILE="$(git rev-parse --absolute-git-dir)/index"',
      'export GIT_WORK_TREE="$(pwd)" GIT_COMMON_DIR="$(git rev-parse --git-common-dir)"',
      'HARNESS_NESTED=1 node --test --test-reporter=spec .harness/test/harness.test.mjs > "$(git rev-parse --git-common-dir)/../selftest.log" 2>&1',
      "",
    ].join("\n");
    writeFileSync(join(project, ".git", "hooks", "pre-push"), hook, { mode: 0o755 });
    const wt = join(dirname(project), "wt");
    sh(["worktree", "add", "-q", wt, "-b", "feature"]);
    const before = sh(["log", "--format=%H", "-1", "main"]);
    const push = spawnSync("git", ["push", "-q", "origin", "feature"], { cwd: wt, encoding: "utf8", env: nestedEnv });
    const log = readFileSync(join(project, "selftest.log"), "utf8");
    assert.equal(push.status, 0, log.slice(-3000));
    // The copy really ran: its own summary, with every test passed.
    assert.match(log, /ℹ pass \d{3,}/);
    assert.match(log, /ℹ fail 0/);
    // The throwaway repositories did not commit into the project.
    assert.equal(sh(["log", "--format=%H", "-1", "main"]), before);
    assert.equal(sh(["status", "--porcelain", "--untracked-files=no"]), "");
  });
});

describe("update", () => {
  it("compares versions by number, not as text", () => {
    assert.ok(compareVersions("0.12.0", "0.11.1") > 0);
    assert.ok(compareVersions("0.10.0", "0.9.0") > 0);
    assert.equal(compareVersions("1.0", "1.0.0"), 0);
    assert.ok(compareVersions("0.11.1", "0.11.10") < 0);
  });

  it("shows only the changelog sections newer than the installed version", () => {
    const md = "# Changelog\n\n## 0.12.0 — x\n\nnew\n\n## 0.11.1\n\nfirst\n";
    assert.match(changelogSince(md, "0.11.1"), /## 0\.12\.0[\s\S]*new/);
    assert.doesNotMatch(changelogSince(md, "0.11.1"), /first/);
    assert.equal(changelogSince(md, "0.12.0"), "");
  });

  it("replaces the CLI, core and tests, lists adaptable parts for review, and never touches the project's own files", () => {
    const local = [".harness/harness.mjs", ".harness/policy.json", ".harness/cases.json", ".harness/test/old.test.mjs", ".claude/skills/mine/SKILL.md", "docs/RISK.md", "docs/STATUS.md"];
    const upstream = [".harness/harness.mjs", ".harness/policy.json", ".harness/test/new.test.mjs", ".claude/skills/plan-work/SKILL.md", "docs/RISK.md", "docs/STATUS.md", "README.md"];
    const plan = updatePlan(local, upstream, () => false);
    const at = (p) => plan.find((x) => x.path === p);
    assert.deepEqual(at(".harness/harness.mjs"), { path: ".harness/harness.mjs", part: "replace", state: "changed" });
    assert.deepEqual(at(".harness/test/new.test.mjs"), { path: ".harness/test/new.test.mjs", part: "replace", state: "new" });
    assert.deepEqual(at(".harness/test/old.test.mjs"), { path: ".harness/test/old.test.mjs", part: "replace", state: "removed" });
    assert.deepEqual(at(".claude/skills/plan-work/SKILL.md"), { path: ".claude/skills/plan-work/SKILL.md", part: "review", state: "new" });
    assert.equal(at("docs/RISK.md").part, "review");
    // Innocent: the project's policy, cases, living docs and its own skill are never in the plan.
    for (const p of [".harness/policy.json", ".harness/cases.json", "docs/STATUS.md", ".claude/skills/mine/SKILL.md", "README.md"]) assert.equal(at(p), undefined, p);
    // Unchanged files are left out.
    assert.deepEqual(updatePlan(local, upstream, () => true).map((x) => x.state), ["new", "new", "removed"]);
  });

  it("fetches upstream, refuses on main, then replaces only the upstream parts on a branch", { skip: process.platform === "win32" && "not on Windows" }, () => {
    const g = (cwd, ...a) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", ...a], { cwd, encoding: "utf8" });
    const upstream = mkdtempSync(join(tmpdir(), "harness-upstream-"));
    g(upstream, "init", "-q", "-b", "main");
    copyHarness(upstream);
    writeFileSync(join(upstream, ".harness", "VERSION"), "9.9.9\n");
    writeFileSync(join(upstream, ".harness", "core.json"), `${readFileSync(join(upstream, ".harness", "core.json"), "utf8")}\n`);
    writeFileSync(join(upstream, ".harness", "test", "new.test.mjs"), "// new\n");
    writeFileSync(join(upstream, ".harness", "policy.json"), "{}\n");
    writeFileSync(join(upstream, "CHANGELOG.md"), "# Changelog\n\n## 9.9.9\n\nthe future\n\n## 0.0.1\n\nthe past\n");
    mkdirSync(join(upstream, "docs"));
    writeFileSync(join(upstream, "docs", "RISK.md"), "upstream process\n");
    g(upstream, "add", "-A");
    g(upstream, "commit", "-qm", "upstream");

    const project = mkdtempSync(join(tmpdir(), "harness-project-"));
    g(project, "init", "-q", "-b", "main");
    copyHarness(project);
    const policyBefore = readFileSync(join(project, ".harness", "policy.json"), "utf8");
    writeFileSync(join(project, ".harness", "VERSION"), "0.0.1\n");
    writeFileSync(join(project, ".harness", "test", "old.test.mjs"), "// old\n");
    mkdirSync(join(project, "docs"));
    writeFileSync(join(project, "docs", "RISK.md"), "our adapted process\n");
    g(project, "add", "-A");
    g(project, "commit", "-qm", "project");
    const run = (...a) => spawnSync(process.execPath, [join(project, ".harness", "harness.mjs"), "update", "--from", upstream, ...a], { cwd: project, encoding: "utf8" });

    const report = run();
    assert.equal(report.status, 0, report.stderr);
    assert.match(report.stdout, /0\.0\.1 → 9\.9\.9/);
    assert.match(report.stdout, /the future/);
    assert.doesNotMatch(report.stdout, /the past/);
    assert.match(report.stdout, /changed\s+\.harness\/core\.json/);
    assert.match(report.stdout, /removed\s+\.harness\/test\/old\.test\.mjs/);
    assert.match(report.stdout, /changed\s+docs\/RISK\.md/);
    assert.doesNotMatch(report.stdout, /policy\.json/);
    assert.equal(readFileSync(join(project, ".harness", "VERSION"), "utf8"), "0.0.1\n", "a report changes nothing");

    const onMain = run("--apply");
    assert.equal(onMain.status, 1);
    assert.match(onMain.stderr, /git switch -c harness\/update-v9\.9\.9/);

    g(project, "switch", "-q", "-c", "harness/update-v9.9.9");
    const applied = run("--apply");
    assert.equal(applied.status, 0, applied.stderr);
    assert.equal(readFileSync(join(project, ".harness", "VERSION"), "utf8"), "9.9.9\n");
    assert.ok(existsSync(join(project, ".harness", "test", "new.test.mjs")));
    assert.ok(!existsSync(join(project, ".harness", "test", "old.test.mjs")));
    // Innocent: the project's policy and its adapted process are untouched.
    assert.equal(readFileSync(join(project, ".harness", "policy.json"), "utf8"), policyBefore);
    assert.equal(readFileSync(join(project, "docs", "RISK.md"), "utf8"), "our adapted process\n");

    assert.match(run().stdout, /changed\s+docs\/RISK\.md/, "the reviewed part is still listed until merged");
  });
});
