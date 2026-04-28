# AGENTS.md

Instructions for AI agents working in the Gmail Zero repository.

Gmail Zero is a local, preview-first Gmail cleanup system. It imports Gmail into local state, analyzes and previews proposed cleanup actions, and mutates Gmail only through an approved apply request. The main repo risks are accidental Gmail writes, overbroad archive/label behavior, and leaking private mailbox facts into public files.

Treat `SKILL.md` as the canonical Gmail cleanup contract. Treat this file as the root routing and safety contract for agents.

## Prime Directive

Do not mutate Gmail unless every condition below is true:

- the exact proposed action set was previewed for the user
- the user approved that exact previewed action set and execution cap
- only the approved actions were marked `approved`
- an approved-only apply request was generated
- a dry-run was performed against that exact apply request
- the request path, operation counts, trash/delete count, and execution cap were restated to the user
- the user gave final confirmation for that exact executable request and cap
- execution goes through `./scripts/gz apply execute --confirm-apply`

No other path may write to Gmail. Never improvise around this sequence.

## What To Read

Read only what is relevant, but do not skip required docs for the task.

For any mailbox cleanup, Inbox cleanup, Gmail label organization, import/sync, preview, plan, approval, apply request, or Gmail write task:

- read root `SKILL.md` before acting if it has not already been read in the current session or after compaction

For active or resumed cleanup runs:

- run `./scripts/gz cleanup status --json`
- read the returned run-local `CONTINUITY.md` path if it exists
- do not reread continuity every turn unless the run state materially changed or the user asks

For end-to-end cleanup runs, also use:

- `docs/CLEANUP.md` as the operator runbook
- `docs/WORKFLOWS.md` for workflow selection and completion semantics
- ignored `private/wiki/` notes if they exist

For assistant-facing wording, use `docs/ASSISTANT_EXPERIENCE.md`.

For architecture or publication changes, use:

- `docs/ARCHITECTURE.md`
- `docs/PUBLICATION_CHECKLIST.md`

## Workflow Model

Inbox Cleanup and Mailbox Cleanup are agent workflow concepts, not separate native CLI modes. Use the same CLI machinery for both; distinguish them by scope, rigor, and completion gate.

Common workflow scopes:

- Inbox Cleanup: current Inbox mail, usually `in:inbox -in:spam -in:trash -in:sent -in:drafts`
- Mailbox Cleanup: Inbox plus archived received mail, usually `in:anywhere -in:spam -in:trash -in:sent -in:drafts`
- Archive-only cleanup: archived received mail, usually `in:anywhere -in:inbox -in:spam -in:trash -in:sent -in:drafts`
- Custom cleanup: a declared sender, topic, label, date range, unread set, starred set, label, or other explicit target

Before planning, record these in run-local `CONTINUITY.md`:

- workflow
- scope/query
- include/exclude boundaries
- label policy
- archive policy
- read-state policy
- protected categories
- approval caps
- user constraints

Do not assume workflow fields exist in `run.json` unless the implementation writes them.

## Continuity

Do not use a repo-root `.agent/CONTINUITY.md` for Gmail cleanup.

Cleanup continuity is run-local under ignored:

```text
data/runs/<run-id>/CONTINUITY.md
```

Update continuity only after meaningful changes:

- workflow or scope decision
- user constraint or preference
- blocker change
- reviewer outcome
- generated artifact change
- preview change
- approval decision
- apply progress
- verification result

Keep continuity concise and operational. It should let another agent resume the run without rereading the whole chat.

## Public And Private Data Boundary

Do not put private mailbox facts in public files.

Private mailbox facts include:

- real senders, domains, email addresses, and message snippets
- personal labels, family names, employer/project names, and user-specific cleanup preferences
- screenshots, generated previews, connector payloads, apply requests, apply receipts, SQLite data, and local reports

Use ignored locations instead:

```text
private/wiki/
data/runs/<run-id>/
```

Public `wiki/` is only for generic rules and templates. Public docs must use synthetic examples.

## Prior Runs As Evidence

Prior cleanup runs may contain useful local evidence. When starting or resuming a cleanup, inspect previous ignored run artifacts when they are relevant and safe to use.

