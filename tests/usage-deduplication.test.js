const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const vm = require("node:vm");
const { zstdCompressSync } = require("node:zlib");
const { DatabaseSync } = require("node:sqlite");
const adapter = () => import("../scripts/sync-account-quotas.mjs");
const time = Date.parse("2026-10-02T02:00:00Z");
const route = { provider: "deepseek-account", model: "deepseek-flash" };
const usage = { inputTokens: 10, outputTokens: 5, cacheReadTokens: 20, totalTokens: 35 };
function message(id, when = time, step = 1, tokens = usage) {
  return { type: "assistant/message", time: when, data: {
    turn: 1, step, message: { id, source: route, content: [{ text: "private-dialogue" }] }, usage: tokens,
  } };
}
async function decode(records) {
  const { decodeDeepSeekHarnessSessionBuffer } = await adapter();
  return decodeDeepSeekHarnessSessionBuffer(zstdCompressSync(records.map(JSON.stringify).join("\n") + "\n")).events;
}

test("DSH seeded history deduplicates by message identity and retains new subagent calls", async () => {
  const { aggregateDeepSeekHarnessEvents } = await adapter();
  const parent = await decode([{ type: "session", createdAt: time }, message("parent-call")]);
  const seeded = await decode([
    { type: "session", createdAt: time + 1000, parentSession: "private-parent", isSeeded: true },
    message("parent-call"), message("new-child-call", time + 2000, 2),
  ]);
  const snapshot = aggregateDeepSeekHarnessEvents([parent, seeded]);
  assert.equal(snapshot.recordCount, 2);
  assert.equal(snapshot.duplicateRecords, 1);
  assert.equal(snapshot.totals.totalTokens, 70);
  for (const secret of ["parent-call", "new-child-call", "private-parent", "private-dialogue"])
    assert.equal(JSON.stringify({ parent, seeded, snapshot }).includes(secret), false);
});

test("DSH legacy history fallback retains different times, steps and routes", async () => {
  const { aggregateDeepSeekHarnessEvents } = await adapter();
  const first = await decode([message(undefined)]);
  const copyAndNew = await decode([message(undefined), message(undefined, time + 1, 2)]);
  assert.equal(aggregateDeepSeekHarnessEvents([first, copyAndNew]).totals.totalTokens, 70);
  // Equal counts alone are not a call identity.
  const independent = await decode([message("distinct-id", time)]);
  assert.equal(aggregateDeepSeekHarnessEvents([first, independent]).totals.totalTokens, 70);
  const sameTimeDifferentStep = await decode([message(undefined, time, 2)]);
  assert.equal(aggregateDeepSeekHarnessEvents([first, sameTimeDifferentStep]).totals.totalTokens, 70);
  const noTimestamp = [{ type: "session", createdAt: time }, {
    type: "assistant/message", key: "1:1", route, usage: { totalTokens: 35 },
  }];
  assert.equal(aggregateDeepSeekHarnessEvents([noTimestamp, noTimestamp]).totals.totalTokens, 70);
});

test("DSH compaction usage is metered once across copied history", async () => {
  const { aggregateDeepSeekHarnessEvents } = await adapter();
  const compaction = { type: "compaction/summary", time, data: {
    compactionId: "private-compaction-id", ...route, usage,
    summary: "private-summary", rawOutput: "private-output", llmStreamCall: true,
  } };
  const events = await decode([compaction]);
  const snapshot = aggregateDeepSeekHarnessEvents([events, events]);
  assert.equal(snapshot.recordCount, 1);
  assert.equal(snapshot.compactionRequests, 1);
  assert.equal(snapshot.duplicateRecords, 1);
  assert.equal(snapshot.totals.totalTokens, 35);
  for (const secret of ["private-compaction-id", "private-summary", "private-output"])
    assert.equal(JSON.stringify({ events, snapshot }).includes(secret), false);
});

