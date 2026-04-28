#!/usr/bin/env node
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const DATA_DIR = path.join(ROOT, "data");
const RUNS_DIR = path.join(DATA_DIR, "runs");
const ACTIVE_RUN_ID = resolveActiveRunId();
const RUN_DIR = path.join(RUNS_DIR, ACTIVE_RUN_ID);
const DB_PATH = path.join(RUN_DIR, "mailbox.sqlite");
const CONTINUITY_PATH = path.join(RUN_DIR, "CONTINUITY.md");
const PLAN_PATH = path.join(RUN_DIR, "plan.json");
const REPORT_PATH = path.join(RUN_DIR, "reports", "report.html");
const CLEANUP_STATE_PATH = path.join(RUN_DIR, "cleanup-state.json");
const PULL_REQUEST_PATH = path.join(RUN_DIR, "connector-pull-request.json");
const APPLY_REQUEST_PATH = path.join(RUN_DIR, "apply-request.json");
const APPLY_LOG_PATH = path.join(RUN_DIR, "apply-log.jsonl");
const CLUSTERS_PATH = path.join(RUN_DIR, "clusters.json");
const COVERAGE_PATH = path.join(RUN_DIR, "coverage.json");
const REVIEWED_RULES_PATH = path.join(RUN_DIR, "reviewed-rules.json");
const VERSION = "0.1.0";
const DEFAULT_QUERY = "in:anywhere -in:spam -in:trash";
const DEFAULT_CLEANUP_QUERY = "in:anywhere -in:spam -in:trash -in:sent -in:drafts";
const PROTECTED_KEYWORDS = [
  "finance",
  "tax",
  "legal",
  "medical",
  "identity",
  "security",
  "banking",
  "insurance",
  "employment",
  "work",
  "family",
  "travel booking",
  "receipt with warranty/return value",
  "account login/security alert"
];

const WIKI_FILES = {
  "taxonomy.md": `# Taxonomy

Current label tree, label purposes, default actions, and examples.

## Starter Tree

- Finance
- Legal
- Medical
- Security
- Work
- Family
- Receipts
- Newsletters
- Accounts
- Travel

## Default Actions

- Caution categories use risk/confidence/reason metadata; they are not generic review buckets.
- Newsletters and low-value notifications default to archive after labeling and explicit user approval.
- Do not use trash. Junk still gets archived or organized under concrete labels, not trashed.
`,
  "decision-rules.md": `# Decision Rules

## Global Cleanup Rules

- Never propose or apply trash actions for this user.
- Do not use generic review parking for mailbox cleanup output.
- Uncertainty must become a concrete evidence-backed proposal or an explicit blocker.
- Never permanently delete.
- Preserve retrieval value.

## Archive Safety

- Archive only when the thread is no longer actionable and future Inbox visibility is not needed.

## Trash Safety

- Do not propose or apply trash actions. Junk still gets archived or reviewed, not trashed.

## User Preferences

Add private user guidance with \`./scripts/gz guidance add\`.
Use \`./scripts/gz guidance add --public\` only for generic publish-safe guidance.
`,
  "sender-memory.md": `# Sender Memory

Known senders and domains, default labels/actions, and special handling.

| Sender or Domain | Default Label | Default Action | Notes |
| --- | --- | --- | --- |
`,
  "thread-memory.md": `# Thread Memory

Learned thread patterns, example decisions, and reusable cleanup patterns.
`,
  "label-playbook.md": `# Label Playbook

## Lifecycle

candidate -> provisional -> active -> protected -> deprecated -> merged

## Creation Policy

A new label requires at least one:

1. Volume threshold.
2. High-risk category.
3. Explicit user instruction.
4. Strong semantic bucket.
5. Long-term retrieval value.

## Default Thresholds

- Sender-specific label: >= 25 threads.
- Domain-specific label: >= 15 threads.
- Topic label: >= 20 threads across >= 3 senders.
- High-risk label: allowed even at 1 thread.
`,
  "protected-categories.md": `# Protected Categories

Trash is globally disabled for this user. These categories add caution signals, which block trash and weak broad changes. They do not automatically block evidence-backed label/archive proposals:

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
- travel booking
- receipt with warranty/return value
- account login/security alert
`,
  "unresolved.md": `# Unresolved

Questions Codex should ask the user before changing strategy:

- Which labels should be protected beyond the defaults?
- Which senders should always stay visible in Inbox instead of being archived?
- Which newsletters can be archived automatically after approval?
`,
  "changelog.md": `# Changelog

Record taxonomy and guidance changes here.
`
};

function main() {
  run().catch((error) => {
    const json = process.argv.includes("--json");
    if (json) {
      console.log(JSON.stringify({ ok: false, error: error.message }, null, 2));
    } else {
      console.error(`Error: ${error.message}`);
    }
    process.exitCode = 1;
  });
}

async function run() {
  const { command, args, flags } = parseArgs(process.argv.slice(2));

  if (!command || flags.help) {
    printHelp();
    return;
  }

  switch (command) {
    case "health":
      return output(await health(flags), flags);
    case "import":
      return output(await importCommand(args, flags), flags);
    case "stats":
      return output(await stats(), flags);
    case "inspect":
      return inspect(args, flags);
    case "search":
      return output(await searchMessages(flags), flags);
    case "thread":
      return threadCommand(args, flags);
    case "wiki":
      return output(await wikiCommand(args, flags), flags);
    case "guidance":
      return output(await guidanceCommand(args, flags), flags);
    case "labels":
      return labelsCommand(args, flags);
    case "plan":
      return planCommand(args, flags);
    case "report":
      return output(await generateReport(flags), flags);
    case "apply":
      return applyCommand(args, flags);
    case "cleanup":
      return cleanupCommand(args, flags);
    default:
      throw new Error(`Unknown command: ${command}`);
  }
}

function parseArgs(argv) {
  const args = [];
  const flags = {};
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (!token.startsWith("--")) {
      args.push(token);
      continue;
    }
    const [rawKey, inlineValue] = token.slice(2).split("=", 2);
    const key = camelCase(rawKey);
    if (inlineValue !== undefined) {
      flags[key] = inlineValue;
      continue;
    }
    const next = argv[i + 1];
    if (!next || next.startsWith("--")) {
      flags[key] = true;
      continue;
    }
    flags[key] = next;
    i += 1;
  }
  return { command: args.shift(), args, flags };
}

function camelCase(value) {
  return value.replace(/-([a-z])/g, (_, c) => c.toUpperCase());
}

function printHelp() {
  console.log(`Gmail Zero ${VERSION}

Canonical usage:
  ./scripts/gz <command>

Commands:
  health --json
  import connector --file data/runs/<run-id>/import-batches/batch-001.json --json
  import connector --dir data/runs/<run-id>/import-batches --json
  stats --json
  inspect senders --limit 100 --json
  inspect labels --json
  search --query 'receipt OR invoice' --limit 50 --json
  thread get <thread_id> --json
  wiki init
  wiki refresh
  guidance add --scope global "..."            # private by default
  guidance add --public --scope global "..."   # generic public-safe only
  labels audit --json
  labels propose --json
  plan init --out data/runs/<run-id>/plan.json
  plan validate data/runs/<run-id>/plan.json --json
  plan summary data/runs/<run-id>/plan.json --json
  plan approve data/runs/<run-id>/plan.json --rule RULE_ID --limit 5 --out data/runs/<run-id>/approved-smoke-plan.json --json
  report --plan data/runs/<run-id>/plan.json --out data/runs/<run-id>/reports/report.html
  apply --plan data/runs/<run-id>/approved-smoke-plan.json --only-approved --max-archive 5 --out data/runs/<run-id>/apply-request-smoke.json --json
  apply execute --request data/runs/<run-id>/apply-request-smoke.json --dry-run --max-actions 5 --json
  apply execute --request data/runs/<run-id>/apply-request-smoke.json --confirm-apply --max-actions 5 --verify --json
  apply execute --request data/runs/<run-id>/apply-request-full.json --confirm-apply --max-actions all --resume --json
  apply receipt --request data/runs/<run-id>/apply-request.json --status applied --json
  cleanup init --json
  cleanup status --json
  cleanup sync --json
  cleanup export --max-pages 1 --import-after --json
  cleanup pull-request --json
  cleanup analyze --json
  cleanup cluster --json
  cleanup coverage --json
  cleanup seed-demo --count 14806 --json
  cleanup preview --open
  cleanup handoff --json
  cleanup reset --confirm`);
}

function output(result, flags = {}) {
  if (flags.json) {
    console.log(JSON.stringify(result, null, 2));
    return;
  }
  if (typeof result === "string") {
    console.log(result);
    return;
  }
  console.log(JSON.stringify(result, null, 2));
}

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

