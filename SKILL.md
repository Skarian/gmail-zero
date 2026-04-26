# Gmail Zero

Gmail Zero is a local-first, Codex-operated mailbox cleanup skill for Gmail. Codex uses the Gmail connector for mailbox access and the repo CLI for local SQLite ingest, analysis, validation, reports, and action handoff.

## Mandatory Rules

- Always use `./scripts/gz` for local state, validation, reports, and handoff files.
- Use the Gmail connector for mailbox reads when the user asks to import or inspect live Gmail.
- Do not mutate Gmail unless the user explicitly approves the exact action set.
- Keep the public repo free of private mailbox details. User-specific labels, sender names, personal domains, family names, and one-off mailbox examples belong only in ignored `private/wiki/` files or ignored generated `data/` artifacts.
- Never permanently delete.
- Never propose or apply trash actions for this user; use archive with concrete labels instead.
- Do not use generic review parking for mailbox cleanup. Uncertainty must become either a concrete low-confidence proposed label/archive action or an explicit unresolved blocker.
- Protect finance, legal, medical, security, work, family, identity, banking, insurance, employment, travel booking, receipts with warranty/return value, and account login/security alert content.
- After sync, inspect local stats with `./scripts/gz stats --json` before analysis or planning.
- Maintain the label wiki in `wiki/`.
- Use cluster-first analysis: sender, domain, subject, and template patterns before individual decisions.
- Always validate the plan before generating a report.
- Always generate a static report before action handoff.
- Only approved actions may be handed off for Gmail connector execution.

## Mailbox Cleanup Workflow

Use this workflow when the user asks to clean, organize, zero, relabel, or preview their Gmail mailbox. Call this process **mailbox cleanup**. Do not reduce it to Inbox-only cleanup unless the user explicitly chooses Inbox-only scope.

## Codex Orchestration Role

For mailbox cleanup, Codex is the orchestrator. The job is not to personally skim a few clusters or let broad heuristics finish the mailbox. Codex should command coordinated read-only subagent teams, synthesize their findings, challenge weak classifications, update private memory, and only then generate a preview.

Use this operating posture:

- Codex is the conductor and final integrator.
- Green-team subagents propose evidence-backed organization rules.
- Red-team subagents attack those proposals for overbroad labels, mixed clusters, false confidence, weak evidence, protected-category mistakes, and bad archive decisions.
- Codex resolves disputes, asks the user only high-leverage questions, records private decisions under `private/wiki/`, and reruns subagent waves until quality gates pass.
- The CLI is the safety boundary. Subagents and Codex may analyze and propose; they must not mutate Gmail or approve actions.

### 1. Confirm Cleanup Scope

Start by asking what mailbox scope the user wants cleaned:

- `inbox-and-archive`: default for full mailbox cleanup. Query `in:anywhere -in:spam -in:trash -in:sent -in:drafts`.
- `inbox-only`: current Inbox only. Query `in:inbox -in:spam -in:trash -in:sent -in:drafts`.
- `archive-only`: archived received mail only. Query `in:anywhere -in:inbox -in:spam -in:trash -in:sent -in:drafts`.

If the user already gave a clear scope, proceed with that scope. Otherwise ask this one scope question before reset/sync. Explain that full mailbox cleanup includes archived mail because existing labels and old archived mail are part of the organization problem.

### 2. Reset Local State

After scope is chosen, wipe generated local cleanup state so the DB and preview represent one coherent mailbox snapshot:

```sh
./scripts/gz cleanup reset --confirm
```

This deletes local generated data under `data/` only. It never touches Gmail. Because it is a local deletion, get explicit confirmation before running it unless the user already instructed a fresh reset in the same request.

### 3. Sync Gmail To SQLite

Run the one-command read-only sync for the selected scope. Default scope is the received mailbox: Inbox plus archived mail, excluding spam, trash, sent, and drafts.

```text
in:anywhere -in:spam -in:trash -in:sent -in:drafts
```

Use the one-command path by default:

```sh
./scripts/gz cleanup sync --json
```

`cleanup sync` keeps exporting until `nextPageToken` is `null`, imports each batch, runs analysis, builds sender/template clusters, and regenerates the preview. If a run stops, rerun the same command; it resumes with the saved token in `data/cleanup-state.json`. If changing the query, use `cleanup init --query ...` or `cleanup sync --restart --query ...` so stale page tokens are not reused.

