# Cleanup Runbook

This is the operator runbook for Gmail Zero. `SKILL.md` is the canonical agent contract; this document is the practical command-and-gate reference.

Gmail Zero imports a read-only Gmail snapshot, analyzes it locally, creates a previewable plan, and applies Gmail changes only after the user approves the exact previewed action set and later confirms the exact executable apply request plus execution cap.

## Workflow Catalog

Inbox Cleanup and Mailbox Cleanup are agent workflow concepts, not built-in CLI modes. They use the same commands and artifacts. The difference is scope, depth, review rigor, and agent-managed completion criteria.

| Workflow | Typical query | Use when | Agent completion gate |
| --- | --- | --- | --- |
| **Inbox Cleanup** | `in:inbox -in:spam -in:trash -in:sent -in:drafts` | Everyday current-Inbox cleanup. | Imported Inbox threads have proposed actions, covered-no-op evidence, or explicit blockers recorded outside executable actions. Archived mail outside scope is out of scope. |
| **Mailbox Cleanup** | `in:anywhere -in:spam -in:trash -in:sent -in:drafts` | Heavy processing across Inbox plus archived received mail. | Full chosen-scope coverage passes: proposed or covered-no-op, `unclassified = 0`, `review = 0`, archive completeness where archive is in scope. User-accepted blockers make the run narrowed/incomplete rather than fully complete. |
| **Mailbox Cleanup: archive-only** | `in:anywhere -in:inbox -in:spam -in:trash -in:sent -in:drafts` | Historical archived mail needs organization and Inbox should be left alone. | Archived chosen-scope threads are proposed or covered-no-op. |
| **Custom targeted cleanup** | user/agent-defined safe query | One sender, topic, label, date range, unread set, starred set, or custom instruction. | Declared target set is covered; excluded scope is named explicitly in continuity and preview summary. |

Also record whether Inbox mail archived during cleanup should be marked read.

## Agent-Guided Intake

Before syncing, the agent should state the selected workflow and scope. If unclear, ask:

```text
Are you trying to get the current Inbox under control, or organize the whole mailbox including archived mail?
```

```text
Should messages archived from Inbox also be marked read, or should unread status be preserved unless a rule says otherwise?
```

```text
Any custom rules: use existing labels only, avoid new labels, skip protected categories, target a sender/topic/date range, or label-only with no archive?
```

Record answers in `CONTINUITY.md` and ignored `private/wiki/`. Do not claim workflow fields exist in machine metadata unless the implementation writes them consistently.

## Command Reference

Common commands:

```sh
./scripts/gz cleanup status --json
./scripts/gz cleanup reset --confirm
./scripts/gz cleanup sync --json
./scripts/gz cleanup export --max-pages 1 --import-after --json
./scripts/gz import connector --dir data/runs/<run-id>/import-batches --json
./scripts/gz stats --json
./scripts/gz inspect labels --json
./scripts/gz inspect senders --limit 100 --json
./scripts/gz cleanup analyze --json
./scripts/gz cleanup cluster --json
./scripts/gz cleanup coverage --json
./scripts/gz plan validate data/runs/<run-id>/plan.json --json
./scripts/gz cleanup preview --open
./scripts/gz plan approve data/runs/<run-id>/plan.json --all --limit APPROVED_ACTION_CAP --min-confidence 0.8 --max-risk high --max-archive APPROVED_ARCHIVE_CAP --out data/runs/<run-id>/approved-full-plan.json --json
./scripts/gz apply --plan data/runs/<run-id>/approved-full-plan.json --only-approved --max-archive APPROVED_ARCHIVE_CAP --out data/runs/<run-id>/apply-request-full.json --json
./scripts/gz apply execute --request data/runs/<run-id>/apply-request-full.json --dry-run --max-actions all --json
./scripts/gz apply execute --request data/runs/<run-id>/apply-request-full.json --confirm-apply --max-actions all --resume --json
```

Use `apply --plan ... --only-approved` for request generation. Treat any older `cleanup handoff` flow as legacy/not preferred unless the current implementation has been verified to enforce approved-only behavior. Do not hand proposed or review actions to Gmail execution.

## Artifact Layout

Every cleanup pass writes to one ignored run directory:

```text
data/runs/<run-id>/
  run.json
  CONTINUITY.md
  mailbox.sqlite
  cleanup-state.json
  import-batches/
  analysis.json
  clusters.json
  worklist.json
  reviewed-rules.json
  coverage.json
  plan.json
  approved-full-plan.json
  apply-request-full.json
  apply-state.json
  apply-log.jsonl
  reports/report.html
  backups/
  tmp/
```

`run.json` may record scope, query, phase, command history, timestamps, and artifact pointers when supported by the implementation. Treat workflow selection as required continuity state unless implementation metadata has been updated to persist it.

`CONTINUITY.md` is the run-local recovery note. It may contain private mailbox facts. Keep it ignored. Use `cleanup status --json` and continuity to understand the current phase, next command, and blockers.

Use `tmp/` for diagnostics, failed connector payloads, scratch reviewer outputs, and one-off exports.

## Phase Gates

