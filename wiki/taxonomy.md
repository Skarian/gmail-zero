# Taxonomy

Current public label taxonomy guidance. Keep this file generic and safe for a public repository.

User-specific label meanings, sender names, personal domains, family labels, or private examples must go under `private/wiki/` or generated ignored `data/` artifacts, never in this file.

## Operating Principles

- Preserve a user's existing Gmail labels unless there is a clear merge/deprecation reason.
- Prefer fewer durable labels over sender-by-sender label sprawl.
- Labels should improve future retrieval, not just describe one cleanup pass.
- Parent labels should have a clear purpose; child labels should add meaningful specificity.
- Protected labels require caution metadata and explicit approval before Gmail mutation.
- Newsletters and low-value notifications default to archive after user approval.
- Do not use trash. Junk still gets archived or reviewed, not trashed.

## Label Record Template

Use this template when adding or revising a public/generic label:

```md
### Label/Path

- Status: candidate | provisional | active | protected | deprecated | merged
- Purpose:
- Default action: keep-in-inbox | archive | caution
- Creation reason: volume | high-risk | explicit-user-rule | semantic-bucket | retrieval-value
- Example sender type:
- Example subject/template type:
- Aliases or related labels:
- Protected handling:
- Notes:
```

For user-specific labels, copy the same template into `private/wiki/taxonomy.md` instead.

## Starter Public Tree

- Finance
- Finance/Tax
- Finance/Banking
- Finance/Credit Cards
- Legal
- Medical
- Security
- Security/Password Resets
- Security/Account Alerts
- Work
- Family
- Shopping
- Shopping/Receipts
- Shopping/Shipments
- Shopping/Marketplaces
- Newsletters
- Newsletters/Job Alerts
- Newsletters/Travel Deals
- Accounts
- Accounts/Signups
- Travel
- Travel/Flights
- Travel/Lodging
- Personal
- Personal/House
- Personal/Legal/Contracts
- Projects
- Software/Subscriptions
- Social/Notifications

## Existing-Label Review Buckets

Use these buckets while reviewing an imported mailbox:

- `keep`: label is meaningful and should remain.
- `protect`: label contains high-risk or long-term retrieval content.
- `merge`: label overlaps another label and should eventually consolidate.
- `rename`: label purpose is good but naming/path is unclear.
- `archive-only`: label can be applied and removed from Inbox by default after approval.
- `candidate`: label is useful but needs user confirmation or more evidence.
- `deprecated`: label should stop receiving new messages after user approval.

## Public Default Label Rules

- Receipts, shipping notices, and completed purchases should retain retrieval labels and usually archive after approval.
- Newsletters, alerts, promotional blasts, and recurring digests usually archive after labeling.
- Password resets, login alerts, verification codes, account alerts, and security notifications should be isolated under security labels.
- Finance, tax, legal, medical, identity, work, family, and travel-booking labels are protected categories; do not trash and do not approve broad mutations without explicit user approval.
- Parent-only labels should be deprecated when child labels provide more useful retrieval value.
