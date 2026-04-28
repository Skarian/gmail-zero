# Sender Memory

Public template for sender/domain rules.

Do not put real senders, private domains, email addresses, or mailbox-specific decisions in this file. Store those in `private/wiki/sender-memory.md`.

## Template

| Sender or domain type | Default label | Default action | Confidence | Evidence | Exceptions |
| --- | --- | --- | --- | --- | --- |
| newsletter sender | Newsletters | archive-after-label | medium | recurring digest/unsubscribe template | active work or personal senders need caution |
| receipt sender | Shopping/Receipts | archive-after-label | medium | order/payment template | warranty, return, fraud, or action-required threads need caution |
| security sender | Security/Account Alerts | caution | medium | login, password, device, verification template | do not bulk archive recent/actionable alerts without confirmation |

## Default Actions

- `keep-in-inbox`
- `archive-after-label`
- `caution`
- `covered-no-op`
- `exact-rule-required`

## Rules

- Do not mark a sender `archive-after-label` when messages may be personally actionable unless confirmed.
- Protected-category senders default to caution.
- If a sender has mixed content, split by subject/body template instead of using one broad sender rule.
- Do not use trash/delete; the apply runner rejects trash/delete actions.
