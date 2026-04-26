# Decision Rules

Public cleanup rules for Gmail Zero. Keep this file generic and safe for a public repository.

User-specific mailbox decisions, concrete personal labels, sender names, family labels, private domains, and one-off examples must go under `private/wiki/` or generated ignored `data/` artifacts.

## Global Cleanup Rules

- Never propose or apply trash actions for this user unless the project policy is explicitly changed.
- Use archive with concrete labels instead of trash.
- Do not use generic review parking for uncertainty in mailbox-cleanup output.
- Never permanently delete.
- Preserve retrieval value.

## Archive Safety

- Archive only when the thread is no longer actionable and future Inbox visibility is not needed.

## Trash Safety

- Trash is disabled by default.
- Junk still gets archived, not trashed.

## User Preferences

Add public-safe generic guidance with `./scripts/gz guidance add`.

Write private user-specific guidance to `private/wiki/decision-rules.md`.

## Label-Learning Workflow

Before creating or applying a large cleanup plan:

1. Ask the user to choose cleanup scope: Inbox plus archive, Inbox only, or archive only.
2. Reset generated local state and sync the chosen scope into SQLite.
3. Inspect current mailbox stats, label counts, top senders per label, and representative examples.
4. Make a best-effort interpretation of existing labels and ask high-leverage questions to crystallize label meaning.
5. Write user-specific answers to ignored private wiki files, not public wiki files.
6. Build or refresh `data/clusters.json`.
7. Ask the user to confirm full-scope processing before launching subagent waves.
8. Create and maintain a mailbox worklist. Stay focused on closing it before preview or side work.
9. Use green-team read-only subagents to propose evidence-backed sender/template email-to-label categorizations.
10. Run a categorization stopgate for every proposed assignment of emails to a label.
11. Use red-team read-only subagents to attack those categorizations for label-intent mismatch and quality failures.
12. Reconcile blockers by splitting, relabeling, lowering confidence, asking the user, blocking, or marking covered-no-op.
13. Convert repeated generic observations into public rules only if they do not reveal private mailbox contents.
14. Keep genuinely unresolved rules in ignored private notes; do not hide them in the final plan as generic review.

## First-Pass Defaults

- Do not trash.
- Prefer archive for obvious notifications, newsletters, promotions, and completed receipts only after preview.
- Add caution signals for recent, financial, legal, medical, identity, security, work, family, and travel-booking messages.
- Caution blocks trash and weak broad changes, but clear historical templates can still be labeled or archived after preview.
- Apply existing labels before inventing new labels.
- If a label already exists and is close enough, prefer using it over creating a sibling.

## Question Style

- Ask in batches of 3-7 high-leverage questions.
- Phrase questions as proposed rules, for example: "Treat sender/domain X as Label Y and archive after labeling?"
- Avoid asking about isolated one-off messages unless they reveal a broader rule.
- Do not paste private examples into public docs when recording answers.

## Red/Green Subagent Operating Model

- Scanner heuristics only create an evidence index.
- Semantic decisions come from Codex orchestrating read-only green-team and red-team subagents.
- Codex maintains the mailbox worklist and stays focused on completing it before preview.
- Green-team subagents propose email-to-label categorization rules by portfolio: commerce/receipts, newsletters/promos, finance/security/travel/legal, and unknown/high-impact clusters.
- Green-team output must include cluster meaning, proposed label/action, confidence, evidence counts/examples, existing-label distribution, split conditions, alternatives rejected, and ambiguous cases.
- Red-team subagents audit proposed categorizations for emails that do not match label intent, overbroad labels, mixed clusters, weak evidence, false confidence, protected-category mistakes, bad archive decisions, and generic fallback abuse.
- Repeat green/red waves until quality gates pass.
- Plan actions must be evidence-backed. Low-confidence findings can be proposed for preview with explicit risk/confidence, but they must not become executable approvals until validation permits them.
- Existing labels are evidence, not truth.
- Archived mail is fully in scope for relabeling and organization.

## Categorization Quality Gates

- Do not call a cleanup complete only because every thread received a broad fallback label.
- Broad labels such as newsletters, receipts, junk, family, or miscellaneous are temporary triage unless supported by reviewed sender/template evidence or explicit user guidance.
- Bulk email-to-label assignments require a quality evidence packet: proposed label/action, sender/domain set, normalized template summary, thread count, Inbox/archive split, date range, existing-label distribution, representative examples, rejected alternatives, confidence, risk, and exceptions.
- Every email-to-label assignment must pass a red/green categorization stopgate: green-team fit case, red-team mismatch challenge, and final verdict of pass, split, relabel, downgrade confidence, ask user, or block.
- Split mixed clusters before action generation. A sender-wide rule is valid only when the sender/template group is homogeneous.
- Final preview should expose quality risks: broad-fallback counts, mixed-cluster counts, low-confidence counts, protected-category counts, largest label moves, and largest remove-label moves.
- Inbox Zero achieved through overbroad archive rules is a failure, not success.

## Complete Processing Requirement

- Full cleanup passes must cover every imported thread, not only samples or Inbox threads.
- Every thread should end as `proposed` or `covered-no-op` with an explainable reason in coverage metadata.
- Use `covered-no-op` for already-correctly-organized threads so coverage is explicit without inventing a mutation.
- Do not put `covered-no-op` entries in `data/plan.json`; the plan is for proposed mutations.
- Use `./scripts/gz cleanup coverage --json` to regenerate `data/coverage.json` and `data/plan.json` after reviewer findings are consolidated.
- Inbox Zero in the preview means every current Inbox thread has a proposed archive action and a concrete target label strategy.
- Archived historical mail should be organized too; it is not only training data.
- Long-running multi-agent review waves are acceptable until coverage is complete.
- Do not generate executable approvals from reviewer output. Approval remains a separate explicit user step.
- Do not use review status as a generic caution bucket. Caution belongs in risk, confidence, and reason; unresolved review is a blocker, not a deliverable.
- Do not write final proposed actions from generic fallback rules. Fallbacks can be temporary coverage only until reviewed evidence or user guidance replaces them.
- Do not write final proposed actions for email-to-label assignments that skipped or failed the categorization stopgate.
