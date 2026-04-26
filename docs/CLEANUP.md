# Mailbox Cleanup Workflow

Mailbox cleanup is the main Gmail Zero operating mode. It assumes the Gmail connector is available in Codex and that Gmail writes happen only after explicit user approval. The first pass is usually full mailbox cleanup: Inbox plus archived received mail, with spam, trash, sent, and drafts excluded.

## Commands

```sh
./scripts/gz cleanup init --json
./scripts/gz cleanup status --json
./scripts/gz cleanup sync --json
./scripts/gz cleanup export --max-pages 1 --import-after --json
./scripts/gz cleanup analyze --json
./scripts/gz cleanup cluster --json
./scripts/gz cleanup coverage --json
./scripts/gz cleanup seed-demo --json
./scripts/gz cleanup preview --open
./scripts/gz cleanup handoff --json
```

To clear generated local state before a fresh seed:

```sh
./scripts/gz cleanup reset --confirm
```

## End-To-End Flow

1. Ask the user what scope to clean: Inbox plus archive, Inbox only, or archive only.
2. After the user chooses scope, reset generated local state with `./scripts/gz cleanup reset --confirm` so the DB and preview are one coherent snapshot. This deletes local generated data only and never touches Gmail.
3. Run `cleanup sync` for the chosen scope to export read-only Gmail connector batches, import them into SQLite, analyze, cluster, and regenerate the preview shell.
4. Inspect local stats, senders, and labels. Study existing labels as evidence, make a best-effort interpretation, ask high-leverage label-strategy questions, and update ignored private wiki files.
5. Run local analysis and sender/domain-first clustering to split the whole chosen scope into sender/template groups.
6. Ask the user to confirm that Codex should process the entire chosen scope.
7. Create a mailbox worklist from `data/clusters.json` and SQLite. Track portfolio, cluster IDs, counts, owner, state, proposed label/action, stopgate verdict, and blocker reason.
8. Stay focused on completing the worklist. Do not switch to preview polish, UI tweaks, broad refactors, or nonessential docs while worklist items remain unresolved unless the user explicitly redirects.
9. Run green-team read-only subagents to propose evidence-backed email-to-label categorization rules.
10. Run a categorization stopgate for every proposed email-to-label assignment.
11. Run red-team read-only subagents to attack assignment fit, mixed clusters, overbroad labels, weak evidence, false confidence, protected-category mistakes, and bad archive decisions.
12. Codex reconciles findings by splitting clusters, relabeling, lowering confidence, asking targeted questions, blocking weak assignments, or marking covered-no-op.
13. Repeat green/red waves until every imported thread is `ready-for-coverage` or `covered-no-op`.
14. Codex consolidates subagent findings into private wiki notes first, public wiki only when generic/public-safe, then runs `cleanup coverage` to write `data/coverage.json` and regenerate `data/plan.json`.
15. Complete coverage requires `unclassified = 0`, mailbox-cleanup `review = 0`, broad fallback final-action count = `0`, every email-to-label assignment passing its red/green categorization stopgate, and every current Inbox thread covered by a proposed archive action or covered-no-op when scope excludes Inbox.
16. Generate the read-only `data/reports/report.html` browser preview.
17. User browses the preview, then types feedback to Codex in chat. Codex updates private wiki notes, returns to the worklist, reruns green/red categorization as needed, regenerates coverage, and then regenerates preview.
18. When the user explicitly says to execute, generate `data/apply-request.json`.
19. Codex executes only approved connector actions from the handoff file after explicit confirmation of the exact action set.
20. Codex refreshes local state by exporting/importing new connector batches.

## Scope Queries

- Inbox plus archive: `in:anywhere -in:spam -in:trash -in:sent -in:drafts`
- Inbox only: `in:inbox -in:spam -in:trash -in:sent -in:drafts`
- Archive only: `in:anywhere -in:inbox -in:spam -in:trash -in:sent -in:drafts`

## Gmail Connector Export Pattern

`cleanup sync` is the normal path. Internally it runs the same export/import loop until Gmail has no `nextPageToken`, then runs analysis, clustering, and preview generation.

`cleanup export` is the lower-level debugging path. It starts `codex app-server --listen stdio://`, creates an ephemeral Codex thread, and calls read-only Gmail connector tools through `mcpServer/tool/call`:

```text
mcp__codex_apps__gmail._list_labels
mcp__codex_apps__gmail._search_email_ids
mcp__codex_apps__gmail._batch_read_email
```

Recommended batching:

