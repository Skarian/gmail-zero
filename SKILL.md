# Gmail Zero Skill

This is the canonical agent workflow for Gmail Zero.

Use it when the user asks to clean, organize, zero, relabel, mark read, archive, preview, approve, apply, sync, inspect, or otherwise operate on Gmail.

## Mission

Act as a guided email assistant. Determine whether the user needs Inbox Cleanup, Mailbox Cleanup, or a custom targeted cleanup; import a read-only Gmail snapshot; study mailbox evidence; create a previewable cleanup plan; coach the user through review; and mutate Gmail only after the user approves the exact previewed action set and later confirms the exact executable apply request plus execution cap.

The named workflows are agent operating concepts. They are not separate native CLI modes. The current toolset uses scopes, imported snapshots, reviewed rules, coverage, plans, browser preview, approved apply requests, and `apply execute`.

## Non-Negotiables

- Use `./scripts/gz` for local state, validation, reports, preview, approved-only request generation, and apply execution.
- Use the Gmail connector for live Gmail reads only when import or inspection requires it.
- Keep Gmail connector reads sequential during sync. Do not parallelize connector reads.
- Never mutate Gmail without explicit user approval tied to the exact previewed action set, followed by final confirmation of the exact executable request path plus execution cap.
- Gmail writes happen only through `./scripts/gz apply execute --confirm-apply`.
- Never permanently delete.
- Trash/delete actions are disabled by implementation; the apply runner rejects trash actions.
- Keep public repo files free of user-specific mailbox facts.
- Store user-specific memory in ignored `private/wiki/`.
- Store generated run artifacts in ignored `data/runs/<run-id>/`.
- Use `./scripts/gz cleanup status --json` and run continuity to understand the current phase, next command, and blockers.
- Sync before planning. After sync, inspect `./scripts/gz stats --json`.
- Treat existing Gmail labels as evidence, not proof that a thread is correctly organized.
- Analyze and cluster as evidence generators, not decision makers.
- Use sender/domain/template clustering before individual decisions.
- Exact `threadIds` or `messageIds` rules take precedence over broad sender/domain rules.
- Validate the plan before preview. Invalid plans block preview.
- Generate and open a browser preview before asking for approval.
- Preview must be generated from the exact proposed action set the user is being asked to approve.
- Dry-run is not preview, approval, or final-state verification.
- Only approved actions may be included in an executable apply request.
- A normal proposed plan is not executable as-is.
- Reviewer agents are read-only by operating contract. The CLI cannot prove reviewer waves happened, so the agent must enforce that discipline.

## Workflows

Gmail Zero has two primary agent workflows. The tools are the same; the agent instructions differ.

| Workflow | Use when | Typical scope | Completion meaning |
| --- | --- | --- | --- |
| **Inbox Cleanup** | Current Inbox relief, Inbox Zero, recurring everyday cleanup, or a smaller visible backlog. Message count is only a loose signal, not a rule. | `inbox-only` | Agent-managed narrowed completion for imported Inbox threads. Archived mail outside scope is explicitly out of scope. |
| **Mailbox Cleanup** | Heavy processing, historical cleanup, full organization, thousands of messages, Inbox plus archive, or archive-only organization. | `inbox-and-archive` or `archive-only` | Full chosen-scope coverage. For full Mailbox Cleanup, archived mail in scope must be accounted for. |
| **Custom targeted cleanup** | One sender, domain, topic, label, date range, unread set, starred set, or custom policy. | custom safe Gmail query | Agent-managed narrowed completion for the declared target set. Everything else is explicitly out of scope. |

Ask only when needed:

```text
Are you trying to clean the current Inbox, or organize the whole mailbox including archived mail?
```

```text
Any custom target or policy: sender, domain, topic, label, date range, unread only, starred only, label-only, archive-only, existing-labels-only, preserve unread, or protected categories to skip?
```

State the selected workflow before syncing:

```text
We are doing Inbox Cleanup. I will plan against current Inbox mail only; archived mail outside the selected scope stays untouched unless you ask to expand scope.
```

