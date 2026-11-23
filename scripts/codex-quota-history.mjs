import { createHash, randomUUID } from "node:crypto";
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, readdirSync, renameSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { homedir } from "node:os";
import { zstdDecompressSync } from "node:zlib";
import { pathToFileURL } from "node:url";
import accountScopes from "../lib/codex-account-scope.js";

const digest = (value) => createHash("sha256").update(value).digest("hex");

// Keep only numerical usage and official limits. Conversation text never enters the cache.
export function parseCodexQuotaEvents(text, { since = "", accountId } = {}) {
  let model = null;
  let sessionId = null;
  let account = null;
  let previousTotal = null;
  const events = [];
  for (const line of text.split(/\r?\n/)) {
    if (!/"(?:session_meta|turn_context|token_count)"/.test(line)) continue;
    let record;
    try { record = JSON.parse(line); } catch { continue; }
    const payload = record.payload;
    if (record.type === "session_meta") {
      account = payload?.creator_account_id;
      sessionId = payload?.id || payload?.session_id;
    }
    if (record.type === "turn_context") model = payload?.model || model;
    if (payload?.type !== "token_count" || account !== accountId || !sessionId
      || !Number.isFinite(Date.parse(record.timestamp))) continue;
    const total = payload.info?.total_token_usage?.total_tokens;
    const last = payload.info?.last_token_usage?.total_tokens;
    const tokens = Number.isFinite(total) && total !== previousTotal && Number.isFinite(last) && last > 0 ? last : 0;
    if (Number.isFinite(total)) previousTotal = total;
    if (String(record.timestamp) < since) continue;
    // Unknown billing identities and quota-only updates remain visible as boundaries.
    events.push({ at: record.timestamp, model, tokens,
      fingerprint: digest(JSON.stringify([record.timestamp, model, total, last])),
      windows: ["primary", "secondary"].flatMap((name) => {
        const window = payload.rate_limits?.[name];
        if (payload.rate_limits?.limit_id && payload.rate_limits.limit_id !== "codex") return [];
        return window && typeof window.used_percent === "number" && Number.isFinite(window.used_percent)
          && window.used_percent >= 0 && window.used_percent <= 100
          && typeof window.resets_at === "number" && window.resets_at > 0
          && Number.isFinite(new Date(window.resets_at * 1000).getTime()) ? [{ name,
          usedPercent: Number(window.used_percent), resetAt: Number(window.resets_at),
          windowDurationMins: Number(window.window_minutes) }] : [];
      }),
    });
  }
  return events;
}

export function codexCallObservations(events, { maxGapMinutes = 10, maxQuotaJump = 3 } = {}) {
  const seen = new Set();
  const unique = [...(events || [])].filter((event) => typeof event.at === "string" && Number.isFinite(Date.parse(event.at)))
    .sort((a, b) => String(a.at).localeCompare(String(b.at)))
    .filter((event) => {
      if (seen.has(event.fingerprint)) return false;
      seen.add(event.fingerprint);
      return true;
    });
  const models = {};
  const priorByWindow = new Map();
  const segments = new Map();
  const observations = [];
  let totalTokens = 0;
  for (const event of unique) {
    if (event.tokens > 0) {
      totalTokens += event.tokens;
      const name = event.model || "unknown-model";
      models[name] = (models[name] || 0) + event.tokens;
    }
    for (const window of event.windows || []) {
      // Different quota durations cannot establish one model's charge rate.
      if (window.windowDurationMins !== 10080 || !Number.isFinite(window.resetAt) || window.resetAt <= 0
        || !Number.isFinite(new Date(window.resetAt * 1000).getTime())
        || typeof window.usedPercent !== "number" || !Number.isFinite(window.usedPercent)
        || window.usedPercent < 0 || window.usedPercent > 100) continue;
      const previous = priorByWindow.get(window.name);
      const gap = previous ? (Date.parse(event.at) - Date.parse(previous.fetchedAt)) / 60000 : Infinity;
      const moved = previous ? window.usedPercent - previous.usedPercent : 0;
      const reason = !previous ? "first-local-call"
        : gap > maxGapMinutes ? "unobserved-gap"
        : window.resetAt !== previous.resetUnix ? "reset-time-changed"
        : moved < 0 ? "quota-percent-dropped"
        : moved > maxQuotaJump ? "unexplained-quota-jump"
        : moved > 0 && totalTokens === previous.totalTokens ? "quota-without-local-usage" : null;
      const segment = (segments.get(window.name) || 0) + (reason ? 1 : 0);
      segments.set(window.name, segment);
      const observation = { fetchedAt: event.at, windowName: window.name,
        windowDurationMins: window.windowDurationMins, usedPercent: window.usedPercent,
        resetAt: new Date(window.resetAt * 1000).toISOString(),
        totalTokens, models: { ...models }, segment: `local-calls:${window.name}:${segment}`,
        provenance: "codex-local-calls", resetReason: reason,
        minimumDeltaPercent: 2,
      };
      observations.push(observation);
      priorByWindow.set(window.name, { ...observation, resetUnix: window.resetAt });
    }
  }
  return observations;
}

function sessionFiles(root) {
  if (!existsSync(root)) return [];
  return readdirSync(root, { withFileTypes: true }).flatMap((entry) => {
    const file = join(root, entry.name);
    return entry.isDirectory() ? sessionFiles(file) : /\.jsonl(?:\.zst)?$/.test(entry.name) ? [file] : [];
  });
}

