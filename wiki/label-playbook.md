# Label Playbook

## Lifecycle

candidate -> provisional -> active -> protected -> deprecated -> merged

## Creation Policy

A new label requires at least one:

1. Volume threshold.
2. High-risk category.
3. Explicit user instruction.
4. Strong semantic bucket.
5. Long-term retrieval value.

## Default Thresholds

- Sender-specific label: >= 25 threads.
- Domain-specific label: >= 15 threads.
- Topic label: >= 20 threads across >= 3 senders.
- High-risk label: allowed even at 1 thread.

## Review Order

1. Existing labels with high counts.
2. Existing labels with ambiguous names or overlapping paths.
3. Unlabeled high-volume senders/domains.
4. High-risk clusters, even when small.
5. Low-value bulk mail candidates.

## Anti-Sprawl Rules

- Do not create a sender-specific label when a durable topic label already covers the retrieval need.
- Do not create a deep child label unless the parent already has a clear purpose.
- Do not create labels for one-off promotions, old event reminders, or low-value notifications.
- Merge candidates should be recorded before plan actions remove or rename labels.
- Prefer `Status: candidate` until the user confirms the semantic bucket.

## Evidence Requirements

A label proposal should include at least:

- Count or volume signal.
- Example senders/domains.
- Example subject/template pattern.
- Why existing labels are insufficient.
- Default action after labeling.
- Risk/protection notes.