```text
We are doing Mailbox Cleanup. This includes archived mail in the selected scope, so completion means organizing the historical mailbox too, not just clearing the visible Inbox.
```

For custom targeted cleanup, state included scope, excluded scope, label policy, archive policy, read-state policy, protected categories, and approval cap.

Record the chosen workflow in `CONTINUITY.md`. Do not imply the implementation always persists a workflow field in `run.json` unless the code has been updated to do so consistently.

## Status Vocabulary

Do not invent status values.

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

Do not document `blocked` as a formal generated coverage state. A blocker is an agent-managed fact recorded in `CONTINUITY.md`, `worklist.json`, private notes, or preview summary. Blockers stay out of executable apply requests unless converted into approved actions through the normal preview/approval path.

## Key Terms

- **Workflow**: Inbox Cleanup, Mailbox Cleanup, or a declared custom targeted cleanup.
- **Scope**: the Gmail query selected for the run.
- **Active run**: the current ignored cleanup directory under `data/runs/<run-id>/`.
- **Snapshot**: the read-only Gmail export imported into local SQLite.
- **Reviewed rules**: `reviewed-rules.json`, the central normal input for serious coverage generation.
- **Coverage**: local accounting for imported threads. Full Mailbox Cleanup coverage is stricter than Inbox/custom narrowed completion.
- **Plan**: proposed mutations only. Already-correct `covered-no-op` threads do not belong in `plan.json`.
- **Approved plan**: the subset of plan actions explicitly approved for execution.
- **Apply request**: executable connector operation request generated from approved actions only.
- **Preview**: browser report over the local imported mailbox snapshot with proposed actions simulated on top.
- **Receipt**: local apply record, especially `apply-log.jsonl`, plus apply progress in `apply-state.json`.

## Operating Model

For large or heterogeneous mailboxes, operate as a coordinator, not a skimmer:

- Green-team reviewer agents propose evidence-backed rules.
- Red-team reviewer agents challenge overbroad labels, mixed clusters, false confidence, protected-category mistakes, and bad archive decisions.
- Codex consolidates findings, updates private memory, asks high-leverage questions, and resolves blockers.
- Reviewer agents are read-only by contract. They do not mutate Gmail, approve actions, or bypass the CLI.

For Inbox Cleanup, use the same model with lighter weight. Focus on current Inbox clusters, escalate high-volume or high-risk groups to reviewer agents, and do not stall the run on historical archive taxonomy unless it affects Inbox decisions.

## User Guidance Contract

Keep the user oriented. At phase boundaries, explain:

- the active workflow
- what scope is included and excluded
- whether Gmail can be changed in this phase
- what decision is needed, if any
- what artifact will be produced next

Good phase narration:

```text
We are in read-only sync. This imports a local snapshot for analysis. It does not change Gmail.
```

```text
We are in preview. I am opening the before/after report for the exact proposed action set. This is review, not approval.
```

Do not flood the user with raw logs. Show counts, risks, blockers, preview path, and decisions.

## Phase 0 — Resume Safely

Before continuing an existing cleanup run:

```sh
./scripts/gz cleanup status --json
```

If the status output includes a continuity path, read it once. Continue from the recorded next step. Do not reread it every turn unless the run state changed.

Update `CONTINUITY.md` only after meaningful transitions: workflow/scope decisions, sync completion, reviewer-wave outcomes, blocker changes, coverage/preview regeneration, approval, apply progress, or verification results.

## Phase 1 — Workflow, Scope, and Preferences

Supported scopes:

| Scope | Gmail query | Typical workflow |
| --- | --- | --- |
| `inbox-only` | `in:inbox -in:spam -in:trash -in:sent -in:drafts` | Inbox Cleanup |
| `inbox-and-archive` | `in:anywhere -in:spam -in:trash -in:sent -in:drafts` | Mailbox Cleanup |
| `archive-only` | `in:anywhere -in:inbox -in:spam -in:trash -in:sent -in:drafts` | Mailbox Cleanup |
| custom targeted query | user/agent-defined safe query | Custom targeted cleanup |

