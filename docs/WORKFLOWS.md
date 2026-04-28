# Gmail Zero Workflows

Gmail Zero workflows are agent operating concepts, not separate native CLI modes. The implementation uses scopes, imported snapshots, reviewed rules, coverage, plans, preview, approved apply requests, and `apply execute`. The workflow changes how the agent selects scope, guides the user, reviews decisions, and declares narrowed completion.

## Workflow Selection

The agent should choose a workflow with the user instead of assuming every cleanup is a full historical cleanup.

Ask a compact intake set when intent is unclear:

```text
Are you trying to get the current Inbox under control, or organize the whole mailbox including archived mail?
```

```text
Any special rules before I plan: preserve unread status, avoid new labels, skip protected categories, focus on specific senders/topics, or only label without archiving?
```

Use the answers to classify the run:

| Signal | Agent workflow |
| --- | --- |
| “Clean my Inbox,” “Inbox Zero,” “deal with current emails,” visible backlog relief | Inbox Cleanup |
| “Clean my mailbox,” “organize everything,” “process thousands,” historical archive, full reset | Mailbox Cleanup |
| One sender, topic, label, time window, category, unread set, starred set, or other constraint | Custom targeted cleanup |

Message count is only a loose signal. Do not turn a rough size heuristic into a rule.

If the user already made the intent clear, do not ask the same question again. State the chosen workflow, state what is in and out of scope, and proceed.

Record the chosen workflow in run continuity. Do not claim it is guaranteed in `run.json` unless the implementation writes it consistently.

## Inbox Cleanup

Inbox Cleanup is the everyday workflow for current Inbox relief.

### Default Scope

```text
in:inbox -in:spam -in:trash -in:sent -in:drafts
```

### Goal

Every imported Inbox thread receives one of:

- archive after label
- archive without new label when reviewed evidence says no additional retrieval value is needed
- label and keep in Inbox
- keep in Inbox unchanged
- mark read or preserve unread according to the user's preference
- covered-no-op with evidence
- explicit blocker recorded in continuity/worklist and kept out of executable actions

### Completion Contract

Inbox Cleanup completion is agent-managed narrowed completion. The CLI may still use full cleanup-style coverage tooling; do not claim the CLI independently enforces a separate Inbox Cleanup completion mode.

Inbox Cleanup is ready for preview when:

- every imported Inbox thread has a proposed action, covered-no-op evidence, or an explicit blocker recorded outside the action set
- every proposed archive action has an evidence-backed reason
- label proposals fit the user's existing taxonomy or a confirmed new-label strategy
- protected-category items are handled cautiously
- trash/delete count is `0`
- no action is approved before preview and user approval
- archived mail outside the selected scope is clearly stated as out of scope

Inbox Cleanup does not require organizing archived mail outside the selected scope. Pretending otherwise is cargo-cult completeness.

### Review Depth

Use the same clustering and safety tools, but keep the experience lighter:

- focus on Inbox clusters first
- ask fewer up-front questions
- use reviewer agents for large clusters, high-risk categories, or ambiguous bulk decisions
- use exact rules for sparse sensitive items
- do not stall the whole run on historical archive taxonomy unless it affects Inbox decisions

### User Guidance

Frame Inbox Cleanup as current-Inbox assistance:

```text
We are doing Inbox Cleanup. I will only plan changes for current Inbox threads. Archived mail outside this scope stays untouched unless you ask to expand scope.
```

## Mailbox Cleanup

Mailbox Cleanup is the heavy workflow for full organization across Inbox plus archived received mail, or archive-only historical organization when selected.

### Default Scope

```text
in:anywhere -in:spam -in:trash -in:sent -in:drafts
```

Archive-only cleanup is a Mailbox Cleanup variant:

```text
in:anywhere -in:inbox -in:spam -in:trash -in:sent -in:drafts
```

### Goal

Every chosen-scope thread is accounted for. Inbox mail gets an archive strategy unless explicitly kept. Archived mail in scope gets useful label coverage or covered-no-op evidence.

### Completion Contract

Full Mailbox Cleanup is complete when:

- every imported chosen-scope thread is `proposed` or `covered-no-op`
- `unclassified = 0`
- `review = 0`
- final broad fallback count is `0`
- every email-to-label assignment passed stopgate
- every Inbox thread has an archive action unless explicitly `keepInbox`
- archived mail in full scope has useful label coverage after simulated actions
- trash/delete count is `0`
- no action is approved before preview and user approval

If the user accepts named blockers as out of scope, keep those blockers outside the final executable action set and treat the run as intentionally narrowed or incomplete. Do not claim full Mailbox Cleanup completion if generated coverage still reports `review > 0`.

Full archive completeness gates apply to full Mailbox Cleanup only. They do not apply to Inbox Cleanup or custom targeted cleanup unless the user selected archive scope.

### Review Depth

Mailbox Cleanup should use the full operating model:

- label study before planning
- sender/domain/template clustering
- worklist coverage across the whole chosen scope
- green-team proposals
- red-team challenge
- stopgate metadata for every email-to-label assignment
- tail processing with exact rules where needed
- explicit blocker reconciliation

Reviewer agents are part of the intended agent operating model. The CLI cannot enforce that reviewers stayed read-only or that reviewer waves happened; the agent contract must enforce that.

### User Guidance

Frame Mailbox Cleanup as a larger project:

```text
We are doing Mailbox Cleanup. This includes archived mail in the selected scope, so completion means organizing the historical mailbox too, not just clearing the visible Inbox.
```

## Custom Targeted Cleanup

Custom requests are first-class narrowed workflows. They should modify scope and policy, not bypass safety.

Examples:

- only clean receipts from the last year
- label but do not archive
- archive only newsletters
- preserve unread status
- avoid creating new labels
- skip finance, legal, family, work, or medical categories
- focus on one sender, domain, label, or search query
- leave starred messages in Inbox
- use an existing label taxonomy only

Before planning, the agent must state:

- included scope
- excluded scope
- label policy
- archive policy
- read-state policy
- protected categories
- approval cap

Record the constraints in `CONTINUITY.md` and ignored private memory:

```md
## User Constraints
- Workflow:
- Scope/query:
- Include:
- Exclude:
- Label policy:
- Archive policy:
- Read-state policy:
- Protected categories:
- Approval caps:
```

The preview summary for custom targeted cleanup must state what remains out of scope.

If a custom request conflicts with the safety model, keep the safety model. For example, “just delete all promotions” becomes “I can propose archive/label actions for promotional mail, but trash/delete is rejected by the apply runner and still requires preview and explicit approval.”

## Workflow Escalation

A run can escalate from Inbox Cleanup to Mailbox Cleanup when the user decides archived mail should also be organized.

A run can narrow from Mailbox Cleanup to Inbox Cleanup when the user wants faster visible relief and accepts that archived mail stays out of scope.

When changing workflow mid-run:

1. state what changed
2. update `CONTINUITY.md`
3. adjust scope/query if necessary
4. rerun coverage and validation as appropriate
5. regenerate and reopen preview before approval
