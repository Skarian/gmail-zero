# Thread Memory

Learned thread patterns, example decisions, and reusable cleanup patterns.

## Pattern Template

```md
### Pattern Name

- Match signals: sender/domain, subject phrase, body/template cue, current labels
- Default label:
- Default action: keep-in-inbox | archive-after-label | review
- Risk: low | medium | high
- Confidence:
- Example thread IDs:
- User confirmed: yes | no
- Notes:
```

## Rules

- Use thread patterns when one sender has mixed message types.
- Prefer subject/template rules for receipts, delivery updates, job alerts, newsletters, account alerts, and promotions.
- Keep high-risk templates in `review` until user confirms default handling.
- Do not use trash actions.