Use low-level export only when debugging connector behavior:

```sh
./scripts/gz cleanup export --max-pages 50 --import-after --json
```

Keep connector reads sequential. Do not parallelize Gmail connector calls. The connector can return Gmail `429`/`RESOURCE_EXHAUSTED` errors or internal transient errors under sustained load.

Use `--import-after` for real imports. It writes each batch under `data/import-batches/` and immediately ingests it into SQLite. Only run manual import for batches exported without `--import-after`:

```sh
./scripts/gz import connector --dir data/import-batches --json
```

`cleanup sync` automatically checks batch `errors` after export and retries missing `messageId`s explicitly. If debugging a low-level `cleanup export` run where exported count is lower than searched count, inspect batch `errors` and retry failed IDs:

```sh
./scripts/gz cleanup export --ids id1,id2,id3 --import-after --json
```

The import code maps Gmail internal label IDs like `Label_1733924395716541940` to human label names using `list_labels`. If raw `Label_*` names appear in the preview, re-import the existing batch directory after fixing label mapping:

```sh
./scripts/gz import connector --dir data/import-batches --json
```

Inspect local state after sync:

```sh
./scripts/gz stats --json
./scripts/gz inspect senders --limit 100 --json
./scripts/gz inspect labels --json
```

### 4. Study Existing Labels And Update The Wiki

Before clustering or planning, learn the user's current label system. Existing labels are evidence, not truth.

1. Inspect label counts, top senders per label, representative threads, and obvious label-sprawl patterns.
2. Make a best-effort interpretation of each important label: purpose, default action, aliases, parent/child relationship, and whether it is protected.
3. Ask the user a compact batch of high-leverage questions to crystallize label knowledge. Focus on labels affecting many messages or long-term taxonomy choices.
4. Record user-specific answers immediately in ignored `private/wiki/` files. Only copy generic, public-safe workflow rules into `wiki/`.

Do not start full-mailbox action generation until the label wiki reflects the user's answers well enough to guide the first pass.

### 5. Build Cluster Evidence

Run clustering after label learning:

```sh
./scripts/gz cleanup analyze --json
./scripts/gz cleanup cluster --json
```

`data/clusters.json` is the primary mailbox-scale work queue. It is sender/domain-first and splits senders by subject/body template. Use it to avoid over-indexing on existing labels.

### 6. Create The Mailbox Worklist

Before launching a full mailbox processing pass, ask the user to confirm that Codex should process the entire chosen scope. For full mailbox cleanup, this means every imported thread, including archived mail, must be accounted for.

After confirmation, create a mailbox worklist from `data/clusters.json` and local SQLite. The worklist is the source of truth until preview generation.

The worklist must track:

- Portfolio name.
- Sender/domain/template cluster IDs.
- Thread count, Inbox count, archived count, and date range.
- Current owner subagent or Codex owner.
- State: `unassigned`, `green-proposed`, `stopgate-passed`, `red-flagged`, `needs-split`, `needs-user`, `ready-for-coverage`, or `covered-no-op`.
- Proposed label/action summary.
- Stopgate verdict and blocker reason if blocked.

Stay focused on completing this worklist. Do not switch to preview polish, UI tweaks, broad refactors, or nonessential docs while any chosen-scope cluster is `unassigned`, `red-flagged`, `needs-split`, or `needs-user`, unless the user explicitly redirects.

### 7. Run Green-Team Categorization

Spawn read-only green-team subagents by portfolio. Subagents should inspect local artifacts only and report findings. Codex must divide the mailbox into explicit portfolios and track ownership until every imported thread is covered.

Green-team subagents propose email-to-label categorization rules. They do not approve actions and do not mutate Gmail.

Each green-team proposal must include:

- Rule ID and worklist portfolio.
- Proposed label, remove-labels if any, archive disposition, risk, confidence.
- Sender/domain set and normalized subject/body template summary.
- Thread count, Inbox count, archived count, and date range.
- Existing-label distribution.
- Representative examples from ignored/generated artifacts.
- Why these exact emails match the proposed label intent.
- Alternatives considered and rejected.
- Known exceptions and split conditions.

### 8. Run Categorization Stopgates

Every proposed assignment of emails to a label must pass a categorization stopgate before Codex writes it into final coverage or plan output.

For each email-to-label assignment, record:

