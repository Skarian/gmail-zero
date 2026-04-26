# Gmail Zero

Gmail Zero is a Codex-operated, local-first mailbox cleanup system for Gmail. Codex uses the Gmail connector to fetch received mailbox batches, the local CLI ingests those batches into SQLite, and cleanup proposals are validated and reported before any Gmail action is taken.

The local CLI is the safety boundary for analysis and planning. Gmail mutations are not performed by the CLI; they require an explicit Codex Gmail connector action after the user approves a validated plan.

Public repo hygiene: keep private mailbox notes out of tracked files. User-specific label meanings, sender memory, family names, private domains, and concrete mailbox examples belong under ignored `private/wiki/` or generated ignored `data/`.

## Quick Start

Requirements:

- Node.js 22 or newer.
- The Gmail connector available and authorized in Codex.

Install:

```sh
npm install
./scripts/gz health --json
```

Mailbox cleanup starts with a scope decision:

- Inbox plus archive: `in:anywhere -in:spam -in:trash -in:sent -in:drafts`
- Inbox only: `in:inbox -in:spam -in:trash -in:sent -in:drafts`
- Archive only: `in:anywhere -in:inbox -in:spam -in:trash -in:sent -in:drafts`

For a fresh mailbox-cleanup pass, clear generated local state, then sync:

```sh
./scripts/gz cleanup reset --confirm
./scripts/gz cleanup init --json
./scripts/gz cleanup sync --json
```

By default this syncs the received mailbox with `in:anywhere -in:spam -in:trash -in:sent -in:drafts`, covering both Inbox and archived mail while excluding spam, trash, sent, and drafts. `cleanup sync` launches the local Codex app-server, calls read-only Gmail connector tools sequentially, retries transient rate limits, writes batch JSON files under `data/import-batches/`, imports them into SQLite, runs analysis and clustering, and regenerates the preview. If interrupted, rerun the same command; it resumes from `data/cleanup-state.json`.

For low-level debugging, export without the full sync wrapper:

```sh
./scripts/gz cleanup export --max-pages 1 --import-after --json
```

Inspect local state:

```sh
./scripts/gz stats --json
./scripts/gz inspect senders --limit 100 --json
./scripts/gz inspect labels --json
```

Create analysis context, full coverage, and a report:

```sh
./scripts/gz cleanup analyze --json
./scripts/gz cleanup cluster --json
./scripts/gz cleanup coverage --json
./scripts/gz cleanup preview --open
```

`cleanup analyze` writes `data/analysis.json` as an evidence packet for Codex. It does not make semantic cleanup decisions or auto-populate approved actions; Codex uses the analysis plus `wiki/` to propose and revise `data/plan.json`.

`cleanup cluster` writes `data/clusters.json` with sender/domain-first clusters split by subject/body template. It covers the full imported mailbox by default, including archived mail, and uses existing labels as evidence rather than as the primary index.

`cleanup coverage` writes `data/coverage.json` for every imported thread and regenerates `data/plan.json` with proposed mutations only. A completed mailbox-cleanup preview should have `unclassified = 0` and `review = 0`; unresolved review is a blocker, not an output bucket.

Prepare an approved-action handoff without touching Gmail:

```sh
./scripts/gz cleanup handoff --json
```

Codex can then execute the approved request with the Gmail connector after explicit user confirmation.

See [docs/CLEANUP.md](docs/CLEANUP.md) for the full loop.

To clear generated local state before a fresh seed:

```sh
./scripts/gz cleanup reset --confirm
```

## Connector Batch Format

The importer accepts the raw shape returned by `batch_read_email`, wrapped in a batch envelope:

```json
{
  "version": "0.1",
  "source": "codex-gmail-connector",
  "query": "in:anywhere -in:spam -in:trash",
  "pageToken": null,
  "nextPageToken": "next-page-token-if-any",
  "exportedAt": "2026-04-25T00:00:00.000Z",
  "labels": [],
  "messages": []
}
```

`messages` should contain the connector `batch_read_email` response items. `labels` can contain `list_labels` results.

## Safety Model

- No permanent delete.
- Trash requires `approved`, `risk: low`, `confidence >= 0.90`, and a reason.
- Protected categories cannot be trashed by default.
- `apply` refuses to run without `--only-approved`.
- `apply` does not mutate Gmail; it creates a connector action handoff.
- Generated local state lives in `data/` and is ignored by git.

## Repository Layout

```text
SKILL.md
README.md
package.json
scripts/
  gz
  gmail-zero.mjs
schemas/
wiki/
docs/
data/
```

## Notes

This project no longer uses a user-owned Apps Script backend. The Gmail connector is the mailbox access layer inside Codex. For portability outside Codex, a separate backend would be needed.
