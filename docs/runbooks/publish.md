# Runbook: publishing

Level R3: a public repository, a released package or a message sent to users cannot be taken back.

## Before

- [ ] Secret scan of the **full history** (`gitleaks git`), not just the last commit.
- [ ] No personal data, internal URLs, customer names, or private notes in files or history.
- [ ] License, README and security contact are present and correct.
- [ ] For packages: the version and changelog are right; a dry run (`npm publish --dry-run`) shows only intended files.
- [ ] For messages to users: a person checked who receives it, what it says, and how to unsubscribe.

## Run

A person runs the publish command or makes the repository public.

## After

Record what was published, where, and when.