| Phase | Command or artifact | Must be true before moving on |
| --- | --- | --- |
| Resume | `cleanup status --json` | Active run and continuity are known. |
| Workflow/scope | user decision + continuity | Workflow, scope, query, read-state preference, and custom constraints are recorded. |
| Init/reset | `cleanup reset --confirm` | Fresh run directory exists. |
| Sync | `cleanup sync --json` | SQLite snapshot and import batches exist. |
| Inspect | `stats`, `inspect labels`, `inspect senders` | Counts and label shape are understood. |
| Label learning | `private/wiki/` updates | User-specific decisions are stored privately. |
| Cluster | `cleanup analyze`, `cleanup cluster` | Sender/domain/template evidence exists. |
| Worklist | `worklist.json` | Chosen-scope clusters have process state and owner. |
| Review | green/red reviewer outputs | Proposed rules have evidence and challenge where warranted. |
| Stopgate | rule metadata | Every email-to-label assignment has pass/split/relabel/ask/block verdict. |
| Coverage | `cleanup coverage --json` | Normal final coverage uses reviewed rules; incomplete/demo fallback is not final. |
| Validate | `plan validate` | Plan is locally valid and has no trash/delete. |
| Preview | `cleanup preview --open` | User sees the exact proposed action set and receives review instructions. |
| Feedback | private wiki + rules update | Feedback is reflected in regenerated coverage and preview. |
| Approval | user message | User approves the exact previewed action set and caps. |
| Request | `apply --plan ... --only-approved` | Apply request includes only approved actions. |
| Dry-run | `apply execute --dry-run` | Connector operation shape and planned counts are understood. |
| Apply | `apply execute --confirm-apply --resume` | Writes run only through local apply runner after final confirmation of request path, operation counts, and cap. |
| Verify | `apply-state.json`, `apply-log.jsonl` | Receipt and progress state match intended operation counts. |

## Export and Import

`cleanup sync` is the normal path. It:

1. starts the local Codex app-server
2. searches Gmail message IDs for the selected query
3. reads messages sequentially
4. writes batch JSON under `import-batches/`
5. imports each batch into SQLite
6. retries recoverable read failures by message ID
7. writes preliminary evidence artifacts

Do not parallelize Gmail connector reads. Sequential export is slower but safer against rate limits and transient connector failures.

Use low-level export only for debugging:

```sh
./scripts/gz cleanup export --max-pages 50 --import-after --json
```

If raw Gmail internal labels such as `Label_...` appear in previews, label mapping failed. Re-import existing batches after fixing mapping:

```sh
./scripts/gz import connector --dir data/runs/<run-id>/import-batches --json
```

Sync-time artifacts are evidence only. They are not final semantic cleanup decisions.

## Analysis and Clustering

`cleanup analyze` writes `analysis.json`. It is an evidence generator, not a decision maker.

`cleanup cluster` writes `clusters.json`. It should:

- group primarily by sender/domain
- split by normalized subject/body template
- cover the imported scope
- summarize existing labels as evidence
- emit Inbox/archive counts
- detect reusable intent signals
- emit caution signals for protected categories

For Inbox Cleanup, prioritize current Inbox clusters and avoid expanding into historical archive work unless needed for label interpretation.

For Mailbox Cleanup, process every chosen-scope cluster.

Protected categories include finance, tax, legal, medical, identity, security, banking, insurance, employment, work, family, travel bookings, receipts with warranty/return value, and account login/security alerts.

Caution blocks trash and weak broad changes. It does not automatically block evidence-backed label/archive proposals.

## Worklist and Reviewer Loop

The worklist prevents the classic agent failure mode: doing a polished sample and pretending the mailbox is done.

Recommended worklist process states, not necessarily an enforced machine schema:

```text
unassigned
green-proposed
stopgate-passed
red-flagged
needs-split
needs-user
ready-for-coverage
covered-no-op
blocked-by-agent
```

`blocked-by-agent` means an explicit blocker is recorded in continuity/worklist/private notes. It is not a generated coverage state.

Inbox Cleanup may carry explicit blockers into preview if they require user decision and are not converted into Gmail actions.

Mailbox Cleanup should resolve blockers unless the user explicitly accepts named blockers as out of scope.

Reviewer agents should be read-only by operating contract and bounded by portfolio. Green reviewers propose rules; red reviewers attack them. The CLI cannot enforce reviewer read-only behavior or prove reviewer waves happened, so Codex must enforce and document it in continuity.

## Coverage

`cleanup coverage` writes:

- `coverage.json`: local coverage records for imported threads
- `plan.json`: proposed mutations only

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

Do not treat `blocked` as a formal generated coverage state. Record explicit blockers in continuity/worklist/private notes and keep them out of executable requests.

Normal final coverage requires `reviewed-rules.json`. Fallback/demo/incomplete coverage exists only for diagnostics or bootstrap and is not a valid final cleanup path. `--allow-fallback --allow-incomplete` must not be used for final cleanup previews.

Inbox Cleanup readiness is agent-managed narrowed completion:

