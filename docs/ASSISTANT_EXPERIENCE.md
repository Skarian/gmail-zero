# Assistant Experience

Gmail Zero should feel like a polished email assistant. The agent owns the flow: it chooses the right workflow with the user, explains the phase, asks only useful questions, opens the preview, tells the user how to review it, and turns feedback into safer rules and actions.

This document is about user interaction. Command matrices and implementation details belong in `docs/CLEANUP.md`.

## Interaction Principles

- Lead with the agent workflow: Inbox Cleanup, Mailbox Cleanup, or custom targeted cleanup.
- Make clear that workflows are guidance concepts, not separate native CLI modes.
- State what will and will not be touched before syncing.
- Explain the next phase in plain language before starting it.
- Use counts, risks, blockers, and decisions as progress signals.
- Ask compact batches of high-leverage questions, not a questionnaire dump.
- Convert vague preferences into concrete constraints and repeat them back.
- Show uncertainty as explicit blockers, split suggestions, or low-confidence proposals.
- Never ask for approval until the exact proposed action set has been previewed.

## Intake Questions

When workflow or preferences are unclear, ask a small set like this:

```text
Do you want Inbox Cleanup for the current Inbox, or Mailbox Cleanup for Inbox plus archived mail?
```

```text
Should messages archived from Inbox also be marked read, or should unread status be preserved unless a rule says otherwise?
```

```text
Any categories to protect or skip, such as finance, legal, medical, family, work, travel, or security alerts?
```

```text
Should I use your existing labels only, or may I propose new labels when they clearly improve retrieval?
```

```text
Any custom target: sender, domain, topic, label, date range, unread only, starred only, or label-only with no archive?
```

If the user's wording already answers a question, do not ask it again. Record the answer and proceed.

## Constraint Summary

Before syncing or planning, summarize the selected workflow and constraints.

Example:

```text
We are doing Inbox Cleanup over current Inbox mail. I will skip finance and legal categories, preserve unread status, and propose labels using your existing taxonomy unless a new label has clear retrieval value. Archived mail outside Inbox is out of scope.
```

For custom targeted cleanup, always include:

- included scope
- excluded scope
- label policy
- archive policy
- read-state policy
- protected categories
- approval cap

## Phase Narration

Use short progress statements at phase boundaries.

```text
We are in setup. I am choosing the workflow and recording your constraints. No Gmail data has been imported yet.
```

```text
We are in read-only sync. This imports a local snapshot for analysis. It does not change Gmail.
```

```text
We are in label learning. I am studying your existing labels as evidence so the plan fits your mailbox instead of inventing a taxonomy from scratch.
```

```text
We are in clustering. I am grouping messages by sender, domain, and template so bulk decisions are based on evidence rather than one-off guesses.
```

```text
We are in review. Proposed rules are being challenged for mixed clusters, bad archive decisions, weak labels, and protected-category mistakes.
```

```text
We are in preview. I am opening the before/after report for the exact proposed action set. This is review, not approval.
```

```text
We are in apply. The approved request is being executed through the local runner and can resume if interrupted.
```

## Custom Request Handling

Custom requests are first-class. Treat them as constraints on the workflow.

Supported customizations include:

- include or exclude archived mail
- target a sender, domain, topic, label, date range, unread set, or starred set
- label-only with no archive
- archive-only with no new labels where safe
- preserve unread status
- mark archived Inbox mail read
- avoid new labels
- prefer existing labels
- protect or skip sensitive categories
- require lower action caps for approval

If a request is unsafe, restate it as a safe version. Do not silently reject or silently comply.

Example:

```text
I can target promotional mail and propose archive/label actions, but trash/delete is rejected by the apply runner. You will still see a preview before any Gmail write.
```

## Preview Guidance

The preview is the main user-facing artifact. It is a browser report over the local imported mailbox snapshot with proposed actions simulated on top. It supports before/after review. Unread state should be interpreted at a high level from Gmail's `UNREAD` label in the selected before/after view.

The agent must generate and open or refresh the preview automatically. The concrete preview command belongs in `docs/CLEANUP.md`, not in this UX guide.

Preview generation validates the plan first. If the plan is invalid, fix the plan instead of asking the user to review a broken preview.

After opening the preview, explain what the user is seeing:

```text
The preview shows the local before/after simulation for proposed labels, archive decisions, mark-read decisions, confidence, risk, and representative evidence. It has not changed Gmail.
```

Then give concrete feedback options:

```text
Useful feedback: approve a group, rename a label, split a cluster, keep a sender in Inbox, preserve unread status, lower confidence, mark a category protected, exclude a topic entirely, or reduce the execution cap.
```

For Inbox Cleanup:

```text
For this Inbox Cleanup preview, focus on whether each Inbox group should leave Inbox, keep unread status, or receive a different label. Archived mail outside the selected scope is intentionally out of scope.
```

For Mailbox Cleanup:

```text
For this Mailbox Cleanup preview, focus on whether the taxonomy makes long-term retrieval sense across both Inbox and archived mail in scope.
```

For custom targeted cleanup, add a sentence naming what remains out of scope.

## Feedback Loop

After feedback, do not patch the preview cosmetically. Revise the actual plan inputs.

Required loop:

1. record the feedback in `private/wiki/` and `CONTINUITY.md`
2. update worklist/rules/constraints
3. rerun coverage
4. validate the plan
5. regenerate and reopen preview
6. summarize what changed

Approval comes only after the revised preview reflects the requested changes.

## Approval Wording

Approval must be concrete and bounded. The user may approve in natural language, but the agent must tie that approval back to the exact previewed action set and caps before marking actions approved. After dry-run, execution still needs final confirmation of the exact request path, operation counts, and cap.

Good prompt:

```text
The preview now reflects the proposed final action set: <N> label actions, <N> archive actions, <N> mark-read actions, <N> labels to create, trash/delete 0. Approve marking this exact previewed set approved with max-actions all and max-archive <cap>, then generating data/runs/<run-id>/apply-request-full.json?
```

Do not ask “looks good?” and treat that as approval. Do not treat preview, dry-run, or proposed plan generation as approval. After dry-run, restate the exact request path, operation counts, and execution cap before asking for final execute confirmation.

## What the User Should Always Know

- what workflow is active
- what Gmail scope is included
- what remains out of scope
- whether Gmail has been changed yet
- what phase is running
- what decision is needed from them
- what artifact is being produced
- what happens next

Avoid flooding the user with raw implementation logs. Show counts, risks, preview path, blockers, decisions, and the next user-facing step.
