# Publication Checklist

Use this before publishing the repo.

## Public/Private Boundary

Confirm public files do not include:

- real senders, domains, email addresses, or message snippets
- personal labels or family/project names
- mailbox-specific cleanup preferences
- browser report screenshots or generated previews
- SQLite databases
- connector batches
- apply requests
- apply receipts
- local app-server/session artifacts

Confirm ignored/generated paths are excluded by `.gitignore` and match the repo's actual ignore policy:

```text
data/
private/wiki/   # or private/ if the entire private tree is intentionally ignored
*.sqlite
reports/
import-batches/
apply-state.json
apply-log.jsonl
```

`private/wiki/` is the primary place for user-specific mailbox memory. Public `wiki/` must stay generic. Do not claim all of `private/` is ignored unless `.gitignore` actually does that.

## Workflow Accuracy

Docs should describe:

- Inbox Cleanup and Mailbox Cleanup as **agent workflow concepts**, not built-in CLI modes
- shared tools: scopes, plans, coverage, preview, approved apply requests, and apply execution
- Inbox Cleanup as current-Inbox/narrowed-scope completion
- Mailbox Cleanup as full chosen-scope/heavy completion
- custom targeted cleanup as a narrowed scope with explicit included/excluded boundaries
- workflow selection questions
- recording workflow and constraints in `CONTINUITY.md`

Do not claim workflow fields are guaranteed in `run.json` unless implementation persists them consistently.

## Command Accuracy

Confirm documented commands exist in the real repo:

```sh
./scripts/gz cleanup status --json
./scripts/gz cleanup reset --confirm
./scripts/gz cleanup sync --json
./scripts/gz cleanup analyze --json
./scripts/gz cleanup cluster --json
./scripts/gz cleanup coverage --json
./scripts/gz cleanup preview --open
./scripts/gz plan validate data/runs/<run-id>/plan.json --json
./scripts/gz plan approve data/runs/<run-id>/plan.json --all --out data/runs/<run-id>/approved-full-plan.json --json
./scripts/gz apply --plan data/runs/<run-id>/approved-full-plan.json --only-approved --out data/runs/<run-id>/apply-request-full.json --json
./scripts/gz apply execute --request data/runs/<run-id>/apply-request-full.json --dry-run --max-actions all --json
./scripts/gz apply execute --request data/runs/<run-id>/apply-request-full.json --confirm-apply --max-actions all --resume --json
```

Do not document `cleanup handoff` as a preferred path unless the current implementation has been verified to enforce approved-only behavior. Preferred docs should use `apply --plan ... --only-approved` for request generation.

## Status Vocabulary

Docs must use only valid action statuses:

```text
proposed
review
approved
rejected
applied
failed
```

Do not document `blocked` as a formal generated coverage state. Use “explicit blocker recorded in continuity/worklist/private notes” instead.

## Coverage and Preview

Confirm docs state:

- normal final coverage requires `reviewed-rules.json`
- fallback/demo/incomplete coverage is diagnostic/bootstrap only
- `reviewed-rules.json` is central to serious cleanup runs
- full archive completeness gates apply to full Mailbox Cleanup, not Inbox/custom runs
- Inbox/custom completion is agent-managed narrowed completion
- preview is mandatory before approval
- preview validates the plan first
- invalid plans block preview
- preview is generated from the exact proposed action set under review
- preview is a browser report over the local imported mailbox snapshot with proposed actions simulated on top
- before/after preview is described at a user level
- unread preview behavior is described only at a high level via Gmail's `UNREAD` label
- the agent opens or refreshes preview automatically after generation

## Approval and Apply Safety

Confirm docs state:

- a normal proposed plan is not executable as-is
- only approved actions may be included in an executable apply request
- natural-language approval is acceptable only when tied back to the exact previewed action set and caps before marking actions approved
- dry-run is only a connector operation-shape check
- dry-run reports planned labels to create, label batches, mark-read batches, archive batches, total operations, action count, and batch size
- dry-run does not prove Gmail final state, replace preview, or count as approval
- after dry-run, the agent restates request path, operation counts, and cap before final execute confirmation
- Gmail writes require `apply execute --confirm-apply`
- no other workflow step mutates Gmail
- apply runner rejects trash/delete actions
- labels to create are derived from approved actions
- apply operations are sequential
- operation order is create labels, label add/remove mutations, then archive batches
- resume reruns the same request with `--resume` using completed operation tracking

## Mark-Read Accuracy

Docs should say:

- `markRead` removes Gmail's `UNREAD` label through the label mutation path
- `markRead` has already been live-verified
- no temporary smoke-test workflow is required for `markRead`

## Apply Receipts and Verification

Docs should say:

- apply progress is local `apply-state.json`
- `apply-state.json` includes status, total operations, completed operations, last operation, and error
- apply receipts are local JSONL receipts in `apply-log.jsonl`
- if using `--verify`, top-level output may only summarize requested/read-back messages; final label verification requires inspecting details, affected IDs, or receipts

## Assistant Experience

Confirm `docs/ASSISTANT_EXPERIENCE.md` stays focused on:

- intake
- phase narration
- custom request handling
- preview guidance
- feedback loop
- approval wording

Do not put long command matrices or artifact trees in README or assistant experience docs.

## README Shape

README should stay product/user-facing. It should use one entry phrase:

```text
Help me clean my mailbox.
```

Do not add full command matrices or full generated artifact trees to README.

## Architecture Accuracy

If architecture docs list SQLite tables, verify the table list against current implementation. Otherwise phrase the data model generally.

Architecture should distinguish:

- agent workflow layer
- local CLI state/validation/preview/apply runner
- read-only connector import
- approved-only connector writes
- private wiki vs public wiki

## Reviewer-Agent Accuracy

Docs may describe reviewer agents as part of the intended operating model, but must not claim the CLI enforces reviewer read-only behavior or proves reviewer waves happened.

## Final Hygiene

- Remove temporary manifest/review docs unless intentionally kept as durable product docs.
- Do not keep duplicate publication review/checklist docs.
- Use synthetic examples only.
- Run the relevant verification commands from the real repo and document anything that could not be verified.