- Search page size: 100 message IDs.
- Read batch size: 25 messages.
- Query default: `in:anywhere -in:spam -in:trash -in:sent -in:drafts` to cover the received mailbox: Inbox plus archived mail, excluding spam, trash, sent, and drafts.
- Store batches under `data/import-batches/`.
- Do not run connector reads concurrently; Gmail may return per-user 429s.
- Search/list/read connector calls retry transient rate limits with exponential backoff.
- Per-message read failures inside a batch are retried one-at-a-time so recoverable messages are not dropped.
- After export, `cleanup sync` scans batch error records and automatically retries any failed message IDs that are still missing from SQLite.

Batch envelope:

```json
{
  "version": "0.1",
  "source": "codex-gmail-connector",
  "query": "in:anywhere -in:spam -in:trash -in:sent -in:drafts",
  "pageToken": null,
  "nextPageToken": null,
  "exportedAt": "ISO timestamp",
  "labels": [],
  "messages": []
}
```

`cleanup export` writes these envelopes directly. `cleanup sync` calls it with `--import-after` and `--max-pages all`. `cleanup pull-request` still exists as a manifest/debug command, but it is no longer the primary import path.

## Analysis Behavior

`cleanup analyze` writes `data/analysis.json`. It is an evidence-gathering command, not the semantic decision maker.

The analysis packet includes:

- Local mailbox stats across Inbox and archived received mail.
- Sender/domain clusters.
- Label audit and label-sprawl signals.
- Label creation candidates from volume thresholds.
- Semantic bucket evidence such as receipts, newsletters, security, and travel.
- Caution-category examples that should be handled carefully.
- Recent thread examples for Codex review.

Codex should use this evidence packet plus `wiki/` to make the actual plan decisions. The CLI validates and previews those decisions, but does not decide what should happen to the user's mail.

## Clustering Behavior

`cleanup cluster` writes `data/clusters.json`. It is the repeatable mailbox-scale review index for Codex.

The cluster output:

- Uses sender/domain as the primary index.
- Splits each sender by normalized subject and body template.
- Covers the full imported mailbox by default, including archived mail.
- Treats existing labels as evidence, not as the organizing axis.
- Reports Inbox and archived counts as state, not scope.
- Detects reusable intents such as password resets, verification codes, security alerts, receipts, shipping, statements, newsletters, promotions, travel bookings, travel deals, legal/contracts, tax, work/recruiting, and household mail.
- Emits caution signals for sensitive categories; caution blocks trash and weak bulk changes, but it does not automatically force every label/archive suggestion into review.
- Suggests conservative default labels/actions for Codex review; it never approves Gmail mutations.

## Coverage Behavior

`cleanup coverage` is the full-mailbox consolidation step. It is local-only and never mutates Gmail.

It writes:

- `data/coverage.json`: one entry per imported thread with `proposed`, `covered-no-op`, or `unclassified` for a completed mailbox-cleanup pass.
- `data/plan.json`: proposed mutations only for mailbox-cleanup output. Covered no-op entries are intentionally excluded.

Coverage is complete only when `unclassified` is `0` and mailbox-cleanup `review` count is `0`. Caution is represented by `risk`, `confidence`, and `reason`, not by leaving messages half-processed in review status.

Coverage quality is complete only when broad fallback classifications have been replaced by reviewed sender/template rules, user-confirmed rules, or explicit unresolved quality blockers. Every email-to-label assignment must pass a red/green categorization stopgate proving the emails match the label intent. Inbox Zero by overbroad archive rules is a failure state.

Useful options:

```sh
./scripts/gz cleanup cluster --scope all --min-threads 2 --json
./scripts/gz cleanup cluster --scope inbox --json
./scripts/gz cleanup cluster --scope archive --json
```

## Iteration Contract

User feedback should update durable local state:

- Public-safe generic workflow rules may go to `wiki/`.
- User-specific labels, sender decisions, family names, private domains, and concrete mailbox examples go to ignored `private/wiki/`.
- Generated mailbox state, plans, reports, coverage, and imported email batches go to ignored `data/`.
- Do not put private mailbox facts in public docs, public wiki files, `SKILL.md`, `README.md`, or source code.

After feedback, rerun the full local consolidation path:

```sh
./scripts/gz cleanup analyze --json
./scripts/gz cleanup cluster --json
./scripts/gz cleanup coverage --json
./scripts/gz cleanup preview
```

The browser report is static and read-only. It does not save approvals or edits. Refresh the browser after regenerating it.

For UI-only testing without touching Gmail, run:

```sh
./scripts/gz cleanup seed-demo --json
./scripts/gz cleanup preview --open
```

This writes local synthetic messages under `data/` and imports them into SQLite.

## Execution Contract

`cleanup handoff` does not mutate Gmail. It validates the approved plan and writes connector actions to `data/apply-request.json`.

Codex may execute that handoff only after the user explicitly confirms execution.

## Reset Contract

`cleanup reset --confirm` removes generated local cleanup state under `data/`, including SQLite, imported batch JSON, the plan, report, analysis, and handoff files. It never touches Gmail.