function sanitizeRunId(value) {
  return String(value || "")
    .trim()
    .replace(/[^a-zA-Z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 120);
}

function timestampRunId(prefix = "mailbox-cleanup") {
  return `${prefix}-${new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z")}`;
}

function resolveActiveRunId() {
  const explicit = sanitizeRunId(process.env.GMAIL_ZERO_RUN_ID);
  if (explicit) return explicit;
  if (fs.existsSync(RUNS_DIR)) {
    const runs = fs.readdirSync(RUNS_DIR, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => {
        const runId = sanitizeRunId(entry.name);
        const runJson = path.join(RUNS_DIR, runId, "run.json");
        const runDir = path.join(RUNS_DIR, runId);
        const metadata = readJson(runJson, {});
        const dirStat = fs.statSync(runDir);
        const createdAtMs = Date.parse(metadata.createdAt || "");
        const sortMs = Number.isFinite(createdAtMs)
          ? createdAtMs
          : (dirStat.birthtimeMs || dirStat.ctimeMs || 0);
        return { runId, sortMs };
      })
      .filter((entry) => entry.runId)
      .sort((a, b) => b.sortMs - a.sortMs || b.runId.localeCompare(a.runId));
    if (runs[0]?.runId) return runs[0].runId;
  }
  return timestampRunId();
}

function activeRunMetadata(overrides = {}) {
  const existing = readJson(path.join(RUN_DIR, "run.json"), {});
  return {
    version: "0.1",
    runId: ACTIVE_RUN_ID,
    runDir: path.relative(ROOT, RUN_DIR),
    createdAt: existing.createdAt || nowIso(),
    updatedAt: nowIso(),
    ...existing,
    ...overrides,
    artifacts: {
      mailbox: path.relative(ROOT, DB_PATH),
      continuity: path.relative(ROOT, CONTINUITY_PATH),
      cleanupState: path.relative(ROOT, CLEANUP_STATE_PATH),
      importBatches: path.relative(ROOT, path.join(RUN_DIR, "import-batches")),
      analysis: path.relative(ROOT, path.join(RUN_DIR, "analysis.json")),
      clusters: path.relative(ROOT, CLUSTERS_PATH),
      worklist: path.relative(ROOT, path.join(RUN_DIR, "worklist.json")),
      reviewedRules: path.relative(ROOT, REVIEWED_RULES_PATH),
      coverage: path.relative(ROOT, COVERAGE_PATH),
      plan: path.relative(ROOT, PLAN_PATH),
      applyRequest: path.relative(ROOT, APPLY_REQUEST_PATH),
      applyState: path.relative(ROOT, path.join(RUN_DIR, "apply-state.json")),
      applyLog: path.relative(ROOT, APPLY_LOG_PATH),
      report: path.relative(ROOT, REPORT_PATH),
      tmp: path.relative(ROOT, path.join(RUN_DIR, "tmp")),
      ...(existing.artifacts || {}),
      ...(overrides.artifacts || {})
    }
  };
}

function ensureActiveRun(overrides = {}) {
  ensureActiveRunDirs();
  const metadata = activeRunMetadata(overrides);
  writeJson(path.join(RUN_DIR, "run.json"), metadata);
  return metadata;
}

function ensureActiveRunDirs() {
  ensureDir(RUN_DIR);
  ensureDir(path.join(RUN_DIR, "import-batches"));
  ensureDir(path.join(RUN_DIR, "reports"));
  ensureDir(path.join(RUN_DIR, "tmp"));
}

function normalizePath(input, fallback) {
  const value = input || fallback;
  if (!value) return undefined;
  if (path.isAbsolute(value)) return value;
  return path.resolve(ROOT, value);
}

function nowIso() {
  return new Date().toISOString();
}

function id(prefix) {
  return `${prefix}_${crypto.randomBytes(8).toString("hex")}`;
}

function hashText(value = "") {
  return crypto.createHash("sha256").update(value).digest("hex");
}

function readJson(file, fallback = undefined) {
  if (!fs.existsSync(file)) return fallback;
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

function writeJson(file, data) {
  ensureDir(path.dirname(file));
  fs.writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`);
}

function continuityTemplate({ runId, scope = "", query = "", phase = "initialized", started = nowIso() }) {
  return `# Mailbox Cleanup Continuity

## Run
- Run ID: ${runId}
- Scope: ${scope || ""}
- Gmail query: ${query || ""}
- Read-state preference:
- Started: ${started}
- Current phase: ${phase}

## Completed
- Sync:
- Label study:
- Clustering:
- Reviewer waves:
- Coverage:
- Preview:
- Approval:
- Apply:

## Current Metrics
- Imported threads:
- Inbox threads:
- Proposed actions:
- Covered no-op:
- Unclassified:
- Review:
- Archived unlabeled after plan:
- Trash:
- Approved:

## User Decisions
- ...

## Reviewer Waves
- Wave:
- Portfolio:
- Result:
- Blockers:

## Quality Blockers
- ...

## Active Artifacts
- DB:
- Clusters:
- Reviewed rules:
- Coverage:
- Plan:
- Preview:
- Apply request:
- Apply state/log:

## Next Step
- Exact command:
- What to inspect after:
`;
}

function writeContinuityIfMissing(file, options) {
  if (fs.existsSync(file)) return false;
  ensureDir(path.dirname(file));
  fs.writeFileSync(file, continuityTemplate(options));
  return true;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function health(flags) {
  const dbStats = await stats();
  return {
    ok: true,
    mode: "codex-gmail-connector",
    sqlite: {
      path: path.relative(ROOT, DB_PATH),
      exists: fs.existsSync(DB_PATH),
      threads: dbStats.threads,
      messages: dbStats.messages,
      labels: dbStats.labels
    },
    note: "Gmail access is provided by the Codex Gmail connector during a Codex session; the local CLI ingests connector-exported JSON batches."
  };
}

async function importSqlite() {
  try {
    const imported = await import("better-sqlite3");
    return imported.default;
  } catch {
    throw new Error("SQLite commands require dependency installation. Run `npm install` in the repo root.");
  }
}

async function openDb() {
  ensureActiveRunDirs();
  ensureDir(path.dirname(DB_PATH));
  const Database = await importSqlite();
  const db = new Database(DB_PATH);
  db.pragma("journal_mode = WAL");
  db.pragma("foreign_keys = ON");
  db.pragma("busy_timeout = 5000");
  initializeSchema(db);
  return db;
}

function initializeSchema(db) {
  db.exec(`
CREATE TABLE IF NOT EXISTS import_runs (
  id TEXT PRIMARY KEY,
  query TEXT NOT NULL,
  status TEXT NOT NULL,
  started_at TEXT NOT NULL,
  completed_at TEXT,
  last_start INTEGER DEFAULT 0,
  threads_imported INTEGER DEFAULT 0,
  messages_imported INTEGER DEFAULT 0,
  error TEXT
);
CREATE TABLE IF NOT EXISTS threads (
  thread_id TEXT PRIMARY KEY,
  subject TEXT,
  last_message_date TEXT,
  message_count INTEGER NOT NULL,
  labels_json TEXT NOT NULL,
  imported_at TEXT NOT NULL,
  source_run_id TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS messages (
  message_id TEXT PRIMARY KEY,
  thread_id TEXT NOT NULL,
  from_addr TEXT,
  to_addr TEXT,
  cc_addr TEXT,
  bcc_addr TEXT,
  subject TEXT,
  date TEXT,
  plain_body TEXT,
  html_body TEXT,
  raw_content TEXT,
  body_hash TEXT,
  attachments_json TEXT NOT NULL DEFAULT '[]',
  headers_json TEXT NOT NULL DEFAULT '{}',
  imported_at TEXT NOT NULL,
  source_run_id TEXT NOT NULL,
  FOREIGN KEY(thread_id) REFERENCES threads(thread_id)
);
CREATE TABLE IF NOT EXISTS labels (
  name TEXT PRIMARY KEY,
  source TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS thread_labels (
  thread_id TEXT NOT NULL,
  label_name TEXT NOT NULL,
  source TEXT NOT NULL,
  PRIMARY KEY(thread_id, label_name)
);
CREATE TABLE IF NOT EXISTS label_defs (
  label_id TEXT PRIMARY KEY,
  name TEXT UNIQUE NOT NULL,
  status TEXT NOT NULL,
  description TEXT,
  parent_label TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  created_by TEXT NOT NULL,
  merged_into TEXT
);
CREATE TABLE IF NOT EXISTS label_evidence (
  id TEXT PRIMARY KEY,
  label_name TEXT NOT NULL,
  thread_id TEXT NOT NULL,
  message_id TEXT,
  evidence_type TEXT NOT NULL,
  rationale TEXT,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS user_guidance (
  id TEXT PRIMARY KEY,
  scope TEXT NOT NULL,
  target TEXT,
  guidance TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS apply_log (
  id TEXT PRIMARY KEY,
  thread_id TEXT NOT NULL,
  action_json TEXT NOT NULL,
  result_json TEXT,
  status TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_messages_thread_date ON messages(thread_id, date DESC, message_id DESC);
CREATE INDEX IF NOT EXISTS idx_messages_date ON messages(date DESC, message_id DESC);
CREATE INDEX IF NOT EXISTS idx_messages_from_addr ON messages(from_addr);
CREATE INDEX IF NOT EXISTS idx_thread_labels_label_thread ON thread_labels(label_name, thread_id);
CREATE INDEX IF NOT EXISTS idx_import_runs_started ON import_runs(started_at DESC);
`);
}

async function importCommand(args, flags) {
  const source = args[0];
  if (source === "connector" || source === "json") return importConnectorCommand(flags);
  throw new Error("Apps Script import has been removed. Use `./scripts/gz import connector --file <batch.json>` or `--dir <batch-dir>` after exporting batches with the Codex Gmail connector.");
}

async function importConnectorCommand(flags) {
  if (!flags.file && !flags.dir) throw new Error("Missing --file or --dir for connector import.");
  const files = flags.file
    ? [normalizePath(flags.file)]
    : listJsonFiles(normalizePath(flags.dir));
  if (!files.length) throw new Error("No JSON batch files found.");
  const labelMap = buildConnectorLabelMap(files);

  const db = await openDb();
  const runId = id("import");
  const started = nowIso();
  const query = flags.query || inferImportQuery(files) || DEFAULT_QUERY;
  db.prepare("INSERT INTO import_runs (id, query, status, started_at) VALUES (?, ?, ?, ?)").run(runId, query, "running", started);

  let totalThreads = 0;
  let totalMessages = 0;
  try {
    for (const file of files) {
      const connectorBatch = readJson(file);
      const normalized = normalizeConnectorBatch(connectorBatch, file, labelMap);
      importConnectorLabels(db, normalized.labels);
      const imported = importBatch(db, runId, normalized.threads);
      totalThreads += imported.threads;
      totalMessages += imported.messages;

      db.prepare("UPDATE import_runs SET last_start = ?, threads_imported = ?, messages_imported = ? WHERE id = ?")
        .run(totalMessages, totalThreads, totalMessages, runId);
    }
    pruneStaleRawLabels(db);
    db.prepare("UPDATE import_runs SET status = ?, completed_at = ? WHERE id = ?").run("completed", nowIso(), runId);
    return { ok: true, runId, query, filesImported: files.length, threadsImported: totalThreads, messagesImported: totalMessages };
  } catch (error) {
    db.prepare("UPDATE import_runs SET status = ?, error = ?, completed_at = ? WHERE id = ?")
      .run("failed", error.message, nowIso(), runId);
    throw error;
  }
}

function buildConnectorLabelMap(files) {
  const map = new Map();
  for (const file of files) {
    const labels = readJson(file, {})?.labels || [];
    if (!Array.isArray(labels)) continue;
    for (const label of labels) {
      if (!label || typeof label === "string") continue;
      if (label.id && label.name) map.set(label.id, label.name);
      if (label.name) map.set(label.name, label.name);
    }
  }
  return map;
}

function listJsonFiles(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir)
    .filter((name) => name.endsWith(".json"))
    .sort()
    .map((name) => path.join(dir, name));
}

function inferImportQuery(files) {
  for (const file of files) {
    const batch = readJson(file, {});
    if (batch.query) return batch.query;
  }
  return null;
}

function normalizeConnectorBatch(batch, file, labelMap = new Map()) {
  const source = batch.source || "codex-gmail-connector";
  const rawMessages = batch.messages || batch.responses || batch.emails || [];
  if (!Array.isArray(rawMessages)) throw new Error(`Connector batch messages must be an array: ${file}`);
  const threadsById = new Map();

  for (const raw of rawMessages) {
    const message = normalizeConnectorMessage(raw, labelMap);
    const threadId = message.threadId || message.messageId;
    if (!threadsById.has(threadId)) {
      threadsById.set(threadId, {
        threadId,
        subject: message.subject,
        lastMessageDate: message.date,
        messageCount: 0,
        labels: new Set(message.labels),
        messages: []
      });
    }
    const thread = threadsById.get(threadId);
    thread.messageCount += 1;
    thread.messages.push(message);
    for (const label of message.labels) thread.labels.add(label);
    if (!thread.lastMessageDate || (message.date && message.date > thread.lastMessageDate)) {
      thread.lastMessageDate = message.date;
      thread.subject = message.subject || thread.subject;
    }
  }

  return {
    source,
    labels: Array.isArray(batch.labels) ? batch.labels : [],
    threads: [...threadsById.values()].map((thread) => ({
      ...thread,
      labels: [...thread.labels]
    }))
  };
}

function normalizeConnectorMessage(raw, labelMap = new Map()) {
  const messageId = raw.messageId || raw.message_id || raw.id;
  if (!messageId) throw new Error("Connector message is missing id/messageId.");
  const labels = normalizeLabels(raw.labels || raw.labelIds || [], labelMap);
  return {
    messageId,
    threadId: raw.threadId || raw.thread_id || raw.thread?.id || messageId,
    from: raw.from || raw.from_ || "",
    to: arrayToAddressString(raw.to),
    cc: arrayToAddressString(raw.cc),
    bcc: arrayToAddressString(raw.bcc),
    subject: raw.subject || raw.display_title || "",
    date: normalizeTimestamp(raw.email_ts || raw.date || raw.timestamp),
    plainBody: raw.body || raw.plainBody || raw.text || raw.snippet || "",
    attachments: normalizeAttachments(raw.attachments || [], raw.has_attachment),
    labels
  };
}

function normalizeLabels(labels, labelMap = new Map()) {
  return labels
    .map((label) => {
      const value = typeof label === "string" ? label : label.name || label.id;
      return labelMap.get(value) || value;
    })
    .filter(Boolean);
}

function normalizeAttachments(attachments, hasAttachment) {
  if (attachments.length) return attachments;
  return hasAttachment ? [{ name: "unknown", contentType: "unknown", size: null }] : [];
}

function arrayToAddressString(value) {
  if (Array.isArray(value)) return value.join(", ");
  return value || "";
}

function normalizeTimestamp(value) {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toISOString();
}

function importConnectorLabels(db, labels) {
  if (!labels.length) return;
  const createdAt = nowIso();
  const upsertLabel = db.prepare("INSERT OR IGNORE INTO labels (name, source, created_at) VALUES (?, ?, ?)");
  const tx = db.transaction((items) => {
    for (const label of items) {
      const name = typeof label === "string" ? label : label.name;
      if (name) upsertLabel.run(name, "gmail-connector", createdAt);
    }
  });
  tx(labels);
}

function pruneStaleRawLabels(db) {
  db.prepare(`
DELETE FROM labels
WHERE name LIKE 'Label\\_%' ESCAPE '\\'
  AND NOT EXISTS (
    SELECT 1 FROM thread_labels WHERE thread_labels.label_name = labels.name
  )`).run();
}

function importBatch(db, runId, threads) {
  const importedAt = nowIso();
  const upsertThread = db.prepare(`
INSERT INTO threads (thread_id, subject, last_message_date, message_count, labels_json, imported_at, source_run_id)
VALUES (?, ?, ?, ?, ?, ?, ?)
ON CONFLICT(thread_id) DO UPDATE SET
  subject = excluded.subject,
  last_message_date = excluded.last_message_date,
  message_count = excluded.message_count,
  labels_json = excluded.labels_json,
  imported_at = excluded.imported_at,
  source_run_id = excluded.source_run_id`);
  const upsertMessage = db.prepare(`
INSERT INTO messages (message_id, thread_id, from_addr, to_addr, cc_addr, bcc_addr, subject, date, plain_body, body_hash, attachments_json, imported_at, source_run_id)
VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
ON CONFLICT(message_id) DO UPDATE SET
  thread_id = excluded.thread_id,
  from_addr = excluded.from_addr,
  to_addr = excluded.to_addr,
  cc_addr = excluded.cc_addr,
  bcc_addr = excluded.bcc_addr,
  subject = excluded.subject,
  date = excluded.date,
  plain_body = excluded.plain_body,
  body_hash = excluded.body_hash,
  attachments_json = excluded.attachments_json,
  imported_at = excluded.imported_at,
  source_run_id = excluded.source_run_id`);
  const upsertLabel = db.prepare("INSERT OR IGNORE INTO labels (name, source, created_at) VALUES (?, ?, ?)");
  const deleteThreadLabels = db.prepare("DELETE FROM thread_labels WHERE thread_id = ?");
  const insertThreadLabel = db.prepare("INSERT OR IGNORE INTO thread_labels (thread_id, label_name, source) VALUES (?, ?, ?)");

  const tx = db.transaction((items) => {
    let messageCount = 0;
    for (const thread of items) {
      const labels = thread.labels || [];
      upsertThread.run(
        thread.threadId,
        thread.subject || "",
        thread.lastMessageDate || null,
        Number(thread.messageCount || thread.messages?.length || 0),
        JSON.stringify(labels),
        importedAt,
        runId
      );
      deleteThreadLabels.run(thread.threadId);
      for (const label of labels) {
        upsertLabel.run(label, "gmail", importedAt);
        insertThreadLabel.run(thread.threadId, label, "gmail");
      }
      for (const message of thread.messages || []) {
        messageCount += 1;
        upsertMessage.run(
          message.messageId,
          message.threadId || thread.threadId,
          message.from || "",
          message.to || "",
          message.cc || "",
          message.bcc || "",
          message.subject || thread.subject || "",
          message.date || null,
          message.plainBody || "",
          hashText(message.plainBody || ""),
          JSON.stringify(message.attachments || []),
          importedAt,
          runId
        );
      }
    }
    return { threads: items.length, messages: messageCount };
  });
  return tx(threads);
}

async function withDbIfExists(callback, fallback) {
  if (!fs.existsSync(DB_PATH)) return fallback;
  const db = await openDb();
  return callback(db);
}

async function stats() {
  return withDbIfExists((db) => {
    const row = db.prepare(`
SELECT
  (SELECT COUNT(*) FROM threads) AS threads,
  (SELECT COUNT(*) FROM messages) AS messages,
  (SELECT COUNT(*) FROM labels) AS labels,
  (SELECT COUNT(DISTINCT thread_id) FROM thread_labels WHERE label_name = 'INBOX') AS inboxThreads,
  (SELECT COUNT(*) FROM import_runs) AS importRuns`).get();
    const latestRun = db.prepare("SELECT id, query, status, started_at, completed_at, threads_imported, messages_imported FROM import_runs ORDER BY started_at DESC LIMIT 1").get() || null;
    return { ok: true, ...row, latestRun };
  }, { ok: true, threads: 0, messages: 0, labels: 0, inboxThreads: 0, importRuns: 0, latestRun: null });
}

async function inspect(args, flags) {
  const subject = args[0];
  if (subject === "senders") return output(await inspectSenders(flags), flags);
  if (subject === "labels") return output(await inspectLabels(flags), flags);
  throw new Error("Usage: inspect senders|labels");
}

async function inspectSenders(flags) {
  const limit = Number(flags.limit || 100);
  return withDbIfExists((db) => {
    const messages = db.prepare("SELECT thread_id, from_addr AS fromAddr, date FROM messages WHERE from_addr IS NOT NULL AND from_addr != ''").all();
    const groups = new Map();
    for (const message of messages) {
      const email = extractEmailAddress(message.fromAddr);
      const sender = email || message.fromAddr.toLowerCase();
      const domain = email.includes("@") ? email.split("@").pop() : "";
      if (!groups.has(sender)) groups.set(sender, { sender, domain, threadIds: new Set(), messages: 0, latestDate: null });
      const group = groups.get(sender);
      group.threadIds.add(message.thread_id);
      group.messages += 1;
      if (!group.latestDate || (message.date && message.date > group.latestDate)) group.latestDate = message.date;
    }
    const rows = [...groups.values()]
      .map((group) => ({
        sender: group.sender,
        domain: group.domain,
        threads: group.threadIds.size,
        messages: group.messages,
        latestDate: group.latestDate
      }))
      .sort((a, b) => b.threads - a.threads || b.messages - a.messages || a.sender.localeCompare(b.sender))
      .slice(0, limit);
    return { ok: true, senders: rows };
  }, { ok: true, senders: [] });
}

function extractEmailAddress(value = "") {
  const match = String(value).match(/<([^>]+)>/);
  return (match ? match[1] : value).trim().toLowerCase();
}

async function inspectLabels() {
  return withDbIfExists((db) => {
    const labels = db.prepare(`
SELECT labels.name, labels.source, COUNT(thread_labels.thread_id) AS threads
FROM labels
LEFT JOIN thread_labels ON thread_labels.label_name = labels.name
GROUP BY labels.name
ORDER BY threads DESC, labels.name ASC`).all();
    return { ok: true, labels };
  }, { ok: true, labels: [] });
}

async function searchMessages(flags) {
  const query = flags.query;
  if (!query) throw new Error("Missing --query");
  const limit = Number(flags.limit || 50);
  return withDbIfExists((db) => {
    const terms = query.split(/\s+OR\s+|\s+/i).filter(Boolean).slice(0, 8);
    if (!terms.length) return { ok: true, results: [] };
    const where = terms.map(() => "(subject LIKE ? OR plain_body LIKE ? OR from_addr LIKE ?)").join(" OR ");
    const params = terms.flatMap((term) => [`%${term}%`, `%${term}%`, `%${term}%`]);
    const rows = db.prepare(`
SELECT thread_id AS threadId, message_id AS messageId, from_addr AS from, subject, date,
       substr(replace(replace(plain_body, char(10), ' '), char(13), ' '), 1, 240) AS snippet
FROM messages
WHERE ${where}
ORDER BY date DESC
LIMIT ?`).all(...params, limit);
    return { ok: true, query, results: rows };
  }, { ok: true, query, results: [] });
}

async function threadCommand(args, flags) {
  if (args[0] !== "get" || !args[1]) throw new Error("Usage: thread get <thread_id>");
  return output(await getThread(args[1]), flags);
}

async function getThread(threadId) {
  return withDbIfExists((db) => {
    const thread = db.prepare("SELECT thread_id AS threadId, subject, last_message_date AS lastMessageDate, message_count AS messageCount, labels_json AS labelsJson FROM threads WHERE thread_id = ?").get(threadId);
    if (!thread) throw new Error(`Unknown thread ID: ${threadId}`);
    const messages = db.prepare("SELECT message_id AS messageId, from_addr AS from, to_addr AS toAddr, cc_addr AS cc, bcc_addr AS bcc, subject, date, plain_body AS plainBody, attachments_json AS attachmentsJson FROM messages WHERE thread_id = ? ORDER BY date ASC").all(threadId);
    return {
      ok: true,
      thread: {
        ...thread,
        labels: JSON.parse(thread.labelsJson || "[]"),
        messages: messages.map((message) => ({
          ...message,
          attachments: JSON.parse(message.attachmentsJson || "[]")
        }))
      }
    };
  }, { ok: false, thread: null });
}

async function wikiCommand(args) {
  const action = args[0];
  if (action === "init") {
    const wikiDir = path.join(ROOT, "wiki");
    ensureDir(wikiDir);
    for (const [name, content] of Object.entries(WIKI_FILES)) {
      const file = path.join(wikiDir, name);
      if (!fs.existsSync(file)) fs.writeFileSync(file, content);
    }
    return { ok: true, wikiDir: path.relative(ROOT, wikiDir), files: Object.keys(WIKI_FILES) };
  }
  if (action === "refresh") {
    await wikiCommand(["init"]);
    const summary = await stats();
    const changelog = path.join(ROOT, "wiki", "changelog.md");
    fs.appendFileSync(changelog, `\n## ${nowIso()}\n\n- Refreshed wiki from local state: ${summary.threads} threads, ${summary.labels} labels.\n`);
    return { ok: true, refreshedAt: nowIso(), stats: summary };
  }
  throw new Error("Usage: wiki init|refresh");
}

async function guidanceCommand(args, flags) {
  if (args[0] !== "add") throw new Error("Usage: guidance add [--public] --scope <scope> [--target <target>] \"...\"");
  const guidance = args.slice(1).join(" ").trim();
  if (!flags.scope) throw new Error("Missing --scope");
  if (!guidance) throw new Error("Missing guidance text");

  const db = await openDb();
  const createdAt = nowIso();
  db.prepare("INSERT INTO user_guidance (id, scope, target, guidance, created_at) VALUES (?, ?, ?, ?, ?)")
    .run(id("guidance"), flags.scope, flags.target || null, guidance, createdAt);

  await wikiCommand(["init"]);
  const publicGuidance = Boolean(flags.public);
  const guidanceDir = publicGuidance ? path.join(ROOT, "wiki") : path.join(ROOT, "private", "wiki");
  ensureDir(guidanceDir);
  const decisionRules = path.join(guidanceDir, "decision-rules.md");
  if (!fs.existsSync(decisionRules)) {
    fs.writeFileSync(decisionRules, publicGuidance
      ? "# Decision Rules\n\nPublic-safe generic guidance only. Do not record private mailbox facts here.\n"
      : "# Private Decision Rules\n\nIgnored mailbox-specific guidance for local cleanup runs.\n");
  }
  fs.appendFileSync(decisionRules, `\n## User Guidance ${createdAt}\n\n- Scope: ${flags.scope}\n- Target: ${flags.target || "n/a"}\n- Guidance: ${guidance}\n`);
  return {
    ok: true,
    scope: flags.scope,
    target: flags.target || null,
    guidance,
    privacy: publicGuidance ? "public" : "private",
    path: path.relative(ROOT, decisionRules)
  };
}

async function labelsCommand(args, flags) {
  const action = args[0];
  if (action === "audit") return output(await labelsAudit(), flags);
  if (action === "propose") return output(await labelsPropose(), flags);
  throw new Error("Usage: labels audit|propose");
}

async function cleanupCommand(args, flags) {
  const action = args[0];
  if (action === "init") return output(await cleanupInit(flags), flags);
  if (action === "status") return output(await cleanupStatus(), flags);
  if (action === "sync") return output(await cleanupSync(flags), flags);
  if (action === "export") return output(await cleanupExport(flags), flags);
  if (action === "analyze") return output(await cleanupAnalyze(flags), flags);
  if (action === "cluster") return output(await cleanupCluster(flags), flags);
  if (action === "coverage") return output(await cleanupCoverage(flags), flags);
  if (action === "seed-demo") return output(await cleanupSeedDemo(flags), flags);
  if (action === "preview") return output(await cleanupPreview(flags), flags);
  if (action === "handoff") return output(await cleanupHandoff(flags), flags);
  if (action === "pull-request" || action === "export-request") return output(await cleanupExportRequest(flags), flags);
  if (action === "reset") return output(await cleanupReset(flags), flags);
  throw new Error("Usage: cleanup init|status|sync|export|pull-request|analyze|cluster|coverage|seed-demo|preview|handoff|export-request|reset");
}

async function cleanupInit(flags) {
  await wikiCommand(["init"]);
  const query = flags.query || DEFAULT_CLEANUP_QUERY;
  const scope = flags.scope || null;
  const run = ensureActiveRun({
    scope,
    query,
    phase: "initialized"
  });
  const continuityCreated = writeContinuityIfMissing(CONTINUITY_PATH, {
    runId: ACTIVE_RUN_ID,
    scope,
    query,
    phase: "initialized",
    started: run.createdAt
  });
  const state = {
    version: "0.1",
    mode: "codex-gmail-connector",
    runId: ACTIVE_RUN_ID,
    runDir: path.relative(ROOT, RUN_DIR),
    query,
    batchSize: Number(flags.batchSize || 100),
    batchReadSize: Number(flags.batchReadSize || 25),
    status: "initialized",
    createdAt: nowIso(),
    updatedAt: nowIso(),
    importBatchesDir: path.relative(ROOT, path.join(RUN_DIR, "import-batches")),
    planPath: path.relative(ROOT, PLAN_PATH),
    reportPath: path.relative(ROOT, REPORT_PATH),
    applyRequestPath: path.relative(ROOT, APPLY_REQUEST_PATH)
  };
  writeJson(CLEANUP_STATE_PATH, state);
  if (!fs.existsSync(PLAN_PATH)) await planInit({ out: PLAN_PATH });
  return {
    ok: true,
    run,
    continuity: {
      path: path.relative(ROOT, CONTINUITY_PATH),
      created: continuityCreated
    },
    state,
    next: [
      "Run ./scripts/gz cleanup sync --json.",
      "For low-level debugging, run ./scripts/gz cleanup export --max-pages 1 --import-after --json.",
      "This uses Codex app-server to call Gmail connector read tools and write local batch files.",
      `Run ./scripts/gz import connector --dir ${path.relative(ROOT, path.join(RUN_DIR, "import-batches"))} --json only for batches that were exported without --import-after.`
    ]
  };
}

async function cleanupStatus() {
  const state = readJson(CLEANUP_STATE_PATH, null);
  const dbStats = await stats();
  const plan = fs.existsSync(PLAN_PATH) ? readJson(PLAN_PATH) : null;
  const reportExists = fs.existsSync(REPORT_PATH);
  const clustersExists = fs.existsSync(CLUSTERS_PATH);
  const coverageFile = readJson(COVERAGE_PATH, null);
  const coverage = coverageFile ? summarizeCoverage(coverageFile) : null;
  const coverageGateFailures = coverageFile ? finalCoverageGateFailures(coverageFile) : [];
  const applyRequestExists = fs.existsSync(APPLY_REQUEST_PATH);
  const continuityExists = fs.existsSync(CONTINUITY_PATH);
  const pullRequest = fs.existsSync(PULL_REQUEST_PATH) ? readJson(PULL_REQUEST_PATH) : null;
  const batchDir = path.join(RUN_DIR, "import-batches");
  const batchCount = fs.existsSync(batchDir) ? listJsonFiles(batchDir).length : 0;
  return {
    ok: true,
    run: activeRunMetadata(),
    initialized: Boolean(state),
    state,
    batches: batchCount,
    sqlite: dbStats,
    continuity: continuityExists ? path.relative(ROOT, CONTINUITY_PATH) : null,
    clusters: clustersExists ? path.relative(ROOT, CLUSTERS_PATH) : null,
    coverage: coverage ? {
      path: path.relative(ROOT, COVERAGE_PATH),
      ok: coverageGateFailures.length === 0,
      gateFailures: coverageGateFailures,
      ...coverage
    } : null,
    pullRequest: pullRequest ? {
      path: path.relative(ROOT, PULL_REQUEST_PATH),
      query: pullRequest.query,
      searchPageSize: pullRequest.searchPageSize,
      readBatchSize: pullRequest.readBatchSize,
      createdAt: pullRequest.createdAt
    } : null,
    plan: plan ? summarizePlan(plan) : null,
    reportExists,
    applyRequestExists,
    next: cleanupNextStep({ state, dbStats, plan, reportExists, coverage, coverageGateFailures })
  };
}

function cleanupNextStep({ state, dbStats, plan, reportExists, coverage, coverageGateFailures = [] }) {
  if (!state) return "Run ./scripts/gz cleanup init.";
  if (!dbStats.messages) return "Run ./scripts/gz cleanup sync --json.";
  if (state.nextPageToken) return "Run ./scripts/gz cleanup sync --json to continue the read-only Gmail import.";
  if (!plan) return "Run ./scripts/gz cleanup analyze --json to create a local analysis packet.";
  if (!coverage) return "Run ./scripts/gz cleanup coverage --json after reviewed rules are consolidated.";
  if (coverageGateFailures.length) return `Finish coverage/tail processing before preview/apply: ${coverageGateFailures.join(" ")}`;
  if (!reportExists) return "Run ./scripts/gz cleanup preview.";
  return "Review the report, add feedback with guidance commands, regenerate preview, then ask Codex to execute only when satisfied.";
}

async function cleanupSync(flags) {
  const existingState = readJson(CLEANUP_STATE_PATH, null);
  const query = flags.query || existingState?.query || DEFAULT_CLEANUP_QUERY;
  if (!existingState) await cleanupInit({ query });

  const activeState = readJson(CLEANUP_STATE_PATH, {});
  const dbStats = await stats();
  const alreadyComplete = activeState.query === query && activeState.nextPageToken === null && dbStats.messages > 0 && !flags.restart && !flags.force;
  const exportResult = alreadyComplete
    ? {
        ok: true,
        query,
        pages: 0,
        searchedMessages: 0,
        exportedMessages: 0,
        importedMessages: 0,
        filesWritten: 0,
        nextPageToken: null,
        note: "Existing sync is complete; use --restart or --force to refresh from Gmail."
      }
    : await cleanupExport({
        ...flags,
        query,
        maxPages: flags.maxPages || "all",
        importAfter: true
      });

  const recovery = await recoverMissingBatchErrors({ ...flags, query });
  const analyze = flags.skipAnalyze ? null : await cleanupAnalyze(flags);
  const cluster = flags.skipCluster ? null : await cleanupCluster(flags);
  const preview = flags.skipPreview ? null : await cleanupPreview(flags);
  const finalStatus = await cleanupStatus();

  return {
    ok: true,
    query,
    complete: !exportResult.nextPageToken,
    export: summarizeExportResult(exportResult),
    recovery,
    analyze: analyze ? {
      analysisPath: analyze.analysisPath,
      topSenders: analyze.topSenders || 0,
      recentExamples: analyze.recentExamples || 0,
      protectedExamples: analyze.protectedExamples || 0
    } : null,
    cluster: cluster ? {
      path: cluster.path,
      senderClusters: cluster.senderClusters,
      includedClusters: cluster.includedClusters,
      passwordResetThreads: cluster.passwordResetThreads,
      cautionThreads: cluster.cautionThreads
    } : null,
    preview: preview ? {
      report: preview.report,
      validation: preview.validation
    } : null,
    status: finalStatus,
    note: exportResult.nextPageToken
      ? "Sync paused with a saved nextPageToken; rerun cleanup sync to continue."
      : "Read-only Gmail sync complete. Gmail was not mutated."
  };
}

function summarizeExportResult(result) {
  return {
    ok: result.ok,
    query: result.query,
    pages: result.pages,
    searchedMessages: result.searchedMessages,
    exportedMessages: result.exportedMessages,
    importedMessages: result.importedMessages,
    filesWritten: result.filesWritten,
    nextPageToken: result.nextPageToken,
    note: result.note
  };
}

async function recoverMissingBatchErrors(flags) {
  const ids = await collectUnrecoveredBatchErrorIds();
  if (!ids.length) return { attempted: false, missingBefore: 0, recovered: 0, missingAfter: 0 };
  const recoveryResult = await cleanupExport({
    ...flags,
    ids: ids.join(","),
    importAfter: true,
    maxPages: 1
  });
  const remaining = await collectUnrecoveredBatchErrorIds();
  return {
    attempted: true,
    missingBefore: ids.length,
    recovered: ids.length - remaining.length,
    missingAfter: remaining.length,
    export: summarizeExportResult(recoveryResult)
  };
}

async function collectUnrecoveredBatchErrorIds() {
  const batchDir = path.join(RUN_DIR, "import-batches");
  if (!fs.existsSync(batchDir) || !fs.existsSync(DB_PATH)) return [];
  const errorIds = [];
  for (const file of listJsonFiles(batchDir)) {
    const batch = readJson(file, {});
    for (const error of batch.errors || []) {
      if (error?.messageId) errorIds.push(error.messageId);
    }
  }
  const unique = [...new Set(errorIds)];
  if (!unique.length) return [];
  const Database = await importSqlite();
  const db = new Database(DB_PATH, { readonly: true });
  try {
    const hasMessage = db.prepare("SELECT 1 FROM messages WHERE message_id = ?");
    return unique.filter((messageId) => !hasMessage.get(messageId));
  } finally {
    db.close();
  }
}

async function cleanupExport(flags) {
  ensureActiveRun({ phase: "exporting" });
  const state = readJson(CLEANUP_STATE_PATH, {});
  const query = flags.query || state.query || DEFAULT_CLEANUP_QUERY;
  const pageSize = clampInt(flags.pageSize || flags.batchSize || state.batchSize || 100, 1, 500);
  const readBatchSize = clampInt(flags.readBatchSize || state.batchReadSize || 25, 1, 50);
  const maxPages = flags.maxPages === "all" ? Infinity : clampInt(flags.maxPages || 1, 1, 100000);
  const maxMessages = flags.maxMessages ? clampInt(flags.maxMessages, 1, 1000000) : Infinity;
  const canResumeStateToken = state.query === query && !flags.restart;
  const startToken = flags.pageToken || (canResumeStateToken ? state.nextPageToken : null) || null;
  const outDir = normalizePath(flags.outDir, path.join(RUN_DIR, "import-batches"));
  ensureDir(outDir);

  const client = await createCodexAppServerClient();
  let pages = 0;
  let searchedMessages = 0;
  let exportedMessages = 0;
  let importedMessages = 0;
  let writtenFiles = 0;
  let nextPageToken = startToken;
  let labels = null;
  const files = [];

  try {
    const labelResult = await callGmailToolWithRetry(client, "gmail_list_labels", {});
    labels = Array.isArray(labelResult.labels) ? labelResult.labels : [];

    const explicitIds = parseMessageIds(flags.ids);
    if (explicitIds.length) {
      for (let index = 0; index < explicitIds.length; index += readBatchSize) {
        const allowed = explicitIds.slice(index, index + readBatchSize);
        const { messages, errors } = await readGmailMessagesWithRetry(client, allowed);
        const file = path.join(outDir, `batch-${String(nextBatchNumber(outDir)).padStart(4, "0")}.json`);
        writeJson(file, {
          version: "0.1",
          source: "codex-gmail-connector",
          query,
          pageToken: null,
          nextPageToken: null,
          exportedAt: nowIso(),
          labels,
          messages,
          errors
        });
        files.push(path.relative(ROOT, file));
        writtenFiles += 1;
        searchedMessages += allowed.length;
        exportedMessages += messages.length;
        if (flags.importAfter) {
          const imported = await importConnectorCommand({ file });
          importedMessages += imported.messagesImported;
        }
      }
      nextPageToken = state.nextPageToken || null;
      pages = 0;
    }

    while (!explicitIds.length && pages < maxPages && exportedMessages < maxMessages) {
      const searchArgs = { query, max_results: pageSize };
      if (nextPageToken) searchArgs.next_page_token = nextPageToken;
      const page = await callGmailToolWithRetry(client, "gmail_search_email_ids", searchArgs);
      const messageIds = Array.isArray(page.message_ids) ? page.message_ids : [];
      searchedMessages += messageIds.length;
      nextPageToken = page.next_page_token || null;
      pages += 1;
      if (!messageIds.length) break;

      for (let index = 0; index < messageIds.length && exportedMessages < maxMessages; index += readBatchSize) {
        const chunk = messageIds.slice(index, index + readBatchSize,);
        const allowed = chunk.slice(0, Math.max(0, maxMessages - exportedMessages));
        if (!allowed.length) break;
        const { messages, errors } = await readGmailMessagesWithRetry(client, allowed);
        const file = path.join(outDir, `batch-${String(nextBatchNumber(outDir)).padStart(4, "0")}.json`);
        writeJson(file, {
          version: "0.1",
          source: "codex-gmail-connector",
          query,
          pageToken: searchArgs.next_page_token || null,
          nextPageToken,
          exportedAt: nowIso(),
          labels,
          messages,
          errors
        });
        files.push(path.relative(ROOT, file));
        writtenFiles += 1;
        exportedMessages += messages.length;
        if (flags.importAfter) {
          const imported = await importConnectorCommand({ file });
          importedMessages += imported.messagesImported;
        }
      }

      if (!nextPageToken) break;
    }
  } finally {
    client.close();
  }

  writeJson(CLEANUP_STATE_PATH, {
    ...state,
    version: state.version || "0.1",
    mode: "codex-gmail-connector",
    query,
    batchSize: state.batchSize || 100,
    batchReadSize: state.batchReadSize || 25,
    status: "exported",
    updatedAt: nowIso(),
    importBatchesDir: path.relative(ROOT, outDir),
    planPath: state.planPath || path.relative(ROOT, PLAN_PATH),
    reportPath: state.reportPath || path.relative(ROOT, REPORT_PATH),
    applyRequestPath: state.applyRequestPath || path.relative(ROOT, APPLY_REQUEST_PATH),
    nextPageToken
  });

  return {
    ok: true,
    query,
    pages,
    searchedMessages,
    exportedMessages,
    importedMessages,
    filesWritten: writtenFiles,
    nextPageToken,
    files,
    note: "Read-only export through Codex app-server. Gmail was not mutated."
  };
}

function parseMessageIds(value) {
  if (!value || value === true) return [];
  return String(value).split(/[\s,]+/).map((item) => item.trim()).filter(Boolean);
}

async function callGmailToolWithRetry(client, tool, args, options = {}) {
  const maxRetries = Number(options.maxRetries || 5);
  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    try {
      return await client.callGmailTool(tool, args);
    } catch (error) {
      if (!isRetryableGmailReadError(error.message) || attempt >= maxRetries) throw error;
      const backoffMs = Math.min(20000, 1000 * 2 ** attempt) + Math.floor(Math.random() * 750);
      await sleep(backoffMs);
    }
  }
  throw new Error(`${tool} failed after retries.`);
}

async function readGmailMessagesWithRetry(client, messageIds, options = {}) {
  const maxRetries = Number(options.maxRetries || 5);
  const messages = [];
  const finalErrors = [];
  let retryIds = messageIds;

  for (let attempt = 0; attempt <= maxRetries && retryIds.length; attempt += 1) {
    if (attempt > 0) {
      const backoffMs = Math.min(15000, 750 * 2 ** (attempt - 1)) + Math.floor(Math.random() * 500);
      await sleep(backoffMs);
    }

    const idsToRead = attempt === 0 ? retryIds : retryIds.slice();
    retryIds = [];
    const batches = attempt === 0 ? [idsToRead] : idsToRead.map((messageId) => [messageId]);

    for (const batchIds of batches) {
      let responses;
      try {
        const batch = await callGmailToolWithRetry(client, "gmail_batch_read_email", { message_ids: batchIds });
        responses = Array.isArray(batch.responses) ? batch.responses : [];
      } catch (error) {
        responses = batchIds.map((messageId) => ({
          error: error.message,
          messageId,
          retryable: isRetryableGmailReadError(error.message)
        }));
      }

      for (const response of responses) {
        if (response && (response.id || response.messageId) && !response.error) {
          messages.push(response);
          continue;
        }
        const failedId = extractFailedMessageId(response) || (batchIds.length === 1 ? batchIds[0] : null);
        const retryable = isRetryableGmailReadError(`${response?.error || ""}\n${response?.detail || ""}`);
        if (failedId && retryable && attempt < maxRetries) {
          retryIds.push(failedId);
        } else {
          finalErrors.push({ ...response, messageId: failedId || response?.messageId || null });
        }
      }
    }

    retryIds = [...new Set(retryIds)];
  }

  return { messages, errors: finalErrors };
}

function extractFailedMessageId(errorLike) {
  const text = `${errorLike?.detail || ""}\n${errorLike?.message || ""}\n${errorLike?.error || ""}`;
  const match = text.match(/\/messages\/([^?\s/]+)\?/);
  return match ? match[1] : null;
}

function isRetryableGmailReadError(text) {
  return /429|rateLimitExceeded|RESOURCE_EXHAUSTED|Too Many Requests|UNKNOWNError|ModelPrivateAttr|asynchronous context manager/i.test(text || "");
}

function clampInt(value, min, max) {
  const number = Number(value);
  if (!Number.isFinite(number)) return min;
  return Math.max(min, Math.min(max, Math.floor(number)));
}

function nextBatchNumber(dir) {
  const numbers = listJsonFiles(dir)
    .map((file) => path.basename(file).match(/^batch-(\d+)\.json$/))
    .filter(Boolean)
    .map((match) => Number(match[1]))
    .filter(Number.isFinite);
  return numbers.length ? Math.max(...numbers) + 1 : 1;
}

async function createCodexAppServerClient() {
  const child = spawn("codex", ["app-server", "--listen", "stdio://"], {
    stdio: ["pipe", "pipe", "pipe"]
  });
  let buffer = "";
  let closed = false;
  let nextId = 1;
  let threadId = null;
  const pending = new Map();
  const stderr = [];

  child.stdout.on("data", (chunk) => {
    buffer += chunk.toString();
    for (;;) {
      const lineEnd = buffer.indexOf("\n");
      if (lineEnd === -1) break;
      const line = buffer.slice(0, lineEnd).trim();
      buffer = buffer.slice(lineEnd + 1);
      if (!line) continue;
      let message;
      try {
        message = JSON.parse(line);
      } catch {
        continue;
      }
      if (message.method === "thread/started") {
        threadId = message.params?.thread?.id || message.params?.id || threadId;
      }
      if (!message.id || !pending.has(message.id)) continue;
      const { resolve, reject } = pending.get(message.id);
      pending.delete(message.id);
      if (message.error) reject(new Error(message.error.message || "Codex app-server request failed."));
      else resolve(message.result);
    }
  });

  child.stderr.on("data", (chunk) => {
    const text = chunk.toString();
    if (text.includes("permission denied") || text.includes("Operation not permitted")) stderr.push(text.trim());
  });

  child.on("close", () => {
    closed = true;
    for (const { reject } of pending.values()) reject(new Error("Codex app-server exited before responding."));
    pending.clear();
  });

  function request(method, params, timeoutMs = 30000) {
    if (closed) throw new Error("Codex app-server is closed.");
    const idValue = nextId;
    nextId += 1;
    const payload = { jsonrpc: "2.0", id: idValue, method, params };
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(idValue);
        reject(new Error(`Timed out waiting for Codex app-server method ${method}.`));
      }, timeoutMs);
      pending.set(idValue, {
        resolve: (value) => {
          clearTimeout(timer);
          resolve(value);
        },
        reject: (error) => {
          clearTimeout(timer);
          reject(error);
        }
      });
      child.stdin.write(`${JSON.stringify(payload)}\n`);
    });
  }

  await request("initialize", {
    clientInfo: { name: "gmail-zero", version: VERSION },
    capabilities: { experimentalApi: true }
  });

  const started = await request("thread/start", {
    cwd: ROOT,
    ephemeral: true,
    sandbox: "workspace-write",
    approvalPolicy: "on-request"
  });
  threadId = threadId || started?.thread?.id || started?.id;
  if (!threadId) {
    const hint = stderr.length ? ` ${stderr[stderr.length - 1]}` : "";
    throw new Error(`Codex app-server did not return a thread id.${hint}`);
  }

  return {
    async callGmailTool(tool, args) {
      const result = await request("mcpServer/tool/call", {
        server: "codex_apps",
        threadId,
        tool,
        arguments: args
      }, 60000);
      if (result?.isError) {
        const text = result.content?.map((item) => item.text).filter(Boolean).join("\n") || `${tool} failed.`;
        throw new Error(text);
      }
      return result?.structuredContent || parseToolTextContent(result) || {};
    },
    close() {
      if (!closed) child.kill("SIGTERM");
    }
  };
}

function parseToolTextContent(result) {
  const text = result?.content?.find((item) => item.type === "text" && item.text)?.text;
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

async function cleanupAnalyze(flags) {
  const dbStats = await stats();
  if (!dbStats.messages) throw new Error("No local Gmail data exists. Import connector batches before cleanup analysis.");
  const senderSummary = await inspectSenders({ limit: Number(flags.senderLimit || 50) });
  const labelAudit = await labelsAudit();
  const labelProposals = await labelsPropose();
  const plan = fs.existsSync(PLAN_PATH) ? readJson(PLAN_PATH) : (await planInit({ out: PLAN_PATH })).plan;
  const decisionPacket = await buildDecisionPacket({ limit: Number(flags.threadLimit || 500) });
  const state = readJson(CLEANUP_STATE_PATH, {});
  const analysis = {
    ok: true,
    analyzedAt: nowIso(),
    query: state.query || DEFAULT_CLEANUP_QUERY,
    stats: dbStats,
    topSenders: senderSummary.senders,
    labelAudit,
    labelProposals: labelProposals.proposals,
    decisionPacket,
    plan: summarizePlan(plan),
    planPath: path.relative(ROOT, PLAN_PATH),
    recommendation: "Codex should use this evidence packet plus the label wiki to propose or revise the active run plan. The CLI does not make semantic cleanup decisions."
  };
  const analysisPath = path.join(RUN_DIR, "analysis.json");
  writeJson(analysisPath, analysis);
  if (flags.verbose) return { ...analysis, analysisPath: path.relative(ROOT, analysisPath) };
  return {
    ok: true,
    analyzedAt: analysis.analyzedAt,
    query: analysis.query,
    stats: analysis.stats,
    topSenders: analysis.topSenders.length,
    labelRecommendations: analysis.labelAudit.recommendations.length,
    labelProposals: analysis.labelProposals.length,
    semanticBuckets: analysis.decisionPacket.semanticBuckets.map((bucket) => ({
      bucket: bucket.bucket,
      threads: bucket.threads
    })),
    protectedExamples: analysis.decisionPacket.protectedExamples.length,
    recentExamples: analysis.decisionPacket.recentExamples.length,
    plan: analysis.plan,
    recommendation: analysis.recommendation,
    analysisPath: path.relative(ROOT, analysisPath),
    note: "Full evidence packet was written locally. Re-run with --verbose to print it."
  };
}

async function buildDecisionPacket({ limit }) {
  const db = await openDb();
  const threads = db.prepare(`
SELECT
  threads.thread_id AS threadId,
  threads.subject,
  threads.last_message_date AS lastMessageDate,
  threads.labels_json AS labelsJson,
  messages.message_id AS messageId,
  messages.from_addr AS fromAddr,
  messages.plain_body AS body,
  messages.date AS messageDate
FROM threads
JOIN messages ON messages.message_id = (
    SELECT latest.message_id
    FROM messages AS latest
    WHERE latest.thread_id = threads.thread_id
    ORDER BY latest.date DESC, latest.message_id DESC
    LIMIT 1
  )
ORDER BY threads.last_message_date DESC, messages.date DESC
LIMIT ?`).all(Math.max(1, Math.min(5000, limit || 500)));
  const semanticBuckets = [
    { name: "receipts", pattern: /\b(receipt|invoice|order|shipment|delivered|billing|payment|refund)\b/i },
    { name: "newsletters", pattern: /\b(newsletter|digest|weekly|roundup|unsubscribe|promotion|offer|webinar|release notes)\b/i },
    { name: "security", pattern: /\b(security|login|sign-in|password|2fa|verification|alert|new device)\b/i },
    { name: "travel", pattern: /\b(flight|hotel|reservation|booking|itinerary|check-in|trip)\b/i }
  ];
  const bucketRows = semanticBuckets.map((bucket) => {
    const matches = threads.filter((thread) => bucket.pattern.test(threadText(thread)));
    return {
      bucket: bucket.name,
      threads: matches.length,
      evidenceThreadIds: matches.slice(0, 10).map((thread) => thread.threadId)
    };
  });
  const protectedRows = threads
    .map((thread) => {
      const labels = safeParseJson(thread.labelsJson, []);
      const reason = protectedCleanupReason(threadText(thread), labels);
      return reason ? {
        threadId: thread.threadId,
        subject: thread.subject || "",
        from: thread.fromAddr || "",
        reason,
        labels
      } : null;
    })
    .filter(Boolean)
    .slice(0, 100);

  return {
    inspectedThreads: threads.length,
    semanticBuckets: bucketRows,
    protectedExamples: protectedRows,
    recentExamples: threads.slice(0, 50).map((thread) => ({
      threadId: thread.threadId,
      messageId: thread.messageId,
      from: thread.fromAddr || "",
      subject: thread.subject || "",
      labels: safeParseJson(thread.labelsJson, []),
      date: thread.lastMessageDate || thread.messageDate || null,
      excerpt: excerpt(thread.body || "", 240)
    }))
  };
}

async function cleanupCluster(flags) {
  const dbStats = await stats();
  if (!dbStats.messages) throw new Error("No local Gmail data exists. Run ./scripts/gz cleanup sync --json first.");

  const scope = String(flags.scope || "all").toLowerCase();
  if (!["all", "inbox", "archive"].includes(scope)) throw new Error("--scope must be one of: all, inbox, archive.");

  const minThreads = Math.max(1, Number(flags.minThreads || 2));
  const sampleLimit = Math.max(1, Math.min(10, Number(flags.samples || 3)));
  const maxClusters = Math.max(0, Number(flags.maxClusters || 0));
  const bodyChars = Math.max(500, Math.min(12000, Number(flags.bodyChars || 4000)));
  const out = normalizePath(flags.out, CLUSTERS_PATH);
  const state = readJson(CLEANUP_STATE_PATH, {});
  const rows = await loadClusterRows({ scope, bodyChars });
  const generatedAt = nowIso();
  const senderClusters = buildSenderTemplateClusters(rows, { sampleLimit });
  const includedClusters = senderClusters
    .filter((cluster) => cluster.threads >= minThreads)
    .sort(compareClusterPriority);
  const clusters = maxClusters ? includedClusters.slice(0, maxClusters) : includedClusters;
  const omittedClusters = includedClusters.length - clusters.length;
  const smallClusters = senderClusters.filter((cluster) => cluster.threads < minThreads);
  const singletonThreads = smallClusters.reduce((sum, cluster) => sum + cluster.threads, 0);
  const intentCounts = summarizeIntentCounts(senderClusters);
  const cautionCounts = summarizeCautionCounts(senderClusters);
  const labelCounts = summarizeClusterLabelCounts(senderClusters);
  const clusterFile = {
    ok: true,
    version: "0.1",
    generatedAt,
    query: state.query || DEFAULT_CLEANUP_QUERY,
    scope,
    parameters: {
      minThreads,
      sampleLimit,
      maxClusters,
      bodyChars
    },
    strategy: {
      primaryIndex: "sender/domain",
      secondaryIndex: "subject/body template",
      existingLabels: "evidence only",
      mailboxScope: "all imported received mail by default; Inbox is only a state/action dimension",
      approvals: "cluster output never approves Gmail mutations"
    },
    summary: {
      threads: rows.length,
      senderClusters: senderClusters.length,
      includedClusters: clusters.length,
      omittedClusters,
      smallClusters: smallClusters.length,
      smallClusterThreads: singletonThreads,
      inboxThreads: rows.filter((row) => row.labels.includes("INBOX")).length,
      archivedThreads: rows.filter((row) => !row.labels.includes("INBOX")).length,
      passwordResetThreads: intentCounts.password_reset || 0,
      cautionThreads: senderClusters.reduce((sum, cluster) => sum + cluster.cautionThreads, 0)
    },
    intentCounts,
    cautionCounts,
    topLabels: labelCounts.slice(0, 50),
    clusters
  };
  writeJson(out, clusterFile);

  return {
    ok: true,
    generatedAt,
    path: path.relative(ROOT, out),
    query: clusterFile.query,
    scope,
    threads: clusterFile.summary.threads,
    senderClusters: clusterFile.summary.senderClusters,
    includedClusters: clusterFile.summary.includedClusters,
    smallClusters: clusterFile.summary.smallClusters,
    smallClusterThreads: clusterFile.summary.smallClusterThreads,
    passwordResetThreads: clusterFile.summary.passwordResetThreads,
    cautionThreads: clusterFile.summary.cautionThreads,
    topIntents: Object.entries(intentCounts)
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, 12)
      .map(([intent, threads]) => ({ intent, threads })),
    next: "Codex should review the active run clusters with the wiki, convert high-confidence cluster rules into proposed/review actions, validate, then regenerate the preview."
  };
}

async function cleanupCoverage(flags) {
  const dbStats = await stats();
  if (!dbStats.messages) throw new Error("No local Gmail data exists. Run ./scripts/gz cleanup sync --json first.");
  const reviewedRuleCount = loadReviewedRules().length;
  const allowFallback = Boolean(flags.allowFallback || flags.bootstrap || flags.demo);
  if (!reviewedRuleCount && !allowFallback) {
    throw new Error("Refusing to generate mailbox cleanup coverage without reviewed rules. Create data/runs/<run-id>/reviewed-rules.json from the reviewer workflow first, or rerun with --allow-fallback --allow-incomplete for demo/bootstrap diagnostics only.");
  }

  const db = await openDb();
  const generatedAt = nowIso();
  const state = readJson(CLEANUP_STATE_PATH, {});
  const latestRun = db.prepare("SELECT id FROM import_runs ORDER BY started_at DESC LIMIT 1").get()?.id || "no-import-yet";
  const rows = loadCoverageRows(db);
  const existingLabels = new Set(db.prepare("SELECT name FROM labels").all().map((row) => row.name));
  const labelsToCreate = new Map();
  const actions = [];
  const coverage = [];

  for (const row of rows) {
    const decision = classifyCoverageRow(row);
    const coverageEntry = {
      threadId: row.threadId,
      messageId: row.messageId,
      classification: decision.classification,
      ruleId: decision.ruleId,
      source: decision.source,
      actionSummary: decision.actionSummary,
      labels: decision.labels || [],
      addLabels: decision.addLabels || [],
      removeLabels: decision.removeLabels || [],
      archive: Boolean(decision.archive),
      confidence: decision.confidence,
      risk: decision.risk,
      reason: decision.reason,
      currentState: {
        inbox: row.labels.includes("INBOX"),
        archived: !row.labels.includes("INBOX"),
        unread: row.labels.includes("UNREAD")
      },
      evidence: {
        sender: row.sender || row.from,
        domain: row.domain,
        subject: row.subject,
        intent: row.intent,
        existingLabels: row.labels.filter((label) => !isSystemGmailLabel(label)).slice(0, 8),
        clusterId: stableId("sender", row.sender || row.domain || "unknown-sender"),
        templateId: stableId("template", `${row.sender || row.domain || "unknown-sender"}|${makeTemplateKey(row, row.intent).key}`)
      }
    };
    coverage.push(coverageEntry);

    for (const label of decision.addLabels || []) {
      if (!existingLabels.has(label)) addLabelProposal(labelsToCreate, label, decision);
    }
    if (decision.classification === "proposed" || decision.classification === "review") {
      actions.push(decisionToPlanAction(row, decision));
    }
  }

  const plan = {
    version: "0.1",
    snapshotId: latestRun,
    labelWikiVersion: generatedAt,
    name: "mailbox-cleanup-pass-1",
    labelsToCreate: [...labelsToCreate.values()].sort((a, b) => a.name.localeCompare(b.name)),
    actions
  };

	  const coverageFile = {
    ok: true,
    version: "0.1",
    generatedAt,
    query: state.query || DEFAULT_CLEANUP_QUERY,
    snapshotId: latestRun,
    source: reviewedRuleCount ? "codex-reviewer-backed-rules" : "fallback-bootstrap",
    reviewedRules: reviewedRuleCount,
    fallbackAllowed: allowFallback && !reviewedRuleCount,
    contract: {
      planContainsNoNoops: true,
      trashAllowed: false,
      gmailMutated: false,
      completeCoverageRequired: true,
      reviewedRulesRequired: !allowFallback
    },
	    summary: summarizeCoverage({ threads: coverage }),
	    threads: coverage
	  };
	  const gateFailures = finalCoverageGateFailures(coverageFile);
	  const finalOk = gateFailures.length === 0;
	  coverageFile.ok = finalOk;

	  writeJson(COVERAGE_PATH, coverageFile);
	  writeJson(PLAN_PATH, plan);
	  if (!finalOk && !flags.allowIncomplete) process.exitCode = 1;

	  return {
	    ok: finalOk,
	    generatedAt,
	    coverage: path.relative(ROOT, COVERAGE_PATH),
	    plan: path.relative(ROOT, PLAN_PATH),
	    summary: coverageFile.summary,
	    planSummary: summarizePlan(plan),
	    gateFailures,
	    note: finalOk
	      ? "Generated local-only complete coverage and action-only proposed plan entries. Gmail was not touched."
	      : "Generated local-only coverage and plan artifacts, but final mailbox-cleanup gates did not pass. Fix the gate failures before preview/apply. Gmail was not touched."
	  };
	}

function finalCoverageGateFailures(coverageFile) {
  const summary = coverageFile.summary || summarizeCoverage(coverageFile);
  const threads = Array.isArray(coverageFile.threads) ? coverageFile.threads : [];
  const failures = [];
  const fallbackFinalActions = threads.filter((item) =>
    ["proposed", "review"].includes(item.classification) &&
    (/fallback/i.test(String(item.source || "")) || /^fallback-|^generic-/i.test(String(item.ruleId || "")))
  ).length;
  const trash = threads.filter((item) => item.trash).length;
  if (summary.unclassified) failures.push(`unclassified must be 0; found ${summary.unclassified}.`);
  if (summary.review) failures.push(`review must be 0 for final mailbox cleanup; found ${summary.review}.`);
  if (summary.archivedUnlabeledAfterPlan) failures.push(`archivedUnlabeledAfterPlan must be 0; found ${summary.archivedUnlabeledAfterPlan}.`);
  if (fallbackFinalActions) failures.push(`fallback final actions must be 0; found ${fallbackFinalActions}.`);
  if (trash) failures.push(`trash actions must be 0; found ${trash}.`);
  return failures;
}

function loadCoverageRows(db) {
  return db.prepare(`
SELECT
  threads.thread_id AS threadId,
  threads.subject AS threadSubject,
  threads.last_message_date AS lastMessageDate,
  threads.labels_json AS labelsJson,
  messages.message_id AS messageId,
  messages.from_addr AS fromAddr,
  messages.to_addr AS toAddr,
  messages.subject AS messageSubject,
  messages.date AS messageDate,
  substr(COALESCE(messages.plain_body, ''), 1, 4000) AS body,
  GROUP_CONCAT(thread_labels.label_name, char(31)) AS labelsJoin
FROM threads
JOIN messages ON messages.message_id = (
    SELECT latest.message_id
    FROM messages AS latest
    WHERE latest.thread_id = threads.thread_id
    ORDER BY latest.date DESC, latest.message_id DESC
    LIMIT 1
  )
LEFT JOIN thread_labels ON thread_labels.thread_id = threads.thread_id
GROUP BY threads.thread_id
ORDER BY COALESCE(threads.last_message_date, messages.date, '') DESC, threads.thread_id DESC`).all()
    .map((row) => {
      const labels = normalizeClusterLabels(row.labelsJoin, row.labelsJson);
      const normalized = {
        threadId: row.threadId,
        messageId: row.messageId,
        from: row.fromAddr || "",
        to: row.toAddr || "",
        sender: extractEmailAddress(row.fromAddr).toLowerCase() || String(row.fromAddr || "").toLowerCase(),
        displayName: extractDisplayName(row.fromAddr),
        domain: senderDomain(row.fromAddr),
        subject: row.threadSubject || row.messageSubject || "",
        date: row.lastMessageDate || row.messageDate || null,
        labels,
        body: row.body || ""
      };
      const text = clusterText(normalized);
      normalized.intent = detectIntent(normalized, text);
      normalized.cautionSignals = detectCautionSignals(normalized, text, normalized.intent);
      return normalized;
    });
}

function classifyCoverageRow(row) {
  const explicitRule = classifyByReviewedRule(row);
  if (explicitRule) return finalizeCoverageDecision(row, explicitRule);

  const labels = row.labels.filter((label) => !isSystemGmailLabel(label));
  const inbox = row.labels.includes("INBOX");
  const caution = row.cautionSignals.length > 0;
  const strictReviewedRules = loadReviewedRules().length > 0;

  if (strictReviewedRules) {
    return {
      classification: "unclassified",
      ruleId: "needs-reviewed-rule",
      source: "reviewed-rule-required",
      actionSummary: "not-ready-for-preview",
      labels,
      confidence: 0,
      risk: caution ? "medium" : "low",
      reason: labels.length
        ? "No reviewed sender/template rule matched this archived labeled thread. Existing labels are evidence, not proof of correct organization."
        : "No reviewed sender/template rule matched this thread. Final mailbox cleanup cannot use broad fallback classification."
    };
  }

  if (row.intent === "signup_alias") {
    return finalizeCoverageDecision(row, {
      ruleId: "generic-signup-alias",
      label: "Accounts/Signups",
      archive: true,
      confidence: 0.98,
      risk: "low",
      reason: "Signup-alias traffic should be isolated under a dedicated signup label and archived."
    });
  }

  if (row.intent === "password_reset") {
    return finalizeCoverageDecision(row, {
      ruleId: "confirmed-password-reset",
      label: "Security/Password Resets",
      archive: true,
      status: "proposed",
      confidence: isRecent(row.date, 30) ? 0.82 : 0.93,
      risk: "medium",
      reason: isRecent(row.date, 30)
        ? "Recent password reset/change mail should be isolated under Security/Password Resets and archived in the preview; approval remains separate."
        : "Old routine password reset/change mail should be isolated for later review and archived."
    });
  }

  if (["security_alert", "verification"].includes(row.intent)) {
    return finalizeCoverageDecision(row, {
      ruleId: "generic-security-review",
      label: "Security/Account Alerts",
      archive: true,
      status: "proposed",
      confidence: 0.8,
      risk: "medium",
      reason: "Security or verification mail should be organized under Security/Account Alerts and archived in the preview; approval remains separate."
    });
  }

  if (["newsletter", "promotion", "travel_deal"].includes(row.intent)) {
    return finalizeCoverageDecision(row, {
      ruleId: `generic-${row.intent}`,
      label: row.intent === "travel_deal" ? "Newsletters/Travel Deals" : "Newsletters",
      archive: true,
      confidence: 0.91,
      risk: "low",
      reason: "Recurring informational or promotional template; newsletters default to archive after labeling."
    });
  }

  if (["receipt", "commerce"].includes(row.intent)) {
    return finalizeCoverageDecision(row, {
      ruleId: `generic-${row.intent}`,
      label: "Shopping/Receipts",
      archive: true,
      confidence: caution ? 0.84 : 0.9,
      status: "proposed",
      risk: caution ? "medium" : "low",
      reason: caution
        ? "Commerce mail has caution signals and needs review before mutation."
        : "Routine commerce/receipt thread should be labeled for retrieval and archived."
    });
  }

  if (row.intent === "shipping") {
    return finalizeCoverageDecision(row, {
      ruleId: "generic-shipping",
      label: "Shopping/Shipments",
      archive: true,
      confidence: caution ? 0.84 : 0.91,
      status: "proposed",
      risk: caution ? "medium" : "low",
      reason: caution
        ? "Shipping mail has account/security or other caution signals and needs review."
        : "Routine shipment tracking/status thread should be labeled and archived."
    });
  }

  if (row.intent === "statement" || row.intent === "household") {
    return finalizeCoverageDecision(row, {
      ruleId: `generic-${row.intent}`,
      label: "Personal/House/Utilities",
      archive: true,
      status: "proposed",
      confidence: caution ? 0.82 : 0.9,
      risk: caution ? "medium" : "low",
      reason: caution
        ? "Household/statement mail has caution signals and needs review before archive."
        : "Routine household statement/utility thread should be labeled and archived."
    });
  }

  if (row.intent === "travel_booking") {
    return finalizeCoverageDecision(row, {
      ruleId: "generic-travel-booking",
      label: "Travel/Flights",
      archive: true,
      status: "proposed",
      confidence: isRecent(row.date, 90) ? 0.82 : 0.9,
      risk: "medium",
      reason: isRecent(row.date, 90)
        ? "Recent travel booking/status mail should be reviewed before archive."
        : "Historical travel booking mail should be labeled for retrieval and archived."
    });
  }

  if (["tax", "legal_contract", "work_recruiting"].includes(row.intent)) {
    return finalizeCoverageDecision(row, {
      ruleId: `generic-${row.intent}-review`,
      label: labelCandidateForIntent(row.intent),
      archive: true,
      status: "proposed",
      confidence: 0.78,
      risk: "medium",
      reason: "Sensitive tax, legal, or work mail should still receive a concrete mailbox label and archive simulation; approval remains separate."
    });
  }

  if (!inbox && labels.length) {
    return {
      classification: "covered-no-op",
      ruleId: "archived-existing-user-label",
      source: "existing-label-evidence",
      actionSummary: "preserve-current-archive-state",
      labels,
      confidence: 0.86,
      risk: "low",
      reason: "Archived thread already has a user label and no reviewer-backed mutation is needed."
    };
  }

  if (!inbox) {
    return {
      classification: "covered-no-op",
      ruleId: "archived-system-only-no-op",
      source: "coverage-fallback",
      actionSummary: "preserve-current-archive-state",
      labels: [],
      confidence: 0.7,
      risk: "medium",
      reason: "Archived system-only thread is covered but lacks enough evidence for a safe relabel in this pass."
    };
  }

  return finalizeCoverageDecision(row, fallbackInboxDecision(row));
}

function rule(ruleId, label, action, confidence, risk, reason, removeLabels = []) {
  return { ruleId, label, archive: action === "archive", confidence, risk, reason, removeLabels };
}

function cautiousRule(ruleId, label, confidence, risk, reason) {
  return { ruleId, label, archive: true, status: "proposed", confidence, risk, reason };
}

function fallbackInboxDecision(row) {
  const labels = row.labels.map((label) => String(label).toUpperCase());
  const text = clusterText(row);
  const sender = `${row.sender} ${row.from}`.toLowerCase();
  const categoryPromotion = labels.includes("CATEGORY_PROMOTIONS");
  const categorySocial = labels.includes("CATEGORY_SOCIAL");
  const categoryForums = labels.includes("CATEGORY_FORUMS");
  const categoryPersonal = labels.includes("CATEGORY_PERSONAL");

  if (/password|login|sign[- ]?in|single-use code|verification|security|account activation/i.test(text)) {
    return cautiousRule("fallback-security-account", "Security/Account Alerts", 0.82, "medium", "Unmatched Inbox thread has account, login, verification, or security language.");
  }
  if (/invoice|receipt|order|shipped|delivered|tracking|payment received|subscription|renewal/i.test(text)) {
    return rule("fallback-commerce-receipt", "Shopping/Receipts", "archive", 0.88, "low", "Unmatched Inbox thread appears to be a routine receipt, order, shipment, or subscription notice.");
  }
  if (/wedding|venue|bride|groom|event planning/i.test(text)) {
    return rule("fallback-personal-event", "Personal/Events", "archive", 0.9, "medium", "Unmatched Inbox thread has personal event-planning language.");
  }
  if (/job|jobs|career|hiring|recruiter|interview|application/i.test(text)) {
    return rule("fallback-job-news", "Newsletters/Job Alerts", "archive", 0.88, "low", "Unmatched Inbox thread appears to be recurring job or career-alert mail.");
  }
  if (/github|vercel|squarespace|domain|cloud|api|developer|deploy|repository|ssh|oauth|twilio|heroku/i.test(text)) {
    return cautiousRule("fallback-project-infrastructure", "Projects/Infrastructure", 0.82, "medium", "Unmatched Inbox thread appears to be project infrastructure, developer platform, domain, or app-account mail.");
  }
  if (/tax|1099|irs|legal|contract|lease|docusign|agreement/i.test(text)) {
    return cautiousRule("fallback-legal-tax", /tax|1099|irs/i.test(text) ? "Finance/Tax" : "Personal/Legal/Contracts", 0.82, "medium", "Unmatched Inbox thread has tax, legal, contract, lease, or signed-document language.");
  }
  if (/doctor|medical|health|sleep|mask|prescription|treatment|insurance claim|patient/i.test(text)) {
    return cautiousRule("fallback-health", "Personal/Health", 0.82, "medium", "Unmatched Inbox thread appears health-related and should be organized under Personal/Health.");
  }
  if (/flight|hotel|reservation|booking|trip|travel|stay|passport/i.test(text)) {
    return rule("fallback-travel", "Newsletters/Travel Deals", "archive", 0.86, "low", "Unmatched Inbox thread appears travel-related; no booking-specific evidence was strong enough for protected travel handling.");
  }
  if (/\b(family|parent|guardian|sibling|relative)\b/i.test(`${text} ${sender}`) || categoryPersonal) {
    return cautiousRule("fallback-personal-family", "Family", 0.75, "medium", "Unmatched personal/family-style Inbox thread needs a concrete Family label rather than a generic review bucket.");
  }
  if (/substack|newsletter|digest|roundup|webinar|weekly|update|product update|ai|crypto|startup|venture|developer/i.test(text)) {
    return rule("fallback-newsletter-tech", "Newsletters/Tech", "archive", 0.88, "low", "Unmatched Inbox thread appears to be recurring tech/startup/newsletter content.");
  }
  if (/sale|discount|offer|deal|reward|points|clearance|save|promo|coupon|shop|gift/i.test(text) || categoryPromotion) {
    return rule("fallback-junk-promo", "Junk", "archive", 0.88, "low", "Unmatched Inbox thread appears promotional or low-value retail/marketing mail.");
  }
  if (categorySocial) {
    return rule("fallback-social", "Social/Notifications", "archive", 0.86, "low", "Unmatched Gmail social-category thread should be organized under Social/Notifications.");
  }
  if (categoryForums) {
    return rule("fallback-forums", "Forums/Notifications", "archive", 0.86, "low", "Unmatched Gmail forum-category thread should be organized under Forums/Notifications.");
  }
  return cautiousRule("fallback-personal-misc", "Personal/Misc", 0.65, "medium", "Unmatched Inbox thread was processed into a concrete personal miscellaneous label because no stronger sender/template rule matched.");
}

function noOp(ruleId, labels, confidence, reason) {
  return {
    classification: "covered-no-op",
    ruleId,
    source: "reviewer-backed-rule",
    actionSummary: "preserve-current-archive-state",
    labels,
    confidence,
    risk: "low",
    reason
  };
}

let reviewedRulesCache = undefined;
let reviewedRulesSortedCache = undefined;
let reviewedThreadRuleMapCache = undefined;

function loadReviewedRules() {
  if (reviewedRulesCache !== undefined) return reviewedRulesCache;
  const file = readJson(REVIEWED_RULES_PATH, null);
  reviewedRulesCache = Array.isArray(file?.rules) ? file.rules : [];
  return reviewedRulesCache;
}

function loadReviewedRulesSorted() {
  if (reviewedRulesSortedCache !== undefined) return reviewedRulesSortedCache;
  reviewedRulesSortedCache = [...loadReviewedRules()].sort((a, b) => reviewedRuleSpecificity(b) - reviewedRuleSpecificity(a));
  return reviewedRulesSortedCache;
}

function loadReviewedThreadRuleMap() {
  if (reviewedThreadRuleMapCache !== undefined) return reviewedThreadRuleMapCache;
  reviewedThreadRuleMapCache = new Map();
  for (const rule of loadReviewedRules()) {
    const ids = [...(rule.match?.threadIds || []), ...(rule.match?.messageIds || [])];
    for (const id of ids) {
      const current = reviewedThreadRuleMapCache.get(id);
      if (!current || new Date(rule.reviewedAt || 0).getTime() >= new Date(current.reviewedAt || 0).getTime()) {
        reviewedThreadRuleMapCache.set(id, rule);
      }
    }
  }
  return reviewedThreadRuleMapCache;
}

function classifyByReviewedRule(row) {
  const exactRule = loadReviewedThreadRuleMap().get(row.threadId) || loadReviewedThreadRuleMap().get(row.messageId);
  if (exactRule && reviewedRuleMatches(row, exactRule.match || {})) return reviewedRuleDecision(exactRule);

  const rules = loadReviewedRulesSorted();
  for (const reviewedRule of rules) {
    if (reviewedRule.match?.threadIds || reviewedRule.match?.messageIds) continue;
    if (!reviewedRuleMatches(row, reviewedRule.match || {})) continue;
    return reviewedRuleDecision(reviewedRule);
  }
  return null;
}

function reviewedRuleDecision(reviewedRule) {
  const decision = {
    ...(reviewedRule.decision || {}),
    ruleId: reviewedRule.ruleId
  };
  if (reviewedRule.stopgate?.verdict !== "pass") {
    return {
      classification: "unclassified",
      ruleId: reviewedRule.ruleId,
      source: "reviewed-rule-stopgate-blocked",
      actionSummary: "blocked-before-preview",
      labels: decision.label ? [decision.label] : [],
      confidence: decision.confidence || 0,
      risk: decision.risk || "medium",
      reason: `Reviewed rule did not pass stopgate: ${reviewedRule.stopgate?.verdict || "missing verdict"}.`
    };
  }
  return decision;
}

function reviewedRuleSpecificity(rule) {
  const match = rule.match || {};
  let score = 0;
  if (match.threadIds) score += 1000 + match.threadIds.length;
  if (match.messageIds) score += 1000 + match.messageIds.length;
  if (match.senders) score += 200 + match.senders.length;
  if (match.senderIncludes) score += 50 + match.senderIncludes.length;
  if (match.subjectIncludes) score += 50 + match.subjectIncludes.length;
  if (match.anySubjectIncludes) score += 50 + match.anySubjectIncludes.length;
  if (match.bodyIncludes) score += 25 + match.bodyIncludes.length;
  if (match.anyTextIncludes) score += 10 + match.anyTextIncludes.length;
  if (match.domains) score += match.domains.length;
  return score;
}

function reviewedRuleMatches(row, match) {
  const labels = new Set(row.labels || []);
  const haystack = `${row.sender || ""} ${row.from || ""} ${row.domain || ""} ${row.subject || ""} ${row.body || ""}`.toLowerCase();
  const headerHaystack = `${row.sender || ""} ${row.from || ""} ${row.domain || ""} ${row.subject || ""}`.toLowerCase();
  const subjectHaystack = String(row.subject || "").toLowerCase();
  if (match.intentIn && !match.intentIn.includes(row.intent)) return false;
  if (match.intentNotIn && match.intentNotIn.includes(row.intent)) return false;
  if (match.threadIds && !match.threadIds.includes(row.threadId)) return false;
  if (match.messageIds && !match.messageIds.includes(row.messageId)) return false;
  if (match.domains && !match.domains.map((domain) => domain.toLowerCase()).includes(String(row.domain || "").toLowerCase())) return false;
  if (match.senders && !match.senders.map((sender) => sender.toLowerCase()).includes(String(row.sender || "").toLowerCase())) return false;
  if (match.senderIncludes && !match.senderIncludes.some((value) => headerHaystack.includes(String(value).toLowerCase()))) return false;
  if (match.subjectIncludes && !match.subjectIncludes.some((value) => subjectHaystack.includes(String(value).toLowerCase()))) return false;
  if (match.anySubjectIncludes && !match.anySubjectIncludes.some((value) => subjectHaystack.includes(String(value).toLowerCase()))) return false;
  if (match.noneSubjectIncludes && match.noneSubjectIncludes.some((value) => subjectHaystack.includes(String(value).toLowerCase()))) return false;
  if (match.bodyIncludes && !match.bodyIncludes.some((value) => String(row.body || "").toLowerCase().includes(String(value).toLowerCase()))) return false;
  if (match.labelIncludes && !match.labelIncludes.some((label) => labels.has(label))) return false;
  if (match.labelExcludes && match.labelExcludes.some((label) => labels.has(label))) return false;
  if (match.anyTextIncludes && !match.anyTextIncludes.some((value) => haystack.includes(String(value).toLowerCase()))) return false;
  if (match.noneHeaderIncludes && match.noneHeaderIncludes.some((value) => headerHaystack.includes(String(value).toLowerCase()))) return false;
  if (match.noneTextIncludes && match.noneTextIncludes.some((value) => haystack.includes(String(value).toLowerCase()))) return false;
  return true;
}

function finalizeCoverageDecision(row, decision) {
  if (decision.classification) return decision;
  const decisionLabel = decision.label;
  const addLabels = decisionLabel && !row.labels.includes(decisionLabel) ? [decisionLabel] : [];
  const removeLabels = (decision.removeLabels || []).filter((label) => row.labels.includes(label));
  const archive = Boolean(row.labels.includes("INBOX") && decision.status !== "review" && decision.archive === true);
  const markRead = Boolean(row.labels.includes("UNREAD") && decision.status !== "review" && decision.markRead === true);
  const hasMutation = archive || markRead || addLabels.length || removeLabels.length;
  const lowConfidenceMutation = hasMutation && typeof decision.confidence === "number" && decision.confidence < 0.8;
  const status = lowConfidenceMutation ? "review" : decision.status || (hasMutation ? "proposed" : "covered-no-op");
  const classification = status === "review" ? "review" : status === "proposed" ? "proposed" : "covered-no-op";
  const safeAddLabels = lowConfidenceMutation ? [] : addLabels;
  const safeRemoveLabels = lowConfidenceMutation ? [] : removeLabels;
  const safeArchive = lowConfidenceMutation ? false : archive;
  const safeMarkRead = lowConfidenceMutation ? false : markRead;
  return {
    classification,
    ruleId: decision.ruleId,
    source: "reviewer-backed-rule",
    actionSummary: classification === "covered-no-op"
      ? "preserve-current-state"
      : lowConfidenceMutation
        ? "review-low-confidence"
        : [safeAddLabels.length ? `add ${safeAddLabels.join(", ")}` : null, safeRemoveLabels.length ? `remove ${safeRemoveLabels.join(", ")}` : null, safeArchive ? "archive" : null, safeMarkRead ? "mark read" : null].filter(Boolean).join("; ") || "review",
    labels: lowConfidenceMutation ? [] : decisionLabel ? [decisionLabel] : [],
    addLabels: safeAddLabels,
    removeLabels: safeRemoveLabels,
    archive: safeArchive,
    markRead: safeMarkRead,
    confidence: decision.confidence,
    risk: decision.risk,
    reason: decision.reason
  };
}

function decisionToPlanAction(row, decision) {
  return {
    threadId: row.threadId,
    messageId: row.messageId,
    status: decision.classification === "review" ? "review" : "proposed",
    addLabels: decision.addLabels || [],
    removeLabels: decision.removeLabels || [],
    archive: Boolean(decision.archive),
    trash: false,
    markRead: Boolean(decision.markRead),
    confidence: decision.confidence,
    risk: decision.risk,
    reason: decision.reason,
    ruleId: decision.ruleId
  };
}

function addLabelProposal(labelsToCreate, label, decision) {
  if (!label || labelsToCreate.has(label)) return;
  labelsToCreate.set(label, {
    name: label,
    status: "provisional",
    reason: `Needed by cleanup rule ${decision.ruleId}: ${decision.reason}`,
    evidenceThreadIds: [],
    policyJustification: "Reviewer-backed sender/template rule or durable semantic bucket."
  });
}

function summarizeCoverage(coverageFile) {
  const threads = Array.isArray(coverageFile?.threads) ? coverageFile.threads : [];
  const byClassification = {};
  for (const item of threads) byClassification[item.classification] = (byClassification[item.classification] || 0) + 1;
  const archivedUnlabeledCurrent = threads.filter((item) => item.currentState?.archived && existingCoverageLabels(item).size === 0).length;
  const archivedUnlabeledAfterPlan = threads.filter((item) => isArchivedAfterCoverage(item) && labelsAfterCoverage(item).size === 0).length;
  return {
    totalThreads: threads.length,
    proposed: byClassification.proposed || 0,
    review: byClassification.review || 0,
    coveredNoOp: byClassification["covered-no-op"] || 0,
    unclassified: byClassification.unclassified || 0,
    inboxProposedArchive: threads.filter((item) => item.currentState?.inbox && item.classification === "proposed" && /archive/.test(item.actionSummary || "")).length,
    inboxLeftInReview: threads.filter((item) => item.currentState?.inbox && item.classification === "review" && !/archive/.test(item.actionSummary || "")).length,
    archivedUnlabeledCurrent,
    archivedUnlabeledAfterPlan
  };
}

function existingCoverageLabels(item) {
  return new Set((item.evidence?.existingLabels || []).filter(Boolean));
}

function labelsAfterCoverage(item) {
  const labels = existingCoverageLabels(item);
  for (const label of item.removeLabels || []) labels.delete(label);
  for (const label of item.addLabels || item.labels || []) {
    if (label && !isSystemGmailLabel(label)) labels.add(label);
  }
  return labels;
}

function isArchivedAfterCoverage(item) {
  return Boolean(item.currentState?.archived || item.archive || /archive/.test(item.actionSummary || ""));
}

function isSystemGmailLabel(label) {
  const upper = String(label || "").toUpperCase();
  return upper === "INBOX" ||
    upper === "UNREAD" ||
    upper === "IMPORTANT" ||
    upper === "STARRED" ||
    upper === "SNOOZED" ||
    upper === "TRASH" ||
    upper === "SPAM" ||
    upper === "YELLOW_STAR" ||
    upper.startsWith("CATEGORY_");
}

function isRecent(value, days) {
  if (!value) return false;
  const time = new Date(value).getTime();
  if (Number.isNaN(time)) return false;
  return Date.now() - time < days * 24 * 60 * 60 * 1000;
}

async function loadClusterRows({ scope, bodyChars }) {
  const db = await openDb();
  const rows = db.prepare(`
SELECT
  threads.thread_id AS threadId,
  threads.subject AS threadSubject,
  threads.last_message_date AS lastMessageDate,
  threads.labels_json AS labelsJson,
  messages.message_id AS messageId,
  messages.from_addr AS fromAddr,
  messages.to_addr AS toAddr,
  messages.subject AS messageSubject,
  messages.date AS messageDate,
  substr(COALESCE(messages.plain_body, ''), 1, ?) AS body,
  GROUP_CONCAT(thread_labels.label_name, char(31)) AS labelsJoin
FROM threads
JOIN messages ON messages.message_id = (
    SELECT latest.message_id
    FROM messages AS latest
    WHERE latest.thread_id = threads.thread_id
    ORDER BY latest.date DESC, latest.message_id DESC
    LIMIT 1
  )
LEFT JOIN thread_labels ON thread_labels.thread_id = threads.thread_id
GROUP BY threads.thread_id
ORDER BY COALESCE(threads.last_message_date, messages.date, '') DESC, threads.thread_id DESC`).all(bodyChars);

  return rows
    .map((row) => {
      const labels = normalizeClusterLabels(row.labelsJoin, row.labelsJson);
      return {
        threadId: row.threadId,
        messageId: row.messageId,
        from: row.fromAddr || "",
        to: row.toAddr || "",
        sender: extractEmailAddress(row.fromAddr).toLowerCase() || String(row.fromAddr || "").toLowerCase(),
        displayName: extractDisplayName(row.fromAddr),
        domain: senderDomain(row.fromAddr),
        subject: row.threadSubject || row.messageSubject || "",
        date: row.lastMessageDate || row.messageDate || null,
        labels,
        body: row.body || ""
      };
    })
    .filter((row) => {
      if (scope === "inbox") return row.labels.includes("INBOX");
      if (scope === "archive") return !row.labels.includes("INBOX");
      return true;
    });
}

function buildSenderTemplateClusters(rows, { sampleLimit }) {
  const senders = new Map();
  for (const row of rows) {
    const senderKey = row.sender || row.domain || "unknown-sender";
    if (!senders.has(senderKey)) {
      senders.set(senderKey, {
        clusterId: stableId("sender", senderKey),
        sender: row.sender || null,
        displayName: row.displayName || null,
        domain: row.domain || null,
        threads: 0,
        inboxThreads: 0,
        archivedThreads: 0,
        unreadThreads: 0,
        cautionThreads: 0,
        earliestDate: null,
        latestDate: null,
        labels: new Map(),
        intents: new Map(),
        risks: new Map(),
        templateGroups: new Map()
      });
    }
    const cluster = senders.get(senderKey);
    const text = clusterText(row);
    const intent = detectIntent(row, text);
    const cautionSignals = detectCautionSignals(row, text, intent);
    const template = makeTemplateKey(row, intent);

    cluster.threads += 1;
    if (row.labels.includes("INBOX")) cluster.inboxThreads += 1;
    else cluster.archivedThreads += 1;
    if (row.labels.includes("UNREAD")) cluster.unreadThreads += 1;
    if (cautionSignals.length) cluster.cautionThreads += 1;
    cluster.earliestDate = earlierDate(cluster.earliestDate, row.date);
    cluster.latestDate = laterDate(cluster.latestDate, row.date);
    incrementAll(cluster.labels, row.labels);
    increment(cluster.intents, intent);
    for (const signal of cautionSignals) increment(cluster.risks, signal);

    if (!cluster.templateGroups.has(template.key)) {
      cluster.templateGroups.set(template.key, {
        templateId: stableId("template", `${senderKey}|${template.key}`),
        templateKey: template.key,
        subjectTemplate: template.subjectTemplate,
        bodyFingerprint: template.bodyFingerprint,
        intent,
        threads: 0,
        inboxThreads: 0,
        archivedThreads: 0,
        unreadThreads: 0,
        cautionThreads: 0,
        earliestDate: null,
        latestDate: null,
        labels: new Map(),
        risks: new Map(),
        samples: []
      });
    }
    const group = cluster.templateGroups.get(template.key);
    group.threads += 1;
    if (row.labels.includes("INBOX")) group.inboxThreads += 1;
    else group.archivedThreads += 1;
    if (row.labels.includes("UNREAD")) group.unreadThreads += 1;
    if (cautionSignals.length) group.cautionThreads += 1;
    group.earliestDate = earlierDate(group.earliestDate, row.date);
    group.latestDate = laterDate(group.latestDate, row.date);
    incrementAll(group.labels, row.labels);
    for (const signal of cautionSignals) increment(group.risks, signal);
    maybeAddClusterSample(group.samples, row, { intent, cautionSignals, sampleLimit });
  }

  return [...senders.values()].map(finalizeSenderCluster);
}

function finalizeSenderCluster(cluster) {
  const templateGroups = [...cluster.templateGroups.values()]
    .map((group) => ({
      ...group,
      labels: topMapEntries(group.labels, 12).map(([name, threads]) => ({ name, threads })),
      cautionSignals: topMapEntries(group.risks, 8).map(([signal, threads]) => ({ signal, threads })),
      suggestion: suggestForTemplateGroup(group)
    }))
    .sort((a, b) => b.threads - a.threads || a.templateKey.localeCompare(b.templateKey));
  const primaryIntent = topMapEntries(cluster.intents, 1)[0]?.[0] || "unknown";
  const cautionSignals = topMapEntries(cluster.risks, 8).map(([signal, threads]) => ({ signal, threads }));
  return {
    clusterId: cluster.clusterId,
    sender: cluster.sender,
    displayName: cluster.displayName,
    domain: cluster.domain,
    threads: cluster.threads,
    inboxThreads: cluster.inboxThreads,
    archivedThreads: cluster.archivedThreads,
    unreadThreads: cluster.unreadThreads,
    cautionThreads: cluster.cautionThreads,
    earliestDate: cluster.earliestDate,
    latestDate: cluster.latestDate,
    primaryIntent,
    intents: topMapEntries(cluster.intents, 12).map(([intent, threads]) => ({ intent, threads })),
    existingLabels: topMapEntries(cluster.labels, 15).map(([name, threads]) => ({ name, threads })),
    caution: {
      level: cautionSignals.length ? "caution" : "normal",
      signals: cautionSignals
    },
    suggestion: suggestForSenderCluster({ ...cluster, primaryIntent, cautionSignals }),
    templateGroups
  };
}

function makeTemplateKey(row, intent) {
  const subjectTemplate = normalizeSubjectTemplate(row.subject);
  const bodyTemplate = normalizeBodyTemplate(row.body);
  const bodyFingerprint = bodyTemplate ? hashText(bodyTemplate).slice(0, 12) : "no-body";
  return {
    subjectTemplate,
    bodyFingerprint,
    key: `${intent}|${subjectTemplate || "no-subject"}|${bodyFingerprint}`
  };
}

function normalizeSubjectTemplate(subject) {
  return String(subject || "")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/^(re|fw|fwd):\s*/g, "")
    .replace(/\[[^\]]+\]/g, " ")
    .replace(/https?:\/\/\S+/g, " url ")
    .replace(/\b[\w.+-]+@[\w.-]+\.\w+\b/g, " email ")
    .replace(/\$?\b\d{1,4}([,./:-]\d{1,4})+\b/g, " number ")
    .replace(/\$?\b\d+\b/g, " number ")
    .replace(/\b[a-z0-9]{10,}\b/g, " token ")
    .replace(/["'`]/g, "")
    .replace(/[^a-z0-9+/_ -]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 160);
}

function normalizeBodyTemplate(body) {
  return String(body || "")
    .toLowerCase()
    .replace(/https?:\/\/\S+/g, " url ")
    .replace(/\b[\w.+-]+@[\w.-]+\.\w+\b/g, " email ")
    .replace(/\$?\b\d{1,4}([,./:-]\d{1,4})+\b/g, " number ")
    .replace(/\$?\b\d+\b/g, " number ")
    .replace(/\b[a-f0-9]{12,}\b/g, " token ")
    .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, " email ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 900);
}

function detectIntent(row, text) {
  const subject = String(row.subject || "").toLowerCase();
  const sender = `${row.sender || ""} ${row.domain || ""}`;
  const header = `${subject} ${sender}`;
  if (/\+signup@/i.test(row.to || "")) return "signup_alias";
  if (/\b(password reset|reset your password|password change|changed your password|forgot password)\b/i.test(text)) return "password_reset";
  if (/\b(verification code|verify your email|confirm your email|one[- ]time code|two[- ]factor|2fa|authentication code)\b/i.test(text)) return "verification";
  if (/\b(security alert|new sign[- ]?in|new login|suspicious|new device|account alert|login attempt)\b/i.test(text)) return "security_alert";
  if (/\b(1099|tax form|tax document|irs|w-2|w2|tax year)\b/i.test(header)) return "tax";
  if (/\b(legalzoom|customer agreement|lease agreement|attorney|legal document|signed document)\b/i.test(header)) return "legal_contract";
  if (/\b(boarding pass|flight status|flight receipt|itinerary|reservation|check in|check-in|booking confirmation)\b/i.test(header)) return "travel_booking";
  if (/\b(flight deal|cheap flight|fare alert|travel deal)\b/i.test(text)) return "travel_deal";
  if (/\b(shipped|delivered|out for delivery|tracking number|track package|shipment)\b/i.test(header)) return "shipping";
  if (/\b(receipt|invoice|order confirmation|order confirmed|ordered|refund|payment confirmation|thanks for your order)\b/i.test(header)) return "receipt";
  if (/\b(statement|bill is ready|billing statement|payment due|autopay|utility billing)\b/i.test(header)) return "statement";
  if (/\b(newsletter|digest|roundup|unsubscribe|view in your browser)\b/i.test(text)) return "newsletter";
  if (/\b(promo|promotion|sale|discount|coupon|offer|deal|reward points?)\b/i.test(text)) return "promotion";
  if (/\b(calendar|invitation|meeting|appointment|event)\b/i.test(header)) return "calendar_event";
  if (/\b(jobs?|interview|offer letter|candidate|recruiter|application)\b/i.test(header)) return "work_recruiting";
  if (/\b(home improvement|hoa|mortgage|property|utility|utilities|electric|water bill)\b/i.test(header)) return "household";
  if (/\b(order|package|purchase)\b/i.test(header)) return "commerce";
  return "unknown";
}

function detectCautionSignals(row, text, intent) {
  const signals = new Set();
  const labels = row.labels.join(" ").toLowerCase();
  const subjectText = String(row.subject || "").toLowerCase();
  const labelText = labels.toLowerCase();
  const headerText = [subjectText, labelText].join(" ");
  if (["password_reset", "verification", "security_alert"].includes(intent)) signals.add("security/identity");
  if (intent === "tax" || /\b(finance\/tax|tax form|tax document|1099|w-2|irs)\b/i.test(headerText)) signals.add("finance/tax");
  if (intent === "legal_contract" || /\b(personal\/legal|legal document|lease agreement|signed contract|attorney|court notice)\b/i.test(headerText)) signals.add("legal/contracts");
  if (intent === "travel_booking") signals.add("travel booking");
  if (intent === "work_recruiting" || /\b(^|\s)work(\s|$)|employment|offer letter|interview|candidate|recruiter\b/i.test(headerText)) signals.add("work/employment");
  if (/\b(medical record|doctor|dentist|patient portal|insurance claim|insurance policy|prescription|lab result)\b/i.test(headerText)) signals.add("medical/insurance");
  if (/\b(family|beneficiary information|parent|relative)\b/i.test(headerText)) signals.add("family");
  if (/\b(banking|brokerage|bank statement|credit card statement|monthly statement|payment due|loan|mortgage|finance\/)\b/i.test(headerText)) signals.add("finance");
  return [...signals];
}

function suggestForSenderCluster(cluster) {
  if (cluster.primaryIntent === "signup_alias") return { defaultAction: "archive-after-label", label: "Accounts/Signups", reason: "Messages sent to a signup alias." };
  if (cluster.primaryIntent === "newsletter") return { defaultAction: "archive-after-label", label: "Newsletters", reason: "Newsletter sender cluster." };
  if (cluster.primaryIntent === "promotion") return { defaultAction: "archive-after-label", reason: "Promotional sender cluster." };
  return { defaultAction: "use-template-rules", reason: "Use template-group suggestions before applying sender-wide action." };
}

function suggestForTemplateGroup(group) {
  const label = labelCandidateForIntent(group.intent);
  const hasCaution = group.risks && group.risks.size > 0;
  if (group.intent === "password_reset") {
    return {
      defaultAction: "archive-after-label",
      label: "Security/Password Resets",
      confidence: "medium",
      reason: "Password reset mail should be isolated for later retrieval; recent or suspicious resets still need caution."
    };
  }
  if (hasCaution) {
    return {
      defaultAction: "label-with-caution",
      label,
      confidence: "medium",
      reason: "Caution signal detected; label/archive can still be proposed when the template is clear, but avoid trash and low-confidence broad changes."
    };
  }
  if (["signup_alias", "newsletter", "promotion", "travel_deal"].includes(group.intent)) {
    return {
      defaultAction: "archive-after-label",
      label,
      confidence: "medium",
      reason: "Low-risk recurring informational/promotional template."
    };
  }
  if (["receipt", "shipping", "statement"].includes(group.intent)) {
    return {
      defaultAction: "archive-after-label",
      label,
      confidence: "medium",
      reason: "Completed commerce or statement template; preserve retrieval value with labels."
    };
  }
  return {
    defaultAction: "review",
    label,
    confidence: "low",
    reason: "No strong template rule yet."
  };
}

function labelCandidateForIntent(intent) {
  const labels = {
    password_reset: "Security/Password Resets",
    verification: "Security/Verification Codes",
    security_alert: "Security/Alerts",
    receipt: "Shopping/Receipts",
    shipping: "Shopping/Shipments",
    statement: "Personal/House/Utilities",
    newsletter: "Newsletters",
    signup_alias: "Accounts/Signups",
    travel_booking: "Travel/Flights",
    travel_deal: "Newsletters/Travel Deals",
    tax: "Finance/Tax",
    legal_contract: "Personal/Legal/Contracts",
    work_recruiting: "Work",
    household: "Personal/House"
  };
  return labels[intent] || null;
}

function maybeAddClusterSample(samples, row, { intent, cautionSignals, sampleLimit }) {
  if (samples.length >= sampleLimit) return;
  samples.push({
    threadId: row.threadId,
    messageId: row.messageId,
    from: row.from,
    subject: row.subject,
    date: row.date,
    labels: row.labels,
    intent,
    cautionSignals,
    excerpt: excerpt(row.body, 280)
  });
}

function compareClusterPriority(a, b) {
  return b.threads - a.threads ||
    b.inboxThreads - a.inboxThreads ||
    String(b.latestDate || "").localeCompare(String(a.latestDate || "")) ||
    String(a.sender || "").localeCompare(String(b.sender || ""));
}

function summarizeIntentCounts(clusters) {
  const counts = new Map();
  for (const cluster of clusters) {
    for (const intent of cluster.intents) increment(counts, intent.intent, intent.threads);
  }
  return Object.fromEntries(topMapEntries(counts, 100));
}

function summarizeCautionCounts(clusters) {
  const counts = new Map();
  for (const cluster of clusters) {
    for (const signal of cluster.caution.signals) increment(counts, signal.signal, signal.threads);
  }
  return Object.fromEntries(topMapEntries(counts, 100));
}

function summarizeClusterLabelCounts(clusters) {
  const counts = new Map();
  for (const cluster of clusters) {
    for (const label of cluster.existingLabels) increment(counts, label.name, label.threads);
  }
  return topMapEntries(counts, 100).map(([name, threads]) => ({ name, threads }));
}

function normalizeClusterLabels(labelsJoin, labelsJson) {
  const labels = new Set();
  for (const label of String(labelsJoin || "").split(String.fromCharCode(31)).filter(Boolean)) labels.add(label);
  for (const label of safeParseJson(labelsJson, [])) labels.add(label);
  return [...labels].sort();
}

function extractDisplayName(value = "") {
  const text = String(value || "").trim();
  const beforeAddress = text.match(/^"?([^"<]+?)"?\s*</);
  if (beforeAddress?.[1]) return beforeAddress[1].trim();
  const email = extractEmailAddress(text);
  if (email) return email.split("@")[0];
  return text || null;
}

