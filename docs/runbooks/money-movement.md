# Runbook: moving money

Level R3. Refunds, manual credits or charges, payouts, prepaid purchases from a provider.

## Before (all must be true)

- [ ] The amount, who receives or pays it, and the reason are written in a ticket or pull request.
- [ ] The same steps were tried in the provider's test mode before running them for real.
- [ ] For customer money: the record that balances it in your books is prepared (past records are never edited).
- [ ] For prepaid purchases: the terms were read (refunds, expiry, resale) and the expected use justifies the amount.

## Run

A person runs it in the provider's dashboard or command line. Record the provider's transaction id in the ticket and in your books.

## After

- [ ] Your books and the provider agree.
- [ ] The customer is informed if needed.
