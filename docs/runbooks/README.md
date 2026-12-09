# Runbooks

Step-by-step instructions for R3 operations, the ones that cannot be undone. The agent prepares the change and the runbook; a person checks that everything listed under *Before* is true, and runs it. Adapt these to your project, and add one for each operation in it that cannot be undone.

| Runbook | When |
|---|---|
| [destructive-migration.md](destructive-migration.md) | deleting, renaming or changing the type of columns and tables; deleting rows |
| [secret-leak.md](secret-leak.md) | a secret was committed, pushed, logged or pasted somewhere |
| [money-movement.md](money-movement.md) | refunds, credits, manual charges, prepaid purchases from a provider |
| [publish.md](publish.md) | making a repo public, releasing a package, sending users a message |