function senderDomain(value = "") {
  const email = extractEmailAddress(value).toLowerCase();
  return email.includes("@") ? email.split("@").pop() : "";
}

function clusterText(row) {
  return [row.from, row.to, row.subject, row.body, ...row.labels].join(" ").toLowerCase();
}

function increment(map, key, amount = 1) {
  if (!key) return;
  map.set(key, (map.get(key) || 0) + amount);
}

function incrementAll(map, keys) {
  for (const key of keys || []) increment(map, key);
}

function topMapEntries(map, limit) {
  return [...map.entries()]
    .sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0])))
    .slice(0, limit);
}

function stableId(prefix, value) {
  return `${prefix}_${hashText(value).slice(0, 12)}`;
}

function earlierDate(a, b) {
  if (!a) return b || null;
  if (!b) return a;
  return b < a ? b : a;
}

function laterDate(a, b) {
  if (!a) return b || null;
  if (!b) return a;
  return b > a ? b : a;
}

function threadText(thread) {
  return [
    thread.fromAddr,
    thread.subject,
    thread.body,
    ...safeParseJson(thread.labelsJson, [])
  ].join(" ").toLowerCase();
}

function protectedCleanupReason(text, labels) {
  const labelText = labels.join(" ").toLowerCase();
  const haystack = `${text} ${labelText}`;
  if (/\b(bank|banking|credit card|statement|tax|1099|insurance|brokerage|finance|payment due)\b/i.test(haystack)) return "Financial or tax-related mail is protected";
  if (/\b(legal|contract|attorney|court|compliance)\b/i.test(haystack)) return "Legal or compliance mail is protected";
  if (/\b(medical|health|doctor|dentist|clinic|lab result|patient|insurance)\b/i.test(haystack)) return "Medical or insurance mail is protected";
  if (/\b(security|password|login|sign-in|verification|identity|2fa|new device)\b/i.test(haystack)) return "Security or identity mail is protected";
  if (/\b(work|recruiting|candidate|vendor|roadmap|planning|ci alert)\b/i.test(haystack)) return "Work mail is protected";
  if (/\b(family|school|kids|parents)\b/i.test(haystack)) return "Family mail is protected";
  if (/\b(flight|hotel|reservation|booking|itinerary|travel)\b/i.test(haystack)) return "Travel booking mail is protected";
  return null;
}

