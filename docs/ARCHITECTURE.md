# Gmail Zero Architecture

Gmail Zero is a local-first, agent-guided cleanup system. The CLI provides state, validation, preview, approved-only request generation, and apply execution. Inbox Cleanup and Mailbox Cleanup are agent workflow concepts layered over the same implementation primitives.

## System Diagram

```text
User + agent workflow layer
  |
  | choose workflow, scope, preferences, custom constraints
  v
./scripts/gz cleanup sync
  |
  | read-only Gmail connector calls through local app-server
  | search_email_ids -> batch_read_email -> list_labels
  v
data/runs/<run-id>/import-batches/*.json
  |
  | ./scripts/gz import connector
  v
Run-scoped SQLite snapshot + evidence artifacts
  |
  | analyze, cluster, reviewed rules, coverage, validate
  v
data/runs/<run-id>/plan.json
  |
  | preview over local snapshot with proposed actions simulated on top
  v
data/runs/<run-id>/reports/report.html
  |
  | user feedback -> regenerated rules/coverage/preview
  | exact preview approval -> approved-only request generation
  v
data/runs/<run-id>/apply-request*.json
  |
  | ./scripts/gz apply execute --confirm-apply
  v
Sequential Gmail connector writes + local receipts
```

The local CLI reaches Gmail through the local Codex app-server and connector tools. During sync, connector reads are sequential. During apply, connector writes are sequential.

## Workflow Layer

The workflow layer is an agent contract, not a separate CLI subsystem.

- **Inbox Cleanup** narrows the agent's completion gate to current Inbox mail or another declared Inbox scope.
- **Mailbox Cleanup** applies full chosen-scope coverage, including archive completeness when archived mail is in scope.
- **Custom targeted cleanup** narrows scope and policy while preserving preview, approval, and apply safety.

The selected workflow should be recorded in `CONTINUITY.md`. Do not assume the implementation writes workflow metadata to `run.json` unless that behavior exists in code.

## Folder Layout

```text
SKILL.md
README.md
package.json
scripts/
  gz
  gmail-zero.mjs
schemas/
private/wiki/
wiki/
data/
docs/
```

`data/` is generated local state and is intentionally ignored by git. Cleanup artifacts are grouped under `data/runs/<run-id>/`; top-level generated cleanup files under `data/` are not sources of truth.

Each cleanup run owns `data/runs/<run-id>/CONTINUITY.md`, the private recovery briefing for that run. It tracks phase, scope, user decisions, reviewer waves, quality blockers, artifact paths, apply status, and the next exact command. Discover the active continuity file with `./scripts/gz cleanup status --json`. Gmail Zero does not use `.agent/CONTINUITY.md` for cleanup.

## Module Responsibilities

- `scripts/gz`: shell shim; changes into the repo root and runs Node.
- `scripts/gmail-zero.mjs`: CLI routing, connector batch ingestion, SQLite initialization, inspection, validation, report generation, approved-only request generation, and apply execution.
- `schemas/`: JSON shapes for plans, actions, and connector/import artifacts when present.
- `private/wiki/`: primary ignored user-specific mailbox memory, label meanings, sender notes, private examples, and personal cleanup decisions.
- `wiki/`: public-safe generic cleanup guidance only.
- `docs/`: product, workflow, runbook, and architecture references.

## Connector Import Lifecycle

1. The user and agent choose workflow, Gmail scope, read-state preference, label policy, protected categories, and custom constraints.
2. The agent records those choices in run continuity.
3. `cleanup reset --confirm` creates a fresh run directory when starting a new run.
4. `cleanup sync` launches the local app-server.
5. The CLI calls Gmail connector `search_email_ids` with Gmail query syntax.
6. The CLI reads message bodies sequentially with `batch_read_email`.
7. The CLI reads label counts with `list_labels`.
8. The CLI writes JSON batches under the active run's `import-batches/`.
9. Sync ingests batches into a run-scoped SQLite snapshot.
10. Import metadata/checkpoints are recorded locally.

The connector currently returns message-centric records. When no thread ID is present, Gmail Zero uses the message ID as the local thread key.

Sync-time artifacts are evidence only. They are not final semantic cleanup decisions.

## Cleanup Lifecycle

1. The agent studies imported labels, top senders, representative examples, and label-sprawl signals.
2. The agent asks high-leverage label-strategy questions and updates ignored `private/wiki/` before generating actions.
3. `cleanup analyze` writes active-run evidence such as sender, label, semantic bucket, and caution-category signals.
4. `cleanup cluster` writes sender/domain-first template clusters for the imported scope.
5. The agent creates a worklist from clusters and SQLite, with process states and blocker reasons. Worklist states are agent tracking guidance, not guaranteed machine-enforced schema.
6. Green-team reviewers propose evidence-backed categorization rules when scope/risk warrants it.
7. Red-team reviewers challenge proposed rules when scope/risk warrants it.
8. The agent reconciles findings, updates private wiki notes, records meaningful progress in `CONTINUITY.md`, and repeats review until chosen-scope work is ready for coverage or explicitly out of scope.
9. `cleanup coverage` writes `coverage.json` and regenerates `plan.json` with proposed mutations only.
10. Normal final coverage uses `reviewed-rules.json`; fallback/demo/incomplete coverage is diagnostic/bootstrap only.
11. `cleanup preview --open` validates the plan, regenerates the browser report, and opens it for the user.
12. User feedback is incorporated into rules/worklist/coverage, not just the report text.
13. The agent obtains exact approval for the previewed action set and caps.
14. Approved-only request generation writes an apply request.
15. `apply execute --dry-run` reports planned connector operation shape.
16. The agent restates the request path, operation counts, and cap, then obtains final execute confirmation.
17. `apply execute --confirm-apply --resume` performs Gmail writes sequentially and records local receipts.
18. The agent verifies local apply progress and receipts, then records closeout in continuity.

