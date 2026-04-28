# Decision Rules

Generic cleanup rules for Gmail Zero. Keep this file public-safe.

User-specific labels, sender names, private domains, family names, mailbox examples, and cleanup preferences belong in ignored `private/wiki/`.

## Workflows

Gmail Zero has two primary agent workflows:

- **Inbox Cleanup**: everyday cleanup for current Inbox mail. Archived mail outside the selected scope is out of scope unless the user asks to include it.
- **Mailbox Cleanup**: heavy cleanup for Inbox plus archived received mail. Every chosen-scope thread must be accounted for.

These are agent workflow concepts, not separate native CLI modes. The agent should ask enough questions to choose the workflow and record the decision in run continuity before planning.

## Global Rules

- Preserve retrieval value.
- Existing labels are evidence, not truth.
- Prefer concrete labels plus archive over deletion.
- Never permanently delete.
- Trash/delete actions are rejected by implementation.
- Do not use generic review parking in final output.
- Uncertainty becomes a low-confidence proposed action with explicit risk, an explicit blocker recorded outside executable actions, or a user question.
- Do not approve actions on the user's behalf.
- Generate and open preview before approval.
- Preview must reflect the exact proposed action set the user is being asked to approve.
- Treat custom requests as constraints, not safety bypasses.

## Status Vocabulary

Valid action statuses are:

```text
proposed
review
approved
rejected
applied
failed
```

Generated coverage classifications currently include:

```text
proposed
review
covered-no-op
unclassified
```

Do not use `blocked` as a formal generated coverage state. Record blockers in continuity, worklist, or private notes and keep them out of executable apply requests.

## Archive Rules

Archive only when:

- the thread has a useful label strategy or reviewed evidence shows no extra retrieval label is needed
- the thread is not currently actionable
- future Inbox visibility is not needed
- protected-category risk has been considered
- the user has previewed and approved the exact action set or request path plus cap

For Inbox Cleanup, every imported Inbox thread should have an archive proposal unless a rule explicitly sets `keepInbox`, there is covered-no-op evidence, or the agent records an explicit blocker outside the action set.

For Mailbox Cleanup, every Inbox thread in scope should have an archive proposal unless a rule explicitly sets `keepInbox`.

If the user selected archive-to-read, archive actions on Inbox mail should also mark read unless a rule explicitly sets `keepUnread`. `markRead` removes Gmail's `UNREAD` label through the label mutation path.

## Inbox Cleanup Completion

Inbox Cleanup completion is agent-managed narrowed completion. It is ready for preview when:

- every imported Inbox thread has a proposed action, covered-no-op evidence, or an explicit blocker outside the action set
- every proposed archive action has evidence
- every email-to-label assignment passed stopgate
- protected-category items are handled cautiously
- archived mail outside selected scope is named as out of scope
- trash/delete count is `0`
- no action is approved before user approval

## Mailbox Cleanup Completion

Full Mailbox Cleanup is complete when:

- every imported chosen-scope thread is `proposed` or `covered-no-op`
- `unclassified = 0`
- unresolved `review` output is `0`
- broad fallback final-action count = `0`
- every email-to-label assignment passed stopgate
- every Inbox thread has an archive strategy unless `keepInbox`
- archived mail in full scope has a useful label after simulated actions
- no trash/delete action exists
- no action is approved before user approval

If the user accepts named blockers as out of scope, keep those blockers outside the executable action set and treat the run as intentionally narrowed or incomplete. Do not claim full Mailbox Cleanup completion if generated coverage still reports `review > 0`.

Full archive completeness gates apply to full Mailbox Cleanup, not to Inbox Cleanup or custom targeted cleanup unless archived mail is part of the declared scope.

## Protected Categories

Treat these as caution categories:

- finance
- tax
- legal
- medical
- identity
- security
- banking
- insurance
- employment
- work
- family
- travel booking
- receipt with warranty or return value
- account login/security alert

Caution blocks trash and weak broad changes. It does not block evidence-backed labeling or archive proposals.

## Label Learning

Before cleanup plans:

1. choose workflow and scope
2. record custom constraints in continuity
3. create or resume a run
4. sync read-only
5. inspect stats, labels, senders, and representative clusters
6. interpret existing labels as evidence
7. ask high-leverage questions
8. record user-specific answers privately
9. cluster by sender/domain/template
10. review every chosen-scope cluster or declared target set
11. generate coverage, validate, preview, and ask for feedback

## Reviewer Rules

- Scanner heuristics create evidence; they do not decide.
- Green-team reviewers propose rules.
- Red-team reviewers challenge rules.
- Codex reconciles and records decisions.
- Reviewer behavior is an operating contract; the CLI cannot enforce reviewer read-only behavior or prove reviewer waves happened.
- Bulk rules need sender/template evidence.
- Mixed senders must split by template.
- Exact thread/message rules beat broad rules.
- Final plan actions must pass a red/green stopgate.
- Inbox Cleanup may use lighter reviewer depth, but broad archive decisions and protected categories still require challenge.
- Mailbox Cleanup should use full reviewer coverage across the chosen scope.

## Coverage Rules

- Normal final coverage requires `reviewed-rules.json`.
- Fallback/demo/incomplete coverage is diagnostic/bootstrap only.
- Archived labeled mail can be `covered-no-op` only when reviewed evidence confirms the existing label fits.
- `plan.json` contains proposed mutations only; covered-no-op entries stay in coverage.
- A normal proposed plan is not executable as-is.
- Only approved actions may be included in an executable apply request.

## Preview and Feedback Rules

- Preview must be generated from the exact action set that would be applied.
- Preview generation validates the plan first; invalid plans block preview.
- The agent must open the preview when possible.
- The agent should explain what the preview shows and what feedback is useful.
- Feedback must update rules, worklist, coverage, or constraints before regenerating preview.
- Approval must clearly approve the exact previewed action set and caps before actions are marked `approved`.
- Dry-run is only connector operation-shape validation; it does not replace preview or approval.
- After dry-run, the agent must restate the request path, operation counts, and cap before asking for final execute confirmation.