function excerpt(value, length) {
  return String(value || "").replace(/\s+/g, " ").trim().slice(0, length);
}

async function cleanupSeedDemo(flags) {
  await cleanupInit({ query: "demo:inbox" });
  const out = normalizePath(flags.out, path.join(RUN_DIR, "import-batches", "demo-seed.json"));
  const count = Math.max(1, Math.min(50000, Number(flags.count || 53)));
  const batch = createDemoConnectorBatch({ count });
  writeJson(out, batch);
  const imported = await importConnectorCommand({ file: out, query: "demo:inbox" });
  if (fs.existsSync(PLAN_PATH)) {
    const plan = readJson(PLAN_PATH);
    if (!Array.isArray(plan.actions) || plan.actions.length === 0) {
      writeJson(PLAN_PATH, { ...plan, snapshotId: imported.runId, labelWikiVersion: nowIso() });
    }
  }
  return {
    ok: true,
    demo: true,
    requestedMessages: count,
    batch: path.relative(ROOT, out),
    imported,
    note: "Seeded local-only demo messages for preview testing. Gmail was not touched."
  };
}

function createDemoConnectorBatch({ count = 53 } = {}) {
  const base = Date.now() - 30 * 60 * 60 * 1000;
  const iso = (offsetHours) => new Date(base - offsetHours * 60 * 60 * 1000).toISOString();
  const message = ({ id: messageId, threadId, from, subject, body, labels, hoursAgo, to = "you@example.com" }) => ({
    id: messageId,
    threadId,
    from,
    to,
    subject,
    email_ts: iso(hoursAgo),
    body,
    labels
  });
  const demoBodies = {
    newsletter: [
      "Good morning,",
      "This week we are looking at three practical AI workflow patterns that are showing up in production teams: agent handoffs, lightweight evals, and narrow automations that sit next to existing tools.",
      [
        "Highlights",
        "- Agent work queues are replacing broad chat prompts for repetitive review tasks.",
        "- Teams are logging failed generations as eval examples instead of treating them as one-off bugs.",
        "- Browser-based workflows remain brittle unless each action has a visible state check."
      ].join("\n"),
      "Read the full issue: https://aiexample.test/issues/142",
      "You are receiving this because you subscribed to AI Dispatch."
    ].join("\n\n"),
    receipt: [
      "Thanks for your purchase.",
      [
        "Order summary",
        "Gmail Zero Pro subscription        $24.00",
        "Tax                                $1.98",
        "Total                              $25.98",
        "Invoice ID: DEMO-1042",
        "Renewal date: May 25, 2026"
      ].join("\n"),
      "Manage billing: https://acme-software.test/account/billing",
      "Questions? Reply to this email and our support team will help."
    ].join("\n\n"),
    security: [
      "We noticed a new sign-in to your Example Bank account.",
      "Device: Chrome on macOS",
      "Location: Chicago, IL",
      "Time: Today at 8:14 AM",
      "If this was you, no action is needed.",
      "If this was not you, reset your password and review recent account activity immediately: https://example-bank.test/security",
      "Example Bank Security Team"
    ].join("\n\n"),
    travel: [
      "Your trip is coming up.",
      "Confirmation: ABC123",
      [
        "Outbound flight",
        "Fly Example 482",
        "Depart: Tuesday, 10:30 AM",
        "Arrive: Tuesday, 12:05 PM"
      ].join("\n"),
      "Check-in opens tomorrow. We will send terminal and gate details when they are available.",
      "Manage trip: https://flyexample.test/trips/ABC123"
    ].join("\n\n"),
    work: [
      "Can you look over the Q2 planning notes before Friday?",
      [
        "I left comments on three sections:",
        "- Staffing assumptions",
        "- Launch calendar",
        "- Vendor renewal timing"
      ].join("\n"),
      "> Earlier note from Alex: We should keep the June launch date unless hiring slips again.",
      "If you agree, I will fold your notes into the deck before the team review."
    ].join("\n\n"),
    family: [
      "Are you free for dinner this weekend?",
      "Saturday is easiest for us, but Sunday also works if you already have plans.",
      "No need to bring anything. We will make dosa and sambar.",
      "Love,\nPriya"
    ].join("\n\n"),
    shipping: [
      "Your package is on the way.",
      [
        "Tracking number: 1Z-DEMO-TRACK",
        "Estimated delivery: Friday by 8 PM"
      ].join("\n"),
      [
        "Items",
        "- USB-C cable",
        "- Desk organizer"
      ].join("\n"),
      "Track package: https://shopexample.test/track/1Z-DEMO-TRACK"
    ].join("\n\n"),
    medical: [
      "This is a reminder for your dentist appointment tomorrow at 2:00 PM.",
      "Please arrive 10 minutes early for check-in.",
      "Bring your insurance card if anything has changed since your last visit.",
      "To reschedule, call the office or visit https://calendar-notification.example.test/appointments"
    ].join("\n\n"),
    archive: [
      "March product update recap",
      "Highlights include faster exports, a redesigned settings page, and new keyboard shortcuts.",
      [
        "Release notes",
        "- Export jobs now show estimated completion time.",
        "- Settings search now includes billing and workspace preferences.",
        "- Keyboard shortcut help moved into the command menu."
      ].join("\n"),
      "Full changelog: https://productexample.test/changelog/march"
    ].join("\n\n"),
    trash: [
      "Last chance to claim your mystery reward.",
      "Offer expires tonight. Terms and conditions apply.",
      "Click here to claim: https://contestexample.test/reward",
      "You received this message because a partner promotion included your address."
    ].join("\n\n")
  };
  const messages = [
    message({
      id: "demo_msg_ai_newsletter_001",
      threadId: "demo_thread_ai_newsletter_001",
      from: "AI Dispatch <newsletter@aiexample.test>",
      subject: "This week in AI tools: agents, evals, and workflow automation",
      hoursAgo: 2,
      labels: ["INBOX", "UNREAD", "CATEGORY_PROMOTIONS"],
      body: demoBodies.newsletter
    }),
    message({
      id: "demo_msg_receipt_001",
      threadId: "demo_thread_receipt_001",
      from: "Acme Software <receipts@acme-software.test>",
      subject: "Receipt for your Gmail Zero Pro subscription",
      hoursAgo: 5,
      labels: ["INBOX", "Receipts/Software"],
      body: demoBodies.receipt
    }),
    message({
      id: "demo_msg_security_001",
      threadId: "demo_thread_security_001",
      from: "Example Bank Security <alerts@example-bank.test>",
      subject: "Security alert: new sign-in from Chrome on macOS",
      hoursAgo: 8,
      labels: ["INBOX", "STARRED", "Security"],
      body: demoBodies.security
    }),
    message({
      id: "demo_msg_travel_001",
      threadId: "demo_thread_travel_001",
      from: "Fly Example <trips@flyexample.test>",
      subject: "Your flight to Chicago is coming up",
      hoursAgo: 15,
      labels: ["INBOX", "SNOOZED", "Travel"],
      body: demoBodies.travel
    }),
    message({
      id: "demo_msg_work_001",
      threadId: "demo_thread_work_001",
      from: "Morgan Lee <morgan@example-work.test>",
      subject: "Re: Q2 planning notes",
      hoursAgo: 21,
      labels: ["INBOX", "Work"],
      body: demoBodies.work
    }),
    message({
      id: "demo_msg_family_001",
      threadId: "demo_thread_family_001",
      from: "Aunt Priya <priya@example-family.test>",
      subject: "Dinner this weekend?",
      hoursAgo: 27,
      labels: ["INBOX", "Family", "STARRED"],
      body: demoBodies.family
    }),
    message({
      id: "demo_msg_shipping_001",
      threadId: "demo_thread_shipping_001",
      from: "Shop Example <shipping@shopexample.test>",
      subject: "Your order has shipped",
      hoursAgo: 36,
      labels: ["INBOX", "Receipts/Shopping"],
      body: demoBodies.shipping
    }),
    message({
      id: "demo_msg_calendar_001",
      threadId: "demo_thread_calendar_001",
      from: "Calendar <calendar-notification@example.test>",
      subject: "Reminder: dentist appointment tomorrow",
      hoursAgo: 44,
      labels: ["INBOX", "Medical"],
      body: demoBodies.medical
    }),
    message({
      id: "demo_msg_archive_001",
      threadId: "demo_thread_archive_001",
      from: "Product Updates <updates@productexample.test>",
      subject: "March product update recap",
      hoursAgo: 60,
      labels: ["CATEGORY_UPDATES", "Newsletters/Product"],
      body: demoBodies.archive
    }),
    message({
      id: "demo_msg_trash_001",
      threadId: "demo_thread_trash_001",
      from: "Contest Promo <promo@contestexample.test>",
      subject: "Last chance to claim your mystery reward",
      hoursAgo: 72,
      labels: ["TRASH", "CATEGORY_PROMOTIONS"],
      body: demoBodies.trash
    })
  ];
  const deepLabelFixtures = [
    ["Projects/Clients/Acme/Contracts/2026", "Acme Legal <legal@acme.test>", "Acme contract redlines", "Attached are the latest comments on the 2026 services agreement."],
    ["Projects/Clients/Acme/Billing/Invoices/2026/Q1", "Acme Billing <billing@acme.test>", "Acme Q1 invoice packet", "The Q1 invoice packet is ready for your review."],
    ["Projects/Clients/Globex/Launch/Design/Assets", "Globex Launch <launch@globex.test>", "Launch asset handoff", "Here are the approved launch assets and filenames."],
    ["Projects/Clients/Globex/Launch/Research/User Interviews", "Globex Research <research@globex.test>", "Interview notes batch 3", "Sharing the third batch of user interview notes."],
    ["Projects/Internal/Gmail Zero/Product/Ideas", "Gmail Zero Notes <notes@gmail-zero.test>", "Ideas for cleanup workflow", "A few notes on simplifying the cleanup preview flow."],
    ["Projects/Internal/Gmail Zero/Engineering/Bugs/UI", "Gmail Zero CI <ci@gmail-zero.test>", "UI bug report digest", "Daily digest of open UI bugs and screenshots."],
    ["Projects/Internal/Gmail Zero/Engineering/Architecture/SQLite", "Architecture Notes <arch@gmail-zero.test>", "SQLite import architecture notes", "Notes on import resumability and local schema decisions."],
    ["Finance/Taxes/2025/1099", "Tax Forms <forms@taxexample.test>", "Your 2025 1099 is available", "Your tax document is ready to download from the portal."],
    ["Finance/Taxes/2025/Receipts/Software", "Dev Tools Store <receipts@devtools.test>", "Annual license receipt", "Receipt for annual developer tooling subscription."],
    ["Finance/Banking/Cards/Provider/Statements", "Card Statements <statements@cardexample.test>", "Your April statement is ready", "Your latest statement is now available."],
    ["Finance/Banking/Cards/Provider/Alerts", "Card Alerts <alerts@cardexample.test>", "Large purchase alert", "A large transaction was posted to your account."],
    ["Finance/Investments/Brokerage/Statements/Monthly", "Brokerage <statements@brokerage.test>", "Monthly brokerage statement", "Your monthly brokerage statement is ready."],
    ["Finance/Insurance/Auto/Policy", "Auto Insurance <policy@insurance.test>", "Updated auto policy documents", "Updated policy documents are available."],
    ["Home/Utilities/Electric/Bills", "Electric Utility <billing@electric.test>", "Your electric bill is ready", "Your current electric bill is available online."],
    ["Home/Utilities/Internet/Support", "Internet Support <support@isp.test>", "Support ticket update", "We updated your support ticket about service reliability."],
    ["Home/Maintenance/Plumbing/Quotes", "Plumbing Co <quotes@plumbing.test>", "Kitchen sink repair estimate", "Estimate attached for the kitchen sink repair."],
    ["Home/Maintenance/HVAC/Service", "HVAC Service <service@hvac.test>", "Seasonal HVAC service reminder", "It is time to schedule seasonal maintenance."],
    ["Family/Parents/Health/Appointments", "Clinic Scheduler <scheduler@clinic.test>", "Appointment confirmation", "Your family appointment has been confirmed."],
    ["Family/Parents/Travel/Itineraries", "Travel Planner <planner@travel.test>", "Updated family itinerary", "Here is the updated itinerary for the trip."],
    ["Family/Kids/School/Forms", "School Office <office@school.test>", "Field trip permission form", "Please complete the permission form by Friday."],
    ["Family/Kids/Activities/Soccer", "Soccer League <league@soccer.test>", "Weekend match schedule", "The weekend match schedule has been posted."],
    ["Health/Dental/Claims/2026", "Dental Claims <claims@dental.test>", "Dental claim processed", "Your dental claim has been processed."],
    ["Health/Medical/Labs/Results", "Lab Notifications <labs@medical.test>", "Lab result notification", "A new lab result is available in your patient portal."],
    ["Travel/Flights/United/2026/Chicago", "United Demo <updates@united.test>", "Chicago flight schedule change", "Your flight schedule has changed by 15 minutes."],
    ["Travel/Hotels/Marriott/Receipts", "Hotel Receipts <receipts@hotel.test>", "Hotel stay receipt", "Receipt for your recent hotel stay."],
    ["Travel/Cars/Rentals/Receipts", "Rental Cars <receipts@rental.test>", "Rental car receipt", "Receipt for your rental car reservation."],
    ["Newsletters/AI/Research/Papers", "Research Digest <digest@research.test>", "New AI research papers", "A roundup of recent AI research papers."],
    ["Newsletters/AI/Tools/Product Updates", "AI Tools Weekly <weekly@aitools.test>", "Tool updates this week", "A weekly roundup of AI tool updates."],
    ["Newsletters/Finance/Markets/Morning", "Market Brief <brief@markets.test>", "Morning market brief", "Today’s market brief and macro calendar."],
    ["Newsletters/Design/Inspiration/UI", "Design Notes <notes@design.test>", "UI inspiration links", "A collection of UI inspiration links."],
    ["Receipts/Shopping/Marketplace/Household", "Marketplace Demo <ship@marketplace.test>", "Household order delivered", "Your household order was delivered."],
    ["Receipts/Shopping/Marketplace/Electronics/Warranty", "Marketplace Demo <warranty@marketplace.test>", "Warranty information for your device", "Warranty details for your recent electronics order."],
    ["Receipts/Software/SaaS/Monthly", "SaaS Billing <billing@saas.test>", "Monthly SaaS invoice", "Your monthly SaaS invoice is attached."],
    ["Receipts/Software/Developer Tools/Annual", "Developer Tools <billing@devtools.test>", "Annual developer tools invoice", "Your annual developer tools invoice is ready."],
    ["Security/Accounts/Google/Alerts", "Google Demo <no-reply@google.test>", "Security alert", "A security event was detected on your account."],
    ["Security/Accounts/GitHub/Alerts", "GitHub Demo <noreply@github.test>", "New SSH key added", "A new SSH key was added to your account."],
    ["Security/Accounts/Banking/Alerts", "Bank Demo <security@bank.test>", "Account security notice", "Important security notice for your banking account."],
    ["Work/Recruiting/Candidates/Engineering", "Recruiting <recruiting@work.test>", "Engineering candidate packet", "Candidate packet for engineering interview loop."],
    ["Work/Recruiting/Candidates/Product", "Recruiting <recruiting@work.test>", "Product candidate packet", "Candidate packet for product interview loop."],
    ["Work/Team/Planning/Q2/Roadmap", "Team Planning <planning@work.test>", "Q2 roadmap update", "Roadmap update for Q2 planning."],
    ["Work/Team/Operations/Vendors", "Vendor Ops <vendors@work.test>", "Vendor renewal reminder", "Reminder that a vendor renewal is coming up."],
    ["Work/Alerts/CI/Failures/Frontend", "CI Alerts <ci@work.test>", "Frontend build failed", "The frontend build failed on main."],
    ["Work/Alerts/CI/Failures/Backend", "CI Alerts <ci@work.test>", "Backend tests failed", "The backend tests failed on main."]
  ];
  for (const [index, [label, from, subject, body]] of deepLabelFixtures.entries()) {
    messages.push(message({
      id: `demo_msg_deep_${String(index + 1).padStart(3, "0")}`,
      threadId: `demo_thread_deep_${String(index + 1).padStart(3, "0")}`,
      from,
      subject,
      hoursAgo: 84 + index * 3,
      labels: ["INBOX", label],
      body
    }));
  }
  const stressLabels = [
    "Newsletters/AI/Tools/Product Updates",
    "Newsletters/Finance/Markets/Morning",
    "Receipts/Shopping/Marketplace/Household",
    "Receipts/Software/SaaS/Monthly",
    "Finance/Banking/Cards/Provider/Alerts",
    "Finance/Taxes/2025/Receipts/Software",
    "Security/Accounts/GitHub/Alerts",
    "Projects/Clients/Acme/Billing/Invoices/2026/Q1",
    "Projects/Internal/Gmail Zero/Engineering/Bugs/UI",
    "Work/Alerts/CI/Failures/Frontend",
    "Work/Team/Planning/Q2/Roadmap",
    "Family/Kids/School/Forms",
    "Family/Parents/Travel/Itineraries",
    "Home/Utilities/Electric/Bills",
    "Home/Maintenance/HVAC/Service",
    "Health/Dental/Claims/2026",
    "Travel/Flights/United/2026/Chicago",
    "Travel/Hotels/Marriott/Receipts"
  ];
  const stressSenders = [
    ["AI Tools Weekly", "weekly@aitools.test"],
    ["Market Brief", "brief@markets.test"],
    ["Marketplace Demo", "ship@marketplace.test"],
    ["SaaS Billing", "billing@saas.test"],
    ["Card Alerts", "alerts@cardexample.test"],
    ["Dev Tools Store", "receipts@devtools.test"],
    ["GitHub Demo", "noreply@github.test"],
    ["Acme Billing", "billing@acme.test"],
    ["Gmail Zero CI", "ci@gmail-zero.test"],
    ["CI Alerts", "ci@work.test"],
    ["Team Planning", "planning@work.test"],
    ["School Office", "office@school.test"],
    ["Travel Planner", "planner@travel.test"],
    ["Electric Utility", "billing@electric.test"],
    ["HVAC Service", "service@hvac.test"],
    ["Dental Claims", "claims@dental.test"],
    ["United Demo", "updates@united.test"],
    ["Hotel Receipts", "receipts@hotel.test"]
  ];
  const stressSubjects = [
    "Weekly digest and updates",
    "Statement available",
    "Receipt for recent purchase",
    "Action recommended",
    "Schedule change notice",
    "Invoice ready for review",
    "Security notification",
    "Planning notes",
    "Build status update",
    "Reminder"
  ];
  const stressBody = ({ sequence, label, senderName, subject, isArchived }) => {
    const leaf = label.split("/").pop();
    if (label.startsWith("Receipts/")) {
      return [
        "Thanks for your purchase.",
        [
          "Order details",
          `Reference: DEMO-${sequence}`,
          `Category: ${label}`,
          "Subtotal                         $48.00",
          "Tax                               $3.96",
          "Total                            $51.96"
        ].join("\n"),
        "View receipt: https://receipts.example.test/orders/" + sequence,
        isArchived ? "This receipt has already been filed out of Inbox." : "Keep this for warranty, return, or reimbursement lookup."
      ].join("\n\n");
    }
    if (label.startsWith("Newsletters/")) {
      return [
        `${subject}`,
        [
          "In this issue",
          "- A short market or product brief.",
          "- Three links worth saving for later.",
          "- A longer analysis section with practical notes."
        ].join("\n"),
        `Topic: ${leaf}`,
        "Read online: https://newsletter.example.test/issues/" + sequence,
        "Unsubscribe: https://newsletter.example.test/unsubscribe"
      ].join("\n\n");
    }
    if (label.startsWith("Security/")) {
      return [
        "Security notification",
        `Account area: ${label}`,
        "A change was detected on your account.",
        "Device: macOS",
        "Time: Today",
        "If this was you, no action is needed.",
        "If this was not you, review your account immediately: https://security.example.test/activity/" + sequence
      ].join("\n\n");
    }
    if (label.startsWith("Travel/")) {
      return [
        "Travel update",
        `Itinerary area: ${label}`,
        "Confirmation: TRIP-" + sequence,
        "Status: schedule confirmed",
        "Important details may change before departure, so keep this email until the trip is complete.",
        "Manage booking: https://travel.example.test/trips/" + sequence
      ].join("\n\n");
    }
    if (label.startsWith("Work/") || label.startsWith("Projects/")) {
      return [
        `${senderName} shared an update.`,
        `Project area: ${label}`,
        [
          "Summary",
          "- One open item needs review.",
          "- The next checkpoint is this week.",
          "- Prior notes are quoted below for context."
        ].join("\n"),
        "> Previous thread: Please keep the launch scope tight unless the blocker count drops.",
        "Reply when you have reviewed the attached notes."
      ].join("\n\n");
    }
    return [
      `Synthetic stress message ${sequence}.`,
      `Label path: ${label}.`,
      "This local-only row is generated to test Gmail Zero preview rendering at mailbox scale.",
      "Reference link: https://mail-preview.example.test/messages/" + sequence
    ].join("\n\n");
  };
  for (let index = messages.length; index < count; index += 1) {
    const label = stressLabels[index % stressLabels.length];
    const [senderName, senderEmail] = stressSenders[index % stressSenders.length];
    const sequence = String(index + 1).padStart(5, "0");
    const isArchived = index % 5 === 0;
    const labels = isArchived ? [label] : ["INBOX", label];
    if (index % 6 === 0) labels.push("UNREAD");
    if (index % 41 === 0) labels.push("STARRED");
    if (index % 137 === 0) labels.push("SNOOZED");
    messages.push(message({
      id: `demo_msg_stress_${sequence}`,
      threadId: `demo_thread_stress_${sequence}`,
      from: `${senderName} <${senderEmail}>`,
      subject: `${stressSubjects[index % stressSubjects.length]} #${sequence}`,
      hoursAgo: 120 + index * 0.35,
      labels,
      body: stressBody({ sequence, label, senderName, subject: stressSubjects[index % stressSubjects.length], isArchived })
    }));
  }
  return {
    version: "0.1",
    source: "gmail-zero-demo-seed",
    query: "demo:inbox",
    exportedAt: nowIso(),
    labels: [...new Set(messages.flatMap((item) => item.labels))].map((name) => ({ name })),
    messages
  };
}