Useful prior-run artifacts may include:

```text
data/runs/<prior-run-id>/CONTINUITY.md
data/runs/<prior-run-id>/reviewed-rules.json
data/runs/<prior-run-id>/coverage.json
data/runs/<prior-run-id>/plan.json
data/runs/<prior-run-id>/reports/report.html
```

Use prior runs to improve judgment about labels, sender/domain decisions, recurring thread patterns, protected categories, archive/read-state preferences, preview feedback, unresolved blockers, and exclusions.

Do not blindly reuse old actions. Treat prior runs as evidence, not authority. Before carrying a prior decision into the current run, confirm it still fits the current scope, user constraints, mailbox state, and previewed action set.

Never apply actions from a prior run directly. Every current Gmail mutation must be regenerated for the current run, previewed, approved, dry-run, and executed through the current approved apply request.

## Preview, Approval, And Apply Sequence

Preview is mandatory before approval. Preview must be generated from the exact proposed action set the user is being asked to approve. Dry-run is not a substitute for preview.

Use the operator runbook for full command flow. The approval spine is:

1. Validate the plan.
2. Generate and open the before/after browser preview.
3. Incorporate user feedback; regenerate the preview if the plan changes.
4. Get approval for the exact previewed action set and execution cap.
5. Mark only those actions `approved`.
6. Generate an approved-only apply request.
7. Dry-run the exact request.
8. Restate request path, operation counts, trash/delete count, and cap.
9. Get final execute confirmation.
10. Execute through the local apply runner.

Representative commands:

```sh
./scripts/gz plan validate data/runs/<run-id>/plan.json --json
./scripts/gz cleanup preview --open
./scripts/gz apply --plan data/runs/<run-id>/approved-full-plan.json --only-approved --max-archive <approved-archive-cap> --out data/runs/<run-id>/apply-request-full.json --json
./scripts/gz apply execute --request data/runs/<run-id>/apply-request-full.json --dry-run --max-actions <approved-cap> --json
./scripts/gz apply execute --request data/runs/<run-id>/apply-request-full.json --confirm-apply --max-actions <approved-cap> --resume --json
```

Use `--max-actions all` only when the user explicitly approved all actions. Otherwise use the approved numeric cap.

If opening the preview fails, state the failure and provide the report path. Do not ask for approval until the user has access to the preview.

Natural-language approval is acceptable only when tied back to the exact previewed action set and cap. Never mark actions approved merely because a preview exists.

Prefer the approved-plan/apply-request path above. If a legacy or alternate handoff path appears, verify it enforces approved-only behavior before using it; otherwise do not use it for Gmail writes.

## Plan And Status Vocabulary

A normal proposed plan is not executable as-is. `plan.json` contains proposed mutations only. No actions should be approved before user approval.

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

Do not treat `blocked` as a generated coverage state. Record blockers in continuity, worklists, or private notes. Keep blockers out of executable apply requests. If a blocker is resolved into an action, that action must go through normal preview, approval, and approved-only request generation.

Only approved actions may be included in an executable apply request. Do not hand proposed or `review` actions to Gmail execution.

Trash/delete actions must never be proposed for execution. The implementation rejects trash/delete, but agents must still treat their appearance as a hard failure.

## Dry-Run, Execution, And Verification

Dry-run is connector operation-shape validation only. It does not prove final Gmail state, replace preview, or count as approval.

Before real writes, restate:

- executable request path
- planned operation counts
- action count
- label creation count
- archive count or cap
- mark-read behavior if present
- trash/delete count, which must be zero

Apply operations are sequential. Do not fan out Gmail writes.

`markRead` is supported by removing Gmail's `UNREAD` label through the label mutation path.

Verification should rely on local apply state, local apply logs, connector response failures, and targeted reads of affected IDs when needed. Do not claim successful final state from dry-run output.

## Coverage And Completion

Normal final coverage requires reviewed rules. Fallback, demo, or incomplete coverage is diagnostic only and is not a valid final cleanup path.

Inbox Cleanup completion is narrowed to imported Inbox mail:

- every imported Inbox thread has a proposed action, covered-no-op evidence, or explicit blocker outside the executable action set
- every proposed archive action has evidence
- every email-to-label assignment passed the stopgate
- every Inbox thread has an archive action unless explicitly `keepInbox`, covered-no-op, or blocked outside the executable action set
- archived mail outside selected scope is named as out of scope
- trash/delete count is zero
- no action is approved before user approval

Mailbox Cleanup completion applies to the full chosen scope:

- every imported chosen-scope thread is proposed or covered-no-op
- `unclassified = 0`
- `review = 0`
- broad fallback final-action count is zero
- every email-to-label assignment passed the stopgate
- every Inbox thread has an archive action unless explicitly `keepInbox`
- archived mail in full scope has a useful label after simulated actions
- trash/delete count is zero
- no action is approved before user approval

If the user accepts named blockers as out of scope, keep those blockers outside the final executable action set and describe the run as intentionally narrowed or incomplete. Do not claim full Mailbox Cleanup completion if generated coverage still reports unresolved review items.

## Label And Archive Judgment

Existing Gmail labels are evidence, not proof.

Archived labeled mail can be treated as `covered-no-op` only when reviewed evidence confirms the existing label fits.

Broad sender/domain rules require homogeneous recurring evidence. Mixed senders must be split by subject/body template. Exact thread/message rules beat broad rules for sparse, sensitive, suspicious, family, work, or ambiguous mail.

Protected categories require caution:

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
- travel bookings
- receipts with warranty or return value
- account login/security alerts

Caution blocks trash and weak broad changes. It does not block evidence-backed labeling or archive proposals.

If archive-to-read is enabled, archive actions for Inbox mail should set `markRead: true` unless a rule explicitly preserves unread state.

## User Interaction During Cleanup

Ask compact, high-leverage questions. Prefer proposed rules over open-ended questionnaires.

Good question style:

```text
Treat recurring retailer receipt emails as Shopping/Receipts and archive after labeling, except messages with return, warranty, fraud, or action-required signals?
```

Avoid one-off questions unless the answer creates a reusable rule or protects a high-risk item.

When explaining a preview, tell the user what feedback is useful:

```text
Useful feedback: approve a group, rename a label, split a cluster, keep a sender in Inbox, preserve unread status, mark a category protected, exclude a topic, lower confidence, or reduce the execution cap.
```

## Code And Docs Work

Start with read-only exploration before editing. Keep changes inside the repo. Do not modify dotfiles, global configs, or user machine state unless explicitly instructed.

Make the smallest durable change that solves the problem at the right abstraction level. Preserve sound existing style and architecture, but do not preserve weak or accidental structure just because it exists.

Prefer project-local commands and scripts. Do not install system packages. If tooling is missing, say so and provide exact commands the user can run or approve.

For JavaScript syntax checking, use:

```sh
node --check scripts/gmail-zero.mjs
```

Run additional repo-local tests or checks when the real source checkout exposes them. Do not invent successful verification; if you cannot verify something, say exactly what was not verified and why.

Do not run Gmail writes as tests. Gmail writes require the full preview, approval, dry-run, confirmation, and apply sequence.

When editing docs:

- keep `README.md` user-facing and lightweight
- keep `SKILL.md` as the canonical agent contract
- keep `docs/CLEANUP.md` as the operator runbook
- keep `docs/WORKFLOWS.md` focused on workflow selection and completion semantics
- keep `docs/ASSISTANT_EXPERIENCE.md` focused on user-facing guidance, not command matrices
- keep `docs/ARCHITECTURE.md` general unless implementation details are verified against source
- keep public `wiki/` generic
- keep private mailbox notes under ignored `private/wiki/`
- use `docs/PUBLICATION_CHECKLIST.md` before publishing or sharing the repo publicly

## Stop Conditions

Stop and ask the user how to proceed if any of these occur:

- the plan contains trash/delete
- approval is ambiguous or not tied to the exact previewed action set and cap
- dry-run operation counts differ from what was approved
- the apply request contains non-approved actions
- preview cannot be generated or accessed
- preview does not reflect expected before/after state
- private mailbox facts are about to be written to public docs
- Gmail connector behavior differs from the documented apply path
- a command needed for safe execution is missing or behaves differently than documented
