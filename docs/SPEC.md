# Gmail Zero Product Spec

## Product Description

Gmail Zero is a local-first, Codex-operated mailbox cleanup system for Gmail. Codex uses the Gmail connector to read mailbox batches, the local CLI imports those batches into SQLite, and Codex proposes semantic cleanup actions from local state. The CLI validates plans, generates static before/after reports, and prepares an approved-action handoff. Gmail changes happen only through explicit user-approved Gmail connector actions.

## User Workflow

1. Ensure the Gmail connector is authorized in Codex.
2. Run `npm install`.
3. Run `./scripts/gz health --json`.
4. Choose mailbox-cleanup scope: Inbox plus archive, Inbox only, or archive only.
5. Reset generated local state with `./scripts/gz cleanup reset --confirm`.
6. Run `./scripts/gz cleanup sync --json` to export read-only Gmail connector batches and import them into SQLite.
7. Inspect stats, senders, labels, searches, and representative messages.
8. Study existing labels as evidence, ask the user high-leverage label-strategy questions, and update the wiki.
9. Run `cleanup analyze`, `cleanup cluster`, and `cleanup coverage`.
10. Process every imported thread in the chosen scope with Codex plus read-only reviewer agents when needed.
11. Validate `data/plan.json`; it contains proposed mutations only, not covered-no-op entries.
12. Generate `data/reports/report.html` and ask the user to review the read-only preview.
13. Iterate on wiki, coverage, plan, and preview from user feedback.
14. Prepare `data/apply-request.json` only after explicit approval.
15. Execute Gmail connector actions only after explicit user approval of the exact action set.

## MVP Scope

- Connector batch ingest into SQLite.
- Mailbox cleanup workflow: scope selection, reset, sync, label-learning, analyze, cluster, coverage, preview/open, and handoff.
- Local commands: `health`, `import connector`, `stats`, `inspect senders`, `inspect labels`, `search`, `thread get`, `wiki init`, `wiki refresh`, `guidance add`, `labels audit`, `labels propose`, `plan init`, `plan validate`, `plan summary`, `report`, `apply`.
- SQLite schema for imports, messages, labels, guidance, label evidence, and apply logs.
- JSON plan file with status-gated actions.
- Static HTML report before Gmail mutation.
- Non-mutating connector action handoff.
- Conservative archive validation and trash-disabled safety.

## Non-Goals

- No Apps Script backend.
- No local OAuth/Gmail API client.
- No Tauri app.
- No hosted SaaS.
- No live localhost UI.
- No permanent delete.
- No auto-send.
- No attachment download.
- No raw MIME archive.
- No full proposal database versioning.

## Safety Model

- The local CLI does not mutate Gmail.
- Gmail is mutated only by explicit Gmail connector calls after user approval.
- Public repo files must not contain private mailbox notes, user-specific label meanings, sender names, personal domains, family names, or concrete mailbox examples.
- Private mailbox memory belongs under ignored `private/wiki/`; generated mailbox state belongs under ignored `data/`.
- `apply` refuses to run without `--only-approved`.
- `apply` produces an action handoff; it does not call Gmail.
- Only `status: "approved"` actions are eligible.
- Permanent delete is forbidden.
- Trash is disabled for this user; no plan should contain `trash: true`.
- Protected/high-risk categories require concrete labels, evidence, and cautious metadata, not generic review parking.
- Default cap: max 500 archive items per handoff unless explicitly changed.
- The system fails closed on validation errors.

## Connector Batch Behavior

Batch files live under `data/import-batches/` and are ignored by git. The expected envelope is:

```json
{
  "version": "0.1",
  "source": "codex-gmail-connector",
  "query": "in:anywhere -in:spam -in:trash",
  "pageToken": null,
  "nextPageToken": null,
  "exportedAt": "ISO timestamp",
  "labels": [],
  "messages": []
}
```

`messages` contains connector `batch_read_email` response items. The importer accepts message-centric data and uses connector `threadId` when present; otherwise it falls back to the Gmail message ID as the local thread key.

## CLI Command UX

The canonical entrypoint is:

```sh
./scripts/gz <command>
```

Core commands:

```sh
./scripts/gz cleanup init --json
./scripts/gz cleanup reset --confirm
./scripts/gz cleanup sync --json
./scripts/gz cleanup analyze --json
./scripts/gz cleanup cluster --json
./scripts/gz cleanup coverage --json
./scripts/gz cleanup preview --open
./scripts/gz stats --json
./scripts/gz inspect senders --limit 100 --json
./scripts/gz plan validate data/plan.json --json
./scripts/gz report --plan data/plan.json --out data/reports/report.html
./scripts/gz cleanup handoff --json
```

## Plan And Report Behavior

The plan lives at `data/plan.json` and includes labels to create plus message/thread-level actions. Plan validation checks shape, known local IDs, labels, reasons, confidence, risk, protected categories, caps, and forbidden permanent delete fields.

The report lives at `data/reports/report.html`. It is a mailbox cleanup preview with Inbox, All Mail, archive, label, and search views. It includes Inbox count impact where archive actions affect Inbox visibility, labels to create, proposed archive counts, coverage counts, risk warnings, low-confidence actions, proposed taxonomy changes, and evidence summaries. A completed mailbox-cleanup preview has `unclassified = 0` and `review = 0`; unresolved review is a blocker, not a final output bucket.

## Label Wiki Behavior

The wiki lives under `wiki/`. It records taxonomy, decision rules, sender memory, thread memory, label lifecycle, protected categories, unresolved questions, and change history.

Label lifecycle:

```text
candidate -> provisional -> active -> protected -> deprecated -> merged
```

Creation thresholds:

- Sender-specific label: >= 25 messages/threads.
- Domain-specific label: >= 15 messages/threads.
- Topic label: >= 20 messages/threads across >= 3 senders.
- High-risk label: allowed even at 1 message/thread.

## Acceptance Criteria

- The canonical command is `./scripts/gz`.
- Documentation, schemas, wiki files, connector-batch schema, and CLI exist.
- `plan init`, `plan validate`, and `report` work locally before Gmail import.
- `import connector --file` and `import connector --dir` ingest connector batch JSON into SQLite.
- Generated data and email content are ignored by git.
- No command mutates Gmail directly from the local CLI.