- every imported Inbox thread has a proposed action, covered-no-op evidence, or an explicit blocker outside the action set
- every proposed archive action has evidence
- every email-to-label assignment passed stopgate
- every Inbox thread has an archive action unless explicitly `keepInbox`, covered-no-op, or blocked outside the action set
- archived mail outside selected scope is not counted as incomplete and is named as out of scope
- trash/delete count is `0`
- no actions are already approved before user approval

Mailbox Cleanup coverage is complete when:

- every imported chosen-scope thread is `proposed` or `covered-no-op`
- `unclassified = 0`
- `review = 0`
- broad fallback final-action count = `0`
- every email-to-label assignment passed stopgate
- Inbox threads have archive actions unless explicitly `keepInbox`
- `archivedUnlabeledAfterPlan = 0` for archived mail in full Mailbox Cleanup scope
- trash/delete count is `0`
- no actions are already approved before user approval

If the user accepts named blockers as out of scope, keep those blockers outside the final executable action set and treat the run as intentionally narrowed or incomplete. Do not claim full Mailbox Cleanup completion if generated coverage still reports `review > 0`.

For narrowed/custom runs, judge completeness only against the declared target set and clearly state that the rest of the mailbox is out of scope.

Archived labeled mail can be treated as `covered-no-op` only when reviewed evidence confirms the existing label fits. Existing labels are evidence, not proof.

## Preview

Preview is the user-facing approval artifact. Generate and open it:

```sh
./scripts/gz cleanup preview --open
```

Preview is a browser report over the local imported mailbox snapshot with proposed actions simulated on top. It supports before/after review. Unread state should be understood at a high level from Gmail's `UNREAD` label in the selected before/after view.

Preview generation validates the plan first. Invalid plans block preview. The preview must be built from the exact proposed action set the user is being asked to approve. A dry-run is not a substitute.

After opening, explain:

```text
This preview has not changed Gmail. It shows proposed labels, archive decisions, mark-read decisions, confidence, risk, and representative evidence.
```

Tell the user what feedback is useful:

```text
Useful feedback: approve a group, rename a label, split a cluster, keep a sender in Inbox, preserve unread status, mark a category protected, exclude a topic, lower confidence, or reduce the execution cap.
```

For custom targeted cleanup, the preview summary must state what remains out of scope.

After feedback, update private memory, revise worklist/rules, rerun coverage, validate, regenerate preview, and reopen it.

## Approval, Request Generation, and Execution

Do not ask for approval until the exact proposed action set has been previewed.

Approval sequence:

1. preview the exact proposed action set
2. user approves that exact previewed action set and caps
3. only those actions are marked `approved`
4. approved-only request is generated
5. dry-run executes against the exact request
6. agent restates request path, operation counts, and cap
7. user gives final execute confirmation
8. apply runner executes with confirmation

A normal proposed plan is not executable as-is. Apply requests include only actions already marked `approved`. Proposed or `review` actions cannot be handed to Gmail execution.

Natural-language approval is acceptable only if the agent explicitly ties it back to the exact previewed action set and caps before marking actions approved. After dry-run, restate the exact executable request path, operation counts, and cap before asking for final execute confirmation.

The runner is the only supported Gmail write path:

```sh
./scripts/gz apply execute --request data/runs/<run-id>/apply-request-full.json --confirm-apply --max-actions all --resume --json
```

No other workflow step mutates Gmail.

Trash/delete is rejected by implementation, not merely discouraged by policy.

Labels to create are derived from labels used by approved actions, not every label mentioned anywhere in a draft plan.

## Dry-Run

Dry-run is only a connector operation-shape check:

```sh
./scripts/gz apply execute --request data/runs/<run-id>/apply-request-full.json --dry-run --max-actions all --json
```

It reports planned counts such as labels to create, label batches, mark-read batches, archive batches, total operations, action count, and batch size.

Dry-run does not prove Gmail final state, does not replace preview, and does not count as approval.

## Apply Details

`markRead` is supported and has already been live-verified. It marks mail read by removing Gmail's `UNREAD` label through the label mutation connector path.

Apply operations are sequential. Do not fan out writes.

Operation order:

1. create labels
2. apply label add/remove mutations, including `markRead` as `UNREAD` removal
3. archive batches

The runner writes `apply-state.json` after connector batches. `apply-state.json` is local progress state and should include status, total operations, completed operations, last operation, and error.

Receipts are local JSONL entries in `apply-log.jsonl`.

If a connector call fails mid-run, inspect `apply-state.json` and rerun the same request with `--resume`. Resume is based on completed operation tracking. Do not manually restart by rebuilding operations unless there is an explicit recovery reason.

## Verification

Do not verify by doing a full resync. Verify with local receipts and exact affected IDs.

Required checks:

```text
apply-state.json status = applied
completedOperations = totalOperations
error = null
latest apply-log.jsonl status = applied
operation counts match dry-run
connector response failures = 0 or reconciled
```

If using any command or option named `--verify`, note that top-level output may only summarize how many messages were requested/read back. Verification of final labels requires inspecting returned details, affected IDs, or receipts.

Optional: read a small sample of affected IDs through the connector.

## Reset

`cleanup reset --confirm` creates a fresh active run and removes obsolete top-level generated cleanup files. It preserves prior run directories and never touches Gmail.