Default to `inbox-only` for explicit Inbox Cleanup. Default to `inbox-and-archive` for full Mailbox Cleanup unless the user asks for archive-only.

Ask a compact preference batch when unknown:

```text
Should Inbox mail archived during cleanup also be marked read, or should unread status be preserved unless a rule says otherwise?
```

```text
Should I prefer your existing labels only, or may I propose new labels when they clearly improve retrieval?
```

```text
Any categories to protect, skip, or treat cautiously, such as finance, legal, medical, family, work, travel, or security alerts?
```

Record workflow, scope, query, read-state preference, label policy, protected categories, and custom constraints in ignored private notes and `CONTINUITY.md`.

For bulk Inbox Zero, recommend marking archived Inbox mail read unless the user has keep-unread exceptions. `markRead` is supported and live-verified; it removes Gmail's `UNREAD` label through the label mutation path. Do not require a separate temporary smoke-test workflow for it.

## Phase 2 — Create or Reset the Run

For a fresh run:

```sh
./scripts/gz cleanup reset --confirm
```

This creates a fresh ignored run directory and preserves old run history. It never touches Gmail.

Expected run layout:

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

Create or update `CONTINUITY.md` immediately with workflow/scope, query, preferences, current phase, active artifacts, quality blockers, and the exact next command. Treat workflow fields in continuity as agent memory unless the implementation explicitly persists them elsewhere.

## Phase 3 — Sync Gmail Read-Only

Before syncing, tell the user what is about to happen:

```text
I am syncing the selected scope read-only into local state. This will not change Gmail.
```

Use the normal one-command sync:

```sh
./scripts/gz cleanup sync --json
```

`cleanup sync` exports Gmail pages sequentially, imports each batch into SQLite, retries recoverable message read failures, and writes preliminary evidence artifacts.

Sync-time artifacts are evidence only. They are not final semantic cleanup decisions.

Use low-level export only for debugging:

```sh
./scripts/gz cleanup export --max-pages 50 --import-after --json
```

After sync, inspect local state:

```sh
./scripts/gz stats --json
./scripts/gz inspect labels --json
./scripts/gz inspect senders --limit 100 --json
```

Update continuity with imported counts, Inbox/archive counts, DB path, current blockers, and next command.

## Phase 4 — Learn the Existing Label System

Before generating actions, study labels as evidence.

Inspect:

- label counts
- top senders per label
- representative threads
- ambiguous or overlapping labels
- stale labels
- labels that look protected or high retrieval value

Existing Gmail labels are evidence, not proof. Archived labeled mail can be treated as `covered-no-op` only when reviewed evidence confirms the existing label fits the thread.

For Inbox Cleanup, learn enough of the label system to classify current Inbox mail safely. For Mailbox Cleanup, perform deeper label study because historical archive organization is in scope.

Ask compact batches of high-leverage questions. Prefer proposed rules over open-ended questionnaires.

Record answers immediately in ignored `private/wiki/` and `data/runs/<run-id>/CONTINUITY.md`. Do not put personal labels, real senders, private domains, family names, or concrete message examples in public docs or public wiki.

## Phase 5 — Analyze and Cluster

Run:

```sh
./scripts/gz cleanup analyze --json
./scripts/gz cleanup cluster --json
```

`analysis.json` is an evidence packet. `clusters.json` is the mailbox-scale work queue. They do not decide the final plan.

Clustering should be sender/domain-first and split mixed senders by normalized subject/body template. Existing labels are summarized as evidence, not used as the organizing axis.

For Inbox Cleanup, prioritize clusters containing Inbox threads. For Mailbox Cleanup, process the full chosen scope.

## Phase 6 — Build the Worklist

Before full-scope processing, confirm the chosen scope. For Mailbox Cleanup, that means every imported thread in scope. For Inbox Cleanup, that means imported Inbox threads. For custom cleanup, that means the declared target set.

