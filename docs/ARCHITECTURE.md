# Gmail Zero Architecture

## System Diagram

```text
Codex app-server + Gmail connector
  |
  | ./scripts/gz cleanup export
  | read-only tool calls: search_email_ids, batch_read_email, list_labels
  v
data/import-batches/*.json
  |
  | ./scripts/gz import connector
  v
Local SQLite + wiki + plan/report files
  |
  | validate, simulate, prepare handoff
  v
data/apply-request.json
  |
  | explicit user approval
  v
Codex Gmail connector actions
```

The local CLI reaches Gmail only through the local Codex app-server and read-only connector tools during export. Gmail mutations still require explicit user-approved connector actions.

## Folder Layout

```text
SKILL.md
README.md
package.json
scripts/
  gz
  gmail-zero.mjs
schemas/
  action.schema.json
  connector-batch.schema.json
  plan.schema.json
wiki/
data/
docs/
```

`data/` is generated local state and is intentionally ignored by git.

## Module Responsibilities

- `scripts/gz`: shell shim; changes into the repo root and runs Node.
- `scripts/gmail-zero.mjs`: CLI routing, connector batch ingestion, SQLite initialization, inspection, validation, report generation, and connector action handoff.
- `schemas/`: JSON shapes for plans, actions, and connector batches.
- `wiki/`: persistent label intelligence and user decisions.
- `private/wiki/`: ignored user-specific mailbox memory, label meanings, sender notes, private examples, and personal cleanup decisions.
- `docs/`: product and architecture references.

## Connector Import Lifecycle

1. The user chooses mailbox-cleanup scope: Inbox plus archive, Inbox only, or archive only.
2. `cleanup reset --confirm` clears generated local state so the next DB is a coherent snapshot.
3. `cleanup sync` launches `codex app-server --listen stdio://`.
4. The CLI calls Gmail connector `search_email_ids` with Gmail query syntax.
5. The CLI reads message bodies sequentially with `batch_read_email`.
6. The CLI reads label counts with `list_labels`.
7. The CLI writes JSON batches under `data/import-batches/`.
8. With `--import-after`, sync ingests each batch into SQLite as it is exported.
9. The CLI upserts local threads/messages/labels into SQLite.
10. Import run metadata is recorded in `import_runs`.

The connector currently returns message-centric records. When no thread ID is present, Gmail Zero uses the message ID as the local thread key.

## Cleanup Lifecycle

1. Codex studies imported labels, top senders, representative examples, and label-sprawl signals.
2. Codex asks high-leverage label-strategy questions and updates ignored `private/wiki/` before generating actions. Only generic public-safe guidance belongs in public `wiki/`.
3. `cleanup analyze` writes `data/analysis.json` with sender, label, semantic bucket, and caution-category evidence.
4. `cleanup cluster` writes `data/clusters.json` with sender/domain-first template clusters across the whole chosen scope.
5. After user confirmation to process the full scope, Codex creates a mailbox worklist from clusters and SQLite. The worklist tracks portfolio, cluster IDs, counts, owner, state, proposed label/action, stopgate verdict, and blocker reason.
6. Codex stays focused on completing the worklist before preview, side work, or UI polish.
7. Green-team subagents propose evidence-backed sender/template email-to-label categorization rules by portfolio.
8. Every proposed email-to-label assignment goes through a categorization stopgate.
9. Red-team subagents attack proposed categorizations for intent mismatch, overbroad labels, mixed clusters, weak evidence, false confidence, protected-category mistakes, and bad archive decisions.
10. Codex reconciles green/red findings, updates private wiki notes, and repeats subagent waves until every worklist item is ready for coverage or covered-no-op.
11. `cleanup coverage` writes `data/coverage.json` for every imported thread and regenerates `data/plan.json` with proposed mutations only.
12. `cleanup preview --open` regenerates and opens the static report.
13. The user gives feedback and refreshes the browser after each preview regeneration.
14. Codex returns to the worklist, repeats green/red categorization as needed, regenerates coverage, and then regenerates preview until acceptable.
15. `cleanup handoff` writes `data/apply-request.json` without mutating Gmail.
16. Codex executes approved connector actions only after explicit user approval of the exact action set.

## Data Model

SQLite tables:

- `import_runs`: import lifecycle and checkpoints.
- `threads`: local conversation/message grouping.
- `messages`: full plain-text message records.
- `labels`: Gmail labels observed locally.
- `thread_labels`: local thread/message-label many-to-many state.
- `label_defs`: local label taxonomy definitions.
- `label_evidence`: evidence for label decisions.
- `user_guidance`: durable user preferences.
- `apply_log`: reserved audit table for future connector action receipts.

## Clustering Model

`data/clusters.json` is generated state and ignored by git. It is the repeatable index for mailbox-scale review:

- Primary grouping is sender/domain.
- Secondary grouping is normalized subject and body template.
- Existing labels are summarized as evidence, not used as the primary grouping axis.
- Inbox/archive counts are recorded as state.
- Intent and caution signals are detected, including password resets, verification codes, security alerts, receipts, shipping, statements, newsletters, promotions, travel bookings, legal/contracts, tax, work, and household mail.
- Caution signals block trash and weak broad changes, but do not automatically block label/archive proposals.

## Gmail Connector Contract

Read operations used for import:

- `search_email_ids`: page through message IDs for a Gmail query.
- `batch_read_email`: fetch body, metadata, labels, timestamps, and attachments for message IDs.
- `list_labels`: fetch label names and counts.

Potential write operations after explicit approval:

- `apply_labels_to_emails`
- `bulk_label_matching_emails`
- `archive_emails`
- `delete_emails`, which moves to Trash and is not permanent delete

The local CLI does not invoke these tools directly.

## Validation And Safety Gates

`plan validate` and `apply` enforce:

- Known local message/thread IDs when a local DB exists.
- Reasons and confidence on every action.
- No unknown labels unless listed in `labelsToCreate`.
- No trash unless risk is low and confidence is at least 0.90.
- No trash for protected/high-risk categories.
- No more than configured max trash/archive counts.
- No permanent delete fields.
- Only approved actions are eligible for handoff.
- Fail closed on validation errors.

## Apply Handoff Lifecycle

1. Read plan.
2. Validate with caps and approved-only requirement.
3. Refuse to run unless `--only-approved` is present.
4. Build connector action request from approved actions.
5. Write request to `data/apply-request.json` when `--out` is provided.
6. Make no Gmail changes.
7. Codex executes the request with Gmail connector tools only after explicit user approval.

## Label Intelligence Architecture

The wiki is the long-term semantic memory:

- `taxonomy.md`: current tree and defaults.
- `decision-rules.md`: global policy and user preferences.
- `sender-memory.md`: sender/domain decisions.
- `thread-memory.md`: reusable thread patterns.
- `label-playbook.md`: lifecycle and creation thresholds.
- `protected-categories.md`: high-risk categories.
- `unresolved.md`: questions to ask before future strategy changes.
- `changelog.md`: decision history.

Local commands surface sender/domain/label clusters. Codex uses those clusters and the wiki to propose labels and actions. The CLI validates the final plan.

## Future Extension Points

- Add a Codex helper command/prompt for paginated connector export.
- Add body-template clustering and local proposal persistence.
- Add richer HTML reports with embedded evidence samples.
- Add connector action receipt import into `apply_log`.
