# Sender Memory

Public sender-memory template. Keep this file free of real user sender names, private domains, email addresses, or mailbox-specific label decisions.

Store user-specific sender memory in `private/wiki/sender-memory.md`.

## Sender Rule Template

Use one row per sender/domain after user confirmation or strong repeated evidence.

| Sender or Domain Type | Default Label | Default Action | Confidence | Evidence | Exceptions |
| --- | --- | --- | --- | --- | --- |
| newsletter sender | Newsletters | archive-after-label | medium | recurring digest/unsubscribe template | active work or personal senders need caution |
| receipt sender | Shopping/Receipts | archive-after-label | medium | order/receipt/payment template | warranty, return, fraud, or action-required messages need caution |

Default action values:

- `keep-in-inbox`
- `archive-after-label`
- `caution`

Rules:

- Do not put real user senders or domains in this public file.
- Do not mark a sender `archive-after-label` when messages may be personally actionable unless confirmed.
- Financial, legal, medical, identity, security, work, family, and travel-booking senders default to caution.
- If a sender has mixed content, split by subject/template in `thread-memory.md` instead of overgeneralizing.
- Do not use trash actions for any sender.