export function readCodexLocalQuotaHistory({ codexRoot = join(homedir(), ".codex"), cachePath,
  now = new Date(), retentionDays = 14 } = {}) {
  const authPath = process.env.CODEX_AUTH_PATH || join(codexRoot, "auth.json");
  let accountId;
  try { accountId = JSON.parse(readFileSync(authPath, "utf8")).tokens?.account_id; } catch { /* unavailable */ }
  const scope = accountScopes.codexAccountScope({ codexRoot, authPath });
  if (!scope) return { observations: [], accountScope: null, warning: "account-identity-unavailable" };
  const since = new Date(new Date(now).getTime() - retentionDays * 86400000).toISOString();
  let cache = {};
  try {
    const stored = JSON.parse(readFileSync(cachePath, "utf8"));
    if (stored.version === 1 && stored.scope === scope) cache = stored.files || {};
  } catch { /* first scan */ }
  const files = {};
  const events = [];
  let parsedFiles = 0;
  let failedFiles = 0;
  for (const file of [...sessionFiles(join(codexRoot, "sessions")), ...sessionFiles(join(codexRoot, "archived_sessions"))]) {
    const stat = statSync(file);
    const key = digest(file);
    const signature = `${stat.size}:${stat.mtimeMs}`;
    let entry = cache[key];
    if (!entry || entry.signature !== signature) {
      try {
        const buffer = readFileSync(file);
        const text = (file.endsWith(".zst") ? zstdDecompressSync(buffer) : buffer).toString("utf8");
        entry = { signature, events: parseCodexQuotaEvents(text, { since, accountId }) };
        parsedFiles += 1;
      } catch {
        failedFiles += 1;
        continue;
      }
    }
    entry.events = entry.events.filter((event) => event.at >= since);
    files[key] = entry;
    events.push(...entry.events);
  }
  if (cachePath) {
    mkdirSync(dirname(cachePath), { recursive: true });
    const temporary = `${cachePath}.${process.pid}.tmp`;
    writeFileSync(temporary, JSON.stringify({ version: 1, scope, files }));
    renameSync(temporary, cachePath);
  }
  // A partial scan could misattribute another local model's quota to the visible calls.
  const observations = failedFiles ? [] : codexCallObservations(events);
  return { observations, accountScope: scope, parsedFiles, failedFiles, cachedFiles: Object.keys(files).length - parsedFiles,
    eventCount: events.length, warning: failedFiles ? "local-history-incomplete" : null };
}

export function recoverCodexQuotaHistory({ usageRoot, codexRoot, observationRoot = join(usageRoot, "quota-observations") } = {}) {
  const cachePath = join(usageRoot, "codex-local-quota-cache.json");
  const lockPath = `${cachePath}.lock`;
  mkdirSync(usageRoot, { recursive: true });
  const lockValue = JSON.stringify({ pid: process.pid, nonce: randomUUID() });
  if (existsSync(lockPath)) {
    try {
      const existing = readFileSync(lockPath, "utf8");
      const pid = JSON.parse(existing).pid;
      let alive = true;
      try { process.kill(pid, 0); } catch (error) { alive = error.code !== "ESRCH"; }
      if (alive) return { skipped: true, reason: "recovery-running" };
      if (readFileSync(lockPath, "utf8") === existing) unlinkSync(lockPath);
    } catch { return { skipped: true, reason: "recovery-lock-unavailable" }; }
  }
  let lock;
  try { lock = openSync(lockPath, "wx"); } catch { return { skipped: true, reason: "recovery-lock-unavailable" }; }
  try { writeFileSync(lock, lockValue); } finally { closeSync(lock); }
  try {
    const recovered = readCodexLocalQuotaHistory({ codexRoot, cachePath });
    const file = join(observationRoot, "codex", "local-call-observations.json");
    if (!recovered.warning) {
      mkdirSync(dirname(file), { recursive: true });
      const temporary = `${file}.${process.pid}.tmp`;
      writeFileSync(temporary, JSON.stringify({ source: "codex", updatedAt: new Date().toISOString(),
        retentionDays: 14, accountScope: recovered.accountScope, observations: recovered.observations,
        attribution: "Local call tokens correlated with account-wide quota; other devices may contribute.",
      }));
      renameSync(temporary, file);
    }
    return { file, observationCount: recovered.observations.length, parsedFiles: recovered.parsedFiles,
      failedFiles: recovered.failedFiles, cachedFiles: recovered.cachedFiles,
      eventCount: recovered.eventCount, warning: recovered.warning };
  } finally {
    if (existsSync(lockPath) && readFileSync(lockPath, "utf8") === lockValue) unlinkSync(lockPath);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const value = (flag) => process.argv[process.argv.indexOf(flag) + 1];
  const usageRoot = process.argv.includes("--usage-root") ? value("--usage-root") : null;
  if (!usageRoot) throw new Error("--usage-root is required");
  console.log(JSON.stringify(recoverCodexQuotaHistory({ usageRoot,
    observationRoot: process.argv.includes("--observation-root") ? value("--observation-root") : undefined,
    codexRoot: process.argv.includes("--codex-root") ? value("--codex-root") : undefined })));
}
