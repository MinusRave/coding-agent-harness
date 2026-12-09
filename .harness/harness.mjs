#!/usr/bin/env node
// coding-agent-harness CLI. Zero dependencies, Node >= 20.
//
//   classify   score a diff on the reversibility tiers (R0..R3) from .harness/policy.json
//   guard      Claude Code PreToolUse hook: deny R3 shell commands, ask for `ask` rules; logs each deny/ask locally
//   observe    Claude Code PermissionRequest hook: counts the prompts the human sees (never decides)
//   post-edit  Claude Code PostToolUse hook: format and lint the edited file
//   check      run the project's policy cases (.harness/cases.json), then its full check command
//   doctor     report what the harness promises but cannot enforce by itself (findings due, placeholders, hooks)
//   wait-ci    wait until a PR's CI is green (no checks yet = pending, never green); exit 0 only then
//   sandbox    write policy.sandbox into .claude/settings.json (--write), or check that they match
//   update     fetch the latest coding-agent-harness, show what changed, replace the CLI, core and tests (--apply)
//
// The policy is .harness/core.json (coding-agent-harness's, stack-neutral) plus .harness/policy.json (the project's).
// See docs/RISK.md, docs/IMPROVING.md and docs/policy-recipes/.

import { execFileSync, spawnSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { delimiter, dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const TIERS = ["R0", "R1", "R2", "R3"];

export function maxTier(a, b) {
  return TIERS.indexOf(a) >= TIERS.indexOf(b) ? a : b;
}

export function globToRegExp(glob) {
  let re = "";
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === "*") {
      if (glob[i + 1] === "*") {
        i++;
        if (glob[i + 1] === "/") {
          i++;
          re += "(?:.*/)?";
        } else {
          re += ".*";
        }
      } else {
        re += "[^/]*";
      }
    } else if (c === "?") {
      re += "[^/]";
    } else if (c === "[" && glob.indexOf("]", i) > i) {
      const end = glob.indexOf("]", i);
      re += glob.slice(i, end + 1);
      i = end;
    } else if ("\\^$+.()|{}[]".includes(c)) {
      re += "\\" + c;
    } else {
      re += c;
    }
  }
  return new RegExp("^" + re + "$");
}

export function matchesGlob(globs, path) {
  return [].concat(globs).some((g) => globToRegExp(g).test(path));
}

export function findRoot(start = process.cwd()) {
  let dir = resolve(start);
  while (!existsSync(join(dir, ".harness", "policy.json"))) {
    const parent = resolve(dir, "..");
    if (parent === dir) throw new Error("No .harness/policy.json found in this directory or its parents.");
    dir = parent;
  }
  return dir;
}

// ---------- policy ----------
// The effective policy is coding-agent-harness's stack-neutral core (.harness/core.json, replaced by updates) plus the
// project's own policy (.harness/policy.json, never touched by updates), minus the core rules it disables.

const mergeLists = (a = [], b = []) => [...new Set([...a, ...b])];
// A copy without some keys (instead of destructuring into unused variables, which a project's lint flags).
const omit = (o, ...keys) => Object.fromEntries(Object.entries(o).filter(([k]) => !keys.includes(k)));

// A folder a recursive delete may remove must be a plain relative name: "" or "/" would allow deleting everything.
function checkGeneratedDirs(dirs) {
  for (const d of dirs) {
    if (typeof d !== "string" || !d.trim() || /^[/~]|(^|\/)\.\.?(\/|$)|\s/.test(d)) {
      throw new Error(`guard.generatedDirs has "${d}": use plain relative folder names such as "dist" or "node_modules".`);
    }
  }
  return dirs;
}

// A project is pre-live (no real users, money, data or outside consumers yet) or post-live. No stage = post-live.
export const STAGES = ["pre-live", "post-live"];

function checkStage(stage) {
  if (stage !== undefined && !STAGES.includes(stage)) throw new Error(`policy.json has stage "${stage}": use "pre-live" or "post-live".`);
}

// Claude Code's sandbox, generated from policy.sandbox into .claude/settings.json (`harness.mjs sandbox --write`).
// off: none. soft: writes stay in the project, network only to the allowed domains, and a command that has to leave
// the sandbox asks. strict: no way out, and Claude Code will not start where the sandbox cannot run.
export const SANDBOX_MODES = ["off", "soft", "strict"];
// A host name: labels of letters, digits and inner hyphens, a letter-only last label (so no IP address), and a
// wildcard only above a registrable name (`*.github.com`, never `*.com` or `*.co.uk`).
const LABEL = "[a-z0-9](?:[a-z0-9-]*[a-z0-9])?";
const HOST = new RegExp(`^(?:${LABEL}\\.)+[a-z]{2,63}$`, "i");

export function domainProblem(d) {
  if (typeof d !== "string" || !HOST.test(d.replace(/^\*\./, ""))) return 'use a host name such as "pypi.org" or "*.github.com"';
  if (d.startsWith("*.")) {
    const labels = d.slice(2).split(".");
    if (labels.length < 2 || (labels.length === 2 && labels[1].length === 2 && labels[0].length <= 3)) {
      return "a wildcard this wide lets commands reach anyone's site: name the hosts";
    }
  }
  return null;
}

function checkSandbox(sandbox) {
  if (sandbox === undefined) return sandbox;
  if (sandbox.mode !== undefined && !SANDBOX_MODES.includes(sandbox.mode)) {
    throw new Error(`policy.json has sandbox.mode "${sandbox.mode}": use "off", "soft" or "strict".`);
  }
  if (sandbox.allowedDomains !== undefined && !Array.isArray(sandbox.allowedDomains)) throw new Error("sandbox.allowedDomains must be a list of host names.");
  for (const d of sandbox.allowedDomains ?? []) {
    const problem = domainProblem(d);
    if (problem) throw new Error(`sandbox.allowedDomains has "${d}": ${problem}.`);
  }
  return sandbox;
}

// Sentences in the agent docs that contradict the configuration: a doc saying R2
// commands ask, or that the guard makes the agent ask before merging, makes a careful agent ask when it need not.
// The core ships English patterns; a project adds its own language. Each pattern proves itself: its `fires`
// examples must match and its `innocent` ones must not, or the policy does not load.
export const INSTRUCTION_CHECKS = ["r2Asks", "guardMakesAsk"];

const instructionHit = (p, text) => new RegExp(p.pattern, "i").test(text) && !(p.unless && new RegExp(p.unless, "i").test(text));

function checkInstructionChecks(checks) {
  if (checks === undefined) return checks;
  if (typeof checks !== "object" || Array.isArray(checks)) throw new Error(`instructionChecks must be an object with the keys ${INSTRUCTION_CHECKS.join(", ")}.`);
  for (const [name, patterns] of Object.entries(checks)) {
    if (name === "$comment") continue;
    if (!INSTRUCTION_CHECKS.includes(name)) throw new Error(`instructionChecks has "${name}": use ${INSTRUCTION_CHECKS.join(" or ")}.`);
    if (!Array.isArray(patterns)) throw new Error(`instructionChecks.${name} must be a list of patterns.`);
    for (const p of patterns) {
      const where = `instructionChecks.${name} pattern "${p?.pattern}"`;
      if (typeof p?.pattern !== "string" || !p.pattern) throw new Error(`${where}: give the pattern as a non-empty string.`);
      if (p.unless !== undefined && (typeof p.unless !== "string" || !p.unless)) throw new Error(`${where}: give "unless" as a non-empty string.`);
      for (const key of ["pattern", "unless"].filter((k) => p[k] !== undefined)) {
        try {
          new RegExp(p[key], "i");
        } catch (e) {
          throw new Error(`${where}: ${key} is not a valid regular expression (${e.message}).`);
        }
      }
      for (const key of ["fires", "innocent"]) {
        if (!Array.isArray(p[key]) || !p[key].length) throw new Error(`${where} needs at least one "${key}" example: a pattern comes with a sentence it catches and one it must not.`);
      }
      for (const s of p.fires) if (!instructionHit(p, s)) throw new Error(`${where} does not match its "fires" example "${s}".`);
      for (const s of p.innocent) if (instructionHit(p, s)) throw new Error(`${where} matches its "innocent" example "${s}".`);
    }
  }
  return checks;
}

// The lines that one instruction check catches, from [{where, text}].
export function instructionConflicts(lines, patterns = []) {
  return lines.filter((l) => patterns.some((p) => instructionHit(p, l.text)));
}

// Whether the project's stage actually relaxes anything: only with a core that defines stages.
export function stageApplies(policy) {
  return Boolean(policy.stage && Object.keys(policy.stages?.[policy.stage]?.relax ?? {}).length);
}

// The tier whose requirements a change must meet. Pre-live, R2 meets R1's (the agent merges on green CI), unless an
// R2 reason comes from a protected rule: the harness and secrets stay R2 in every stage, so an agent can never
// loosen its own guard and merge that alone. R3 is never relaxed.
export function requirementsTier({ tier, reasons }, policy) {
  const relaxTo = policy.stages?.[policy.stage ?? "post-live"]?.relax?.[tier];
  if (!relaxTo) return tier;
  const locked = new Set(policy.protected ?? []);
  const lockedHit = reasons.some((r) => r.tier === tier && r.id && locked.has(r.id));
  return lockedHit ? tier : relaxTo;
}

