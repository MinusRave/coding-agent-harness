# Runbook: leaked secret

Level R3: once a secret has left your machine, assume someone else has it. Deleting the commit does **not** fix it: copies of the repository, caches and logs keep it.

1. **Cancel the secret and make a new one** at the provider, now. This is the only real fix.
2. Put the new value where secrets are stored (a secret manager, the platform's variables), never in the repository.
3. Check the provider's logs for use of the old secret since it leaked.
4. Only then, if you want, remove it from the history (`git filter-repo`). A person does this, with the team informed, because it rewrites shared history.
5. Record a finding with category `secret-leak` and how it got past the checks (was the scan before each commit installed? did the scan on the pull request run?).