async function cleanupPreview(flags) {
  if (!fs.existsSync(PLAN_PATH)) await planInit({ out: PLAN_PATH });
  const validation = await planValidateCommand(PLAN_PATH, { json: true });
  if (!validation.ok) {
    return {
      ok: false,
      validation,
      note: "Fix the active run plan before preview. Report generation is blocked by validation errors."
    };
  }
  const result = await generateReport({ plan: PLAN_PATH, out: REPORT_PATH });
  if (flags.open) openInBrowser(REPORT_PATH);
  return {
    ok: true,
    report: result.report,
    fileUrl: pathToFileURL(REPORT_PATH).href,
    opened: Boolean(flags.open),
    validation: result.validation,
    note: "Open or refresh the returned fileUrl in the Codex in-app browser after the plan or wiki changes."
  };
}

async function cleanupHandoff(flags) {
  if (!fs.existsSync(PLAN_PATH)) throw new Error(`Missing ${path.relative(ROOT, PLAN_PATH)}.`);
  const result = await applyPlan({
    plan: PLAN_PATH,
    onlyApproved: true,
    maxTrash: flags.maxTrash || 50,
    maxArchive: flags.maxArchive || 500,
    out: flags.out || APPLY_REQUEST_PATH
  });
  return {
    ...result,
    executeNote: "This is a non-mutating handoff. Codex must execute Gmail connector actions only after explicit user approval."
  };
}

async function cleanupExportRequest(flags) {
  const state = readJson(CLEANUP_STATE_PATH, {});
  const request = {
    version: "0.1",
    createdAt: nowIso(),
    source: "gmail-zero-cleanup",
    query: flags.query || state.query || DEFAULT_CLEANUP_QUERY,
    searchPageSize: Number(flags.batchSize || state.batchSize || 100),
    readBatchSize: Number(flags.batchReadSize || state.batchReadSize || 25),
    destinationDir: path.relative(ROOT, path.join(RUN_DIR, "import-batches")),
    mutatesGmail: false,
    connectorTools: {
      listLabels: "mcp__codex_apps__gmail._list_labels",
      searchIds: "mcp__codex_apps__gmail._search_email_ids",
      readBatch: "mcp__codex_apps__gmail._batch_read_email"
    },
    connectorSteps: [
      "Call _list_labels once and include the labels array in the first batch.",
      "Call _search_email_ids with query and max_results searchPageSize.",
      "Call _batch_read_email sequentially on chunks of message IDs no larger than readBatchSize.",
      `Write each batch as ${path.relative(ROOT, path.join(RUN_DIR, "import-batches"))}/batch-NNNN.json.`,
      "Repeat with next_page_token until no token remains or the user stops the import."
    ],
    batchEnvelope: {
      version: "0.1",
      source: "codex-gmail-connector",
      query: flags.query || state.query || DEFAULT_CLEANUP_QUERY,
      pageToken: null,
      nextPageToken: null,
      exportedAt: "ISO timestamp",
      labels: [],
      messages: []
    }
  };
  const out = normalizePath(flags.out, PULL_REQUEST_PATH);
  writeJson(out, request);
  return { ok: true, request: path.relative(ROOT, out), ...request };
}