Create or update `worklist.json` from `clusters.json` and SQLite.

Recommended process states, not necessarily an enforced machine schema:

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

A `blocked-by-agent` worklist item means the agent has recorded an explicit blocker in continuity/worklist/private notes. It is not a generated coverage state and it is not executable.

Track at minimum: portfolio, cluster IDs, thread counts, Inbox/archive counts, owner, process state, proposed label/action summary, reviewed rule ID, stopgate verdict, and blocker reason.

Do not switch to preview polish, UI work, broad refactors, or nonessential docs while chosen-scope worklist items remain unresolved unless the user redirects.

## Phase 7 — Green-Team Categorization

Assign read-only reviewer agents bounded portfolios when the run size or risk justifies it. Mailbox Cleanup usually needs reviewer waves. Inbox Cleanup may use reviewers only for high-volume, ambiguous, or protected categories.

Each green-team proposal must include evidence: rule ID, portfolio, proposed label/action, optional label removals, archive disposition, optional `markRead`, `keepInbox`, or `keepUnread`, risk/confidence, sender/domain/template evidence, counts, existing-label distribution, representative examples from ignored/generated artifacts, alternatives rejected, split conditions, and exceptions.

## Phase 8 — Categorization Stopgate

Every email-to-label assignment must pass a stopgate before appearing in final coverage or preview.

Record:

- green fit case: why these emails match this label
- red challenge: what might not belong and which alternative labels may fit
- verdict: `pass`, `split`, `relabel`, `downgrade-confidence`, `ask-user`, or `block`
- evidence threshold: bulk pass requires homogeneous sender/template evidence or explicit user guidance
- mismatch threshold: meaningful minority mismatch requires a split

Assignments that fail the stopgate stay out of `plan.json` until revised or explicitly excluded from scope.

## Phase 9 — Red-Team Audit

Run independent read-only audit reviewers when the volume, risk, or ambiguity warrants it. Mailbox Cleanup should use this stage heavily. Inbox Cleanup should at least red-check high-risk categories and broad archive rules.

Red-team reviewers attack label-intent mismatch, mixed clusters, overbroad labels, weak evidence, false confidence, generic fallback abuse, protected-category mistakes, bad archive decisions, unsafe label removals, broad rules that should be exact rules, and Inbox items left without archive strategy during Inbox Cleanup.

Red-team findings must be reconciled. They are not decorative commentary.

## Phase 10 — Reconcile and Process the Tail

For each blocker, choose one:

- split the cluster and rerun review
- relabel and rerun stopgate
- lower confidence but keep a concrete proposed action when evidence supports it
- ask a targeted user question
- record an explicit blocker in continuity/worklist/private notes and keep it out of executable actions
- mark covered-no-op with evidence
- use exact `threadIds` or `messageIds` for sparse or ambiguous long-tail items

Do not use broad fallback labels to close the tail. Final tail work is where exact rules are safest.

For Inbox Cleanup or custom cleanup, explicit blockers may remain if the agent clearly presents them as unresolved/out-of-scope and does not convert them into actions. For full Mailbox Cleanup, blockers should be resolved unless the user explicitly accepts them as named out-of-scope items.

## Phase 11 — Consolidate Reviewed Rules

Write reviewed decisions to ignored `reviewed-rules.json`. This file is central to normal serious cleanup coverage. Fallback/demo/incomplete coverage exists only for diagnostics or bootstrap, not as a valid final cleanup path.

Each rule should include enough evidence to justify the final action and stopgate verdict. Use implementation-compatible fields; avoid inventing unsupported action statuses.

Rule principles:

- Broad sender/domain rules are only for homogeneous recurring streams.
- Mixed senders must be split by template.
- Exact rules beat broad rules.
- Sparse personal, work, suspicious, family, or ambiguous items usually need exact rules.
- Promotion mail should prefer a navigable `Promotions` or `Newsletters` parent over sprawl.
- Do not bulk-remove labels unless replacement is obvious and evidence-backed.
- Preserve source/alias/provenance labels unless the user explicitly approves removal.
- Archived mail can be covered-no-op only when reviewed evidence confirms it already has a useful label.
- For Inbox Cleanup, every reviewed Inbox thread gets an archive proposal unless the rule explicitly sets `keepInbox`, or the agent records a no-op/out-of-scope/blocker reason.
- For Mailbox Cleanup, every Inbox thread in scope gets an archive proposal unless the rule explicitly sets `keepInbox`.
- If archive-to-read is enabled, archive rules for Inbox mail should set `markRead: true` unless the rule explicitly sets `keepUnread`.

## Phase 12 — Generate Coverage and Validate

Run:

```sh
./scripts/gz cleanup coverage --json
```

`cleanup coverage` writes `coverage.json` and `plan.json`. Normal final coverage requires reviewed rules. If coverage reports `review` or `unclassified` items, the agent must reconcile them, narrow/exclude them explicitly, or record blockers outside the executable action set.

For **Inbox Cleanup**, do not claim the CLI independently enforces a separate Inbox Cleanup completion mode. The agent applies a narrowed-scope gate:

- every imported Inbox thread has a proposed action, covered-no-op evidence, or an explicit blocker recorded in continuity/worklist
- every proposed archive action has reason, confidence, and risk
- every email-to-label assignment passed stopgate
- every Inbox thread has an archive action unless explicitly `keepInbox`, covered-no-op, or blocked outside the action set
- archived mail outside selected scope is stated as out of scope
- trash/delete count is `0`
- approved action count is `0` before user approval
- `plan.json` contains proposed mutations only

For **Mailbox Cleanup**, full chosen-scope coverage must satisfy:

- every imported chosen-scope thread is `proposed` or `covered-no-op`
- `unclassified = 0`
- `review = 0`
- final broad fallback count = `0`
- every email-to-label assignment passed stopgate
- every Inbox thread has an archive action unless explicitly `keepInbox`
- `archivedUnlabeledAfterPlan = 0` for archived mail in full Mailbox Cleanup scope
- trash/delete count is `0`
- approved action count is `0` before user approval
- `plan.json` contains proposed mutations only

If the user accepts named blockers as out of scope, keep those blockers outside the final executable action set and treat the run as intentionally narrowed or incomplete. Do not claim full Mailbox Cleanup completion if generated coverage still reports `review > 0`.

For **custom targeted cleanup**, apply completion only to the declared target set. The agent must state included scope, excluded scope, label policy, archive policy, read-state policy, protected categories, and approval cap. Preview summary must say what remains out of scope.

Then validate:

```sh
./scripts/gz plan validate data/runs/<run-id>/plan.json --json
```

If validation fails, fix the plan before preview. Do not preview an invalid plan.

`--allow-fallback --allow-incomplete` is for demo/bootstrap diagnostics only. Do not use it for final cleanup previews.

## Phase 13 — Generate, Open, and Explain Preview

Generate the preview from the exact proposed action set that would be approved:

```sh
./scripts/gz cleanup preview --open
```

The preview is a browser report over the local imported mailbox snapshot with proposed actions simulated on top. It supports before/after review at the user level. Unread rows should reflect Gmail's `UNREAD` label in the selected before/after state.

Preview generation validates the plan first. Invalid plans block preview.

The agent must open or refresh the preview automatically. Do not merely tell the user where it is unless opening fails. If opening fails, state the failure and provide the report path.

After opening the preview, explain it:

```text
The preview shows the local before/after simulation for proposed labels, archive decisions, mark-read decisions, confidence, risk, and representative evidence. It has not changed Gmail.
```

Tell the user what feedback to provide:

```text
Useful feedback: approve a group, rename a label, split a cluster, keep a sender in Inbox, preserve unread status, lower confidence, mark a category protected, exclude a topic entirely, or reduce the execution cap.
```

For Inbox Cleanup, add:

```text
For this Inbox Cleanup preview, focus on whether each Inbox group should leave Inbox, keep unread status, or receive a different label. Archived mail outside the selected scope is intentionally out of scope.
```

