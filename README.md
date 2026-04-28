# Gmail Zero

Gmail Zero is a local-first, agent-guided Gmail cleanup system. It imports a read-only mailbox snapshot, studies existing labels and message patterns, proposes label/archive/read-state changes, opens a before/after browser preview, and applies Gmail changes only after the user approves the exact previewed action set and later confirms the executable request and execution cap.

It is not an auto-delete bot and it is not a set of native `cleanup inbox` / `cleanup mailbox` CLI modes. The named workflows are agent operating concepts layered on top of the current toolset: scopes, local plans, coverage, preview, approved apply requests, and the apply runner.

## Start Here

Ask the agent:

```text
Help me clean my mailbox.
```

The agent should guide the run. It should ask enough questions to choose the right workflow, explain what is in scope, sync Gmail read-only, study labels and clusters, generate a preview, incorporate feedback, request explicit approval of the exact previewed action set, dry-run the approved-only request, and execute only through the local runner after final confirmation.

## Workflows

Gmail Zero has two primary agent workflows.

### Inbox Cleanup

Inbox Cleanup is the everyday workflow for current Inbox relief. It is useful when the user wants to clear or maintain the active Inbox without organizing the whole historical archive.

Inbox Cleanup usually starts from this scope:

```text
in:inbox -in:spam -in:trash -in:sent -in:drafts
```

The agent studies current Inbox mail, existing labels, recurring senders, and clusters; proposes labels, archive decisions, keep-in-Inbox decisions, and optional mark-read behavior; then opens a preview. Archived mail outside the selected scope is intentionally out of scope unless the user asks to include it.

### Mailbox Cleanup

Mailbox Cleanup is the heavy workflow for full organization across Inbox plus archived received mail, or an archive-only historical cleanup when the user chooses that scope.

It usually starts from one of these scopes:

```text
in:anywhere -in:spam -in:trash -in:sent -in:drafts
in:anywhere -in:inbox -in:spam -in:trash -in:sent -in:drafts
```

Mailbox Cleanup uses deeper label study, coverage, reviewer challenge, and archive-completeness gates. For full Mailbox Cleanup, archived mail in scope must be accounted for; Inbox Zero alone is not enough.

## Custom Targeted Cleanup

Custom requests are supported as narrowed agent workflows, not safety bypasses. The agent can target a sender, domain, label, topic, date range, unread set, starred set, or label-only/archive-only policy. For custom runs, the agent should state what is included, what is excluded, the label policy, archive policy, read-state policy, protected categories, and approval cap before preview.

## Safety Model

The safety boundary is simple:

1. Gmail import is read-only.
2. Analysis and clustering generate evidence, not final semantic decisions.
3. Preview is mandatory before approval and must reflect the exact proposed action set.
4. Dry-run only checks connector operation shape; it is not preview, approval, or final-state verification.
5. Apply requests contain only actions already marked `approved`.
6. Gmail writes happen only through `./scripts/gz apply execute` with explicit confirmation.
7. The apply runner rejects trash/delete actions; permanent delete is not part of the workflow.
8. Local receipts are written under the active run, including `apply-state.json` and `apply-log.jsonl`.

## Assistant-Led Experience

The agent should make the process feel like an email assistant, not a command dump. It should explain phases, keep the user oriented, open or refresh the preview automatically, tell the user how to review it, and translate feedback into revised rules, coverage, and preview before asking for approval.

Good feedback for the preview includes: rename this label, split this cluster, keep this sender in Inbox, preserve unread status, exclude this topic, use only existing labels, or cap execution lower.

## Privacy Boundary

Public repository files describe generic workflow only. Mailbox-specific memory belongs in ignored local files:

```text
private/wiki/
data/runs/<run-id>/
```

Do not publish real senders, email addresses, domains, personal labels, family names, private projects, message examples, SQLite snapshots, browser reports, connector batches, apply requests, or receipts.

## Requirements

- Node.js project tooling available in the repo.
- Codex or an equivalent agent environment with the Gmail connector authorized.
- A Gmail account the user controls.
- Local filesystem space for SQLite snapshots and run artifacts.
- For large Mailbox Cleanup runs, read-only reviewer agents are part of the intended operating model, though the CLI cannot enforce that reviewer waves happened.

## Docs Map

- `SKILL.md`: canonical agent workflow and safety contract.
- `docs/WORKFLOWS.md`: Inbox Cleanup, Mailbox Cleanup, and custom targeted cleanup semantics.
- `docs/ASSISTANT_EXPERIENCE.md`: user interaction, phase narration, preview guidance, feedback loop, and approval wording.
- `docs/CLEANUP.md`: operational command reference and phase gates.
- `docs/ARCHITECTURE.md`: system architecture and data flow.
- `docs/PUBLICATION_CHECKLIST.md`: public-repo release checklist.
- `wiki/`: public-safe generic taxonomy and decision rules.
- `private/wiki/`: ignored user-specific mailbox memory created locally during a run.
- `AGENTS.md`: repo-wide agent behavior.
