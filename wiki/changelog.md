# Changelog

Record public-safe taxonomy and workflow changes here.

Do not record private mailbox facts, concrete personal labels, sender names, private domains, family names, or one-off email examples in this file. Put those in `private/wiki/changelog.md`.

## 2026-04-28

- Corrected documentation language so workflows are not described as native CLI modes.
- Clarified approved-only apply requests, valid action statuses, preview validation, reviewed-rules coverage, dry-run limits, and implementation-level trash rejection.

- Added named workflows: Inbox Cleanup and Mailbox Cleanup as agent workflow concepts: current-Inbox processing versus heavy Inbox/archive organization.
- Added assistant-guided instructions for workflow selection, phase narration, custom constraints, preview coaching, feedback loops, and approval prompts.
- Added separate workflow and assistant-experience docs.
- Reframed public docs around the agent workflow: workflow selection, scope, sync, label learning, worklist, reviewer loop, coverage, preview, approval, apply, and verification.
- Separated public generic policy from ignored private mailbox memory.
- Tightened preview/approval language so dry-run is only connector operation-shape validation and never treated as preview, final-state verification, or approval.
- Replaced user-specific policy phrasing with project/default policy phrasing.
- Added publication checklist for public-repo hygiene and implementation-accuracy checks.

## 2026-04-26

- Added label-wiki operating strategy.
- Established the original mailbox-cleanup workflow: choose scope, reset local state, sync Gmail to SQLite, study labels, ask high-leverage questions, record private answers in ignored wiki files, cluster by sender/domain/template, process chosen scope, generate coverage, then preview.
- Added templates for taxonomy records, sender rules, and thread patterns.
- Established that trash/delete is rejected by implementation; junk cleanup should be archive or caution handling, not delete.
- Clarified that no-op coverage belongs in `coverage.json`, while `plan.json` contains proposed mutations only.
- Added public-repo hygiene rule: private mailbox notes belong under ignored `private/wiki/` or generated ignored `data/`, not public docs, wiki, skill instructions, or source code.