export function effectivePolicy(core, project) {
  // Without the core the project would run with no core rules at all: refuse instead.
  if (!core) throw new Error(".harness/core.json is missing: restore it (node .harness/harness.mjs update).");
  const coreIds = new Set([...(core.rules ?? []), ...(core.commands ?? []), ...(core.hints ?? [])].map((r) => r.id));
  const locked = new Set(core.protected ?? []);
  const disabled = new Set();
  for (const d of project.disable ?? []) {
    if (!d?.id || !coreIds.has(d.id)) throw new Error(`policy.json disables "${d?.id}", which is not a core rule id (see .harness/core.json).`);
    if (locked.has(d.id)) throw new Error(`policy.json disables "${d.id}", which protects the harness itself and cannot be disabled.`);
    if (!d.why || !String(d.why).trim()) throw new Error(`policy.json disables "${d.id}" without a "why": say why the project does not need it.`);
    disabled.add(d.id);
  }
  const { rules: coreRules = [], commands: coreCommands = [], guard: coreGuard = {}, ...coreSettings } = omit(core, "$comment", "protected");
  const { rules = [], commands = [], guard = {}, ...projectSettings } = project;
  checkStage(projectSettings.stage);
  checkSandbox(projectSettings.sandbox);
  checkInstructionChecks(coreSettings.instructionChecks);
  checkInstructionChecks(projectSettings.instructionChecks);
  return {
    ...coreSettings,
    ...projectSettings,
    protected: [...locked],
    // The project picks its stage; what each stage relaxes is the core's, so a project cannot invent a looser one.
    stages: coreSettings.stages,
    // Merged per tier: a project that changes one tier keeps the core's requirements for the others.
    tiers: { ...coreSettings.tiers, ...projectSettings.tiers },
    // The project picks the mode; its domains add to the core's.
    sandbox: checkSandbox({
      ...coreSettings.sandbox,
      ...projectSettings.sandbox,
      allowedDomains: mergeLists(coreSettings.sandbox?.allowedDomains, projectSettings.sandbox?.allowedDomains),
    }),
    // The project's patterns (its own language) add to the core's English ones.
    instructionChecks: Object.fromEntries(
      INSTRUCTION_CHECKS.map((k) => [k, [...(coreSettings.instructionChecks?.[k] ?? []), ...(projectSettings.instructionChecks?.[k] ?? [])]]),
    ),
    guard: {
      ...coreGuard,
      ...guard,
      heredocPrograms: mergeLists(coreGuard.heredocPrograms, guard.heredocPrograms),
      runners: mergeLists(coreGuard.runners, guard.runners),
      generatedDirs: checkGeneratedDirs(mergeLists(coreGuard.generatedDirs, guard.generatedDirs)),
    },
    rules: [...coreRules.filter((r) => !disabled.has(r.id)), ...rules],
    commands: [...coreCommands.filter((r) => !disabled.has(r.id)), ...commands],
    hints: [...(coreSettings.hints ?? []).filter((h) => !disabled.has(h.id)), ...(projectSettings.hints ?? [])],
  };
}

// Inside Claude Code's sandbox a protected file that does not exist (such as .claude/settings.local.json) shows up as
// a /dev/null device that cannot be opened. Only the .claude settings reads pass placeholderIsAbsent: policy, core and
// cases stay strict, so a core.json turned into a device or a directory fails instead of silently dropping the core.
function readJson(path, { placeholderIsAbsent = false } = {}) {
  if (!existsSync(path)) return null;
  if (placeholderIsAbsent && !statSync(path).isFile()) return null;
  return JSON.parse(readFileSync(path, "utf8"));
}

export function loadPolicyFiles(root) {
  const project = readJson(join(root, ".harness", "policy.json"));
  if (!project) throw new Error("No .harness/policy.json found.");
  return { core: readJson(join(root, ".harness", "core.json")), project };
}

export function loadPolicy(root) {
  const { core, project } = loadPolicyFiles(root);
  return effectivePolicy(core, project);
}

// Parses `git diff` output into files with their added and removed lines.
export function parseUnifiedDiff(text) {
  const files = [];
  let current = null;
  let inHunk = false;
  for (const line of text.split("\n")) {
    if (line.startsWith("diff --git ")) {
      const m = line.match(/ b\/(.*)$/);
      current = { path: m ? m[1] : "", added: [], removed: [], deleted: false };
      files.push(current);
      inHunk = false;
      continue;
    }
    if (!current) continue;
    if (line.startsWith("@@")) inHunk = true;
    else if (!inHunk) {
      if (line.startsWith("deleted file mode")) current.deleted = true;
    } else if (line.startsWith("+")) current.added.push(line.slice(1));
    else if (line.startsWith("-")) current.removed.push(line.slice(1));
  }
  return files;
}

// Applies the policy rules to parsed diff files. Returns the highest tier and every reason.
// One file rule against one changed file: the reason if it fires, null otherwise.
export function fileRuleHit(rule, file) {
  if (!matchesGlob(rule.glob, file.path)) return null;
  if (rule.exclude && matchesGlob(rule.exclude, file.path)) return null;
  if (rule.on === "deleted" && !file.deleted) return null;
  const changed = [...(file.added ?? []), ...(file.removed ?? [])].filter((l) => l.trim() !== "");
  // `unless`: the rule does not apply when every changed line matches it (e.g. a pure version bump).
  if (rule.unless) {
    const re = new RegExp(rule.unless, rule.flags ?? "");
    if (changed.length > 0 && changed.every((l) => re.test(l))) return null;
  }
  // `onlyIf`: the rule applies only when every changed line matches it.
  if (rule.onlyIf) {
    const re = new RegExp(rule.onlyIf, rule.flags ?? "");
    if (changed.length === 0 || !changed.every((l) => re.test(l))) return null;
  }
  const base = { tier: rule.tier, path: file.path, why: rule.why, ...(rule.id ? { id: rule.id } : {}), ...("motive" in rule ? { motive: rule.motive } : {}) };
  if (!rule.pattern) return base;
  const re = new RegExp(rule.pattern, rule.flags ?? "");
  const hit = (rule.lines === "removed" ? file.removed : file.added)?.find((l) => re.test(l));
  return hit === undefined ? null : { ...base, line: hit.trim().slice(0, 160) };
}

export function classify(files, policy) {
  const reasons = [];
  for (const file of files) {
    for (const rule of policy.rules ?? []) {
      const hit = fileRuleHit(rule, file);
      if (hit) reasons.push(hit);
    }
  }
  const tier = reasons.reduce((t, r) => maxTier(t, r.tier), policy.defaultTier ?? "R0");
  const stage = stageApplies(policy) ? policy.stage : "post-live";
  return { tier, reasons, stage, requires: requirementsTier({ tier, reasons }, policy), hints: classifierHints(files, reasons, policy) };
}

// Hints: code that looks like it moves money or changes access, in a file no R2+ rule
// covered. They never change the tier: they ask whether a project rule is missing, in the CI summary.
export function classifierHints(files, reasons, policy) {
  const covered = new Set(reasons.filter((r) => maxTier(r.tier, "R2") === r.tier).map((r) => r.path));
  const hints = [];
  for (const hint of policy.hints ?? []) {
    for (const file of files) {
      if (covered.has(file.path) || file.deleted || !matchesGlob(hint.glob ?? ["**"], file.path)) continue;
      if (hint.exclude && matchesGlob(hint.exclude, file.path)) continue;
      const re = new RegExp(hint.pattern, hint.flags ?? "");
      const line = file.added.find((l) => re.test(l));
      if (line !== undefined) hints.push({ id: hint.id, path: file.path, why: hint.why, line: line.trim().slice(0, 120) });
    }
  }
  return hints;
}

// A PR at R2 or above must explain how to undo it (or why it cannot be undone).
export function rollbackSection(body) {
  return prSection(body, "rollback");
}