test("DSH incomplete title and failed calls remain separate from measured tokens", async () => {
  const { aggregateDeepSeekHarnessEvents } = await adapter();
  const events = await decode([
    { type: "request/context", time, data: route },
    { type: "session/title-llm-request", time, data: { route, messages: "private-title-input" } },
    { type: "assistant/attempt", time: time + 1, data: { turn: 1, step: 1, stream: [] } },
  ]);
  const result = aggregateDeepSeekHarnessEvents([events, events]);
  assert.equal(result.totals.totalTokens, 0);
  assert.equal(result.recordCount, 0);
  assert.equal(result.unmeteredRequests, 2);
  assert.equal(result.daily[0].unmeteredRequests, 2);
  assert.equal(result.duplicateUnmeteredRecords, 2);
  assert.equal(JSON.stringify({ events, result }).includes("private-title-input"), false);
});

test("DSH embedded attempt usage is counted without duplicating reasoning", async () => {
  const { aggregateDeepSeekHarnessEvents } = await adapter();
  const events = await decode([
    { type: "request/context", data: route },
    { type: "assistant/attempt", time, data: { turn: 1, step: 1, stream: [
      { chunk: { type: "usage", usage: { ...usage, reasoningTokens: 3 } } },
    ] } },
  ]);
  const result = aggregateDeepSeekHarnessEvents([events]);
  assert.equal(result.totals.totalTokens, 35);
  assert.equal(result.totals.reasoningOutputTokens, 3);
  assert.equal(result.unmeteredRequests, 0);
});

test("Cursor overlapping pagination deduplicates request IDs while retaining independent calls", async () => {
  const { aggregateCursorUsageEvents } = await adapter();
  const first = { requestId: "private-request-1", timestamp: time, model: "model-a", tokenUsage: usage };
  const second = { ...first, requestId: "private-request-2" };
  const result = aggregateCursorUsageEvents([[first, second], [{ ...second }, { ...first }]]);
  assert.equal(result.recordCount, 2);
  assert.equal(result.duplicateRecords, 2);
  assert.equal(result.totals.totalTokens, 70);
  assert.equal(JSON.stringify(result).includes("private-request"), false);
});

test("Cursor no-ID overlap uses per-page multiplicity and canonical event fields", async () => {
  const { aggregateCursorUsageEvents } = await adapter();
  const first = { timestamp: time, model: "model-a", tokenUsage: usage };
  const reordered = { tokenUsage: { cacheReadTokens: 20, totalTokens: 35, outputTokens: 5, inputTokens: 10 }, model: "model-a", timestamp: time };
  const different = { ...first, timestamp: time + 1 };
  const result = aggregateCursorUsageEvents([[first, first], [reordered, different]]);
  assert.equal(result.recordCount, 3);
  assert.equal(result.duplicateRecords, 1);
  assert.equal(result.totals.totalTokens, 105);
});