async function cleanupReset(flags) {
  if (!flags.confirm) throw new Error("Refusing to reset without --confirm.");
  const newRunId = sanitizeRunId(flags.runId) || timestampRunId();
  const newRunDir = path.join(RUNS_DIR, newRunId);
  const targets = [
    path.join(DATA_DIR, "mailbox.sqlite"),
    path.join(DATA_DIR, "mailbox.sqlite-wal"),
    path.join(DATA_DIR, "mailbox.sqlite-shm"),
    path.join(DATA_DIR, "plan.json"),
    path.join(DATA_DIR, "reports", "report.html"),
    path.join(DATA_DIR, "cleanup-state.json"),
    path.join(DATA_DIR, "connector-pull-request.json"),
    path.join(DATA_DIR, "apply-request.json"),
    path.join(DATA_DIR, "apply-request-smoke.json"),
    path.join(DATA_DIR, "apply-request-full.json"),
    path.join(DATA_DIR, "approved-plan.json"),
    path.join(DATA_DIR, "approved-smoke-plan.json"),
    path.join(DATA_DIR, "approved-full-plan.json"),
    path.join(DATA_DIR, "apply-state.json"),
    path.join(DATA_DIR, "apply-log.jsonl"),
    path.join(DATA_DIR, "clusters.json"),
    path.join(DATA_DIR, "coverage.json"),
    path.join(DATA_DIR, "reviewed-rules.json"),
    path.join(DATA_DIR, "final-inbox-zero-worklist.json"),
    path.join(DATA_DIR, "analysis.json"),
    path.join(DATA_DIR, "connector-export-request.json")
  ];
  for (const target of targets) {
    if (fs.existsSync(target)) fs.rmSync(target, { force: true });
  }
  const batchDir = path.join(DATA_DIR, "import-batches");
  if (fs.existsSync(batchDir)) fs.rmSync(batchDir, { recursive: true, force: true });
  ensureDir(newRunDir);
  ensureDir(path.join(newRunDir, "import-batches"));
  ensureDir(path.join(newRunDir, "reports"));
  ensureDir(path.join(newRunDir, "tmp"));
  writeJson(path.join(newRunDir, "run.json"), {
    version: "0.1",
    runId: newRunId,
    runDir: path.relative(ROOT, newRunDir),
    phase: "reset",
    createdAt: nowIso(),
    updatedAt: nowIso(),
    artifacts: {
      mailbox: path.relative(ROOT, path.join(newRunDir, "mailbox.sqlite")),
      continuity: path.relative(ROOT, path.join(newRunDir, "CONTINUITY.md")),
      cleanupState: path.relative(ROOT, path.join(newRunDir, "cleanup-state.json")),
      importBatches: path.relative(ROOT, path.join(newRunDir, "import-batches")),
      analysis: path.relative(ROOT, path.join(newRunDir, "analysis.json")),
      clusters: path.relative(ROOT, path.join(newRunDir, "clusters.json")),
      worklist: path.relative(ROOT, path.join(newRunDir, "worklist.json")),
      reviewedRules: path.relative(ROOT, path.join(newRunDir, "reviewed-rules.json")),
      coverage: path.relative(ROOT, path.join(newRunDir, "coverage.json")),
      plan: path.relative(ROOT, path.join(newRunDir, "plan.json")),
      applyRequest: path.relative(ROOT, path.join(newRunDir, "apply-request.json")),
      applyState: path.relative(ROOT, path.join(newRunDir, "apply-state.json")),
      applyLog: path.relative(ROOT, path.join(newRunDir, "apply-log.jsonl")),
      report: path.relative(ROOT, path.join(newRunDir, "reports", "report.html")),
      tmp: path.relative(ROOT, path.join(newRunDir, "tmp"))
    }
  });
  writeContinuityIfMissing(path.join(newRunDir, "CONTINUITY.md"), {
    runId: newRunId,
    scope: flags.scope || "",
    query: flags.query || DEFAULT_CLEANUP_QUERY,
    phase: "reset",
    started: nowIso()
  });
  ensureDir(path.join(DATA_DIR, "reports"));
  return {
    ok: true,
    reset: true,
    activeRun: newRunId,
    runDir: path.relative(ROOT, newRunDir),
    note: "Created a fresh run directory and removed obsolete top-level generated cleanup files only. Prior run directories and Gmail were not touched."
  };
}

function openInBrowser(file) {
  const absolute = normalizePath(file);
  const url = `file://${absolute}`;
  const platform = process.platform;
  let command;
  let args;
  if (platform === "darwin") {
    command = "open";
    args = [url];
  } else if (platform === "win32") {
    command = "cmd";
    args = ["/c", "start", "", url];
  } else {
    command = "xdg-open";
    args = [url];
  }
  const child = spawnDetached(command, args);
  if (child.error) throw new Error(`Could not open browser: ${child.error.message}`);
}

function spawnDetached(command, args) {
  return spawnSync(command, args, { stdio: "ignore", detached: true });
}

async function labelsAudit() {
  return withDbIfExists((db) => {
    const labels = db.prepare(`
SELECT labels.name, COUNT(thread_labels.thread_id) AS threads
FROM labels
LEFT JOIN thread_labels ON thread_labels.label_name = labels.name
GROUP BY labels.name
ORDER BY threads ASC, labels.name ASC`).all();
    const singletonLabels = labels.filter((label) => label.threads <= 1).map((label) => label.name);
    const nestedLabels = labels.filter((label) => label.name.includes("/")).length;
    return {
      ok: true,
      totalLabels: labels.length,
      nestedLabels,
      singletonLabels,
      recommendations: singletonLabels.length ? ["Review singleton labels for merge/deprecation."] : []
    };
  }, { ok: true, totalLabels: 0, nestedLabels: 0, singletonLabels: [], recommendations: [] });
}

async function labelsPropose() {
  return withDbIfExists((db) => {
    const messages = db.prepare("SELECT thread_id, from_addr AS fromAddr FROM messages WHERE from_addr != ''").all();
    const senderGroups = new Map();
    const domainGroups = new Map();
    for (const message of messages) {
      const sender = extractEmailAddress(message.fromAddr);
      const domain = sender.includes("@") ? sender.split("@").pop() : "";
      if (sender) {
        if (!senderGroups.has(sender)) senderGroups.set(sender, new Set());
        senderGroups.get(sender).add(message.thread_id);
      }
      if (domain) {
        if (!domainGroups.has(domain)) domainGroups.set(domain, new Set());
        domainGroups.get(domain).add(message.thread_id);
      }
    }
    const senders = [...senderGroups.entries()]
      .map(([sender, threadIds]) => ({ sender, threads: threadIds.size }))
      .filter((row) => row.threads >= 25)
      .sort((a, b) => b.threads - a.threads)
      .slice(0, 50);
    const domains = [...domainGroups.entries()]
      .map(([domain, threadIds]) => ({ domain, threads: threadIds.size }))
      .filter((row) => row.threads >= 15)
      .sort((a, b) => b.threads - a.threads)
      .slice(0, 50);
    return {
      ok: true,
      proposals: [
        ...senders.map((row) => ({
          name: labelNameFromSender(row.sender),
          status: "candidate",
          reason: `${row.threads} threads from ${row.sender}.`,
          policyJustification: "Sender-specific label threshold met."
        })),
        ...domains.map((row) => ({
          name: labelNameFromDomain(row.domain),
          status: "candidate",
          reason: `${row.threads} threads from ${row.domain}.`,
          policyJustification: "Domain-specific label threshold met."
        }))
      ]
    };
  }, { ok: true, proposals: [] });
}

function labelNameFromSender(sender) {
  return `Senders/${sender.replace(/[^a-z0-9@._-]+/gi, "-").slice(0, 80)}`;
}

function labelNameFromDomain(domain) {
  return `Domains/${domain.replace(/[^a-z0-9._-]+/gi, "-").slice(0, 80)}`;
}

async function planCommand(args, flags) {
  const action = args[0];
  if (action === "init") return output(await planInit(flags), flags);
  if (action === "validate") return output(await planValidateCommand(args[1], flags), flags);
  if (action === "summary") return output(await planSummary(args[1], flags), flags);
  if (action === "approve") return output(await planApprove(args[1], flags), flags);
  throw new Error("Usage: plan init|validate|summary|approve");
}

async function planInit(flags) {
  const out = normalizePath(flags.out, PLAN_PATH);
  const latestRun = await withDbIfExists((db) => db.prepare("SELECT id FROM import_runs ORDER BY started_at DESC LIMIT 1").get()?.id, null);
  const plan = {
    version: "0.1",
    snapshotId: latestRun || "no-import-yet",
    labelWikiVersion: nowIso(),
    name: "mailbox-cleanup-pass-1",
    labelsToCreate: [],
    actions: []
  };
  writeJson(out, plan);
  return { ok: true, path: path.relative(ROOT, out), plan };
}

async function planValidateCommand(file, flags) {
  const planPath = normalizePath(file, PLAN_PATH);
  const plan = readJson(planPath);
  const result = await validatePlan(plan, {
    maxTrash: Number(flags.maxTrash || 50),
    maxArchive: Number(flags.maxArchive || 500),
    requireApprovedOnly: Boolean(flags.onlyApproved)
  });
  if (!result.ok) {
    process.exitCode = 1;
  }
  return result;
}

async function planSummary(file) {
  const planPath = normalizePath(file, PLAN_PATH);
  const plan = readJson(planPath);
  const summary = summarizePlan(plan);
  return { ok: true, plan: path.relative(ROOT, planPath), ...summary };
}

async function planApprove(file, flags) {
  const planPath = normalizePath(file, PLAN_PATH);
  const plan = readJson(planPath);
  const limit = Number(flags.limit || 5);
  if (!Number.isInteger(limit) || limit < 1) throw new Error("--limit must be a positive integer.");
  if (!flags.all && !flags.rule && !flags.label && !flags.thread && !flags.threads) {
    throw new Error("Refusing to approve without a selector. Use --rule, --label, --thread, --threads, or --all.");
  }

  const minConfidence = Number(flags.minConfidence || 0.9);
  const maxRisk = String(flags.maxRisk || "low");
  const threadIds = parseCsv(flags.threads || flags.thread);
  const approvedAt = nowIso();
  const approvedBy = flags.approvedBy || "codex-local-approval";
  const selected = [];
  const updated = {
    ...plan,
    actions: (plan.actions || []).map((action) => {
      if (selected.length >= limit || !actionMatchesApprovalSelector(action, flags, threadIds)) return action;
      if (action.status !== "proposed") return action;
      if (action.trash) return action;
      if (typeof action.confidence !== "number" || action.confidence < minConfidence) return action;
      if (!riskWithin(action.risk, maxRisk)) return action;
      const approved = {
        ...action,
        status: "approved",
        approvedAt,
        approvedBy,
        approvalReason: flags.reason || `Approved by selector for ${flags.rule || flags.label || threadIds.join(",") || "all"}.`
      };
      selected.push(approved);
      return approved;
    })
  };

  updated.approvalBatches = [
    ...(plan.approvalBatches || []),
    {
      approvedAt,
      approvedBy,
      sourcePlan: path.relative(ROOT, planPath),
      selector: {
        rule: flags.rule || null,
        label: flags.label || null,
        threadIds,
        all: Boolean(flags.all),
        limit,
        minConfidence,
        maxRisk
      },
      approvedActions: selected.length,
      note: flags.reason || "Local approval batch. Gmail was not mutated."
    }
  ];

  const out = flags.inPlace ? planPath : normalizePath(flags.out, path.join(RUN_DIR, "approved-plan.json"));
  writeJson(out, updated);
  const validation = await validatePlan(updated, {
    maxTrash: Number(flags.maxTrash || 50),
    maxArchive: Number(flags.maxArchive || 500),
    requireApprovedOnly: true
  });
  if (!validation.ok) process.exitCode = 1;
  return {
    ok: validation.ok,
    plan: path.relative(ROOT, out),
    approved: selected.length,
    selectorMatched: selected.slice(0, flags.verbose ? selected.length : 25).map((action) => ({ threadId: action.threadId, ruleId: action.ruleId, addLabels: action.addLabels, removeLabels: action.removeLabels, archive: action.archive })),
    selectorMatchedTruncated: !flags.verbose && selected.length > 25 ? selected.length - 25 : 0,
    validation
  };
}

function parseCsv(value) {
  if (!value || value === true) return [];
  return String(value).split(",").map((item) => item.trim()).filter(Boolean);
}

function actionMatchesApprovalSelector(action, flags, threadIds) {
  if (threadIds.length && !threadIds.includes(action.threadId) && !threadIds.includes(action.messageId)) return false;
  if (flags.rule && action.ruleId !== flags.rule) return false;
  if (flags.label && ![...(action.addLabels || []), ...(action.removeLabels || [])].includes(flags.label)) return false;
  if (flags.archiveOnly && !action.archive) return false;
  if (flags.noRemoveLabels && (action.removeLabels || []).length) return false;
  return Boolean(flags.all || flags.rule || flags.label || threadIds.length);
}

function riskWithin(risk, maxRisk) {
  const rank = { low: 1, medium: 2, high: 3 };
  return (rank[String(risk || "high")] || 99) <= (rank[maxRisk] || 1);
}

function summarizePlan(plan) {
  const actions = Array.isArray(plan.actions) ? plan.actions : [];
  return {
    name: plan.name,
    snapshotId: plan.snapshotId,
    labelsToCreate: plan.labelsToCreate?.length || 0,
    actions: actions.length,
    approved: actions.filter((action) => action.status === "approved").length,
    proposed: actions.filter((action) => action.status === "proposed").length,
    review: actions.filter((action) => action.status === "review").length,
    rejected: actions.filter((action) => action.status === "rejected").length,
    archive: actions.filter((action) => action.archive).length,
    trash: actions.filter((action) => action.trash).length,
    markRead: actions.filter((action) => action.markRead).length
  };
}

async function validatePlan(plan, options = {}) {
  const errors = [];
  const warnings = [];

  if (!plan || typeof plan !== "object") errors.push("Plan must be a JSON object.");
  if (plan?.version !== "0.1") errors.push("Plan version must be 0.1.");
  if (!plan?.snapshotId) errors.push("Plan must include snapshotId.");
  if (!plan?.name) errors.push("Plan must include name.");
  if (!Array.isArray(plan?.labelsToCreate)) errors.push("Plan labelsToCreate must be an array.");
  if (!Array.isArray(plan?.actions)) errors.push("Plan actions must be an array.");
  if (errors.length) return { ok: false, errors, warnings };

  const labelsToCreate = new Set(plan.labelsToCreate.map((label) => label.name).filter(Boolean));
  const dbState = await loadValidationDbState();
  const knownLabels = new Set([...dbState.labels, ...labelsToCreate]);
  const knownThreads = dbState.threadIds;
  const approvedActions = plan.actions.filter((action) => action.status === "approved");
  const applyScope = options.requireApprovedOnly ? approvedActions : plan.actions;
  const trashCount = applyScope.filter((action) => action.status === "approved" && action.trash).length;
  const archiveCount = applyScope.filter((action) => action.status === "approved" && action.archive).length;
  let skippedMutationWarningCount = 0;

  if (!knownThreads && plan.actions.length > 0) {
    errors.push("Cannot verify action thread IDs because no local SQLite snapshot exists. Run import before validating a non-empty plan.");
  }
  if (plan.actions.some((action) => action.trash)) errors.push("Trash actions are disabled for this user; use archive/review instead.");
  if (trashCount > Number(options.maxTrash ?? 50)) errors.push(`Trash cap exceeded: ${trashCount} > ${options.maxTrash ?? 50}.`);
  if (archiveCount > Number(options.maxArchive ?? 500)) errors.push(`Archive cap exceeded: ${archiveCount} > ${options.maxArchive ?? 500}.`);

  for (const [index, label] of plan.labelsToCreate.entries()) {
    if (!label.name) errors.push(`labelsToCreate[${index}] is missing name.`);
    if (!label.status) errors.push(`labelsToCreate[${index}] is missing status.`);
    if (!label.reason) errors.push(`labelsToCreate[${index}] is missing reason.`);
  }

  for (const [index, action] of plan.actions.entries()) {
    const prefix = `actions[${index}]`;
    const localId = action.threadId || action.messageId;
    if (!localId) errors.push(`${prefix} is missing threadId or messageId.`);
    if (knownThreads && localId && !knownThreads.has(localId)) errors.push(`${prefix} references unknown local thread/message ID: ${localId}.`);
    if (!["proposed", "review", "approved", "rejected", "applied", "failed"].includes(action.status)) errors.push(`${prefix} has invalid status.`);
    if (!action.reason) errors.push(`${prefix} is missing reason.`);
    if (typeof action.confidence !== "number") errors.push(`${prefix} is missing numeric confidence.`);
    if (action.permanentDelete !== undefined) errors.push(`${prefix} includes forbidden permanentDelete action.`);
    const hasMutation = action.archive || action.trash || action.markRead || (action.addLabels || []).length || (action.removeLabels || []).length;
    if (action.status === "approved" && hasMutation && typeof action.confidence === "number" && action.confidence < 0.8) {
      errors.push(`${prefix} is approved with confidence ${action.confidence}; executable mutations require confidence >= 0.80.`);
    }
    if (action.status === "proposed" && hasMutation && typeof action.confidence === "number" && action.confidence < 0.8) {
      errors.push(`${prefix} is proposed with confidence ${action.confidence}; low-confidence mutations must be review-only.`);
    }
    for (const label of action.addLabels || []) {
      if (knownLabels.size && !knownLabels.has(label)) errors.push(`${prefix} adds unknown label: ${label}. Add it to labelsToCreate first.`);
    }
    if (action.trash) {
      if (action.status !== "approved") errors.push(`${prefix} trashes a non-approved action.`);
      if (action.risk !== "low") errors.push(`${prefix} trashes risk=${action.risk}; trash requires low risk.`);
      if (typeof action.confidence !== "number" || action.confidence < 0.9) errors.push(`${prefix} trash confidence must be >= 0.90.`);
      if (matchesProtectedCategory(action)) errors.push(`${prefix} attempts to trash protected/high-risk content.`);
    }
    if (action.status !== "approved" && hasMutation) skippedMutationWarningCount += 1;
  }
  if (skippedMutationWarningCount) warnings.push(`${skippedMutationWarningCount} non-approved action(s) contain proposed Gmail mutations; apply will skip them until explicitly approved.`);

  return { ok: errors.length === 0, errors, warnings, summary: summarizePlan(plan) };
}

async function loadValidationDbState() {
  if (!fs.existsSync(DB_PATH)) return { labels: [], threadIds: null };
  const db = await openDb();
  return {
    labels: db.prepare("SELECT name FROM labels").all().map((row) => row.name),
    threadIds: new Set(db.prepare("SELECT thread_id FROM threads").all().map((row) => row.thread_id))
  };
}

function matchesProtectedCategory(action) {
  const haystack = [
    action.reason,
    action.risk,
    ...(action.addLabels || []),
    ...(action.removeLabels || [])
  ].join(" ").toLowerCase();
  return PROTECTED_KEYWORDS.some((keyword) => haystack.includes(keyword));
}

async function generateReport(flags) {
  const planPath = normalizePath(flags.plan, PLAN_PATH);
  const out = normalizePath(flags.out, REPORT_PATH);
  const plan = readJson(planPath);
  const validation = await validatePlan(plan, {
    maxTrash: Number(flags.maxTrash || 50),
    maxArchive: Number(flags.maxArchive || 500)
  });
  if (!validation.ok) {
    throw new Error(`Plan is invalid; refusing to generate report. Errors: ${validation.errors.join(" | ")}`);
  }

  const before = await stats();
  const summary = summarizePlan(plan);
  const simulatedArchiveOrTrash = (plan.actions || []).filter((action) => ["proposed", "review", "approved"].includes(action.status) && (action.archive || action.trash)).length;
  const afterInboxCount = Math.max(0, Number(before.inboxThreads || 0) - simulatedArchiveOrTrash);
  const highRisk = (plan.actions || []).filter((action) => matchesProtectedCategory(action));
  const lowConfidence = (plan.actions || []).filter((action) => typeof action.confidence === "number" && action.confidence < 0.9);
  const reportRows = await buildReportRows(plan);

  const html = renderReport({ plan, validation, before, afterInboxCount, summary, highRisk, lowConfidence, reportRows });
  ensureDir(path.dirname(out));
  fs.writeFileSync(out, html);
  return { ok: true, report: path.relative(ROOT, out), validation: validation.summary };
}

async function buildReportRows(plan) {
  const actions = Array.isArray(plan.actions) ? plan.actions : [];
  const coverageById = loadCoverageMap();
  if (!fs.existsSync(DB_PATH)) {
    return actions.map((action) => actionToReportRow(action));
  }
  const db = await openDb();
  const actionById = new Map();
  for (const action of actions) {
    if (action.messageId) actionById.set(action.messageId, action);
    if (action.threadId) actionById.set(action.threadId, action);
  }
  const messages = db.prepare(`
SELECT messages.message_id AS messageId, messages.thread_id AS threadId, messages.from_addr AS fromAddr, messages.subject, messages.date,
       substr(replace(replace(messages.plain_body, char(10), ' '), char(13), ' '), 1, 220) AS snippet,
       messages.plain_body AS body,
       threads.labels_json AS labelsJson
FROM (
  SELECT message_id, thread_id, from_addr, subject, date, plain_body,
         row_number() OVER (PARTITION BY thread_id ORDER BY date DESC, message_id DESC) AS rowNumber
  FROM messages
) AS messages
JOIN threads ON threads.thread_id = messages.thread_id
WHERE messages.rowNumber = 1
ORDER BY messages.date DESC
`).all();
  const seen = new Set();
  const rows = messages.map((message) => {
    seen.add(message.messageId);
    seen.add(message.threadId);
    const action = actionById.get(message.messageId) || actionById.get(message.threadId) || coverageToReportAction(coverageById.get(message.threadId) || coverageById.get(message.messageId));
    return actionToReportRow(action, message);
  });
  for (const action of actions) {
    const localId = action.messageId || action.threadId;
    if (!localId || seen.has(localId)) continue;
    const message = db.prepare(`
SELECT messages.message_id AS messageId, messages.thread_id AS threadId, messages.from_addr AS fromAddr, messages.subject, messages.date,
       substr(replace(replace(messages.plain_body, char(10), ' '), char(13), ' '), 1, 220) AS snippet,
       messages.plain_body AS body,
       threads.labels_json AS labelsJson
FROM messages
JOIN threads ON threads.thread_id = messages.thread_id
WHERE messages.message_id = ? OR messages.thread_id = ?
ORDER BY messages.date DESC
LIMIT 1`).get(localId, localId);
    rows.push(actionToReportRow(action, message));
  }
  return rows;
}

function loadCoverageMap() {
  const coverage = readJson(COVERAGE_PATH, null);
  const map = new Map();
  for (const item of coverage?.threads || []) {
    if (item.threadId) map.set(item.threadId, item);
    if (item.messageId) map.set(item.messageId, item);
  }
  return map;
}

function coverageToReportAction(item) {
  if (!item) {
    return {
      status: "unclassified",
      risk: "unknown",
      reason: "Imported mailbox thread has no coverage record. Regenerate cleanup coverage before using this preview."
    };
  }
  return {
    status: item.classification === "review" ? "review" : item.classification === "proposed" ? "proposed" : "covered-no-op",
    addLabels: [],
    removeLabels: [],
    archive: false,
    trash: false,
    markRead: false,
    confidence: item.confidence,
    risk: item.risk,
    reason: item.reason
  };
}

function actionToReportRow(action, message = {}) {
  const archive = Boolean(action.archive);
  const trash = Boolean(action.trash);
  const addLabels = action.addLabels || [];
  const removeLabels = action.removeLabels || [];
  const primaryAction = trash ? "Trash" : archive ? "Archive" : addLabels.length ? "Label" : action.status === "review" ? "Unresolved" : "No change";
  const body = compactPreviewBody(message.body || message.snippet || action.reason || "");
  const snippet = compactPreviewSnippet(message.snippet || body || action.reason || "");
  return {
    messageId: action.messageId || message.messageId || action.threadId || "",
    threadId: action.threadId || message.threadId || action.messageId || "",
    status: action.status || "unclassified",
    sender: displaySender(message.fromAddr || ""),
    from: message.fromAddr || "",
    subject: message.subject || "(no subject)",
    snippet,
    body,
    date: formatReportDate(message.date),
    labels: safeParseJson(message.labelsJson, []),
    primaryAction,
    addLabels,
    removeLabels,
    archive,
    trash,
    markRead: Boolean(action.markRead),
    confidence: action.confidence,
    risk: action.risk || "unknown",
    reason: action.reason || "No reason provided."
  };
}

function compactPreviewSnippet(value) {
  return compactPreviewBody(value, 240).replace(/\s+/g, " ").trim();
}

function compactPreviewBody(value, maxChars = 6000) {
  let text = String(value || "")
    .replace(/[\u200B-\u200D\uFEFF\u034F]/g, "")
    .replace(/\[([^\]]{1,120})\]\((https?:\/\/[^)\s]+)\)/g, "$1")
    .replace(/https?:\/\/[^\s)]+/g, (url) => {
      try {
        return `[${new URL(url).hostname.replace(/^www\./, "")}]`;
      } catch {
        return "[link]";
      }
    })
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\n{4,}/g, "\n\n\n")
    .trim();
  if (text.length <= maxChars) return text;
  return `${text.slice(0, maxChars).trim()}\n\n[Preview truncated; full body remains in local SQLite.]`;
}

function safeParseJson(value, fallback) {
  if (!value) return fallback;
  try {
    return JSON.parse(value);
  } catch {
    return fallback;
  }
}

function displaySender(value) {
  if (!value) return "Unknown sender";
  const { displayName, email } = parseAddressDisplay(value);
  return displayName || email || "Unknown sender";
}

function parseAddressDisplay(value) {
  const raw = String(value || "").replace(/\s+/g, " ").trim();
  if (!raw) return { displayName: "", email: "" };
  const angleMatch = raw.match(/^\s*(.*?)\s*<([^>]+)>/);
  if (angleMatch) {
    return {
      displayName: cleanSenderDisplayName(angleMatch[1], angleMatch[2]),
      email: angleMatch[2].trim().toLowerCase()
    };
  }
  const emailMatch = raw.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i);
  if (!emailMatch) return { displayName: cleanSenderDisplayName(raw, ""), email: "" };
  const email = emailMatch[0].toLowerCase();
  const beforeEmail = raw.slice(0, emailMatch.index).trim();
  const afterEmail = raw.slice(emailMatch.index + emailMatch[0].length).trim();
  const candidate = beforeEmail || afterEmail;
  return {
    displayName: cleanSenderDisplayName(candidate, email),
    email
  };
}

function cleanSenderDisplayName(value, email = "") {
  let name = String(value || "")
    .replace(/^"|"$/g, "")
    .replace(/[<>]/g, "")
    .trim();
  if (email) name = name.replace(new RegExp(escapeRegExp(email), "ig"), "").trim();
  name = name.replace(/\s+via\s+.+$/i, "").trim();
  name = name.replace(/^(.+?)\s+from\s+.+(?:newsletter|substack|publication|digest)$/i, "$1").trim();
  if (!name || /@/.test(name)) return email || name;
  return name;
}

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function formatReportDate(value) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

function jsonScript(value) {
  return JSON.stringify(value).replace(/</g, "\\u003c");
}

function toPreviewRow(row) {
  const keptSystemLabels = new Set(["INBOX", "UNREAD", "STARRED", "SNOOZED", "TRASH"]);
  const labels = (row.labels || []).filter((label) => {
    const upper = String(label).toUpperCase();
    return keptSystemLabels.has(upper) || !upper.startsWith("CATEGORY_");
  });
  return {
    messageId: row.messageId,
    threadId: row.threadId,
    sender: row.sender,
    from: row.from,
    subject: row.subject,
    snippet: row.snippet,
    body: row.body,
    date: row.date,
    labels,
    addLabels: row.addLabels || [],
    removeLabels: row.removeLabels || [],
    archive: row.archive,
    trash: row.trash,
    markRead: row.markRead
  };
}

