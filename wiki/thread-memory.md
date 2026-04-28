# Thread Memory

Public template for reusable thread patterns.

User-specific examples belong in `private/wiki/thread-memory.md`.

## Pattern Template

```md
### Pattern Name

- Match signals: sender/domain, subject phrase, body/template cue, current labels
- Default label:
- Default action: keep-in-inbox | archive-after-label | proposed-with-risk | needs-user-decision | covered-no-op
- Risk: low | medium | high
- Confidence:
- Evidence source:
- Stopgate verdict: pass | split | relabel | downgrade-confidence | ask-user | block
- User confirmed: yes | no
- Notes:
```

## Rules

- Use thread patterns when one sender has mixed message types.
- Prefer subject/template rules for receipts, delivery updates, newsletters, job alerts, account alerts, and promotions.
- Use exact thread/message rules for sparse, sensitive, suspicious, or ambiguous long-tail items.
- Represent caution with risk, confidence, and reason metadata when evidence supports a proposal.
- If evidence is insufficient, record an explicit blocker in continuity/worklist/private notes instead of hiding the message in generic review or executable actions.
- Do not use trash/delete; the apply runner rejects trash/delete actions.