## Data Model

The implementation stores a run-scoped SQLite snapshot for imported Gmail data and related local metadata. Treat the exact table list as implementation detail unless verified against the current source. Conceptually, the database tracks imported messages/threads, observed labels, message-label relationships, import checkpoints, and local evidence used for analysis and inspection.

Generated semantic artifacts live next to the database in the active run directory:

- `analysis.json`: evidence packet
- `clusters.json`: sender/domain/template work queue
- `reviewed-rules.json`: reviewed semantic decisions for normal serious coverage
- `coverage.json`: imported-thread accounting
- `plan.json`: proposed mutations only
- `reports/report.html`: browser preview
- `approved-full-plan.json`: approved action subset
- `apply-request-full.json`: approved-only connector operation request
- `apply-state.json`: local apply progress state
- `apply-log.jsonl`: local JSONL apply receipts

## Clustering Model

The active run's `clusters.json` is generated state and ignored by git. It is the repeatable index for review:

- primary grouping is sender/domain
- secondary grouping is normalized subject and body template
- existing labels are summarized as evidence, not used as proof or as the primary grouping axis
- Inbox/archive counts are recorded as state
- intent and caution signals are detected
- caution signals block trash and weak broad changes, but do not automatically block evidence-backed label/archive proposals

Exact thread/message rules should override broad sender/domain rules.

## Gmail Connector Contract

Read operations used for import:

- `search_email_ids`: page through message IDs for a Gmail query
- `batch_read_email`: fetch body, metadata, labels, timestamps, and attachments for message IDs
- `list_labels`: fetch label names and counts

Write operations after explicit approval are invoked only by the local apply runner. Potential operations include label creation, label add/remove mutations, archive, and `markRead` implemented as removal of Gmail's `UNREAD` label. Trash/delete actions are rejected by implementation.

## Validation and Safety Gates

Validation and request generation must enforce:

- known local message/thread IDs when a local DB exists
- reasons and confidence on every action
- implementation-supported action statuses only: `proposed`, `review`, `approved`, `rejected`, `applied`, `failed`
- no unknown labels unless they are required by approved actions and handled by the apply request
- no trash/delete actions
- no permanent delete fields
- max archive/action caps
- approved-only request generation
- fail-closed behavior on validation errors

Only approved actions may be included in an executable apply request. A normal proposed plan is not executable as-is.

## Apply Lifecycle

1. Read an approved plan or request.
2. Validate with caps and approved-only requirement.
3. Refuse to run request generation unless approved-only behavior is used.
4. Build connector operation request from approved actions.
5. Dry-run `apply execute --request ... --dry-run --max-actions N` to inspect planned connector batches.
6. Restate the dry-run operation counts, request path, and cap.
7. Execute `apply execute --request ... --confirm-apply --max-actions N --resume` only after explicit final confirmation of that exact executable request and cap.
8. Create missing labels derived from approved actions.
9. Apply label add/remove mutations, including `markRead` as `UNREAD` removal.
10. Archive messages.
11. Update `apply-state.json` and append local receipts to `apply-log.jsonl`.

Apply is sequential. Do not fan out writes. Resume is based on completed operation tracking in `apply-state.json`; rerun the same request with `--resume` after reviewing the error.

## Dry-Run and Verification

Dry-run reports planned connector operation shape: labels to create, label batches, mark-read batches, archive batches, total operations, action count, and batch size. It does not prove final Gmail state, does not replace preview, and does not count as approval.

Verification should rely on `apply-state.json`, `apply-log.jsonl`, operation counts, connector response failures, and targeted reads of affected IDs when needed. A full mailbox resync is not the normal apply verification path. If using any `--verify` output, inspect returned details or receipts for final label state; top-level counts may only say how many messages were requested/read back.

## Private Mailbox Memory Architecture

Ignored `private/wiki/` is the long-term semantic memory for this mailbox. Public `wiki/` is only for generic, publishable cleanup guidance.

- `private/wiki/taxonomy.md`: current tree and defaults.
- `private/wiki/decision-rules.md`: user preferences and cleanup rules.
- `private/wiki/sender-memory.md`: sender/domain decisions.
- `private/wiki/thread-memory.md`: reusable thread patterns.
- `private/wiki/label-playbook.md`: lifecycle and creation thresholds.
- `private/wiki/protected-categories.md`: user-specific high-risk categories.
- `private/wiki/unresolved.md`: questions to ask before future strategy changes.
- `private/wiki/changelog.md`: decision history.

Local commands surface sender/domain/label clusters. The agent uses those clusters and private memory to propose labels and actions. The CLI validates, previews, hands off, and applies only approved requests.

## Future Extension Points

- Persist workflow metadata consistently in run state.
- Add reviewer report schemas.
- Add richer preview feedback capture.
- Add connector action receipt import into local audit tables.