function renderReport({ plan, validation, before, afterInboxCount, summary, highRisk, lowConfidence, reportRows }) {
  const rowsJson = jsonScript(reportRows.map((row) => toPreviewRow(row)));
  const labels = (plan.labelsToCreate || []).map((label) => `
          <div class="label-proposal">
            <span class="label-dot"></span>
            <div><strong>${escapeHtml(label.name)}</strong><p>${escapeHtml(label.reason || "")}</p><small>${escapeHtml(label.policyJustification || "")}</small></div>
          </div>`).join("");
  const reviewCount = summary.review + summary.proposed;
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Gmail Zero Inbox Preview - ${escapeHtml(plan.name || "plan")}</title>
  <script>
    (() => {
      try {
        const saved = window.localStorage.getItem("gmailZeroTheme");
        const preferred = window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
        document.documentElement.dataset.theme = saved || preferred;
      } catch {
        document.documentElement.dataset.theme = "light";
      }
    })();
  </script>
  <style>
    :root {
      color-scheme: light;
      --gmail-bg: #f6f8fc;
      --surface: #fff;
      --surface-2: #f2f6fc;
      --surface-hover: #e8eaed;
      --surface-selected: #eaf1fb;
      --button-bg: #f1f3f4;
      --active-nav: #d3e3fd;
      --line: #e0e3eb;
      --text: #202124;
      --muted: #5f6368;
      --subtle-text: #3c4043;
      --blue: #1a73e8;
      --blue-active-text: #0b57d0;
      --red: #d93025;
      --yellow: #fbbc04;
      --green: #188038;
      --chip: #e8f0fe;
      --label-bg: #ddd7c8;
      --search-bg: #eaf1fb;
      --search-shadow: none;
      --panel-shadow: inset 0 0 0 1px rgba(100,121,143,.08);
      --card-shadow: inset 0 0 0 1px rgba(100,121,143,.12);
      --row-bg: #fff;
      --row-hover-shadow: inset 1px 0 0 #dadce0, inset -1px 0 0 #dadce0, 0 1px 2px rgba(60,64,67,.25);
      --trash-bg: #fff8f6;
      --detail-body-bg: #fff;
      --detail-block-bg: #f8fafd;
      --modal-backdrop: rgba(32,33,36,.34);
      --modal-shadow: 0 12px 34px rgba(60,64,67,.35);
      --sidebar-width: 300px;
      --label-indent: 10px;
    }
    :root[data-theme="dark"] {
      color-scheme: dark;
      --gmail-bg: #202124;
      --surface: #1f1f1f;
      --surface-2: #2a2b2d;
      --surface-hover: #303134;
      --surface-selected: #283142;
      --button-bg: #2b2c2f;
      --active-nav: #304052;
      --line: #3c4043;
      --text: #e8eaed;
      --muted: #bdc1c6;
      --subtle-text: #e8eaed;
      --blue: #8ab4f8;
      --blue-active-text: #d2e3fc;
      --red: #f28b82;
      --chip: #3c4043;
      --label-bg: #4b4638;
      --search-bg: #303134;
      --search-shadow: inset 0 0 0 1px rgba(232,234,237,.10);
      --panel-shadow: inset 0 0 0 1px rgba(232,234,237,.08);
      --card-shadow: inset 0 0 0 1px rgba(232,234,237,.10);
      --row-bg: #1f1f1f;
      --row-hover-shadow: inset 1px 0 0 #5f6368, inset -1px 0 0 #5f6368, 0 1px 3px rgba(0,0,0,.35);
      --trash-bg: #2b2423;
      --detail-body-bg: #202124;
      --detail-block-bg: #292a2d;
      --modal-backdrop: rgba(0,0,0,.55);
      --modal-shadow: 0 18px 44px rgba(0,0,0,.55);
    }
    * { box-sizing: border-box; }
    html, body {
      margin: 0;
      height: 100%;
      overflow: hidden;
    }
    body {
      background: var(--gmail-bg);
      color: var(--text);
      font-family: "Google Sans", Roboto, Arial, sans-serif;
      font-size: 14px;
    }
    .app-shell { height: 100vh; display: grid; grid-template-rows: 64px minmax(0, 1fr); overflow: hidden; }
    .topbar {
      display: flex;
      align-items: center;
      gap: 18px;
      padding: 8px 20px;
      background: var(--gmail-bg);
    }
    .brand { display: flex; align-items: center; gap: 12px; min-width: 188px; color: var(--muted); font-size: 22px; }
    .gmail-mark { width: 34px; height: 24px; border: 3px solid #ea4335; border-top: 0; border-radius: 3px; position: relative; background: var(--surface); flex: 0 0 auto; }
    .gmail-mark:before, .gmail-mark:after { content: ""; position: absolute; top: -2px; width: 21px; height: 3px; background: #ea4335; }
    .gmail-mark:before { left: -2px; transform: rotate(32deg); transform-origin: left top; }
    .gmail-mark:after { right: -2px; transform: rotate(-32deg); transform-origin: right top; }
    .search { width: min(760px, 100%); height: 48px; border-radius: 24px; background: var(--search-bg); box-shadow: var(--search-shadow); display: flex; align-items: center; gap: 14px; padding: 0 18px; color: var(--muted); font-size: 15px; }
    .search input { flex: 1; height: 36px; border: 0; outline: 0; background: transparent; color: var(--text); font: inherit; min-width: 0; }
    .search input::placeholder { color: var(--muted); }
    .main { min-height: 0; overflow: hidden; display: grid; grid-template-columns: var(--sidebar-width) minmax(0, 1fr) minmax(380px, 30vw); gap: 0; padding-right: 16px; }
    .main.resizing { cursor: col-resize; user-select: none; }
    .sidebar { position: relative; min-height: 0; overflow: auto; padding: 8px 12px 20px 12px; min-width: 0; }
    .sidebar-resizer {
      position: absolute;
      top: 0;
      right: -4px;
      z-index: 5;
      width: 8px;
      height: 100%;
      cursor: col-resize;
    }
    .sidebar-resizer:before {
      content: "";
      position: absolute;
      top: 12px;
      bottom: 12px;
      left: 3px;
      width: 2px;
      border-radius: 999px;
      background: transparent;
    }
    .sidebar-resizer:hover:before, .main.resizing .sidebar-resizer:before { background: var(--muted); }
    .nav-item { width: 100%; height: 32px; border: 0; background: transparent; border-radius: 0 16px 16px 0; display: flex; align-items: center; gap: 14px; padding: 0 16px; color: var(--subtle-text); font: inherit; cursor: pointer; text-align: left; text-decoration: none; }
    .nav-item:hover { background: var(--surface-hover); }
    .nav-item.active { background: var(--active-nav); color: var(--blue-active-text); font-weight: 700; }
    .nav-count { margin-left: auto; font-size: 12px; color: var(--muted); }
    .label-tree { margin: 4px 0 10px 18px; }
    .sidebar-label-tree { padding-right: 4px; }
    .label-tree-empty { color: var(--muted); font-size: 12px; padding: 6px 12px; }
    .label-tree-row {
      min-height: 28px;
      display: flex;
      align-items: center;
      gap: 6px;
      padding: 0 12px 0 calc(8px + var(--depth, 0) * var(--label-indent));
      border-radius: 0 14px 14px 0;
      color: var(--subtle-text);
      text-decoration: none;
      font-size: 13px;
    }
    .label-tree-row:hover { background: var(--surface-hover); }
    .label-tree-row.active { background: var(--active-nav); color: var(--blue-active-text); font-weight: 700; }
    .label-tree-row[data-depth]:not([data-depth="0"]) .label-tree-name:before { content: "↳ "; color: var(--muted); font-weight: 400; }
    .label-icon { flex: 0 0 auto; }
    .label-tree-row[data-depth]:not([data-depth="0"]) .label-icon { display: none; }
    .label-tree-name { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .label-tree-count { flex: 0 0 auto; margin-left: auto; color: var(--muted); font-size: 12px; }
    .mobile-label-tree { display: none; }
    .inbox-panel { min-height: 0; display: flex; flex-direction: column; background: var(--surface); border-radius: 18px 18px 0 0; overflow: hidden; min-width: 0; box-shadow: var(--panel-shadow); }
    .preview-header { min-height: 54px; display: flex; align-items: center; gap: 14px; padding: 0 18px; border-bottom: 1px solid var(--line); }
    .preview-title { display: none; }
    .preview-actions { margin-left: auto; display: flex; align-items: center; gap: 8px; }
    .stats-button, .modal-close, .pager-button, .theme-toggle, .state-toggle { border: 0; border-radius: 18px; background: var(--button-bg); color: var(--subtle-text); cursor: pointer; font: inherit; padding: 8px 12px; }
    .stats-button:hover, .modal-close:hover, .pager-button:hover:not(:disabled), .theme-toggle:hover, .state-toggle:hover { background: var(--surface-hover); }
    .stats-button:focus-visible, .modal-close:focus-visible, .pager-button:focus-visible, .theme-toggle:focus-visible, .state-toggle:focus-visible { outline: 2px solid var(--blue); outline-offset: 2px; }
    .theme-toggle { min-width: 88px; display: inline-flex; align-items: center; justify-content: center; gap: 6px; }
    .state-toggle { min-width: 116px; display: inline-flex; align-items: center; justify-content: center; gap: 4px; }
    .theme-toggle-icon { width: 16px; text-align: center; }
    .pager-button { min-width: 34px; padding: 8px 10px; }
    .pager-button:disabled { cursor: default; opacity: .45; }
    .range { color: var(--muted); font-size: 12px; white-space: nowrap; }
    .filter-rail { display: none; }
    .mail-list { flex: 1 1 auto; min-height: 0; overflow: auto; background: var(--row-bg); }
    .mail-row {
      min-height: 54px;
      display: grid;
      grid-template-columns: minmax(150px, 210px) minmax(260px, 1fr) 72px;
      align-items: center;
      gap: 10px;
      padding: 0 14px 0 18px;
      border-bottom: 1px solid var(--line);
      background: var(--row-bg);
      cursor: pointer;
      outline: 0;
    }
    .mail-row:hover { box-shadow: var(--row-hover-shadow); position: relative; z-index: 1; }
    .mail-row:focus { box-shadow: inset 0 0 0 2px var(--blue); position: relative; z-index: 2; }
    .mail-row.selected { background: var(--surface-selected); box-shadow: inset 4px 0 0 var(--blue); }
    .mail-row.trash { background: var(--trash-bg); }
    .mail-row.read .mail-sender,
    .mail-row.read .mail-subject,
    .mail-row.read .mail-date,
    .mail-row.read .mail-label { font-weight: 400; }
    .mail-row.unread .mail-sender,
    .mail-row.unread .mail-subject,
    .mail-row.unread .mail-date { font-weight: 700; }
    .mail-sender { font-weight: 400; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .mail-content { min-width: 0; }
    .mail-line { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .mail-labels { display: inline-flex; align-items: center; gap: 4px; margin-right: 6px; vertical-align: 1px; }
    .mail-label {
      display: inline-block;
      max-width: 118px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      border-radius: 4px;
      background: var(--label-bg);
      color: var(--text);
      padding: 1px 5px;
      font-size: 11px;
      font-weight: 700;
      line-height: 16px;
      vertical-align: middle;
    }
    .mail-subject { font-weight: 400; }
    .mail-snippet { color: var(--muted); }
    .mail-date { text-align: right; color: var(--subtle-text); font-size: 12px; font-weight: 400; }
    .side-panel { min-height: 0; overflow: hidden; padding: 0 0 0 16px; }
    .card { background: var(--surface); border-radius: 18px; padding: 18px; margin-bottom: 14px; box-shadow: var(--card-shadow); }
    .card h2 { margin: 0 0 12px; font-size: 16px; font-weight: 700; }
    .metric-grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 10px; }
    .metric { background: var(--surface-2); border-radius: 14px; padding: 12px; }
    .metric strong { display: block; font-size: 24px; color: var(--text); }
    .metric span { color: var(--muted); font-size: 12px; }
    .label-proposal { display: flex; gap: 10px; padding: 10px 0; border-top: 1px solid var(--line); }
    .label-proposal:first-child { border-top: 0; }
    .label-dot { width: 10px; height: 10px; border-radius: 50%; background: var(--blue); margin-top: 4px; flex: 0 0 auto; }
    .label-proposal p { margin: 4px 0; color: var(--muted); }
    .warning-list { margin: 0; padding-left: 18px; color: var(--muted); }
    .footer-note { padding: 16px 20px; color: var(--muted); font-size: 12px; background: var(--surface-2); }
    .empty-state { padding: 28px 20px; color: var(--muted); }
    .detail-card { height: calc(100% - 12px); min-height: 0; display: flex; flex-direction: column; }
    .detail-header { border-bottom: 1px solid var(--line); padding-bottom: 12px; margin-bottom: 12px; }
    .detail-subject { margin: 0 0 10px; font-size: 20px; line-height: 1.25; }
    .detail-meta { color: var(--muted); font-size: 12px; display: grid; gap: 4px; }
    .detail-body {
      flex: 1;
      min-height: 0;
      overflow: auto;
      padding: 16px;
      border-radius: 12px;
      background: var(--detail-body-bg);
      border: 1px solid var(--line);
      overflow-wrap: anywhere;
      line-height: 1.5;
      font-size: 13px;
    }
    .detail-body p { margin: 0 0 12px; }
    .detail-body p:last-child { margin-bottom: 0; }
    .detail-heading { margin: 14px 0 8px; font-size: 14px; font-weight: 700; color: var(--text); }
    .detail-heading:first-child { margin-top: 0; }
    .detail-list { margin: 0 0 12px; padding-left: 20px; }
    .detail-list li { margin: 3px 0; }
    .detail-quote { margin: 0 0 12px; padding: 8px 12px; border-left: 3px solid var(--line); color: var(--muted); background: var(--detail-block-bg); }
    .detail-mono { margin: 0 0 12px; padding: 10px 12px; border-radius: 10px; background: var(--detail-block-bg); font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 12px; white-space: pre-wrap; }
    .detail-body a { color: var(--blue); text-decoration: none; }
    .detail-body a:hover { text-decoration: underline; }
    .stats-modal[hidden] { display: none; }
    .stats-modal { position: fixed; inset: 0; z-index: 20; display: grid; place-items: center; padding: 20px; }
    .modal-backdrop { position: absolute; inset: 0; background: var(--modal-backdrop); }
    .modal-panel {
      position: relative;
      width: min(720px, 100%);
      max-height: min(760px, calc(100vh - 40px));
      overflow: auto;
      background: var(--surface);
      border-radius: 22px;
      box-shadow: var(--modal-shadow);
      padding: 20px;
    }
    .modal-header { display: flex; align-items: center; justify-content: space-between; gap: 14px; margin-bottom: 14px; }
    .modal-header h2 { margin: 0; font-size: 20px; }
    code { background: var(--button-bg); padding: 2px 5px; border-radius: 4px; }
    @media (max-width: 1100px) {
      .main { grid-template-columns: 72px 1fr; padding-right: 0; }
      .sidebar { padding-left: 0; }
      .sidebar-resizer { display: none; }
      .nav-item span:not(.nav-count), .nav-count { display: none; }
      .side-panel { grid-column: 2; padding: 12px 0; }
      .detail-card { height: 100%; }
      .mail-row { grid-template-columns: minmax(110px, 160px) minmax(220px, 1fr) 64px; }
      .sidebar-label-tree { display: none; }
    }
    @media (max-width: 760px) {
      .topbar { align-items: flex-start; flex-direction: column; gap: 8px; padding: 8px 20px; }
      .brand { min-width: 0; font-size: 20px; }
      .app-shell { grid-template-rows: 104px minmax(0, 1fr); }
      .main { min-height: 0; display: grid; grid-template-columns: minmax(0, 1fr); grid-template-rows: minmax(0, 1fr) minmax(180px, 32vh); padding-right: 0; overflow: hidden; }
      .sidebar { display: none; }
      .nav-item { width: auto; min-width: max-content; border-radius: 18px; padding: 0 12px; background: var(--surface); }
      .nav-item span:not(.nav-count), .nav-count { display: inline; }
      .nav-count { margin-left: 6px; }
      .inbox-panel { position: relative; z-index: 1; border-radius: 18px 18px 0 0; }
      .preview-header { min-height: 48px; }
      .preview-title { display: none; }
      .preview-actions { gap: 6px; }
      .pager-button, .stats-button, .theme-toggle, .state-toggle { padding: 7px 10px; }
      .side-panel { grid-column: auto; min-height: 0; overflow: hidden; padding: 8px 0 0; }
      .filter-rail { display: flex; flex-wrap: wrap; gap: 8px; max-height: 30vh; overflow: auto; padding: 10px 12px; border-bottom: 1px solid var(--line); background: var(--surface); }
      .filter-chip { min-width: max-content; border-radius: 18px; padding: 8px 12px; background: var(--button-bg); color: var(--subtle-text); text-decoration: none; }
      .filter-chip.active { background: var(--active-nav); color: var(--blue-active-text); font-weight: 700; }
      .mobile-label-tree { display: block; flex-basis: 100%; overflow: visible; margin: 2px 0 0; padding-top: 6px; border-top: 1px solid var(--line); }
      .mobile-label-tree .label-tree-row { min-width: max-content; border-radius: 14px; background: var(--surface-2); }
      .mobile-label-tree .label-tree-row.active { background: var(--active-nav); }
      .mail-row { grid-template-columns: minmax(88px, 120px) minmax(160px, 1fr) 54px; padding-left: 14px; }
    }
  </style>
</head>
<body>
  <div class="app-shell">
    <header class="topbar">
      <div class="brand"><span class="gmail-mark"></span><span>Gmail Preview</span></div>
      <label class="search">🔍 <input id="previewSearch" type="search" placeholder="Search mail in this cleanup preview"></label>
    </header>
    <main class="main">
      <aside class="sidebar">
        <div class="sidebar-resizer" id="sidebarResizer" role="separator" aria-orientation="vertical" aria-label="Resize labels sidebar"></div>
        <a class="nav-item" href="#all" data-filter="all">📨 <span>All Mail</span><span class="nav-count" id="navAllCount">0</span></a>
        <a class="nav-item active" href="#inbox" data-filter="inbox">📥 <span>Inbox</span><span class="nav-count" id="navInboxCount">${before.inboxThreads || 0}</span></a>
        <a class="nav-item" href="#starred" data-filter="starred">⭐ <span>Starred</span><span class="nav-count" id="navStarredCount">0</span></a>
        <a class="nav-item" href="#snoozed" data-filter="snoozed">⏰ <span>Snoozed</span><span class="nav-count" id="navSnoozedCount">0</span></a>
        <a class="nav-item" href="#labels" data-filter="labels">🏷 <span>Labels</span><span class="nav-count" id="navLabelsCount">0</span></a>
        <div class="label-tree sidebar-label-tree" data-label-tree></div>
        <a class="nav-item" href="#archive" data-filter="archive">🗄 <span>Archive</span><span class="nav-count" id="navArchiveCount">${summary.archive}</span></a>
        <a class="nav-item" href="#trash" data-filter="trash">🗑 <span>Trash</span><span class="nav-count" id="navTrashCount">${summary.trash}</span></a>
      </aside>
      <section class="inbox-panel">
        <div class="preview-header">
          <div class="preview-title" aria-hidden="true"></div>
          <div class="preview-actions">
            <span class="range" id="rangeText">${reportRows.length ? `1-${Math.min(reportRows.length, 100)}` : "0"} of ${reportRows.length}</span>
            <button class="pager-button" id="prevPage" type="button" aria-label="Previous page">‹</button>
            <button class="pager-button" id="nextPage" type="button" aria-label="Next page">›</button>
            <button class="theme-toggle" id="themeToggle" type="button" aria-label="Switch to dark mode"><span class="theme-toggle-icon" id="themeToggleIcon">🌙</span><span id="themeToggleText">Dark</span></button>
            <button class="state-toggle" id="stateToggle" type="button" aria-pressed="true" title="Toggle before/after state">Showing: <span id="stateToggleText">After</span></button>
            <button class="stats-button" id="statsButton" type="button">Stats</button>
          </div>
        </div>
        <div class="filter-rail" aria-label="Mailbox filters">
          <a class="filter-chip" href="#all" data-filter="all">📨 All Mail <span id="chipAllCount">0</span></a>
          <a class="filter-chip active" href="#inbox" data-filter="inbox">📥 Inbox <span id="chipInboxCount">${before.inboxThreads || 0}</span></a>
          <a class="filter-chip" href="#starred" data-filter="starred">⭐ Starred <span id="chipStarredCount">0</span></a>
          <a class="filter-chip" href="#snoozed" data-filter="snoozed">⏰ Snoozed <span id="chipSnoozedCount">0</span></a>
          <a class="filter-chip" href="#labels" data-filter="labels">🏷 Labels <span id="chipLabelsCount">0</span></a>
          <a class="filter-chip" href="#archive" data-filter="archive">🗄 Archive <span id="chipArchiveCount">${summary.archive}</span></a>
          <a class="filter-chip" href="#trash" data-filter="trash">🗑 Trash <span id="chipTrashCount">${summary.trash}</span></a>
          <div class="label-tree mobile-label-tree" data-label-tree></div>
        </div>
        <div class="mail-list" id="mailList">
          <noscript><div class="footer-note">Enable JavaScript to use the interactive preview.</div></noscript>
        </div>
      </section>
      <aside class="side-panel">
        <section class="card detail-card">
          <div class="detail-header">
            <h2 class="detail-subject" id="detailSubject">Select an email</h2>
            <div class="detail-meta" id="detailMeta">Click a row to inspect the full message body and proposed action.</div>
          </div>
          <div class="detail-body" id="detailBody">No message selected.</div>
        </section>
      </aside>
    </main>
    <div class="stats-modal" id="statsModal" hidden>
      <div class="modal-backdrop" id="statsBackdrop"></div>
      <section class="modal-panel" role="dialog" aria-modal="true" aria-labelledby="statsTitle">
        <div class="modal-header">
          <h2 id="statsTitle">Stats</h2>
          <button class="modal-close" id="closeStats" type="button">Close</button>
        </div>
        <section class="card">
          <h2>Simulation</h2>
          <div class="metric-grid">
            <div class="metric"><strong>${before.inboxThreads || 0}</strong><span>before inbox</span></div>
            <div class="metric"><strong>${afterInboxCount}</strong><span>after inbox</span></div>
            <div class="metric"><strong>${summary.archive}</strong><span>archive</span></div>
            <div class="metric"><strong>${summary.trash}</strong><span>trash</span></div>
          </div>
        </section>
        <section class="card">
          <h2>Risk Warnings</h2>
          <ul class="warning-list">
            <li>${highRisk.length} protected/high-risk action(s).</li>
            <li>${lowConfidence.length} low-confidence action(s).</li>
            <li>${validation.warnings.length} validation warning(s).</li>
          </ul>
        </section>
        <section class="card">
          <h2>Labels To Create</h2>
          ${labels || `<p class="footer-note">None proposed.</p>`}
        </section>
      </section>
    </div>
  </div>
  <script>
    const rows = ${rowsJson};
    const systemLabels = new Set(["INBOX", "UNREAD", "STARRED", "SNOOZED", "TRASH", "SPAM", "IMPORTANT", "SENT", "DRAFT", "CHAT", "YELLOW_STAR", "CATEGORY_PROMOTIONS", "CATEGORY_UPDATES", "CATEGORY_SOCIAL", "CATEGORY_FORUMS", "CATEGORY_PERSONAL"]);
    const pageSize = 100;
    let currentFilter = filterFromHash();
    let currentSearch = "";
    let selectedIndex = rows.length ? 0 : -1;
    let currentPage = 0;
    let previewState = "after";

    const listEl = document.getElementById("mailList");
    const rangeEl = document.getElementById("rangeText");
    const searchEl = document.getElementById("previewSearch");
    const subjectEl = document.getElementById("detailSubject");
    const metaEl = document.getElementById("detailMeta");
    const bodyEl = document.getElementById("detailBody");
    const statsModal = document.getElementById("statsModal");
    const statsButton = document.getElementById("statsButton");
    const closeStats = document.getElementById("closeStats");
    const statsBackdrop = document.getElementById("statsBackdrop");
    const prevPage = document.getElementById("prevPage");
    const nextPage = document.getElementById("nextPage");
    const themeToggle = document.getElementById("themeToggle");
    const themeToggleIcon = document.getElementById("themeToggleIcon");
    const themeToggleText = document.getElementById("themeToggleText");
    const stateToggle = document.getElementById("stateToggle");
    const stateToggleText = document.getElementById("stateToggleText");
    const mainEl = document.querySelector(".main");
    const sidebarResizer = document.getElementById("sidebarResizer");

    function escapeValue(value) {
      return String(value ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
    }

    function filterFromHash() {
      const filter = window.location.hash.replace(/^#/, "");
      if (filter.startsWith("label:")) return "label:" + decodeURIComponent(filter.slice("label:".length));
      return filter || "inbox";
    }

    function normalizedLabels(row) {
      return previewLabels(row).map((label) => String(label).toUpperCase());
    }

    function hasLabel(row, label) {
      return normalizedLabels(row).includes(label);
    }

    function formatCount(value) {
      return Number(value || 0).toLocaleString("en-US");
    }

    function simulatedLabels(row) {
      const removed = new Set((row.removeLabels || []).map((label) => String(label)));
      if (row.archive) removed.add("INBOX");
      if (row.markRead) removed.add("UNREAD");
      const labels = [...(row.labels || []), ...(row.addLabels || [])]
        .map((label) => String(label))
        .filter((label) => label && !removed.has(label));
      return [...new Set(labels)];
    }

    function previewLabels(row) {
      return previewState === "after" ? simulatedLabels(row) : (row.labels || []).map((label) => String(label));
    }

    function customLabels(row) {
      return previewLabels(row).filter((label) => !systemLabels.has(String(label).toUpperCase()));
    }

    function labelFilter(label) {
      return "label:" + label;
    }

    function labelFromFilter(filter) {
      return filter.slice("label:".length);
    }

    function labelHash(label) {
      return "label:" + encodeURIComponent(label);
    }

    function matchesLabel(row, label) {
      return customLabels(row).some((candidate) => candidate === label || candidate.startsWith(label + "/"));
    }

    function isInbox(row) {
      return hasLabel(row, "INBOX") && !isTrash(row);
    }

    function isUnread(row) {
      return hasLabel(row, "UNREAD");
    }

    function isTrash(row) {
      return (previewState === "after" && row.trash) || hasLabel(row, "TRASH");
    }

    function isArchive(row) {
      return (previewState === "after" && row.archive) || (!isInbox(row) && !isTrash(row));
    }

    function isAllMail(row) {
      return !isTrash(row) && !hasLabel(row, "SPAM");
    }

    function textForSearch(row) {
      return [
        row.sender,
        row.from,
        row.subject,
        row.snippet,
        row.body,
        ...previewLabels(row)
      ].join(" ").toLowerCase();
    }

    function matchesFilter(row) {
      const query = currentSearch.trim().toLowerCase();
      if (query && !textForSearch(row).includes(query)) return false;
      if (currentFilter === "inbox") return isInbox(row);
      if (currentFilter === "all") return isAllMail(row);
      if (currentFilter === "starred") return hasLabel(row, "STARRED");
      if (currentFilter === "snoozed") return hasLabel(row, "SNOOZED");
      if (currentFilter === "labels") return customLabels(row).length > 0;
      if (currentFilter === "archive") return isArchive(row);
      if (currentFilter === "trash") return isTrash(row);
      if (currentFilter.startsWith("label:")) return matchesLabel(row, labelFromFilter(currentFilter));
      return true;
    }

    function filteredIndexes() {
      return rows.map((row, index) => ({ row, index })).filter(({ row }) => matchesFilter(row)).map(({ index }) => index);
    }

    function renderCounts() {
      document.getElementById("navInboxCount").textContent = formatCount(rows.filter((row) => isInbox(row)).length);
      document.getElementById("navAllCount").textContent = formatCount(rows.filter((row) => isAllMail(row)).length);
      document.getElementById("navStarredCount").textContent = formatCount(rows.filter((row) => hasLabel(row, "STARRED")).length);
      document.getElementById("navSnoozedCount").textContent = formatCount(rows.filter((row) => hasLabel(row, "SNOOZED")).length);
      document.getElementById("navLabelsCount").textContent = formatCount(rows.filter((row) => customLabels(row).length > 0).length);
      document.getElementById("navArchiveCount").textContent = formatCount(rows.filter((row) => isArchive(row)).length);
      document.getElementById("navTrashCount").textContent = formatCount(rows.filter((row) => isTrash(row)).length);
      document.getElementById("chipInboxCount").textContent = formatCount(rows.filter((row) => isInbox(row)).length);
      document.getElementById("chipAllCount").textContent = formatCount(rows.filter((row) => isAllMail(row)).length);
      document.getElementById("chipStarredCount").textContent = formatCount(rows.filter((row) => hasLabel(row, "STARRED")).length);
      document.getElementById("chipSnoozedCount").textContent = formatCount(rows.filter((row) => hasLabel(row, "SNOOZED")).length);
      document.getElementById("chipLabelsCount").textContent = formatCount(rows.filter((row) => customLabels(row).length > 0).length);
      document.getElementById("chipArchiveCount").textContent = formatCount(rows.filter((row) => isArchive(row)).length);
      document.getElementById("chipTrashCount").textContent = formatCount(rows.filter((row) => isTrash(row)).length);
      renderLabelTrees();
    }

    function currentTheme() {
      return document.documentElement.dataset.theme === "dark" ? "dark" : "light";
    }

    function applyTheme(theme) {
      const next = theme === "dark" ? "dark" : "light";
      document.documentElement.dataset.theme = next;
      themeToggleIcon.textContent = next === "dark" ? "☀️" : "🌙";
      themeToggleText.textContent = next === "dark" ? "Light" : "Dark";
      themeToggle.setAttribute("aria-label", next === "dark" ? "Switch to light mode" : "Switch to dark mode");
      themeToggle.setAttribute("aria-pressed", next === "dark" ? "true" : "false");
      try {
        window.localStorage.setItem("gmailZeroTheme", next);
      } catch {}
    }

    function buildLabelTree() {
      const root = new Map();
      const labels = [...new Set(rows.flatMap((row) => customLabels(row)))].sort((a, b) => a.localeCompare(b));
      for (const label of labels) {
        const parts = label.split("/").filter(Boolean);
        let siblings = root;
        const pathParts = [];
        for (const part of parts) {
          pathParts.push(part);
          const fullPath = pathParts.join("/");
          if (!siblings.has(part)) siblings.set(part, { name: part, path: fullPath, children: new Map() });
          siblings = siblings.get(part).children;
        }
      }
      const sortNodes = (nodes) => [...nodes.values()]
        .sort((a, b) => a.name.localeCompare(b.name))
        .map((node) => ({ ...node, children: sortNodes(node.children) }));
      return sortNodes(root);
    }

    function labelCount(label) {
      return rows.filter((row) => matchesLabel(row, label)).length;
    }

    function renderLabelTrees() {
      const tree = buildLabelTree();
      const html = tree.length
        ? tree.map((node) => renderLabelNode(node, 0)).join("")
        : '<div class="label-tree-empty">No user labels in this import.</div>';
      document.querySelectorAll("[data-label-tree]").forEach((container) => {
        container.innerHTML = html;
      });
      document.querySelectorAll("[data-label-filter]").forEach((item) => {
        item.addEventListener("click", (event) => {
          event.preventDefault();
          activateFilter(item.dataset.labelFilter);
        });
      });
    }

    function renderLabelNode(node, depth) {
      const filter = labelFilter(node.path);
      const active = currentFilter === filter ? " active" : "";
      const row = '<a class="label-tree-row' + active + '" href="#' + labelHash(node.path) + '" data-depth="' + depth + '" data-label-filter="' + escapeValue(filter) + '" title="' + escapeValue(node.path) + '" style="--depth:' + depth + '"><span class="label-icon">🏷</span><span class="label-tree-name">' + escapeValue(node.name) + '</span><span class="label-tree-count">' + formatCount(labelCount(node.path)) + '</span></a>';
      return row + node.children.map((child) => renderLabelNode(child, depth + 1)).join("");
    }

    function renderList() {
      renderCounts();
      const indexes = filteredIndexes();
      const maxPage = Math.max(0, Math.ceil(indexes.length / pageSize) - 1);
      currentPage = Math.max(0, Math.min(currentPage, maxPage));
      const pageStart = currentPage * pageSize;
      const pageIndexes = indexes.slice(pageStart, pageStart + pageSize);
      const pageEnd = pageStart + pageIndexes.length;
      rangeEl.textContent = indexes.length ? formatCount(pageStart + 1) + "-" + formatCount(pageEnd) + " of " + formatCount(indexes.length) : "0 of " + formatCount(rows.length);
      prevPage.disabled = currentPage === 0;
      nextPage.disabled = currentPage >= maxPage;
      if (!indexes.length) {
        listEl.innerHTML = '<div class="empty-state">No messages match this filter.</div>';
        selectRow(-1);
        return;
      }
      if (!pageIndexes.includes(selectedIndex)) selectedIndex = pageIndexes[0];
      listEl.innerHTML = "";
      for (const index of pageIndexes) {
        const row = rows[index];
        const item = document.createElement("div");
        item.className = [
          "mail-row",
          index === selectedIndex ? "selected" : "",
          isUnread(row) ? "unread" : "read",
          isTrash(row) ? "trash" : ""
        ].filter(Boolean).join(" ");
        item.tabIndex = 0;
        item.setAttribute("role", "button");
        item.setAttribute("aria-label", "Open " + (isUnread(row) ? "unread " : "read ") + (row.subject || "email"));
        item.dataset.index = String(index);
        item.innerHTML = renderRow(row);
        item.addEventListener("click", () => selectRow(index));
        item.addEventListener("keydown", (event) => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            selectRow(index);
          }
        });
        listEl.appendChild(item);
      }
      selectRow(selectedIndex, false);
    }

    function senderName(row) {
      return row.sender || "Unknown sender";
    }

    function renderRow(row) {
      const labelsForRow = customLabels(row);
      const rowLabels = labelsForRow.slice(0, 2);
      const hiddenLabelCount = Math.max(0, labelsForRow.length - rowLabels.length);
      const labelsHtml = rowLabels.length
        ? '<span class="mail-labels">' + rowLabels.map((label) => '<span class="mail-label" title="' + escapeValue(label) + '">' + escapeValue(label.split("/").pop() || label) + '</span>').join("") + (hiddenLabelCount ? '<span class="mail-label" title="' + escapeValue(labelsForRow.join(", ")) + '">+' + hiddenLabelCount + '</span>' : "") + '</span>'
        : "";
      return [
        '<div class="mail-sender" title="' + escapeValue(row.from || senderName(row)) + '">' + escapeValue(senderName(row)) + '</div>',
        '<div class="mail-content"><div class="mail-line">' + labelsHtml + '<span class="mail-subject">' + escapeValue(row.subject || "(no subject)") + '</span><span class="mail-snippet"> - ' + escapeValue(row.snippet || "") + '</span></div></div>',
        '<div class="mail-date">' + escapeValue(row.date || "") + '</div>'
      ].join("");
    }

    function renderEmailBody(value) {
      const text = String(value || "")
        .replace(/\\r\\n/g, "\\n")
        .replace(/[\\u200b\\u200c\\u200d\\u034f]/g, "")
        .trim();
      if (!text) return '<p>No message body available.</p>';
      return text.split(/\\n{2,}/).map((block) => renderBodyBlock(block)).join("");
    }

    function renderBodyBlock(block) {
      const lines = block.split("\\n").map((line) => line.trimEnd());
      const nonEmpty = lines.filter((line) => line.trim());
      if (!nonEmpty.length) return "";
      if (nonEmpty.length === 1 && /^#{1,4}\\s+/.test(nonEmpty[0].trim())) {
        return '<h3 class="detail-heading">' + renderInlineMarkdown(nonEmpty[0].trim().replace(/^#{1,4}\\s+/, "")) + '</h3>';
      }
      if (nonEmpty.length === 1 && isLikelyHeading(nonEmpty[0])) {
        return '<h3 class="detail-heading">' + renderInlineMarkdown(nonEmpty[0].trim()) + '</h3>';
      }
      if (nonEmpty.every((line) => line.trim().startsWith(">"))) {
        return '<blockquote class="detail-quote">' + nonEmpty.map((line) => renderInlineMarkdown(line.replace(/^\\s*>\\s?/, ""))).join("<br>") + '</blockquote>';
      }
      if (nonEmpty.length > 1 && nonEmpty.slice(1).every((line) => /^[-*]\\s+/.test(line.trim()))) {
        return '<p>' + renderInlineMarkdown(nonEmpty[0]) + '</p><ul class="detail-list">' + nonEmpty.slice(1).map((line) => '<li>' + renderInlineMarkdown(line.trim().replace(/^[-*]\\s+/, "")) + '</li>').join("") + '</ul>';
      }
      if (nonEmpty.every((line) => /^[-*]\\s+/.test(line.trim()))) {
        return '<ul class="detail-list">' + nonEmpty.map((line) => '<li>' + renderInlineMarkdown(line.trim().replace(/^[-*]\\s+/, "")) + '</li>').join("") + '</ul>';
      }
      if (nonEmpty.length >= 3 && nonEmpty.some((line) => /\\s{2,}/.test(line) || /^[-A-Za-z ]+:\\s+/.test(line))) {
        return '<pre class="detail-mono">' + escapeValue(nonEmpty.join("\\n")) + '</pre>';
      }
      return '<p>' + nonEmpty.map((line) => renderInlineMarkdown(line)).join("<br>") + '</p>';
    }

    function isLikelyHeading(value) {
      const text = value.trim();
      if (text.length < 3 || text.length > 60) return false;
      if (/[.!?]$/.test(text)) return false;
      if (/https?:\\/\\//.test(text) || /^\\[.+\\]\\(.+\\)$/.test(text)) return false;
      return /^[A-Z0-9][A-Za-z0-9 '&/:-]+$/.test(text);
    }

    function renderInlineMarkdown(value) {
      const parts = [];
      let lastIndex = 0;
      const markdownLink = /\\[([^\\]]{1,120})\\]\\((https?:\\/\\/[^\\s)]+)\\)/g;
      for (const match of value.matchAll(markdownLink)) {
        parts.push(renderInlinePlain(value.slice(lastIndex, match.index)));
        parts.push('<a href="' + escapeValue(match[2]) + '" target="_blank" rel="noreferrer">' + escapeValue(match[1].replace(/\\s+/g, " ").trim()) + '</a>');
        lastIndex = match.index + match[0].length;
      }
      parts.push(renderInlinePlain(value.slice(lastIndex)));
      return parts.join("");
    }

    function renderInlinePlain(value) {
      return escapeValue(value)
        .replace(/\\*\\*([^*]{1,160})\\*\\*/g, '<strong>$1</strong>')
        .replace(/(^|\\s)\\*([^*\\n]{1,120})\\*(?=\\s|$|[.,;:!?])/g, '$1<em>$2</em>')
        .replace(/(https?:\\/\\/[^\\s<]+)/g, '<a href="$1" target="_blank" rel="noreferrer">$1</a>');
    }

    function selectRow(index, shouldFocus = true) {
      selectedIndex = index;
      document.querySelectorAll(".mail-row").forEach((el) => el.classList.toggle("selected", Number(el.dataset.index) === index));
      if (index < 0 || !rows[index]) {
        subjectEl.textContent = "No message selected";
        metaEl.textContent = "Select a row to inspect the message.";
        bodyEl.textContent = "No message selected.";
        return;
      }
      const row = rows[index];
      subjectEl.textContent = row.subject || "(no subject)";
      metaEl.innerHTML = [
        '<div><strong>From:</strong> ' + escapeValue(senderName(row)) + '</div>',
        '<div><strong>Date:</strong> ' + escapeValue(row.date || "") + '</div>'
      ].join("");
      bodyEl.innerHTML = renderEmailBody(row.body || row.snippet || "");
      if (shouldFocus) {
        const selected = document.querySelector('.mail-row[data-index="' + index + '"]');
        if (selected) selected.focus({ preventScroll: true });
      }
    }

    searchEl.addEventListener("input", () => {
      currentSearch = searchEl.value;
      currentPage = 0;
      renderList();
    });
    function openStats() {
      statsModal.hidden = false;
      closeStats.focus();
    }
    function hideStats() {
      statsModal.hidden = true;
      statsButton.focus();
    }
    statsButton.addEventListener("click", openStats);
    closeStats.addEventListener("click", hideStats);
    statsBackdrop.addEventListener("click", hideStats);
    themeToggle.addEventListener("click", () => {
      applyTheme(currentTheme() === "dark" ? "light" : "dark");
    });
    function applyPreviewState(nextState) {
      previewState = nextState === "before" ? "before" : "after";
      stateToggle.setAttribute("aria-pressed", previewState === "after" ? "true" : "false");
      stateToggleText.textContent = previewState === "after" ? "After" : "Before";
      stateToggle.title = previewState === "after" ? "Showing proposed final state" : "Showing original mailbox state";
      currentPage = 0;
      renderCounts();
      renderList();
    }
    stateToggle.addEventListener("click", () => {
      applyPreviewState(previewState === "after" ? "before" : "after");
    });
    prevPage.addEventListener("click", () => {
      currentPage = Math.max(0, currentPage - 1);
      renderList();
    });
    nextPage.addEventListener("click", () => {
      currentPage += 1;
      renderList();
    });
    function applySidebarWidth(width) {
      const next = Math.max(240, Math.min(520, Math.round(width)));
      document.documentElement.style.setProperty("--sidebar-width", next + "px");
      return next;
    }
    try {
      const savedWidth = Number(window.localStorage.getItem("gmailZeroSidebarWidth"));
      if (savedWidth) applySidebarWidth(savedWidth);
    } catch {
      // localStorage can be unavailable for file previews in some browser modes.
    }
    if (sidebarResizer && mainEl) {
      sidebarResizer.addEventListener("pointerdown", (event) => {
        if (window.matchMedia("(max-width: 1100px)").matches) return;
        event.preventDefault();
        sidebarResizer.setPointerCapture(event.pointerId);
        mainEl.classList.add("resizing");
      });
      sidebarResizer.addEventListener("pointermove", (event) => {
        if (!mainEl.classList.contains("resizing")) return;
        const width = applySidebarWidth(event.clientX);
        try {
          window.localStorage.setItem("gmailZeroSidebarWidth", String(width));
        } catch {}
      });
      const stopResize = (event) => {
        if (!mainEl.classList.contains("resizing")) return;
        mainEl.classList.remove("resizing");
        if (sidebarResizer.hasPointerCapture(event.pointerId)) sidebarResizer.releasePointerCapture(event.pointerId);
      };
      sidebarResizer.addEventListener("pointerup", stopResize);
      sidebarResizer.addEventListener("pointercancel", stopResize);
    }
    function activateFilter(filter, updateHash = true) {
      currentFilter = filter || "inbox";
      currentPage = 0;
      if (updateHash && window.location.hash !== "#" + currentFilter) {
        window.location.hash = currentFilter.startsWith("label:")
          ? labelHash(labelFromFilter(currentFilter))
          : currentFilter;
      }
      document.querySelectorAll("[data-filter]").forEach((item) => {
        item.classList.toggle("active", item.dataset.filter === currentFilter);
      });
      renderList();
    }
    document.querySelectorAll("[data-filter]").forEach((item) => {
      item.addEventListener("click", (event) => {
        event.preventDefault();
        activateFilter(item.dataset.filter);
      });
    });
    window.addEventListener("hashchange", () => activateFilter(filterFromHash(), false));
    document.addEventListener("keydown", (event) => {
      if (event.target && event.target.tagName === "INPUT") return;
      const indexes = filteredIndexes();
      const pos = indexes.indexOf(selectedIndex);
      if (event.key === "ArrowDown" || event.key === "j") {
        event.preventDefault();
        const nextPos = Math.min(indexes.length - 1, Math.max(0, pos + 1));
        selectedIndex = indexes[nextPos];
        currentPage = Math.floor(nextPos / pageSize);
        renderList();
      }
      if (event.key === "ArrowUp" || event.key === "k") {
        event.preventDefault();
        const nextPos = Math.max(0, pos - 1);
        selectedIndex = indexes[nextPos];
        currentPage = Math.floor(nextPos / pageSize);
        renderList();
      }
      if (event.key === "Escape" && !statsModal.hidden) {
        hideStats();
      }
    });

    applyTheme(currentTheme());
    activateFilter(currentFilter, false);
  </script>
</body>
</html>`;
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

async function applyPlan(flags) {
  if (!flags.onlyApproved) throw new Error("Refusing to apply without --only-approved.");
  const planPath = normalizePath(flags.plan, PLAN_PATH);
  const plan = readJson(planPath);
  const validation = await validatePlan(plan, {
    maxTrash: Number(flags.maxTrash || 50),
    maxArchive: Number(flags.maxArchive || 500),
    requireApprovedOnly: true
  });
  if (!validation.ok) {
    throw new Error(`Plan is invalid; refusing to apply. Errors: ${validation.errors.join(" | ")}`);
  }

  const approved = (plan.actions || []).filter((action) => action.status === "approved");
  const approvedLabelNames = new Set(approved.flatMap((action) => action.addLabels || []));
  const labelsToCreate = (plan.labelsToCreate || []).filter((label) => approvedLabelNames.has(label.name));
  const request = {
    version: "0.1",
    sourcePlan: path.relative(ROOT, planPath),
    createdAt: nowIso(),
    mode: "codex-gmail-connector",
    labelsToCreate,
    actions: approved.map((action) => ({
      messageId: action.messageId || action.threadId,
      threadId: action.threadId,
      addLabels: action.addLabels || [],
      removeLabels: action.removeLabels || [],
      archive: Boolean(action.archive),
      trash: Boolean(action.trash),
      markRead: Boolean(action.markRead),
      reason: action.reason,
      confidence: action.confidence,
      risk: action.risk
    }))
  };

  if (flags.out) {
    const out = normalizePath(flags.out);
    writeJson(out, request);
    return {
      ok: true,
      applied: 0,
      approved: approved.length,
      request: path.relative(ROOT, out),
      note: "No Gmail changes were made. Use this request as the explicit handoff for Codex Gmail connector actions."
    };
  }

	  return {
	    ok: true,
	    applied: 0,
	    approved: approved.length,
	    request,
	    note: "No Gmail changes were made. Use apply execute with --confirm-apply after explicit approval to process this request through the Gmail connector."
	  };
	}

async function applyCommand(args, flags) {
  if (args[0] === "execute") return output(await applyExecute(flags), flags);
  if (args[0] === "receipt") return output(await applyReceipt(flags), flags);
  return output(await applyPlan(flags), flags);
}

async function applyExecute(flags) {
  const requestPath = normalizePath(flags.request, APPLY_REQUEST_PATH);
  const request = readJson(requestPath);
  if (!request?.actions || !Array.isArray(request.actions)) throw new Error("Apply execute requires a valid --request file with actions.");
  if (request.actions.some((action) => action.trash)) throw new Error("Trash actions are disabled; refusing to execute request.");

  const maxActions = flags.maxActions === "all" ? Infinity : clampInt(flags.maxActions || 25, 1, 1000000);
  if (request.actions.length > maxActions) {
    throw new Error(`Request has ${request.actions.length} action(s), exceeding --max-actions ${maxActions}. Increase the cap explicitly.`);
  }

  const batchSize = clampInt(flags.batchSize || 25, 1, 25);
  const planOperations = buildApplyOperations(request, batchSize);
  const plannedOperations = {
    labelsToCreate: planOperations.filter((operation) => operation.tool === "gmail_create_label").length,
    labelBatches: planOperations.filter((operation) => operation.tool === "gmail_apply_labels_to_emails").length,
    markReadBatches: planOperations.filter((operation) => operation.receipt?.markRead).length,
    archiveBatches: planOperations.filter((operation) => operation.tool === "gmail_archive_emails").length,
    totalOperations: planOperations.length,
    actions: request.actions.length,
    batchSize
  };
  if (flags.dryRun) {
    return {
      ok: true,
      dryRun: true,
      request: path.relative(ROOT, requestPath),
      plannedOperations,
      note: "No Gmail changes were made. Rerun without --dry-run and with --confirm-apply to execute."
    };
  }
  if (!flags.confirmApply) throw new Error("Refusing to execute Gmail writes without --confirm-apply.");
  const verifyLimit = flags.verify ? clampInt(flags.verifyLimit || 25, 1, 100) : 0;
  const progressPath = normalizePath(flags.state, path.join(RUN_DIR, "apply-state.json"));
  const requestHash = hashText(JSON.stringify(request));
  const existingProgress = flags.resume ? readJson(progressPath, null) : null;
  const completedKeys = new Set(existingProgress?.requestHash === requestHash ? existingProgress.completedOperationKeys || [] : []);
  const executed = [];
  const operations = [];
  const client = await createCodexAppServerClient();
  let status = "applied";
  let errorMessage = null;

  try {
    writeApplyProgress(progressPath, requestPath, requestHash, "running", planOperations.length, completedKeys);
    for (const operation of planOperations) {
      if (completedKeys.has(operation.key)) continue;
      const result = await callGmailToolWithRetry(client, operation.tool, operation.args);
      operations.push({ ...operation.receipt, result });
      completedKeys.add(operation.key);
      writeApplyProgress(progressPath, requestPath, requestHash, "running", planOperations.length, completedKeys, operation.receipt);
    }

    executed.push(...request.actions);
  } catch (error) {
    status = operations.length ? "partial" : "failed";
    errorMessage = error.message;
  } finally {
    client.close();
  }
  writeApplyProgress(progressPath, requestPath, requestHash, status, planOperations.length, completedKeys, null, errorMessage);

  let verification = null;
  if (verifyLimit && executed.length && status !== "failed") {
    const verifyClient = await createCodexAppServerClient();
    try {
      const ids = executed.slice(0, verifyLimit).map((action) => action.messageId || action.threadId);
      const result = await callGmailToolWithRetry(verifyClient, "gmail_batch_read_email", { message_ids: ids });
      verification = {
        requested: ids.length,
        responses: Array.isArray(result.responses) ? result.responses.length : 0,
        result
      };
    } finally {
      verifyClient.close();
    }
  }

  const receipt = appendApplyReceipt({
    requestPath,
    status,
    executor: "gmail-zero-apply-execute",
    actions: executed.length ? executed : (operations.length ? request.actions : []),
    result: { operations, verification, error: errorMessage },
    note: flags.note || "Automated Gmail connector apply runner executed approved request actions."
  });

  if (errorMessage) {
    throw new Error(`Apply execution ${status}: ${errorMessage}. Receipt: ${receipt.id}`);
  }

  return {
    ok: true,
    status,
    receipt: receipt.id,
    receiptPath: path.relative(ROOT, APPLY_LOG_PATH),
    actions: executed.length,
    operations: operations.length,
    skippedOperations: completedKeys.size - operations.length,
    progress: path.relative(ROOT, progressPath),
    verification: verification ? { requested: verification.requested, responses: verification.responses } : null,
    note: "Gmail connector write execution completed for the approved request."
  };
}

function buildApplyOperations(request, batchSize) {
  const operations = [];
  for (const label of request.labelsToCreate || []) {
    const name = typeof label === "string" ? label : label.name;
    if (!name) continue;
    operations.push({
      key: `create-label:${name}`,
      tool: "gmail_create_label",
      args: { name },
      receipt: { tool: "gmail_create_label", label: name }
    });
  }
  for (const group of groupActionsByLabelMutation(request.actions)) {
    let index = 0;
    for (const chunk of chunks(group.actions, batchSize)) {
      const messageIds = chunk.map((action) => action.messageId || action.threadId);
      const args = { message_ids: messageIds, create_missing_labels: true };
      if (group.addLabels.length) args.add_label_names = group.addLabels;
      if (group.removeLabels.length) args.remove_label_names = group.removeLabels;
      operations.push({
        key: `labels:${JSON.stringify(group.addLabels)}:${JSON.stringify(group.removeLabels)}:${index}:${messageIds.join(",")}`,
        tool: "gmail_apply_labels_to_emails",
        args,
        receipt: { tool: "gmail_apply_labels_to_emails", count: chunk.length, addLabels: group.addLabels, removeLabels: group.removeLabels, markRead: group.removeLabels.includes("UNREAD") }
      });
      index += 1;
    }
  }
  let index = 0;
  for (const chunk of chunks(request.actions.filter((action) => action.archive), batchSize)) {
    const messageIds = chunk.map((action) => action.messageId || action.threadId);
    operations.push({
      key: `archive:${index}:${messageIds.join(",")}`,
      tool: "gmail_archive_emails",
      args: { message_ids: messageIds },
      receipt: { tool: "gmail_archive_emails", count: chunk.length }
    });
    index += 1;
  }
  return operations;
}

function writeApplyProgress(progressPath, requestPath, requestHash, status, totalOperations, completedKeys, lastOperation = null, error = null) {
  writeJson(progressPath, {
    request: path.relative(ROOT, requestPath),
    requestHash,
    status,
    updatedAt: nowIso(),
    totalOperations,
    completedOperations: completedKeys.size,
    completedOperationKeys: [...completedKeys],
    lastOperation,
    error
  });
}

function groupActionsByLabelMutation(actions) {
  const groups = new Map();
  for (const action of actions) {
    const addLabels = uniqueStrings(action.addLabels || []);
    const removeLabels = uniqueStrings([...(action.removeLabels || []), ...(action.markRead ? ["UNREAD"] : [])]);
    if (!addLabels.length && !removeLabels.length) continue;
    const key = JSON.stringify({ addLabels, removeLabels });
    if (!groups.has(key)) groups.set(key, { addLabels, removeLabels, actions: [] });
    groups.get(key).actions.push(action);
  }
  return [...groups.values()];
}

function uniqueStrings(values) {
  return [...new Set(values.map((value) => String(value || "").trim()).filter(Boolean))];
}

function chunks(items, size) {
  const result = [];
  for (let index = 0; index < items.length; index += size) result.push(items.slice(index, index + size));
  return result;
}

async function applyReceipt(flags) {
  const requestPath = normalizePath(flags.request, APPLY_REQUEST_PATH);
  const request = readJson(requestPath);
  if (!request?.actions) throw new Error("Apply receipt requires a valid --request file with actions.");
  const out = normalizePath(flags.out, APPLY_LOG_PATH);
  const status = flags.status || "applied";
  if (!["applied", "partial", "failed"].includes(status)) throw new Error("--status must be applied, partial, or failed.");
  const now = nowIso();
  const resultPath = flags.result ? normalizePath(flags.result) : null;
  const result = resultPath ? readJson(resultPath) : null;
  const actionIds = new Set(parseCsv(flags.thread || flags.threads));
  const actions = actionIds.size
    ? request.actions.filter((action) => actionIds.has(action.threadId) || actionIds.has(action.messageId))
    : request.actions;
  if (!actions.length) throw new Error("No request actions matched the receipt selector.");

  const receipt = appendApplyReceipt({
    requestPath,
    status,
    executor: flags.executor || "codex-gmail-connector",
    actions: actions.map((action) => ({
      threadId: action.threadId,
      messageId: action.messageId,
      addLabels: action.addLabels || [],
      removeLabels: action.removeLabels || [],
      archive: Boolean(action.archive),
      trash: Boolean(action.trash),
      markRead: Boolean(action.markRead)
    })),
    result,
    note: flags.note || "Local receipt recorded after connector execution."
  }, out);
  return {
    ok: true,
    receipt: receipt.id,
    path: path.relative(ROOT, out),
    status,
    actions: actions.length,
    note: "Receipt recorded locally. This command does not verify Gmail state by itself."
  };
}

function appendApplyReceipt({ requestPath, status, executor, actions, result, note }, out = APPLY_LOG_PATH) {
  const receipt = {
    id: id("apply"),
    createdAt: nowIso(),
    request: path.relative(ROOT, requestPath),
    status,
    executor,
    actions,
    result,
    note
  };
  ensureDir(path.dirname(out));
  fs.appendFileSync(out, `${JSON.stringify(receipt)}\n`);
  return receipt;
}

main();
