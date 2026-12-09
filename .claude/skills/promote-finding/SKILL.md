---
name: promote-finding
description: Turns a mistake that keeps coming back (a category reaching the threshold in docs/quality/FINDINGS.md) into the strongest automatic defense — a type, lint rule, test, hook, pull request check or policy rule — with a test proving it fires. Use when doctor flags a category, when recording a finding whose category already exists, or when the user says "this must not happen again".
---

# Turn a repeated mistake into a defense

The threshold is `findings.promoteAfter` in `.harness/policy.json`; how this fits in is in `docs/IMPROVING.md`.

1. Describe the mistake as a sentence a machine could check ("a module without side effects imports one that reads files"), not as the single case.
2. Pick the strongest defense that can express it: a type that makes the mistake impossible to compile; a lint rule; a test; a hook, a pull request check or a policy rule. A written instruction only if nothing else can, as a concrete rule.
3. It must fail on the bad case and pass on the current code, with a test that proves it fires (for policy rules, examples or a test in `.harness/test/`), and an error message in plain words that says what is wrong and what to do. If it flags innocent code, narrow it; never leave files out to make it pass.
4. Record it: the category moves to *Promoted* with a pointer, and its findings get the *Defense* column filled.
5. Open a pull request on `harness/<category>`. It changes the harness, so it is R2 and the person approves. Say why no stronger defense fits.

If the category comes back, widen the defense. If it fires by mistake, make it more precise. Never switch it off.
