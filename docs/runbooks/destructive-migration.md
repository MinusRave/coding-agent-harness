# Runbook: a database change that loses data

Level R3. For `DROP`, `TRUNCATE`, `RENAME`, changing a column's type and `DELETE FROM` on data that matters.

## Before (all must be true)

- [ ] The step that loses data is its own pull request, separate from the code change, and comes after the safe steps: the new structure added, the code writing to both, the old data copied over, reads switched to the new structure, and the old one unused for at least one release.
- [ ] **The deploy does not apply this change by itself.** It is left out of the automatic migration step, or that step is off for this release.
- [ ] A **fresh backup** exists, taken after the last write to the affected data. Taken at: ______
- [ ] That backup was **restored and checked** in a throwaway database, including the affected table. Date: ______
- [ ] The previous version of the application is ready to put back (release tag: ______).
- [ ] A quiet time is chosen, and users are told if they will notice.

## Run

1. Read the SQL again. Check it runs against the right database (`SELECT current_database();`).
2. Run it inside a transaction where the database allows it for structure changes; check the row counts before `COMMIT`.
3. Record who ran it, when, and the output.

## After

- [ ] The application works and errors are at their usual level.
- [ ] Write down what was done in the pull request and, if anything surprised you, as a finding.

## If it goes wrong

Restore the affected table from the tested backup into a new table, compare, and copy back only what is needed. Do not restore the whole database over newer data.
