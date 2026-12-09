# Code standards

<!-- harness:fill — keep it short. Rules a machine can check belong in lint, types or tests. -->

1. Keep it simple. No abstraction without a second real use.
2. Comments explain why the code does something.
3. Check input where it enters the system; inside, trust the types.
4. Strict types. Ways around them (`any`, ignore comments) need a reason, and are R2.
5. Decisions in functions without side effects; reading and writing at the edges, behind a small layer.
6. Money and quantities as whole numbers in their smallest unit (cents), with a different type for each unit.
7. Tests next to the code.
8. Outside services and how their code is tested: a fake version, the provider's test mode, or the real service (the person's choice, `docs/RISK.md`, *Code that calls an outside service*). One line per service, for example: `OpenRouter: real API in an eval script run by hand, stub in unit tests`. Tests that spend money or reach real people stay out of `check`, the git hooks and the pull request checks.