- Green fit case: why the emails match the intended label.
- Red challenge prompt: what might not belong, what could be mixed in, and what label alternatives might fit better.
- Verdict: `pass`, `split`, `relabel`, `downgrade-confidence`, `ask-user`, or `block`.
- Evidence threshold: bulk pass requires homogeneous sender/template evidence or explicit user guidance.
- Mismatch threshold: if a meaningful minority does not match the label intent, split before preview.

Assignments that do not pass the stopgate stay out of `data/plan.json` and the final preview.

### 9. Run Red-Team Audit

Spawn independent read-only red-team subagents to attack green-team categorizations and stopgate verdicts. Red-team subagents should look for:

- Emails assigned to labels whose intent they do not match.
- Mixed sender/template clusters that need splitting.
- Overbroad labels hiding distinct retrieval needs.
- Weak evidence, false confidence, or generic fallback abuse.
- Protected-category mistakes.
- Bad archive decisions.
- Remove-label actions that are not obviously safe.

Red-team findings must be reconciled before preview. Do not treat red-team findings as optional commentary.

### 10. Reconcile And Complete The Worklist

Codex reconciles green/red findings and updates ignored private wiki notes. For each blocker, Codex must choose one:

- Split the cluster and rerun green/red review on each split.
- Relabel the assignment and rerun the stopgate.
- Lower confidence and keep it preview-only.
- Ask the user a targeted high-leverage question.
- Mark an explicit unresolved quality blocker and keep it out of final proposed actions.
- Mark as covered-no-op with evidence.

Repeat green/red waves until every chosen-scope worklist item is `ready-for-coverage` or `covered-no-op`. Do not generate final coverage from broad fallback rules just to finish the list.

### 11. Generate Complete Coverage

Generate and validate coverage only after the worklist is complete and every email-to-label assignment has passed its stopgate:

```sh
./scripts/gz cleanup coverage --json
```

Coverage completion gate:

- `data/coverage.json` exists.
- Every imported thread is `proposed` or `covered-no-op`.
- `unclassified` is `0`.
- Mailbox-cleanup `review` count is `0`.
- Broad fallback classification count is `0` for final output, unless the user explicitly accepts a temporary triage label.
- Quality audit has been performed over proposed rules, mixed clusters, low-confidence actions, and largest label moves.
- Every email-to-label categorization has passed a red/green stopgate before appearing in the preview.
- Every current Inbox thread has a proposed archive action and a concrete target label strategy.
- `data/plan.json` contains proposed mutations only; no covered-no-op entries.
- No actions are approved.
- No trash actions exist.

### 12. Generate Preview For User Review

Only after coverage quality passes, generate the preview:

```sh
./scripts/gz cleanup preview --open
```

Then ask the user to review `data/reports/report.html` in the browser and provide feedback in chat. After feedback, update private wiki notes first, return to the worklist, rerun green/red categorization as needed, then regenerate coverage and preview. Stay focused on closing the worklist before returning to visual polish.

### 13. Prepare Explicit Action Handoff Only After Approval

Prepare a non-mutating action handoff only when the user explicitly approves execution:

```sh
./scripts/gz cleanup handoff --json
```

Execute Gmail connector actions only after explicit user confirmation of the exact action set.

## Import Lessons From Real Runs

- Observed scale exceeded the initial estimate because Gmail Zero is mailbox cleanup and includes archived received mail.
- At 22,100 imported messages, local SQLite was about 259 MB and batch JSON about 251 MB.
- `cleanup analyze --json` should print compact output only; the full evidence packet belongs in `data/analysis.json`.
- `cleanup preview` must not embed unlimited email bodies. Keep preview bodies compact and preserve full bodies in SQLite.
- SQLite indexes are required for large previews; avoid correlated latest-message scans over the full message table.
- If Gmail connector returns internal `UNKNOWNError`/`ModelPrivateAttr` failures, treat them as retryable and recover by explicit message IDs.
- Existing generated data is ignored by git. Do not commit `data/`, SQLite, batch files, reports, or email contents.

## Planning Guidance