For Mailbox Cleanup, add:

```text
For this Mailbox Cleanup preview, focus on whether the taxonomy makes long-term retrieval sense across both Inbox and archived mail in scope.
```

For custom targeted cleanup, include what remains out of scope.

After user feedback:

1. update private wiki notes
2. update the worklist/rules/constraints
3. rerun coverage
4. validate
5. regenerate and reopen preview
6. summarize what changed

## Phase 14 — Approval and Apply Request

Approval order for any Gmail write:

1. Preview the exact proposed action set.
2. Obtain user approval for that exact previewed action set and caps.
3. Mark only those actions `approved`.
4. Generate an approved-only apply request.
5. Dry-run the exact request.
6. Restate the request path, operation counts, and cap.
7. Obtain final execute confirmation.
8. Execute only through the apply runner with `--confirm-apply`.

Natural-language approval is acceptable only when the agent ties it back clearly to the exact previewed action set and caps before marking actions approved. Final execution still requires a second confirmation after dry-run that names the executable request path, operation counts, and cap.

Example approval prompt before request generation:

```text
The preview now reflects the proposed final action set: <N> label actions, <N> archive actions, <N> mark-read actions, <N> labels to create, trash/delete 0. Approve marking this exact previewed set approved with max-actions all and max-archive <cap>, then generating data/runs/<run-id>/apply-request-full.json?
```

Example approved-only request preparation:

```sh
./scripts/gz plan approve data/runs/<run-id>/plan.json --all --limit APPROVED_ACTION_CAP --min-confidence 0.8 --max-risk high --max-archive APPROVED_ARCHIVE_CAP --out data/runs/<run-id>/approved-full-plan.json --json
./scripts/gz apply --plan data/runs/<run-id>/approved-full-plan.json --only-approved --max-archive APPROVED_ARCHIVE_CAP --out data/runs/<run-id>/apply-request-full.json --json
```

The supported request-generation path is `apply --plan ... --only-approved`. Do not use or document legacy handoff flows unless the current implementation has been verified to enforce approved-only behavior. Never imply `proposed` or `review` actions can be handed to Gmail execution.

After dry-run, restate the exact executable request and cap before real writes:

```text
Dry-run planned <N> operations: <N> label batches, <N> mark-read batches, <N> archive batches, <N> labels to create, trash/delete 0. Confirm executing data/runs/<run-id>/apply-request-full.json with max-actions all?
```

Labels to create are derived from labels used by approved actions, not every label mentioned anywhere in a draft plan.

Never mark actions approved because a preview exists. Approval must come from the user.

## Phase 15 — Dry-Run and Apply with Resume

Dry-run checks operation shape only:

```sh
./scripts/gz apply execute --request data/runs/<run-id>/apply-request-full.json --dry-run --max-actions all --json
```

Dry-run output should be interpreted as planned counts, such as labels to create, label batches, mark-read batches, archive batches, total operations, action count, and batch size. It does not prove Gmail final state, does not replace preview, and does not count as approval.

Before real writes, preflight the exact request:

```sh
git status --short
node --check scripts/gmail-zero.mjs
./scripts/gz plan validate data/runs/<run-id>/approved-full-plan.json --only-approved --max-archive APPROVED_ARCHIVE_CAP --json
./scripts/gz apply execute --request data/runs/<run-id>/apply-request-full.json --dry-run --max-actions all --json
```

Preflight must show:

- validation `ok: true`
- dry-run `ok: true`
- trash/delete count `0`
- approved action count equals intended action set
- operation counts are understood
- mark-read batches are expected when `markRead` exists

Execute only after explicit confirmation:

```sh
./scripts/gz apply execute --request data/runs/<run-id>/apply-request-full.json --confirm-apply --max-actions all --resume --json
```

Apply operations are sequential. Do not fan out writes. Operation order is: create labels, apply label add/remove mutations, then archive batches. `markRead` is a label remove mutation for Gmail's `UNREAD` label.

