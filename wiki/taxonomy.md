# Taxonomy

Public-safe label taxonomy guidance for Gmail Zero.

User-specific label meanings and examples belong in `private/wiki/taxonomy.md`.

## Principles

- Inbox Cleanup should use enough taxonomy to clear the current Inbox safely without inventing unnecessary historical structure.
- Mailbox Cleanup should optimize the taxonomy for long-term retrieval across Inbox and archived mail.
- Labels should improve future retrieval, not merely describe a cleanup run.
- Preserve existing labels unless there is a clear merge, rename, or deprecation reason.
- Prefer a smaller durable tree over sender-by-sender label sprawl.
- Parent labels need clear purpose; child labels need meaningful specificity.
- Protected categories need caution metadata.
- Low-value recurring mail should usually archive after labeling and approval.
- Do not use trash/delete; the apply runner rejects trash/delete actions.

## Label Record Template

```md
### Label/Path

- Status: candidate | provisional | active | protected | deprecated | merged
- Purpose:
- Default action: keep-in-inbox | archive-after-label | caution
- Creation reason: volume | high-risk | explicit-user-rule | semantic-bucket | retrieval-value
- Example sender type:
- Example subject/template type:
- Aliases or related labels:
- Protected handling:
- Notes:
```

## Starter Public Tree

```text
Finance
Finance/Tax
Finance/Banking
Finance/Credit Cards
Legal
Medical
Security
Security/Password Resets
Security/Account Alerts
Work
Family
Shopping
Shopping/Receipts
Shopping/Shipments
Shopping/Marketplaces
Newsletters
Newsletters/Job Alerts
Newsletters/Travel Deals
Accounts
Accounts/Signups
Travel
Travel/Flights
Travel/Lodging
Personal
Personal/House
Projects
Software/Subscriptions
Social/Notifications
Promotions
```

## Existing Label Review Buckets

- `keep`: meaningful and should remain.
- `protect`: contains high-risk or long-term retrieval content.
- `merge`: overlaps another label.
- `rename`: purpose is useful but naming/path is unclear.
- `archive-only`: can usually archive after labeling and approval.
- `candidate`: useful but needs confirmation.
- `deprecated`: should stop receiving new messages after approval.

## Default Label Rules

- Receipts and shipments should retain retrieval labels.
- Password resets, verification codes, account alerts, and login notices should isolate under security labels.
- Finance, tax, legal, medical, identity, work, family, and travel-booking labels are protected.
- Promotions and newsletters should avoid needless child-label sprawl.
- Parent-only labels should be deprecated only when child labels preserve retrieval value better.
