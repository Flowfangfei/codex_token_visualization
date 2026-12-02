const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { zstdCompressSync } = require("node:zlib");

function tokenEvent(timestamp, total, input, cached, output) {
  return { timestamp, type: "event_msg", payload: { type: "token_count", info: {
    total_token_usage: { total_tokens: total },
    last_token_usage: { input_tokens: input, cached_input_tokens: cached,
      output_tokens: output, reasoning_output_tokens: 2, total_tokens: input + output },
  } } };
}

test("Codex reads compressed and plain active and archived sessions without counting copies twice", async (t) => {
  const { readCodexSessionUsage } = await import("../scripts/codex-session-usage.mjs");
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "codex-session-usage-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  for (const dir of ["sessions", "archived_sessions"]) fs.mkdirSync(path.join(root, dir));
  const context = { type: "turn_context", payload: { model: "gpt-5.5" } };
  const first = tokenEvent("2026-11-04T16:01:00Z", 105, 100, 50, 5);
  const repeat = { ...first, timestamp: "2026-11-04T16:02:00Z" };
  const extra = tokenEvent("2026-11-04T16:03:00Z", 128, 20, 10, 3);
  const archived = tokenEvent("2026-11-05T16:03:00Z", 12, 10, 2, 2);
  const rows = (...events) => events.map((event) => JSON.stringify(event)).join("\n") + "\n";
  fs.writeFileSync(path.join(root, "sessions", "live.jsonl"), rows(context, first, repeat));
  fs.writeFileSync(path.join(root, "sessions", "live.jsonl.zst"), zstdCompressSync(rows(context, first, extra)));
  fs.writeFileSync(path.join(root, "archived_sessions", "archive.jsonl.zst"), zstdCompressSync(rows(context, archived)));
  fs.writeFileSync(path.join(root, "archived_sessions", "copy.jsonl"), rows(context, archived));
  const result = readCodexSessionUsage({ root });
  assert.equal(result.scannedFiles, 4);
  assert.equal(result.compressedFiles, 2);
  assert.equal(result.recordCount, 3);
  assert.deepEqual(result.daily.map((day) => [day.date, day.totalTokens]), [["2026-11-05", 128], ["2026-11-06", 12]]);
  assert.equal(result.daily[0].models["gpt-5.5"].inputTokens, 60);
  assert.equal(result.totals.cacheReadTokens, 62);
  assert.equal(result.totals.reasoningOutputTokens, 6);
  assert.ok(result.totals.costUSD > 0);
  fs.writeFileSync(path.join(root, "sessions", "broken.jsonl.zst"), "not zstd");
  assert.throws(() => readCodexSessionUsage({ root }));
});

test("a smaller Codex re-scan preserves the more complete historical day without adding both totals", async () => {
  const { mergeUsageSnapshotHistory } = await import("../scripts/usage-storage.mjs");
  const day = (date, totalTokens) => ({ date, totalTokens });
  const old = { daily: [day("2026-11-04", 200), day("2026-11-05", 100)], totals: { totalTokens: 300 } };
  const current = { provider: "codex-local-sessions",
    daily: [day("2026-11-04", 50), day("2026-11-05", 150)], totals: { totalTokens: 200 } };
  const merged = mergeUsageSnapshotHistory([old], current);
  assert.deepEqual(merged.daily, [day("2026-11-04", 200), day("2026-11-05", 150)]);
  assert.deepEqual(merged.retainedDates, ["2026-11-04"]);
  assert.equal(merged.totals.totalTokens, 350);
});