During apply:

- monitor `apply-state.json`
- avoid dumping giant receipt arrays
- if a connector call fails, inspect the error and rerun the same request with `--resume`
- do not manually call connector write tools as a workaround without explicit user approval

`apply-state.json` is local progress state. It should include status, total operations, completed operations, last operation, and error. Resume is based on completed operation tracking; rerun the same request with resume rather than manually restarting or rebuilding operations.

## Phase 16 — Verify and Close

Do not resync the full mailbox as apply verification.

Required checks:

- `apply-state.json` has `status: "applied"`
- `completedOperations` equals `totalOperations`
- `error` is `null`
- latest `apply-log.jsonl` receipt has `status: "applied"`
- receipt operation counts match dry-run plan
- connector response failures are zero or explicitly reconciled

`apply-log.jsonl` is the local JSONL receipt log. If using any `--verify` behavior, remember that top-level output may only summarize how many messages were requested/read back; final label verification requires inspecting returned details, affected IDs, or receipts.

Use a compact receipt parser:

```sh
node -e "const fs=require('fs'); const p='data/runs/<run-id>/apply-log.jsonl'; const r=JSON.parse(fs.readFileSync(p,'utf8').trim().split(/\n/).at(-1)); const ops=r.result?.operations||[]; const byTool={}; let responseFailures=0; for (const op of ops){ byTool[op.tool]=(byTool[op.tool]||0)+1; for (const x of op.result?.responses||[]) if (x?.success===false) responseFailures++; } console.log(JSON.stringify({id:r.id,status:r.status,request:r.request,actions:r.actions?.length||0,operations:ops.length,operationsByTool:byTool,responseFailures,error:r.result?.error??r.error??null},null,2));"
```

Optional targeted verification may read a small sample of exact affected thread IDs.

Update continuity with final apply status, operation counts, receipt path, failures/retries, and whether the run is complete.

## Custom Requests

Custom requests are allowed and should be handled as explicit constraints.

Examples:

- clean only one sender, domain, label, topic, date range, unread set, or starred set
- label only; do not archive
- archive only; do not create new labels unless required
- preserve unread status
- skip or protect finance, legal, family, work, medical, travel, or security alerts
- use existing labels only
- lower action caps for approval

Record custom constraints in continuity:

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

If a custom request conflicts with safety, restate it as a safe plan. Example: “delete all promos” becomes “I can propose archive/label actions for promotional mail; trash/delete is disabled by implementation and still requires preview and approval.”

## Quality Gates

Final cleanup fails if any of these are true:

- Inbox Cleanup leaves imported Inbox threads without a proposed action, covered-no-op evidence, or explicit blocker recorded outside the action set
- Mailbox Cleanup leaves chosen-scope threads unclassified without explicit user-accepted out-of-scope blockers
- unresolved `review` output remains inside the final action set
- full Mailbox Cleanup archived scope remains unlabeled after simulated actions
- a large group is classified only by generic fallback
- a sender-wide rule contains mixed templates requiring different labels
- a low-confidence action becomes executable approval without explicit user approval and validation
- a broad label absorbs messages that should be split by retrieval value
- protected categories are organized without concrete evidence and caution metadata
- Inbox Zero is achieved by over-archiving instead of organizing
- trash or delete appears anywhere

## Private Mailbox Memory

Ignored `private/wiki/` is the durable semantic memory for a mailbox. Suggested files:

```text
private/wiki/taxonomy.md
private/wiki/decision-rules.md
private/wiki/sender-memory.md
private/wiki/thread-memory.md
private/wiki/label-playbook.md
private/wiki/protected-categories.md
private/wiki/unresolved.md
private/wiki/changelog.md
```

Public `wiki/` is for generic rules and templates only.

Question policy:

- ask in batches of 3-7 focused questions
- ask about workflow, scope, labels, sender groups, custom constraints, or reusable templates
- phrase questions as proposed rules
- avoid isolated one-off questions unless they reveal a broader rule or high-risk exception
- record answers immediately in private memory