// The text under a `## <title>` heading of the PR description, without HTML comments (the template's hints).
export function prSection(body, title) {
  const lines = (body ?? "").split("\n");
  const start = lines.findIndex((l) => new RegExp(`^#{2,3}\\s+${title}\\b`, "i").test(l));
  if (start === -1) return "";
  const rest = [];
  for (const l of lines.slice(start + 1)) {
    if (/^#{1,3}\s/.test(l)) break;
    rest.push(l);
  }
  return rest
    .join("\n")
    .replace(/<!--[\s\S]*?-->/g, "")
    .trim();
}

// What the PR description must contain for its tier. The agent writes it; the human's approval is the merge.
// The plan is a "## Plan" section of the PR description (`plans: "pr"`, the default) or a link to the folder in
// `plans`. A missing plan or decision is a warning by default (`references.mode: "warn"`); "fail" makes it a problem.
// The risks a change carries, in plain words: one per R2 or R3 rule that fired, grouped by the rule's "motive".
// A rule with "motive": null (a decision record) goes with whatever it decides and is not counted.
export function riskMotives(reasons = []) {
  const motives = new Set();
  for (const r of reasons) {
    if (r.tier !== "R2" && r.tier !== "R3") continue;
    if (r.motive === null) continue;
    motives.add(r.motive ?? r.why);
  }
  return [...motives];
}

export function enforce({ tier, requires = tier, reasons = [] }, { prBody, policy }) {
  const problems = [];
  const warnings = [];
  if (prBody === undefined) return { problems, warnings };
  // One risk per pull request, so the human can check it on its own. If two really cannot be separated, the
  // description says why.
  const motives = riskMotives(reasons);
  if (motives.length > 1 && prSection(prBody, "why together").length < 20) {
    problems.push(
      `This change mixes things that are hard to undo: ${motives.join(", ")}. Split it into one pull request for each, so each can be checked on its own. If they really cannot be separated, explain why under a "## Why together" heading in the description.`,
    );
  }
  const required = policy.tiers?.[requires]?.requires ?? [];
  if (required.includes("rollback-plan") && rollbackSection(prBody).length < 20) {
    problems.push(`This change is hard to undo (${tier}). The description needs a "## Rollback" section that says how to undo it and how long that takes.`);
  }
  const plans = policy.plans ?? "pr";
  const paths = { decisions: ["docs/decisions/"], ...(policy.references?.paths ?? {}) };
  const cites = (list) => [].concat(list).some((p) => prBody.includes(p));
  const hasPlan = plans === "pr" ? prSection(prBody, "plan").length >= 20 : cites(plans);
  const missing = [];
  if (required.includes("plan") && !hasPlan) missing.push(plans === "pr" ? 'a filled "## Plan" section' : `a plan (${[].concat(plans).join(" or ")})`);
  if (required.includes("decision") && !cites(paths.decisions)) missing.push(`a decision (${paths.decisions.join(" or ")})`);
  if (missing.length > 0) {
    const msg = `${tier}: the PR description should link ${missing.join(" and ")}.`;
    (policy.references?.mode === "fail" ? problems : warnings).push(msg);
  }
  return { problems, warnings };
}

// ---------- command guard ----------
// Commands are split into segments (`;`, `&&`, `||`, `|`, `&`, newlines) outside quotes and substitutions. Rules
// match the START of a segment, after env assignments, wrappers like sudo, a program's directory and git's global
// options. Nested commands are analysed too: `sh -c "…"`, `eval`, `$(…)`, backticks, `find -exec`, `xargs`.
// Heredoc bodies are data, except when the heredoc feeds a shell or a program listed in `guard.heredocPrograms`
// (database clients, from a recipe), directly or through a pipe.

const SHELLS = /^(ba|z|da|k)?sh$/;
export const UNPARSED = "\u0000unparsed";

// Walks a command, tracking quotes and substitutions. Calls onTop for each character outside any context (where
// separators and heredocs count; it returns how many extra characters it consumed), calls onCapture with the inner
// text of each `$(…)` and backtick substitution, and returns the contexts still open at the end.
function scan(text, { onTop, onCapture }) {
  const stack = [];
  const starts = [];
  const top = () => stack.at(-1);
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    const t = top();
    if (t === "'") {
      if (c === "'") stack.pop();
      continue;
    }
    if (c === "\\") {
      if (!t && onTop) onTop(i, "\\");
      i++;
      continue;
    }
    // A heredoc inside a substitution (`$(cat <<'EOF' … EOF)`): its body is data, so an apostrophe in it must
    // not open a quote. At the top level, splitSegments handles heredocs line by line.
    if (t && t !== '"' && c === "<" && text[i + 1] === "<" && text[i + 2] !== "<") {
      const m = text.slice(i).match(/^<<-?\s*(['"]?)([A-Za-z_][\w-]*)\1/);
      const nl = text.indexOf("\n", i);
      if (m && nl !== -1) {
        const end = text.slice(nl).match(new RegExp(`\\n[\\t ]*${m[2]}[\\t ]*(?=\\n|$)`));
        if (end) {
          i = nl + end.index + end[0].length - 1;
          continue;
        }
      }
    }
    if (t === '"' && c === '"') {
      stack.pop();
      continue;
    }
    if (c === "$" && text[i + 1] === "(") {
      stack.push("$(");
      starts.push(i + 2);
      i++;
      continue;
    }
    if (c === "`") {
      if (t === "`") {
        stack.pop();
        onCapture?.(text.slice(starts.pop(), i));
      } else {
        stack.push("`");
        starts.push(i + 1);
      }
      continue;
    }
    if (c === ")" && t === "$(") {
      stack.pop();
      onCapture?.(text.slice(starts.pop(), i));
      continue;
    }
    if (t !== '"' && (c === "'" || c === '"')) {
      stack.push(c);
      continue;
    }
    if (!t && onTop) {
      const skip = onTop(i, c);
      if (skip) i += skip;
    }
  }
  return stack;
}

// The inner commands of `$(…)` and backticks, outside single quotes.
export function substitutions(text) {
  const found = [];
  const open = scan(text, { onCapture: (s) => found.push(s) });
  return { found, unbalanced: open.some((c) => c === "$(" || c === "`") };
}

export function splitSegments(command) {
  const items = [];
  // A backslash-newline continues the same command line.
  const lines = command.replace(/\\\n/g, " ").split("\n");
  let carry = null;
  let open = [];
  for (let li = 0; li < lines.length; li++) {
    const text = carry === null ? lines[li] : `${carry}\n${lines[li]}`;
    carry = null;
    const pending = [];
    let last = 0;
    const cut = (i, sep) => items.push({ text: text.slice(last, i), sep });
    open = scan(text, {
      onTop: (i, c) => {
        const two = text.slice(i, i + 2);
        if (two === "&&" || two === "||") {
          cut(i, two);
          last = i + 2;
          return 1;
        }
        if (c === "&" && (text[i - 1] === ">" || text[i + 1] === ">")) return 0; // 2>&1, &>file: redirections
        if (c === ";" || c === "|" || c === "&") {
          cut(i, c);
          last = i + 1;
          return 0;
        }
        if (text.slice(i, i + 3) === "<<<") return 2; // here-string, not a heredoc
        if (c === "#" && (i === 0 || /\s/.test(text[i - 1]))) {
          // A comment runs to the end of the line; an apostrophe in it opens no quote.
          const nl = text.indexOf("\n", i);
          const end = nl === -1 ? text.length : nl;
          cut(i, "#");
          last = end;
          return end - i - 1;
        }
        if (two === "<<") {
          const m = text.slice(i).match(/^<<-?\s*(['"]?)([A-Za-z_][\w-]*)\1/);
          if (m) {
            pending.push({ index: items.length, delim: m[2] });
            return m[0].length - 1;
          }
        }
        return 0;
      },
    });
    if (open.length) {
      // A quote or substitution continues on the next line: scan it again together with that line.
      carry = text.slice(last);
      continue;
    }
    items.push({ text: text.slice(last), sep: "\n" });
    for (const p of pending) {
      const body = [];
      li++;
      while (li < lines.length && lines[li].trim() !== p.delim) body.push(lines[li++]);
      items[p.index].heredoc = body;
    }
  }
  if (carry !== null) items.push({ text: carry, sep: "" });
  // The commands a heredoc's owner pipes into, up to the end of the pipeline.
  const pipeline = (k) => {
    const out = [];
    for (let j = k + 1; j < items.length && items[j - 1].sep === "|"; j++) out.push(items[j].text.trim());
    return out;
  };
  const heredocs = items
    .map((it, k) => ({ it, k }))
    .filter(({ it }) => it.heredoc)
    .map(({ it, k }) => ({ owner: it.text.trim(), body: it.heredoc, consumers: pipeline(k) }));
  const kept = items.map((it) => ({ ...it, text: it.text.trim() })).filter((it) => it.text);
  return { segments: kept.map((it) => it.text), heredocs, unbalanced: open.some((c) => c === "$(" || c === "`") };
}

function unquote(s) {
  return s.length > 1 && (s[0] === "'" || s[0] === '"') && s.at(-1) === s[0] ? s.slice(1, -1) : s;
}

// git's global options before the subcommand. `-c core.hooksPath=…` is kept, so a rule can see it.
const GIT_GLOBAL_OPTIONS =
  /^git\s+(?:(?:-C|-c(?!\s*core\.hooks[Pp]ath)|--git-dir|--work-tree|--namespace|--exec-path|--config-env)(?:=|\s+)(?:"[^"]*"|'[^']*'|\S+)\s+|(?:--no-pager|--paginate|-p|-P|--bare|--no-replace-objects|--literal-pathspecs|--no-optional-locks)\s+)+/;
export const ENV_PROXY_MARKER = "--harness-env-proxy";
const ASSIGNMENT = /^[A-Za-z_][A-Za-z0-9_]*=(?:"[^"]*"|'[^']*'|\$\([^)]*\)|`[^`]*`|[^\s"'`])*\s+/;

// `runners` (guard.runners, from recipes) are launchers stripped like wrappers: `npx vercel` is checked as `vercel`.
export function normalizeSegment(segment, runners = []) {
  const runner = runners.length ? new RegExp(`^(?:${runners.map((r) => escapeRe(r).replace(/\\? /g, "\\s+")).join("|")})(?:\\s+-\\S+)*\\s+`) : null;
  let s = segment.trim().replace(/^[({]\s*/, "");
  // A proxy set for this one command reroutes it: keep that visible as a trailing marker once the assignment goes.
  let proxied = false;
  for (;;) {
    const assignment = s.match(ASSIGNMENT);
    if (assignment && /^[A-Za-z_]*proxy=/i.test(assignment[0])) proxied = true;
    let next = s
      .replace(ASSIGNMENT, "")
      .replace(/^(then|do|else|elif|if|while|until|!)\s+/, "")
      .replace(/^sudo(\s+(-[ugCDhpRrTt]\s*\S+|--(user|group|chdir|host|prompt)[= ]\S+|-\S+))*\s+/, "")
      .replace(/^(env|time|nohup|command|exec|nice|timeout|stdbuf|nice|ionice|chronic)(\s+-\S+|\s+\d+[smhd]?(?=\s))*\s+/, "")
      .replace(/^(?:\.{0,2}\/)?(?:[\w.-]+\/)+(?=[\w.-]+(?:\s|$))/, "")
      .replace(GIT_GLOBAL_OPTIONS, "git ");
    if (runner) next = next.replace(runner, "");
    if (next === s) return proxied ? `${s} ${ENV_PROXY_MARKER}` : s;
    s = next;
  }
}

function programOf(segment, runners) {
  return normalizeSegment(segment, runners).split(/\s+/)[0] ?? "";
}

// All executable segments of a command, recursively expanding nested commands and executable heredoc bodies.
// A nested command that cannot be parsed adds UNPARSED, which the guard rates R2 and asks about.
export function commandSegments(command, { heredocPrograms = [], runners = [], depth = 0 } = {}) {
  if (depth > 4) return [UNPARSED];
  const opts = { heredocPrograms, runners, depth: depth + 1 };
  const executors = new Set(heredocPrograms);
  const { segments, heredocs, unbalanced } = splitSegments(command);
  const out = unbalanced ? [UNPARSED] : [];
  for (const seg of segments) {
    const s = normalizeSegment(seg, runners);
    out.push(s);
    const sh = s.match(/^(?:ba|z|da|k)?sh\s+(?:-\S+\s+)*?-[a-zA-Z]*c\s+("(?:\\.|[^"])*"|'[^']*'|\S+)/);
    if (sh) out.push(...commandSegments(unquote(sh[1]), opts));
    const here = s.match(/^(?:ba|z|da|k)?sh\b.*<<<\s*("(?:\\.|[^"])*"|'[^']*'|\S+)/);
    if (here) out.push(...commandSegments(unquote(here[1]), opts));
    const ev = s.match(/^eval\s+([\s\S]+)$/);
    if (ev) out.push(...commandSegments(unquote(ev[1].trim()), opts));
    const subs = substitutions(seg);
    if (subs.unbalanced) out.push(UNPARSED);
    for (const inner of subs.found) out.push(...commandSegments(inner, opts));
    if (/^find\s/.test(s)) {
      for (const m of s.matchAll(/\s-(?:exec|execdir|ok|okdir)\s+(.+?)\s+(?:\\;|';'|";"|\+)(?=\s|$)/g)) {
        out.push(...commandSegments(m[1], opts));
      }
    }
    const xargs = s.match(/^xargs((?:\s+(?:-[0rtpx]+|--(?:max-args|max-lines|max-procs|replace|delimiter|arg-file|eof)\s+\S+|--[\w-]+(?:=\S+)?|-[nILPsdaE]\s*\S+))*)\s+(\S[\s\S]*)$/);
    if (xargs) out.push(...commandSegments(xargs[2], opts));
  }
  for (const { owner, body, consumers } of heredocs) {
    // Piped on: a shell or database client anywhere later in the pipeline (`| sudo bash`, `| tee x | bash`) runs it.
    const words = consumers.flatMap((c) => c.split(/[\s()]+/).map((w) => w.replace(/^.*\//, "")));
    const piped = words.find((w) => SHELLS.test(w)) ?? words.find((w) => executors.has(w));
    const program = piped ?? programOf(owner, runners);
    if (SHELLS.test(program)) out.push(...commandSegments(body.join("\n"), opts));
    else if (executors.has(program)) out.push(...body.filter((l) => l.trim()).map((l) => `${program} ${l.trim()}`));
  }
  return out;
}

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// `{generatedDirs}` in a command pattern stands for the folders a recursive delete may remove.
export function expandPattern(pattern, policy) {
  const dirs = policy.guard?.generatedDirs ?? [];
  return pattern.replaceAll("{generatedDirs}", dirs.length ? `(?:${dirs.map(escapeRe).join("|")})` : "(?!)");
}

// Quoted text with spaces is an argument such as a commit message, not options: `git commit -m "fix -n flag"` must
// not look like `git commit -n`. Rules with `segment` search inside quotes on purpose (SQL in `psql -c '…'`).
// Quotes are paired left to right, so `'a' -H 'b c'` blanks only the second string.
const blankQuotedText = (s) => s.replace(/"(?:\\.|[^"\\])*"|'[^']*'/g, (q) => (/\s/.test(q) ? '""' : q));

export function commandRuleHit(rule, segment, policy) {
  const flags = rule.flags ?? "";
  const x = (p) => expandPattern(p, policy);
  if (rule.segment && !new RegExp(`^(?:${x(rule.segment)})`, flags).test(segment)) return false;
  const target = rule.segment ? segment : blankQuotedText(segment);
  const re = rule.segment ? new RegExp(x(rule.pattern), flags) : new RegExp(`^(?:${x(rule.pattern)})`, flags);
  if (!re.test(target)) return false;
  return !(rule.unless && new RegExp(x(rule.unless), flags).test(target));
}

const guardOptions = (policy) => ({ heredocPrograms: policy.guard?.heredocPrograms ?? [], runners: policy.guard?.runners ?? [] });

const UNPARSED_VERDICT = { tier: "R2", ask: true, id: "parser.unparsed", why: "contains a nested command ($(…) or backticks) that could not be parsed" };

export function guard(command, policy) {
  let verdict = { tier: "R0", why: null };
  const consider = (v) => {
    const higher = v.tier !== verdict.tier && maxTier(v.tier, verdict.tier) === v.tier;
    const sameTierButAsks = v.tier === verdict.tier && v.ask && !verdict.ask;
    if (higher || sameTierButAsks) verdict = v;
  };
  for (const segment of commandSegments(command, guardOptions(policy))) {
    if (segment === UNPARSED) {
      consider(UNPARSED_VERDICT);
      continue;
    }
    for (const rule of policy.commands ?? []) {
      if (commandRuleHit(rule, segment, policy)) consider({ tier: rule.tier, why: rule.why, ask: Boolean(rule.ask), ...(rule.id ? { id: rule.id } : {}) });
    }
  }
  return verdict;
}

// Should the human be asked before this command runs? R3 is denied elsewhere.
// guard.r2 "allow" (default) lets the agent work unattended; rules with `ask: true` (direct actions on live
// systems, which no PR will ever gate) always ask. Codex hooks cannot ask, so there R2 is left to Codex's approvals.
export function shouldAsk(verdict, policy, agent = "claude") {
  if (verdict.tier !== "R2" || agent === "codex") return false;
  return Boolean(verdict.ask) || (policy.guard?.r2 ?? "allow") === "ask";
}

export function decision(verdict, policy, agent = "claude") {
  if (verdict.tier === "R3") return "deny";
  return shouldAsk(verdict, policy, agent) ? "ask" : "allow";
}

// ---------- guard log ----------
// Every deny and ask is one line in .git/harness/guard.jsonl (outside git: .harness/local/, which ignores itself):
// when, what, which rule. No command text (it can carry secrets). A project needs no .gitignore change. `doctor` turns the counts into the
// one number that says whether the harness lets the agent work alone: how often it stopped it.

const LOG_LIMIT = 512 * 1024;

// The git directory shared by every worktree of the repository, read from files (no git process on the hot path).
// In a worktree `.git` is a file pointing at `.git/worktrees/<name>`, whose `commondir` points back at the main one.
export function gitCommonDir(root) {
  const dotGit = join(root, ".git");
  try {
    if (statSync(dotGit).isDirectory()) return dotGit;
    const gitdir = resolve(root, readFileSync(dotGit, "utf8").match(/^gitdir:\s*(.+)$/m)[1].trim());
    const common = join(gitdir, "commondir");
    return existsSync(common) ? resolve(gitdir, readFileSync(common, "utf8").trim()) : gitdir;
  } catch {
    return null;
  }
}

// In a git repository the log lives in the shared git directory: never committed, and one log for all worktrees,
// so removing a worktree does not lose its interruptions. Elsewhere, in .harness/local (which ignores itself).
export function guardLogPath(root) {
  const common = gitCommonDir(root);
  return common ? join(common, "harness", "guard.jsonl") : join(root, ".harness", "local", "guard.jsonl");
}

export function logGuardDecision(root, entry) {
  try {
    const path = guardLogPath(root);
    const dir = dirname(path);
    mkdirSync(dir, { recursive: true });
    if (dir.endsWith(join(".harness", "local")) && !existsSync(join(dir, ".gitignore"))) writeFileSync(join(dir, ".gitignore"), "*\n");
    if (existsSync(path) && statSync(path).size > LOG_LIMIT) renameSync(path, `${path}.old`);
    appendFileSync(path, `${JSON.stringify(entry)}\n`);
  } catch {
    // The log is for measuring, never for deciding: a write failure must not change what the guard does.
  }
}

// Counts of asks and denies per rule over the last `days`, from the log lines.
export function guardStats(lines, { days = 30, now = Date.now() } = {}) {
  const since = now - days * 24 * 60 * 60 * 1000;
  const byRule = new Map();
  let asks = 0;
  let denies = 0;
  for (const line of lines) {
    let e;
    try {
      e = JSON.parse(line);
    } catch {
      continue;
    }
    if (!e?.t || !(Date.parse(e.t) >= since) || (e.decision !== "ask" && e.decision !== "deny")) continue;
    if (e.decision === "ask") asks += 1;
    else denies += 1;
    const key = JSON.stringify([e.decision, e.id ?? "unnamed"]);
    byRule.set(key, (byRule.get(key) ?? 0) + 1);
  }
  const rules = [...byRule].map(([key, count]) => {
    const [decision, id] = JSON.parse(key);
    return { decision, id, count };
  });
  rules.sort((a, b) => b.count - a.count);
  return { asks, denies, rules };
}

// Permission prompts the human saw (logged by `observe`, the PermissionRequest hook), over the last `days`, and how
// many were to run a command outside the sandbox. `oldest` is the first logged prompt: how long `observe` has been
// measuring (guard entries can be older, from before the hook existed).
export function promptStats(lines, { days = 30, now = Date.now() } = {}) {
  const since = now - days * 24 * 60 * 60 * 1000;
  let prompts = 0;
  let unsandboxed = 0;
  let oldest = null;
  for (const line of lines) {
    let e;
    try {
      e = JSON.parse(line);
    } catch {
      continue;
    }
    const t = Date.parse(e?.t);
    if (!(t > 0) || e.decision !== "prompt") continue;
    if (oldest === null || t < oldest) oldest = t;
    if (!(t >= since)) continue;
    prompts += 1;
    if (e.unsandboxed) unsandboxed += 1;
  }
  return { prompts, unsandboxed, oldest };
}

// The `sandbox` block of .claude/settings.json that policy.sandbox asks for. coding-agent-harness manages `enabled`,
// `autoAllowBashIfSandboxed`, `failIfUnavailable`, `allowUnsandboxedCommands` and `network.allowedDomains`; other
// keys (filesystem, excludedCommands…) are kept as the project wrote them.
// autoAllowBashIfSandboxed is written as false: the sandbox restricts, it never removes a prompt Claude Code would
// show (its default was true before 2.1.324).
export const SANDBOX_MANAGED_KEYS = ["enabled", "autoAllowBashIfSandboxed", "failIfUnavailable", "allowUnsandboxedCommands", "network.allowedDomains"];
export function sandboxSettings(policy, current = {}) {
  const { mode = "off", allowedDomains = [] } = policy.sandbox ?? {};
  const rest = omit(current, "failIfUnavailable", "allowUnsandboxedCommands", "autoAllowBashIfSandboxed");
  if (mode === "off") return { ...rest, enabled: false };
  const block = { ...rest, enabled: true, autoAllowBashIfSandboxed: false, network: { ...current.network, allowedDomains } };
  return mode === "strict" ? { ...block, failIfUnavailable: true, allowUnsandboxedCommands: false } : block;
}

// Managed keys the project had set by hand that a write would change or drop, so `sandbox --write` can say so.
export function sandboxChanges(current = {}, want = {}) {
  const get = (o, k) => k.split(".").reduce((v, p) => v?.[p], o);
  return SANDBOX_MANAGED_KEYS.filter((k) => get(current, k) !== undefined && JSON.stringify(get(current, k)) !== JSON.stringify(get(want, k))).map(
    (k) => `${k}: ${JSON.stringify(get(current, k))} → ${get(want, k) === undefined ? "removed" : JSON.stringify(get(want, k))}`,
  );
}

const canonical = (v) =>
  Array.isArray(v) ? v.map(canonical) : v && typeof v === "object" ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, canonical(v[k])])) : v;
const sameJson = (a, b) => JSON.stringify(canonical(a)) === JSON.stringify(canonical(b));

function onPath(name) {
  return (process.env.PATH ?? "").split(delimiter).some((dir) => dir && existsSync(join(dir, name)));
}

// Claude Code >= 2.1.295 honours `onFailure: "block"`, so a guard that crashes or times out blocks the command.
export const MIN_CLAUDE_CODE = [2, 1, 295];
export function claudeCodeVersionOk(text) {
  const m = /(\d+)\.(\d+)\.(\d+)/.exec(text ?? "");
  if (!m) return null;
  const v = m.slice(1).map(Number);
  for (let i = 0; i < 3; i++) if (v[i] !== MIN_CLAUDE_CODE[i]) return v[i] > MIN_CLAUDE_CODE[i];
  return true;
}

function readGuardLog(root) {
  const lines = [];
  for (const p of [`${guardLogPath(root)}.old`, guardLogPath(root)]) {
    try {
      if (existsSync(p)) lines.push(...readFileSync(p, "utf8").split("\n").filter(Boolean));
    } catch {
      // An unreadable log means no counts, never a failing doctor.
    }
  }
  return lines;
}

// ---------- policy cases ----------
// Every project rule is proven by cases (.harness/cases.json): at least one where it fires and one innocent case
// where it stays quiet. A command case is {rule, command, expect}; a file case is {rule, path, added, removed,
// deleted, expect}. `expect` is a tier, or for commands also deny | ask | allow.

export function runCases(policy, cases = [], requiredIds = []) {
  const problems = [];
  const byId = new Map();
  for (const r of policy.rules ?? []) if (r.id) byId.set(r.id, { kind: "file", rule: r });
  for (const r of policy.commands ?? []) if (r.id) byId.set(r.id, { kind: "command", rule: r });
  const fires = new Set();
  const quiet = new Set();
  for (const c of cases) {
    const isCommand = c.command !== undefined;
    const label = isCommand ? `\`${c.command.split("\n")[0]}\`` : c.path;
    const entry = c.rule ? byId.get(c.rule) : null;
    if (c.rule && !entry) {
      problems.push(`case ${label} names rule "${c.rule}", which is not in the policy`);
      continue;
    }
    let actual;
    let fired = false;
    if (isCommand) {
      const v = guard(c.command, policy);
      actual = ["deny", "ask", "allow"].includes(c.expect) ? decision(v, policy) : v.tier;
      if (entry?.kind === "command") {
        const segs = commandSegments(c.command, guardOptions(policy));
        fired = segs.some((s) => s !== UNPARSED && commandRuleHit(entry.rule, s, policy));
      }
    } else {
      const f = { path: c.path, added: c.added ?? [], removed: c.removed ?? [], deleted: Boolean(c.deleted) };
      actual = classify([f], policy).tier;
      if (entry?.kind === "file") fired = Boolean(fileRuleHit(entry.rule, f));
    }
    if (actual !== c.expect) problems.push(`case ${label}${c.rule ? ` (${c.rule})` : ""}: expected ${c.expect}, got ${actual}`);
    if (c.rule) (fired ? fires : quiet).add(c.rule);
  }
  for (const id of requiredIds) {
    if (!fires.has(id)) problems.push(`rule "${id}" has no case where it fires`);
    if (!quiet.has(id)) problems.push(`rule "${id}" has no innocent case where it stays quiet`);
  }
  return problems;
}

// Project rules that repeat a core rule: what is left in a policy.json written before the core existed.
export function duplicatedCoreRules(core, project) {
  const sig = (r) => JSON.stringify([[].concat(r.glob ?? []).sort(), r.pattern ?? "", r.segment ?? "", r.lines ?? "", r.on ?? "", r.tier]);
  const coreSigs = new Map([...(core.rules ?? []), ...(core.commands ?? [])].map((r) => [sig(r), r.id]));
  return [...(project.rules ?? []), ...(project.commands ?? [])]
    .filter((r) => coreSigs.has(sig(r)))
    .map((r) => ({ project: r.id ?? r.why, core: coreSigs.get(sig(r)) }));
}

// Problems with the project's own rules: ids missing or repeated, and cases that fail or are missing.
export function projectPolicyProblems(core, project, cases) {
  const problems = [];
  const own = [...(project.rules ?? []), ...(project.commands ?? [])];
  const seen = new Set([...(core?.rules ?? []), ...(core?.commands ?? [])].map((r) => r.id));
  for (const r of own) {
    if (!r.id) problems.push(`a project rule has no "id" (${r.why ?? r.pattern ?? r.glob}): give it one so its cases can name it`);
    else if (seen.has(r.id)) problems.push(`rule id "${r.id}" is used twice`);
    else seen.add(r.id);
  }
  const requiredIds = core ? own.map((r) => r.id).filter(Boolean) : [];
  return [...problems, ...runCases(effectivePolicy(core, project), cases, requiredIds)];
}

// ---------- findings ----------

export function findingsStatus(markdown, promoteAfter = 2) {
  const section = (title) => {
    const start = markdown.search(new RegExp(`^##\\s+${title}`, "mi"));
    if (start === -1) return "";
    const rest = markdown.slice(start).split("\n").slice(1).join("\n");
    const end = rest.search(/^##\s/m);
    return end === -1 ? rest : rest.slice(0, end);
  };
  const rows = (text) => text.split("\n").filter((l) => /^\|/.test(l) && !/^\|\s*-/.test(l));
  const promoted = new Set();
  for (const row of rows(section("(Promoted|Categorie promosse|Promossi)"))) {
    const first = row.split("|")[1] ?? "";
    for (const m of first.matchAll(/`([a-z0-9-]+)`/g)) promoted.add(m[1]);
  }
  const counts = new Map();
  for (const row of rows(section("(Log|Registro)"))) {
    const m = row.match(/`([a-z0-9-]+)`/);
    if (m) counts.set(m[1], (counts.get(m[1]) ?? 0) + 1);
  }
  const due = [...counts].filter(([cat, n]) => n >= promoteAfter && !promoted.has(cat)).map(([cat, n]) => ({ category: cat, count: n }));
  return { counts: Object.fromEntries(counts), promoted: [...promoted], due };
}

function readStdin() {
  try {
    return readFileSync(0, "utf8");
  } catch {
    return "";
  }
}

function git(args, cwd) {
  return execFileSync("git", args, { cwd, encoding: "utf8", maxBuffer: 64 * 1024 * 1024, stdio: ["ignore", "pipe", "pipe"] });
}

function arg(argv, name, fallback) {
  const i = argv.indexOf(name);
  return i === -1 ? fallback : argv[i + 1];
}

// The policy a change is judged by is the one on the base branch, never the one the change brings:
// otherwise a PR could loosen the policy and be judged by the loosened version.
// Both policy files come from the ref. A ref that cannot be read is an error, never a silent fallback: falling back
// would judge the change with its own policy. Only a ref without a policy yet (the first install) uses the working tree.
export function policyAt(root, ref, { allowMissingRef = false } = {}) {
  const exists = (spec) => {
    try {
      git(["cat-file", "-e", spec], root);
      return true;
    } catch {
      return false;
    }
  };
  if (!exists(`${ref}^{commit}`)) {
    if (allowMissingRef) return { policy: loadPolicy(root), source: "working tree (no commit yet)" };
    throw new Error(`Cannot read the base "${ref}". Fetch it (in CI: fetch-depth: 0) or pass --base <branch>.`);
  }
  const show = (path) => (exists(`${ref}:${path}`) ? JSON.parse(git(["show", `${ref}:${path}`], root)) : null);
  const project = show(".harness/policy.json");
  if (!project) return { policy: loadPolicy(root), source: "working tree (no policy on the base yet)" };
  return { policy: effectivePolicy(show(".harness/core.json"), project), source: ref };
}

function formatResult(result, { problems, warnings }, format, source) {
  if (format === "json") return JSON.stringify({ ...result, problems, warnings, policy: source }, null, 2);
  const md = format === "markdown";
  const meaning = {
    R0: "can be undone with a revert",
    R1: "can be undone, with some work",
    R2: "hard to undo: merging it means you accept it",
    R3: "has a step that cannot be undone: a person must run it",
  };
  const relaxed = result.requires && result.requires !== result.tier;
  const head = relaxed
    ? `coding-agent-harness: ${result.tier}, ${result.stage} (judged as ${result.requires}: nobody uses the product yet, so the agent merges it once the checks pass)`
    : `coding-agent-harness: ${result.tier} (${meaning[result.tier]})`;
  const out = [md ? `## ${head}` : head];
  const motives = riskMotives(result.reasons);
  if (motives.length > 0) out.push(md ? `Hard to undo because it touches: **${motives.join("**, **")}**.\n` : `  touches: ${motives.join(", ")}`);
  if (result.reasons.length === 0) out.push(md ? "No rule matched: this can be undone with a revert." : "  no rule matched");
  for (const r of result.reasons) {
    const line = r.line ? ` — \`${r.line}\`` : "";
    out.push(md ? `- **${r.tier}** \`${r.path}\`: ${r.why}${line}` : `  ${r.tier} ${r.path}: ${r.why}${line}`);
  }
  for (const h of result.hints ?? []) {
    const text = `${h.path} ${h.why}. If it does, add the file to a rule in .harness/policy.json — \`${h.line}\``;
    out.push(md ? `- :mag: ${text}` : `  CHECK: ${text}`);
  }
  for (const w of warnings) out.push(md ? `- :warning: ${w}` : `  WARNING: ${w}`);
  for (const p of problems) out.push(md ? `- :x: ${p}` : `  BLOCKED: ${p}`);
  out.push(md ? `\n<sub>Judged with the policy from ${source}.</sub>` : `  (policy: ${source})`);
  return out.join("\n");
}

function cmdClassify(argv) {
  const root = findRoot();
  const staged = argv.includes("--staged");
  const base = arg(argv, "--base", process.env.HARNESS_BASE ?? "origin/main");
  const { policy, source } = policyAt(root, staged ? "HEAD" : base, { allowMissingRef: staged });
  const diffArgs = staged ? ["diff", "--staged", "--no-color", "-U0"] : ["diff", "--no-color", "-U0", `${base}...HEAD`];
  const result = classify(parseUnifiedDiff(git(diffArgs, root)), policy);
  const bodyFile = arg(argv, "--pr-body-file");
  const verdict = argv.includes("--enforce")
    ? enforce(result, { prBody: bodyFile ? readFileSync(bodyFile, "utf8") : undefined, policy })
    : { problems: [], warnings: [] };
  console.log(formatResult(result, verdict, arg(argv, "--format", "text"), source));
  return verdict.problems.length > 0 ? 1 : 0;
}

function cmdGuard(argv) {
  // Codex hooks cannot "ask" yet: there, R2 is left to Codex's own approval prompts and only R3 is denied.
  const canAsk = arg(argv, "--agent", "claude") !== "codex";
  const input = JSON.parse(readStdin() || "{}");
  const command = input?.tool_input?.command;
  if (!command) return 0;
  const root = findRoot(input.cwd);
  const policy = loadPolicy(root);
  const verdict = guard(command, policy);
  const action = decision(verdict, policy, canAsk ? "claude" : "codex");
  if (action !== "allow") logGuardDecision(root, { t: new Date().toISOString(), decision: action, tier: verdict.tier, id: verdict.id ?? verdict.why });
  if (action === "deny") {
    const reason = `coding-agent-harness: this cannot be undone (R3): ${verdict.why}. The agent never runs it. Tell the person, in plain words, what cannot be undone, and give them the exact command to run themselves (docs/runbooks/).`;
    console.log(JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: reason } }));
  } else if (action === "ask") {
    const reason = `coding-agent-harness: this is hard to undo (R2): ${verdict.why}. Allow it only if you asked for it.`;
    console.log(JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "ask", permissionDecisionReason: reason } }));
  }
  return 0;
}

// PermissionRequest hook: counts the prompts the human sees, to measure interruptions. It only observes: it prints
// nothing and always exits 0, so it never changes a decision. No command text is logged.
function cmdObserve() {
  try {
    const input = JSON.parse(readStdin() || "{}");
    const root = findRoot(input.cwd);
    logGuardDecision(root, {
      t: new Date().toISOString(),
      decision: "prompt",
      tool: typeof input.tool_name === "string" ? input.tool_name.slice(0, 80) : "unknown",
      unsandboxed: input.tool_input?.dangerouslyDisableSandbox === true,
    });
  } catch {
    // Measuring must never get in the way.
  }
  return 0;
}

// Writes policy.sandbox into .claude/settings.json (with --write), or reports whether they match.
function cmdSandbox(argv) {
  const root = findRoot();
  const policy = loadPolicy(root);
  const path = join(root, ".claude", "settings.json");
  const settings = readJson(path, { placeholderIsAbsent: true });
  if (!settings) throw new Error("No .claude/settings.json: copy it from coding-agent-harness (docs/INSTALL.md).");
  const want = sandboxSettings(policy, settings.sandbox ?? {});
  const what = `mode ${policy.sandbox?.mode ?? "off"}, ${(policy.sandbox?.allowedDomains ?? []).length} allowed domain(s)`;
  if (sameJson(want, settings.sandbox ?? {})) {
    console.log(`Sandbox: ${what}. .claude/settings.json matches policy.sandbox.`);
    return 0;
  }
  if (!argv.includes("--write")) {
    console.log(`.claude/settings.json does not match policy.sandbox (${what}). Run: node .harness/harness.mjs sandbox --write`);
    return 1;
  }
  // Atomic: a half-written settings file would make Claude Code drop it whole, guard hook and deny rules included.
  const tmp = `${path}.harness-tmp`;
  writeFileSync(tmp, `${JSON.stringify({ ...settings, sandbox: want }, null, 2)}\n`);
  renameSync(tmp, path);
  for (const c of sandboxChanges(settings.sandbox ?? {}, want)) console.log(`  changed ${c}`);
  console.log(`Sandbox: ${what}. Written to .claude/settings.json; it applies from the next Claude Code session.`);
  return 0;
}

function cmdPostEdit() {
  const input = JSON.parse(readStdin() || "{}");
  const file = input?.tool_input?.file_path;
  if (!file || !existsSync(file)) return 0;
  const root = findRoot(input.cwd);
  if (relative(root, file).startsWith("..")) return 0;
  const { formatFile, lintFile } = loadPolicy(root).editHooks ?? {};
  // The path travels in an environment variable, never interpolated into the shell command.
  const run = (template) =>
    spawnSync(template.replaceAll("{file}", '"$HARNESS_FILE"'), {
      cwd: root,
      shell: true,
      encoding: "utf8",
      env: { ...process.env, HARNESS_FILE: file },
    });
  if (formatFile) run(formatFile);
  if (lintFile) {
    const res = run(lintFile);
    if (res.status !== 0) {
      process.stderr.write(`Lint problems in ${relative(root, file)}:\n${res.stdout}${res.stderr}`);
      return 2;
    }
  }
  return 0;
}

// ---------- waiting for CI ----------
// `gh pr checks --watch` returns at once when no check has started yet, so "merge when green" could merge before CI
// ran. Here no checks is pending, never green.

const CHECK_OK = new Set(["SUCCESS", "NEUTRAL", "SKIPPED"]);

// `required`: check names that must be there (a workflow that starts late is not in the rollup yet).
// `head`/`expected`: the PR's head commit and the one the agent pushed; until they match, the rollup is the old one's.
export function ciState(rollup = [], { required = [], head, expected } = {}) {
  if (expected && head && head !== expected) return { state: "pending", why: `the PR head is still ${head.slice(0, 7)}, not ${expected.slice(0, 7)}` };
  if (rollup.length === 0) return { state: "pending", why: "no check has started yet" };
  const names = new Set(rollup.map((c) => c.name ?? c.context));
  const missing = required.filter((n) => !names.has(n));
  if (missing.length > 0) return { state: "pending", why: `waiting for: ${missing.join(", ")}` };
  const failed = [];
  let pending = 0;
  for (const c of rollup) {
    const name = c.name ?? c.context ?? "check";
    if (c.__typename === "StatusContext" || (c.state && !c.status)) {
      if (c.state === "PENDING" || c.state === "EXPECTED") pending += 1;
      else if (!CHECK_OK.has(c.state)) failed.push(name);
    } else if (c.status !== "COMPLETED") pending += 1;
    else if (!CHECK_OK.has(c.conclusion)) failed.push(name);
  }
  if (failed.length > 0) return { state: "fail", why: `failed: ${failed.join(", ")}` };
  if (pending > 0) return { state: "pending", why: `${pending} check(s) still running` };
  return { state: "pass", why: `${rollup.length} check(s) passed` };
}

const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

const WAIT_CI_OPTIONS = ["--timeout", "--interval", "--sha", "--require"];

function cmdWaitCi(argv) {
  const usage = "usage: harness.mjs wait-ci <pr> [--sha commit] [--require name,name] [--timeout seconds] [--interval seconds]";
  const pr = argv.find((a, i) => !a.startsWith("-") && !WAIT_CI_OPTIONS.includes(argv[i - 1]));
  const timeout = Number(arg(argv, "--timeout", "1200"));
  const interval = Number(arg(argv, "--interval", "15"));
  const valueMissing = WAIT_CI_OPTIONS.some((o) => argv.includes(o) && (argv[argv.indexOf(o) + 1] ?? "-").startsWith("-"));
  if (!pr || valueMissing || !Number.isFinite(timeout) || timeout < 0 || !Number.isFinite(interval) || interval < 1) {
    console.error(`${usage}\n  --timeout >= 0 and --interval >= 1, in seconds.`);
    return 2;
  }
  const root = findRoot();
  const requireArg = arg(argv, "--require");
  const required = requireArg ? requireArg.split(",").map((s) => s.trim()).filter(Boolean) : (loadPolicy(root).ci?.requiredChecks ?? []);
  const view = () => JSON.parse(execFileSync("gh", ["pr", "view", pr, "--json", "statusCheckRollup,headRefOid,headRefName"], { encoding: "utf8" }));
  // The commit the checks must belong to: --sha, or this checkout's HEAD when it is the PR's branch.
  let expected = arg(argv, "--sha");
  if (!expected) {
    const { headRefName } = view();
    try {
      if (git(["rev-parse", "--abbrev-ref", "HEAD"], root).trim() === headRefName) expected = git(["rev-parse", "HEAD"], root).trim();
    } catch {
      // Not a git checkout: no commit to compare with; said in the output below.
    }
  }
  const start = Date.now();
  let lastPass = null;
  for (;;) {
    const info = view();
    const rollup = info.statusCheckRollup ?? [];
    const { state, why } = ciState(rollup, { required, head: info.headRefOid, expected });
    if (state === "pass") {
      // Without a list of required checks, a workflow that starts late is invisible: confirm on a second look.
      if (required.length === 0 && lastPass !== rollup.length) {
        lastPass = rollup.length;
        sleep(interval * 1000);
        continue;
      }
      const notes = [];
      if (required.length === 0) notes.push('no ci.requiredChecks in .harness/policy.json: a check that starts later than the others could be missed');
      if (!expected) notes.push("head commit not compared (pass --sha)");
      console.log(`CI green on PR ${pr} at ${info.headRefOid}: ${why}.${notes.length ? ` Note: ${notes.join("; ")}.` : ""}`);
      console.log(`Merge with: gh pr merge ${pr} --merge --match-head-commit ${info.headRefOid}`);
      return 0;
    }
    lastPass = null;
    if (state === "fail") {
      console.error(`CI failed on PR ${pr}: ${why}. Do not merge.`);
      return 1;
    }
    if (Date.now() - start + interval * 1000 > timeout * 1000) {
      console.error(`CI not green on PR ${pr} after ${timeout}s: ${why}. Do not merge; if this repository has no CI, the merge needs the human.`);
      return 1;
    }
    sleep(interval * 1000);
  }
}

export function loadCases(root) {
  const data = readJson(join(root, ".harness", "cases.json"));
  return Array.isArray(data) ? data : (data?.cases ?? []);
}

function cmdCheck() {
  const root = findRoot();
  const { core, project } = loadPolicyFiles(root);
  const problems = projectPolicyProblems(core, project, loadCases(root));
  if (problems.length > 0) {
    console.error(`Policy cases (.harness/cases.json): ${problems.length} problem(s)`);
    for (const p of problems) console.error(`  ${p}`);
    return 1;
  }
  const { check } = effectivePolicy(core, project);
  if (!check) {
    console.error('No "check" command in .harness/policy.json. Set it to the command that runs all your checks.');
    return 1;
  }
  return spawnSync(check, { cwd: root, shell: true, stdio: "inherit" }).status ?? 1;
}

// Checks what the harness promises but does not enforce by itself. Warnings by default; --strict fails on them.
function cmdDoctor(argv) {
  const root = findRoot();
  const { core, project } = loadPolicyFiles(root);
  const policy = effectivePolicy(core, project);
  const results = [];
  const add = (ok, what, hint) => results.push({ ok, what, hint });

  add(Boolean(policy.check) && !/exit 1/.test(policy.check), 'a "check" command is configured in .harness/policy.json', "set it to the command that runs every check");

  results.push({
    note: true,
    what:
      stageApplies(policy)
        ? "stage: pre-live. R2 is merged by the agent on green CI, except the harness and secrets. Switch to post-live at the first real user, payment, personal data, public deploy or outside API consumer"
        : `stage: post-live${policy.stage === "post-live" ? "" : policy.stage ? ` (stage "${policy.stage}" relaxes nothing without core.json stages)` : " (no stage set)"}. R2 needs the human's merge`,
  });
  for (const d of duplicatedCoreRules(core, project)) {
    add(false, `project rule "${d.project}" duplicates core rule "${d.core}"`, "remove it from policy.json: the core already has it");
  }
  for (const d of project.disable ?? []) results.push({ note: true, what: `core rule "${d.id}" is disabled: ${d.why}` });
  const caseProblems = projectPolicyProblems(core, project, loadCases(root));
  add(caseProblems.length === 0, "every project rule is proven by cases (.harness/cases.json)", caseProblems[0]);

  // How often the guard stopped the agent. A rule that stops it often is a finding: a false positive, or work the
  // process should route differently (docs/IMPROVING.md).
  const stats = guardStats(readGuardLog(root));
  const noisyAfter = policy.guard?.noisyAfter ?? 10;
  const top = stats.rules.map((r) => `${r.id} ${r.count}`).slice(0, 3).join(", ");
  results.push({ note: true, what: `guard, last 30 days: asked the human ${stats.asks} time(s), denied ${stats.denies}${top ? ` (${top})` : ""}` });
  for (const r of stats.rules.filter((x) => x.count >= noisyAfter)) {
    add(false, `guard rule "${r.id}": ${r.decision} ${r.count} times in 30 days (guard.noisyAfter: ${noisyAfter})`,"check for a false positive and record a finding (docs/IMPROVING.md)");
  }

  // The sandbox: what policy.sandbox asks for, whether .claude/settings.json says the same, and what it costs.
  const sandboxMode = policy.sandbox?.mode ?? "off";
  const settings = readJson(join(root, ".claude", "settings.json"), { placeholderIsAbsent: true });
  if (settings) {
    add(
      sameJson(sandboxSettings(policy, settings.sandbox ?? {}), settings.sandbox ?? {}),
      `the sandbox in .claude/settings.json matches policy.sandbox (mode ${sandboxMode})`,
      "run `node .harness/harness.mjs sandbox --write`",
    );
  }
  const local = readJson(join(root, ".claude", "settings.local.json"), { placeholderIsAbsent: true })?.sandbox;
  if (local && Object.keys(local).length) {
    results.push({ note: true, what: `.claude/settings.local.json overrides the sandbox on this machine (${Object.keys(local).join(", ")})` });
  }
  const prompts = promptStats(readGuardLog(root));
  results.push({ note: true, what: `permission prompts, last 30 days: ${prompts.prompts}, of which ${prompts.unsandboxed} to run outside the sandbox` });
  const measuredDays = prompts.oldest ? (Date.now() - prompts.oldest) / 86400000 : 0;
  if (!stageApplies(policy) && sandboxMode === "soft" && prompts.unsandboxed === 0 && measuredDays >= 14) {
    results.push({
      note: true,
      what:
        'no logged command had to leave the sandbox in 30 days: sandbox.mode "strict" may cost no interruptions. Propose it to the human, saying that blocked sites and retries matching an allow rule are not counted, and that strict stops Claude Code where the sandbox cannot run',
    });
  }
  // Only where Claude Code runs (not in CI): the version that makes the guard fail closed, and the sandbox packages.
  if (onPath("claude")) {
    const v = spawnSync("claude", ["--version"], { encoding: "utf8", timeout: 5000 });
    const ok = v.status === 0 ? claudeCodeVersionOk(v.stdout) : null;
    if (ok !== null) add(ok, `Claude Code is ${MIN_CLAUDE_CODE.join(".")} or later, so a broken guard blocks commands instead of letting them through`, "update Claude Code");
    if (process.platform === "linux" && sandboxMode !== "off") {
      add(
        onPath("bwrap") && onPath("socat"),
        "the sandbox can run (bubblewrap and socat installed)",
        "without them Claude Code runs commands unsandboxed. Ask the human to run `sudo apt-get install bubblewrap socat` (Debian, Ubuntu) or `sudo dnf install bubblewrap socat` (Fedora)",
      );
    }
  }

  // The process layer (living docs, findings) is skipped where the project installed only the safety layer.
  if (policy.process === false) {
    results.push({ note: true, what: "process: false. Only the safety layer is checked (guard, risk tier, CI, hooks)" });
  } else {
    const findingsPath = join(root, "docs", "quality", "FINDINGS.md");
    if (existsSync(findingsPath)) {
      const { due } = findingsStatus(readFileSync(findingsPath, "utf8"), policy.findings?.promoteAfter ?? 2);
      for (const d of due) add(false, `finding category \`${d.category}\` promoted (seen ${d.count} times)`, "promote it to a type, lint rule, test or check (docs/IMPROVING.md)");
      if (due.length === 0) add(true, "no finding category is waiting to be promoted");
    } else {
      add(false, "docs/quality/FINDINGS.md exists", "create it from the template");
    }

    const placeholders = [];
    for (const f of ["AGENTS.md", "docs/STATUS.md", "docs/ARCHITECTURE.md", "docs/TECH_STACK.md"]) {
      const p = join(root, f);
      if (existsSync(p) && /harness:fill|<Project name>|YYYY-MM-DD/.test(readFileSync(p, "utf8"))) placeholders.push(f);
    }
    add(placeholders.length === 0, "living docs filled in", `placeholders left in ${placeholders.join(", ")}`);
  }

  // Hooks live in the shared git directory, so a worktree has them too.
  const hook = join(gitCommonDir(root) ?? join(root, ".git"), "hooks", "pre-commit");
  add(existsSync(hook), "git hooks installed", "run `npx lefthook install` (or your hook manager)");

  const workflows = join(root, ".github", "workflows");
  let clean = false;
  try {
    clean = git(["ls-files", ".github/workflows"], root)
      .split("\n")
      .filter(Boolean)
      .some((f) => /git archive/.test(readFileSync(join(root, f), "utf8")));
  } catch {
    // Not a git repository or no workflows: reported below as missing.
  }
  add(existsSync(workflows) && clean, "CI builds from a clean copy of the code (git archive)", "see the `check` job in .github/workflows/harness.yml");
  add(
    (policy.ci?.requiredChecks ?? []).length > 0,
    "the CI checks every PR must pass are listed (ci.requiredChecks)",
    "list them in .harness/policy.json, so `wait-ci` does not call a PR green before a late workflow has started",
  );

  for (const extra of policy.doctor?.checks ?? []) {
    const res = spawnSync(extra.command, { cwd: root, shell: true, encoding: "utf8" });
    add(res.status === 0, extra.name, extra.hint ?? (res.stderr || res.stdout).trim().split("\n")[0]);
  }

  for (const r of results) console.log(`${r.note ? "note" : r.ok ? "ok  " : "WARN"}  ${r.what}${r.ok || r.note || !r.hint ? "" : ` — ${r.hint}`}`);
  const failed = results.filter((r) => !r.ok && !r.note).length;
  console.log(failed === 0 ? "\nAll good." : `\n${failed} thing(s) to look at.`);
  return argv.includes("--strict") && failed > 0 ? 1 : 0;
}

// ---------- update ----------
// An update takes a new upstream version into the project (docs/IMPROVING.md, *Updating*). The CLI does the
// mechanical part: it fetches upstream, shows what changed since the installed version, and replaces whole only the
// parts nobody edits locally. Everything a project may have merged or adapted is listed for the agent to review,
// never overwritten. The project's policy, cases, living docs and records are never touched.

export const UPSTREAM = "https://github.com/MinusRave/coding-agent-harness";

// Replaced whole by `update --apply`: the CLI, the core rules, the self-tests and the version.
export const REPLACED_PARTS = [".harness/harness.mjs", ".harness/core.json", ".harness/VERSION", ".harness/test/**"];
// Compared, then merged by the agent: a project may have adapted any of these.
export const REVIEWED_PARTS = [
  "docs/policy-recipes/**",
  ".claude/skills/**",
  ".claude/agents/**",
  ".claude/settings.json",
  ".codex/**",
  ".github/workflows/harness.yml",
  ".github/pull_request_template.md",
  "lefthook.yml",
  "docs/RISK.md",
  "docs/IMPROVING.md",
  "docs/WRITING.md",
  "docs/AGENT_RUNTIMES.md",
  "docs/INSTALL.md",
  "docs/runbooks/**",
  "docs/decisions/0000-template.md",
  "docs/plans/PLAN_TEMPLATE.md",
  "docs/journal/ENTRY_TEMPLATE.md",
];

const versionParts = (v) => String(v ?? "").trim().split(".").map((n) => Number.parseInt(n, 10) || 0);

export function compareVersions(a, b) {
  const [x, y] = [versionParts(a), versionParts(b)];
  for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) - (y[i] ?? 0);
  return 0;
}

// The CHANGELOG sections newer than `version` (headings `## X.Y.Z…`), newest first as written.
export function changelogSince(markdown, version) {
  const sections = markdown.split(/^(?=## )/m).filter((s) => s.startsWith("## "));
  return sections
    .filter((s) => {
      const v = /^## v?(\d+(?:\.\d+)*)/.exec(s)?.[1];
      return v !== undefined && compareVersions(v, version) > 0;
    })
    .map((s) => s.trim())
    .join("\n\n");
}

// What an update would do, from the two file lists and a function telling whether a file's content is the same.
// Each entry: { path, part: "replace" | "review", state: "new" | "changed" | "removed" }. Unchanged files are left out.
export function updatePlan(localFiles, upstreamFiles, same) {
  const local = new Set(localFiles);
  const upstream = new Set(upstreamFiles);
  const partOf = (f) => (matchesGlob(REPLACED_PARTS, f) ? "replace" : matchesGlob(REVIEWED_PARTS, f) ? "review" : null);
  const plan = [];
  for (const f of [...upstream].sort()) {
    const part = partOf(f);
    if (!part) continue;
    if (!local.has(f)) plan.push({ path: f, part, state: "new" });
    else if (!same(f)) plan.push({ path: f, part, state: "changed" });
  }
  // Only self-tests are removed: a reviewed file missing upstream may be the project's own (a skill it wrote).
  for (const f of [...local].sort()) {
    if (!upstream.has(f) && matchesGlob([".harness/test/**"], f)) plan.push({ path: f, part: "replace", state: "removed" });
  }
  return plan;
}

function listFiles(dir, base = dir) {
  const out = [];
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === ".git") continue;
    const p = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...listFiles(p, base));
    else if (entry.isFile()) out.push(relative(base, p).split("\\").join("/"));
  }
  return out;
}

const readOr = (p, fallback = "") => (existsSync(p) ? readFileSync(p, "utf8") : fallback);

function cmdUpdate(argv) {
  const root = findRoot();
  const from = arg(argv, "--from", UPSTREAM);
  // The upstream copy stays in the git directory, untracked, so the agent can diff the reviewed parts against it.
  const copy = join(gitCommonDir(root) ?? join(root, ".git"), "harness", "upstream");
  rmSync(copy, { recursive: true, force: true });
  mkdirSync(dirname(copy), { recursive: true });
  try {
    git(["clone", "--quiet", "--depth", "1", from, copy], root);
  } catch (e) {
    throw new Error(`could not fetch ${from}: ${String(e.stderr ?? e.message).trim()}`);
  }

  const installed = readOr(join(root, ".harness", "VERSION"), "0.0.0").trim();
  const latest = readOr(join(copy, ".harness", "VERSION"), "0.0.0").trim();
  // Only the folders the kit ships, never the whole project (node_modules, build output).
  const localFiles = [".harness", "docs", ".claude", ".codex", ".github"].flatMap((d) => listFiles(join(root, d)).map((f) => `${d}/${f}`));
  if (existsSync(join(root, "lefthook.yml"))) localFiles.push("lefthook.yml");
  const plan = updatePlan(localFiles, listFiles(copy), (f) => readFileSync(join(root, f)).equals(readFileSync(join(copy, f))));
  const replaced = plan.filter((p) => p.part === "replace");
  const reviewed = plan.filter((p) => p.part === "review");

  if (compareVersions(latest, installed) < 0) {
    console.log(`Installed ${installed} is newer than upstream ${latest} (${from}). Nothing to do.`);
    return 0;
  }
  if (plan.length === 0) {
    console.log(`Up to date: ${installed}.`);
    return 0;
  }
  console.log(`coding-agent-harness ${installed} → ${latest} (${from})\n`);
  const notes = changelogSince(readOr(join(copy, "CHANGELOG.md")), installed);
  if (notes) console.log(`${notes}\n`);
  const show = (list) => list.forEach((p) => console.log(`  ${p.state.padEnd(8)}${p.path}`));
  if (replaced.length) {
    console.log("Replaced whole by --apply:");
    show(replaced);
  }
  if (reviewed.length) {
    console.log(`\nTo compare and merge by hand (the project may have adapted them), against ${relative(root, copy)}:`);
    show(reviewed);
  }

  if (!argv.includes("--apply")) {
    console.log(`\nNothing changed yet. On a branch (harness/update-v${latest}), run: node .harness/harness.mjs update --apply`);
    return 0;
  }
  const branch = git(["rev-parse", "--abbrev-ref", "HEAD"], root).trim();
  if (["main", "master"].includes(branch)) {
    console.error(`\nOn ${branch}: an update touches the harness (R2). Run: git switch -c harness/update-v${latest}`);
    return 1;
  }
  const dirty = git(["status", "--porcelain", "--", ...replaced.map((p) => p.path).filter((p) => existsSync(join(root, p)))], root).trim();
  if (dirty) {
    console.error(`\nUncommitted changes in files the update replaces; commit or discard them first:\n${dirty}`);
    return 1;
  }
  for (const p of replaced) {
    const dest = join(root, p.path);
    if (p.state === "removed") rmSync(dest, { force: true });
    else {
      mkdirSync(dirname(dest), { recursive: true });
      writeFileSync(dest, readFileSync(join(copy, p.path)));
    }
  }
  console.log(`\nReplaced ${replaced.length} file(s). Now merge the files listed above, then run check and doctor and open the PR (R2).`);
  return 0;
}

// Real paths on both sides: through a symlinked directory the CLI must still run, never exit 0 having done nothing.
const realOrSelf = (p) => {
  try {
    return realpathSync(p);
  } catch {
    return resolve(p);
  }
};
const isMain = process.argv[1] && realOrSelf(process.argv[1]) === realOrSelf(fileURLToPath(import.meta.url));
if (isMain) {
  const [cmd, ...rest] = process.argv.slice(2);
  const commands = {
    classify: cmdClassify,
    guard: cmdGuard,
    observe: cmdObserve,
    "post-edit": cmdPostEdit,
    check: cmdCheck,
    doctor: cmdDoctor,
    "wait-ci": cmdWaitCi,
    sandbox: cmdSandbox,
    update: cmdUpdate,
  };
  if (!commands[cmd]) {
    console.error(`usage: harness.mjs <${Object.keys(commands).join("|")}> [options]`);
    process.exit(1);
  }
  try {
    process.exit(commands[cmd](rest));
  } catch (e) {
    console.error(`coding-agent-harness: ${e.message}`);
    process.exit(2);
  }
}