test("Kimi deduplicates copied sessions inside the same home without collapsing original multiplicity", async () => {
  const { readKimiUsage } = await adapter();
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "kimi-session-copy-test-"));
  const shared = { type: "usage.record", time, model: "k3", usageScope: "turn",
    usage: { inputOther: 10, output: 5, inputCacheRead: 20 } };
  try {
    for (const [name, records] of [["parent", [shared, shared]], ["fork", [shared, { ...shared, time: time + 1 }]]]) {
      const dir = path.join(root, name); fs.mkdirSync(dir);
      fs.writeFileSync(path.join(dir, "wire.jsonl"), records.map(JSON.stringify).join("\n") + "\n");
    }
    const result = readKimiUsage([{ id: "kimi-code-cli", root }]);
    assert.equal(result.totals.totalTokens, 105);
    assert.equal(result.deduplicatedRecords, 1);
    assert.deepEqual(result.usageSources, [{ id: "kimi-code-cli", wireFiles: 2, usageRecords: 4, acceptedRecords: 3 }]);
    assert.equal(JSON.stringify(result).includes(root), false);
  } finally {
    assert.ok(path.resolve(root).startsWith(path.resolve(os.tmpdir()) + path.sep));
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("Grok legacy calls without IDs deduplicate copied logs and preserve different times", async () => {
  const { grokTurnUsageRecord, parseGrokBuildUsageJsonl, aggregateGrokBuildUsageRecords } = await adapter();
  const record = (when, id) => ({ timestamp: when, params: { update: {
    sessionUpdate: "turn_completed", promptId: id,
    usage: { inputTokens: 100, outputTokens: 20, modelUsage: { "grok-model": { inputTokens: 100, outputTokens: 20 } } },
  } } });
  const first = record(time), copied = JSON.parse(JSON.stringify(first)), later = record(time + 1);
  assert.equal(grokTurnUsageRecord(first).dedupeKey, grokTurnUsageRecord(copied).dedupeKey);
  assert.notEqual(grokTurnUsageRecord(first).dedupeKey, grokTurnUsageRecord(later).dedupeKey);
  assert.notEqual(grokTurnUsageRecord(record(time, "a")).dedupeKey, grokTurnUsageRecord(record(time, "b")).dedupeKey);
  const a = parseGrokBuildUsageJsonl(JSON.stringify(first), { sourceKey: "parent" });
  const b = parseGrokBuildUsageJsonl([copied, later].map(JSON.stringify).join("\n"), { sourceKey: "copied" });
  const result = aggregateGrokBuildUsageRecords([...a.records, ...b.records]);
  assert.equal(result.recordCount, 2);
  assert.equal(result.duplicateRecords, 1);
  assert.equal(result.totals.totalTokens, 240);
});

test("overview never adds two adapters of the same shared log group", () => {
  const source = fs.readFileSync(path.join(__dirname, "../web/app.js"), "utf8");
  const fn = (name) => source.match(new RegExp(`function ${name}\\([^)]*\\) \\{[\\s\\S]*?\\n\\}`))[0];
  const providers = [{ id: "codex", label: "Codex" }, { id: "grok", label: "Grok", overviewGroup: "grok" },
    { id: "grok-build", label: "Grok Build", overviewGroup: "grok" }];
  const merge = vm.runInNewContext(fn("overviewProviders") + "\n" + fn("dayModels") + "\n" + fn("mergeUsageSnapshots") + "; mergeUsageSnapshots", {
    visibleProviders: () => providers, dayKey: (day) => day.date, dayDate: (day) => day.date,
    dayCost: (day) => day.totalCost || 0, parseCcDate: (date) => new Date(date),
  });
  const snapshot = { daily: [{ date: "2026-10-02", totalTokens: 100, unmeteredRequests: 2 }], latestFile: {} };
  const result = merge({ codex: snapshot, grok: snapshot, "grok-build": snapshot });
  assert.equal(result.totals.totalTokens, 200);
  assert.equal(result.daily[0].unmeteredRequests, 4);
  assert.equal(result.latestFile.name, "2 个来源");
});

test("OpenCode counts unique assistant messages without adding session fallback totals", async () => {
  const { readOpenCodeUsage } = await adapter();
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "opencode-count-audit-"));
  const file = path.join(root, "usage.db");
  const db = new DatabaseSync(file);
  try {
    db.exec(`CREATE TABLE message (id TEXT PRIMARY KEY, time_created INTEGER, data TEXT);
      CREATE TABLE session (model TEXT, cost REAL, tokens_input INTEGER, tokens_output INTEGER,
        tokens_reasoning INTEGER, tokens_cache_read INTEGER, tokens_cache_write INTEGER, time_created INTEGER);`);
    const row = (when) => JSON.stringify({ role: "assistant", providerID: "example", modelID: "model",
      time: { created: when }, tokens: { input: 100, output: 20, total: 120 } });
    const insert = db.prepare("INSERT INTO message VALUES (?, ?, ?)");
    insert.run("call-a", time, row(time));
    insert.run("call-b", time + 1, row(time + 1));
    assert.throws(() => insert.run("call-a", time, row(time)));
    db.prepare("INSERT INTO session VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
      .run(JSON.stringify({ providerID: "example", id: "model" }), 0, 200, 40, 0, 0, 0, time);
    const result = readOpenCodeUsage(file);
    assert.equal(result.recordCount, 2);
    assert.equal(result.recordSource, "message");
    assert.equal(result.totals.totalTokens, 240);
  } finally {
    db.close();
    assert.ok(path.resolve(root).startsWith(path.resolve(os.tmpdir()) + path.sep));
    fs.rmSync(root, { recursive: true, force: true });
  }
});
