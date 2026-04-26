# Changelog

Record public-safe taxonomy and workflow changes here.

Do not record private mailbox facts, concrete personal labels, sender names, private domains, family names, or one-off email examples in this file. Put those in `private/wiki/changelog.md`.

## 2026-04-26

- Added label-wiki operating strategy.
- Established mailbox-cleanup workflow: choose scope, reset local state, sync Gmail to SQLite, study labels, ask high-leverage questions, record private answers in ignored wiki files, cluster by sender/domain/template, process full scope, generate complete coverage, then preview.
- Added templates for taxonomy records, sender rules, and thread patterns.
- Established that trash is disabled by default; junk cleanup should be archive or caution handling, not delete.
- Reframed clustering safety from broad protected review to lighter caution signals. Caution blocks trash and weak bulk changes, but does not automatically prevent label/archive proposals when templates are clear.
- Added reviewer-agent operating model: scanner indexes evidence, parallel read-only agents assess cluster portfolios, Codex consolidates assessments into wiki rules and proposed plan actions.
- Clarified full cleanup means complete mailbox processing: every imported thread must be proposed or covered-no-op with a reason; Inbox Zero is expected in preview when Inbox is in scope; archived mail is fully in scope for organization.
- Clarified that no-op coverage does not belong in `data/plan.json`. Plan actions are proposed mutations only for completed mailbox-cleanup output; complete per-thread coverage lives in `data/coverage.json`.
- Tightened mailbox-cleanup rigor: review status is a blocker, not a deliverable. Completed cleanup output must have concrete proposed actions or covered-no-op coverage for every thread, with caution represented by risk/confidence/reason.
- Added public-repo hygiene rule: private mailbox notes belong under ignored `private/wiki/` or generated ignored `data/`, not public docs, wiki, skill instructions, or source code.