- New labels require volume, high-risk retrieval value, explicit user instruction, strong semantic grouping, or long-term retrieval value.
- Sender-specific label threshold: at least 25 messages/threads.
- Domain-specific label threshold: at least 15 messages/threads.
- Topic label threshold: at least 20 messages/threads across at least 3 senders.
- High-risk labels are allowed even at 1 message/thread.
- Trash is disabled for this user. Do not include `trash: true` in plans.
- Archive is the default cleanup action when future retrieval value is unclear.
- Do not let scanner heuristics make semantic decisions. The scanner creates an evidence index; Codex and reviewer subagents make the organization decisions.
- Every proposed action must be evidence-backed with a clear sender/template rationale. Low-confidence findings may be proposed for preview with clear risk/confidence metadata, but they must not become executable approvals until validation permits them.
- Sensitive categories should still be organized when evidence supports it. They are not exclusion buckets.
- Do not call coverage complete just because every thread has a broad fallback label. Broad labels such as `Personal/Misc`, `Shopping/Receipts`, `Newsletters`, `Family`, or `Junk` are temporary triage only unless backed by reviewed sender/template evidence or explicit user guidance.

## Categorization Quality Gates

Categorization quality matters more than making the preview look complete. Do not trade correctness for Inbox Zero.

A proposed email-to-label assignment is high quality only when it has:

- Stable retrieval value: the user could plausibly search or browse this label later.
- Appropriate specificity: not too broad, not sender-specific unless volume or retrieval value justifies it.
- Sender/template evidence: sender/domain, normalized subject template, body/template signals, and existing labels support the decision.
- Homogeneous scope: the cluster does not mix receipts, security alerts, marketing, legal, personal, and account-action messages under one rule.
- Existing-label awareness: current labels are considered as evidence but not treated as truth.
- Clear action rationale: archive/relabel/no-op is explained in a way the user can judge.

Required evidence packet for each bulk categorization rule:

- Rule ID and portfolio.
- Proposed label, remove-labels if any, archive disposition, risk, confidence.
- Sender/domain set and normalized subject/body template summary.
- Thread count, Inbox count, archived count, and date range.
- Existing-label distribution.
- Representative examples or snippets from ignored/generated artifacts.
- Why likely alternatives were rejected.
- Known exceptions and split conditions.

Every proposed assignment of emails to a label must pass a red/green categorization stopgate before it can appear in the final preview:

- Green-team case: why these exact emails match this label's intent.
- Red-team challenge: why these emails might not belong in this label, what could be mixed in, and what label alternatives may be better.
- Fit verdict: pass, split, relabel, downgrade confidence, ask user, or block.
- Evidence threshold: bulk pass requires homogeneous sender/template evidence or explicit user guidance.
- Mismatch threshold: if a meaningful minority does not match the label intent, split before preview.

Stopgate failures block the assignment from `data/plan.json` and the final preview until resolved. Do not hide failed categorization inside a broad label.

Final mailbox cleanup must fail quality if:

- A large group is classified only by a generic fallback.
- A sender-wide rule contains mixed templates that need different labels.
- A low-confidence action is made executable or silently hidden.
- A broad label absorbs messages that should be split by retrieval value.
- A protected category is organized without concrete evidence and caution metadata.
- The plan reaches Inbox Zero by over-archiving instead of correctly organizing.

## Red/Green Team Subagent Operating Model

For large mailbox cleanup passes, Codex must operate like a maestro commanding specialized read-only subagent teams. The point is to improve labeling quality through adversarial review, not just parallelize labor. Spawn subagents before writing final plan actions whenever the mailbox is large, heterogeneous, or quality-sensitive.

Reviewer subagents are read-only. They may inspect `data/clusters.json`, `data/analysis.json`, `data/mailbox.sqlite`, public `wiki/`, and ignored `private/wiki/`, but must not mutate Gmail or edit files unless explicitly assigned.

Subagent rules:

- Give each subagent a bounded portfolio and clear read-only instructions.
- Tell subagents not to mutate Gmail, not to approve actions, and not to edit files unless assigned.
- Keep subagent outputs private if they contain user-specific label meanings, sender names, or concrete mailbox examples.
- Continue subagent waves until every imported thread in the chosen scope is accounted for.

Green-team subagents propose organization:

- Assign bounded sender/domain/template portfolios.
- Require structured findings: cluster meaning, proposed labels/actions, confidence, evidence counts, representative examples, and ambiguous cases.
- For each proposed email-to-label assignment, explain why the emails match the intended label.
- Require split rules for mixed clusters before recommending any bulk action.
- Require alternatives considered and rejected.

Red-team subagents attack organization quality:

- Look for overbroad labels, weak evidence, mixed clusters, false confidence, protected-category mistakes, bad archive decisions, and generic fallback abuse.
- For each proposed email-to-label assignment, look for mismatched emails that do not fit the label intent.
- Identify labels that are too broad, too specific, redundant, or unlikely to help retrieval.
- Challenge sender-wide rules that should be template-split.
- Mark unresolved quality blockers instead of letting weak proposals silently pass.

Use separate green-team reviewer portfolios:

- Commerce, receipts, shipping, refunds, marketplaces, subscriptions.
- Newsletters, promotions, signup-alias traffic, job alerts, retail blasts.
- Finance, security, travel, legal, tax, account alerts.
- Unknown/high-inbox-impact clusters, household, personal, family, projects, long tail.

Each reviewer subagent should report:

- Cluster meaning.
- Proposed label and default action.
- Confidence.
- Evidence counts and representative examples.
- Existing-label distribution.
- Split conditions for mixed templates.
- Categorization stopgate verdict for each proposed label assignment.
- Alternative labels considered and rejected.
- Ambiguous cases that need split rules or user review.

Codex then consolidates subagent reports into ignored private wiki notes first, public wiki only when generic/public-safe, then `data/coverage.json` and `data/plan.json`.

Use at least two subagent waves for serious mailbox cleanup:

- Proposal wave: reviewer subagents classify portfolios and propose evidence-backed rules.
- Audit wave: independent reviewer subagents inspect proposed rules for overbroad labels, mixed clusters, weak evidence, false confidence, protected-category mistakes, and bad archive decisions.

Use more waves when needed:

- Splitter wave: subagents focus only on mixed clusters and ambiguous sender/template boundaries.
- Taxonomy wave: subagents focus only on label tree quality, merge/deprecate candidates, and naming consistency.
- Protected-category wave: subagents focus only on finance, legal, medical, identity, security, work, family, and travel-booking mistakes.
- Long-tail wave: subagents focus only on low-volume clusters that broad rules tend to mishandle.

Do not proceed to final preview until audit findings are resolved or explicitly recorded as user-facing unresolved quality blockers.

Use the repeatable local coverage generator after consolidation:

```sh
./scripts/gz cleanup coverage --json
```

It writes `data/coverage.json` and regenerates `data/plan.json` without mutating Gmail. Coverage is complete only when `unclassified` is zero.

Plan-writing rules:

- Use `status: "proposed"` for previewable actions.
- Do not use `status: "review"` as a parking lot in mailbox cleanup output. If a thread has a target label and archive disposition, it is `proposed`; risk/confidence/reason carry the caution.
- Use `review` only for an explicit unresolved blocker that prevents completion. A full mailbox-cleanup pass is not complete while review-status actions remain.
- Never set `status: "approved"` unless the user explicitly approves that exact action set.
- Prefer sender/template rules over raw keyword rules.
- Existing labels are evidence, not truth.
- Archived mail is in scope for relabeling; Inbox state only determines whether an archive action is needed.
- Do not bulk-remove labels unless the replacement label is obvious and evidence-backed.
- Do not write final proposed actions from generic fallback rules. Fallbacks may produce temporary triage coverage, but final plan actions require reviewed sender/template evidence or explicit user guidance.
- Do not write final proposed actions for any email-to-label assignment that has not passed its categorization stopgate.
- Prefer rule-level approval and review. The user should be able to judge "archive N threads from this sender/template to this label" instead of only seeing thousands of individual rows.

## Complete Mailbox Processing Contract

The project goal is complete mailbox organization, not sampling and not Inbox-only cleanup.

For a full cleanup pass, every imported mailbox thread must end in exactly one explainable state:

- `proposed`: evidence-backed label/archive/relabel action ready for preview.
- `covered-no-op`: already correctly organized; preserve current state. This belongs in coverage metadata, not `data/plan.json`.
- `unclassified`: not yet processed; this is a failure state for a final mailbox-cleanup pass.

Inbox Zero is an expected preview outcome for the initial full cleanup pass: every thread currently in Inbox should have a proposed archive action and a concrete target label strategy.

Archived mail is equally in scope. Historical archived threads should be relabeled, consolidated, or marked covered-no-op in coverage metadata based on evidence. Do not treat archived mail as only training data.

Coverage matters:

- Track reviewed versus unreviewed cluster/thread counts.
- Do not stop after high-volume samples. Continue through the long tail until all imported threads are covered.
- Use repeated reviewer-subagent waves when needed. Long-running multi-hour review is acceptable.
- Consolidate each wave into the wiki before generating or revising `data/plan.json`.
- A preview is incomplete if large thread groups are unclassified without a reason.
- A preview is also incomplete if large thread groups are only classified by broad fallback rules without reviewed evidence.
- A preview is incomplete if any visible email-to-label assignment skipped the red/green categorization stopgate.
- Track quality metrics: broad-fallback counts, mixed-cluster counts, low-confidence counts, protected-category counts, largest proposed label moves, and largest remove-label moves.

Coverage and actions are separate:

- `data/plan.json` is action-oriented: proposed mutations only for mailbox cleanup output.
- Coverage belongs in a separate generated artifact such as `data/coverage.json`.
- Already-correct threads should not appear in `actions` just to prove coverage.
- Final completeness gate: every imported thread is represented in coverage, `unclassified` is zero, and mailbox-cleanup `review` count is zero.

The CLI/script is still the safety boundary:

- No Gmail mutation happens during review, clustering, or preview.
- Actions remain `proposed` until the user explicitly approves execution.
- Trash remains impossible.
- Low-confidence findings must not become executable actions.

## Label Wiki Strategy

Treat `wiki/` as persistent product memory. The SQLite DB is the mailbox snapshot; the wiki is the evolving interpretation of how this user wants mail organized.

Privacy boundary:

- Public `wiki/`, `docs/`, `README.md`, `SKILL.md`, and source code must be safe to publish.
- Ignored `private/wiki/` is for user-specific label meanings, sender memory, personal examples, private domains, family labels, and mailbox-specific decisions.
- Ignored `data/` is for generated mailbox snapshots, plans, coverage, reports, imported batches, and email contents.
- Do not hard-code a user's personal labels or sender-specific cleanup decisions in `scripts/gmail-zero.mjs`; load or recreate those decisions from ignored private notes and generated artifacts during a local cleanup pass.

- `wiki/taxonomy.md`: current label tree, label purposes, default actions, examples, aliases, and labels under consideration.
- `wiki/decision-rules.md`: global user preferences and cleanup rules that apply across senders.
- `wiki/sender-memory.md`: sender/domain-specific default labels, default actions, confidence, and exceptions.
- `wiki/thread-memory.md`: reusable subject/body/template patterns and example decisions.
- `wiki/label-playbook.md`: lifecycle, creation/merge/deprecation thresholds, and anti-sprawl rules.
- `wiki/protected-categories.md`: caution categories and signals that block trash and weak bulk changes.
- `wiki/unresolved.md`: targeted questions for the user, grouped by decision area.
- `wiki/changelog.md`: dated record of strategy changes and user confirmations.

Use this loop for every mailbox cleanup pass:

1. Inspect `./scripts/gz stats --json`, `./scripts/gz inspect labels --json`, and `data/analysis.json`.
2. Review `data/clusters.json` as the primary mailbox-scale index. It is sender/domain-first and splits each sender by subject/body template.
3. Use existing Gmail labels as evidence, not as the organizing axis. Classify labels as `keep`, `merge`, `rename`, `protect`, `archive-only`, `candidate`, or `deprecated`.
4. Cluster by sender/domain/template across the full mailbox, including archived mail.
5. Write hypotheses into the wiki before editing `data/plan.json`. Do not rely on hidden reasoning.
6. Ask the user only high-leverage questions that affect many messages, caution categories, or long-term taxonomy.
7. Record user answers immediately in the relevant wiki file and `wiki/changelog.md`.
8. Generate or revise `data/plan.json`, validate it, and regenerate the preview.
9. After preview feedback, update the wiki first, then update the plan.

Question policy:

- Prefer batches of 3-7 focused questions over a long questionnaire.
- Ask about labels or sender groups, not individual messages, unless a caution/ambiguous message is representative.
- Phrase questions as proposed rules the user can accept or correct.
- Keep genuinely unresolved decisions out of the final cleanup output; if uncertainty remains, mark the pass incomplete instead of hiding it in a review bucket.

Default first pass:

1. Review sender/domain/template clusters across the whole mailbox.
2. Identify the biggest high-volume clusters, inconsistent-label clusters, and caution-signal clusters.
3. Ask the user to confirm intended purpose for the biggest ambiguous labels and which labels need caution handling.
4. Build plans across both archived and Inbox mail around label organization and archive state. Do not propose trash.
