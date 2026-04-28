# Label Playbook

Public-safe rules for creating, preserving, merging, and retiring labels.

## Lifecycle

```text
candidate -> provisional -> active -> protected -> deprecated -> merged
```

## Creation Policy

A new label needs at least one:

- volume signal
- high-risk retrieval value
- explicit user instruction
- strong semantic bucket
- long-term retrieval value

Default thresholds:

| Label type | Threshold |
| --- | --- |
| Sender-specific | 25+ threads |
| Domain-specific | 15+ threads |
| Topic | 20+ threads across 3+ senders |
| High-risk/protected | allowed at 1 thread |

## Review Order

For Inbox Cleanup, prioritize labels that affect current Inbox decisions. For Mailbox Cleanup, review the full label system across the chosen scope.

1. high-count existing labels
2. ambiguous or overlapping labels
3. unlabeled high-volume sender/domain clusters
4. protected-category clusters
5. low-value bulk mail
6. long-tail exact-rule residue

## Anti-Sprawl Rules

- Do not create a sender-specific label when a durable topic label covers the need.
- Do not create deep child labels without a useful parent.
- Do not create labels for one-off promotions, stale event reminders, or low-value notifications.
- Prefer a `Promotions` or `Newsletters` parent with selective sublabels over hundreds of retail-specific labels.
- Record merge/deprecation candidates before removing or replacing labels.
- Keep candidate labels provisional until user confirmation or strong evidence.

## Evidence Requirements

A label proposal should include:

- count or volume signal
- sender/domain type
- subject/body template signal
- why existing labels are insufficient
- default action after labeling
- risk/protection notes
- split conditions
- alternatives rejected
