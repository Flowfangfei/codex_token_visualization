const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { zstdCompressSync } = require("node:zlib");
const Forecast = require("../web/forecast-model.js");
const { codexAccountScope } = require("../lib/codex-account-scope.js");
const load = () => import("../scripts/codex-quota-history.mjs");
const accountId = "test-account";
const limit = { used_percent: 10, window_minutes: 10080, resets_at: 1796000000 };
const token = (minute, total, primary = limit) => ({ timestamp: `2026-11-22T10:${String(minute).padStart(2, "0")}:00Z`,
  type: "event_msg", payload: { type: "token_count", info: { total_token_usage: { total_tokens: total },
    last_token_usage: { total_tokens: 1000 } }, rate_limits: { limit_id: "codex", primary } } });
const records = (events) => [{ type: "session_meta", payload: { id: "session", creator_account_id: accountId } },
  { type: "turn_context", payload: { model: "gpt-6.2-sol" } }, ...events].map(JSON.stringify).join("\n");

test("local quota parser deduplicates repeated counters, keeps model context, and scopes account", async () => {
  const { parseCodexQuotaEvents } = await load();
  const text = records([token(0, 1000), token(1, 1000), token(2, 2000)]);
  const events = parseCodexQuotaEvents(text, { accountId });
  assert.deepEqual(events.map((event) => event.tokens), [1000, 0, 1000]);
  assert.equal(events[0].model, "gpt-6.2-sol");
  assert.deepEqual(parseCodexQuotaEvents(text, { accountId: "other-account" }), []);
  assert.equal(JSON.stringify(events).includes(accountId), false);
  assert.equal(JSON.stringify(events).includes('"session"'), false);
});

test("malformed limit values never become zero-percent or 1970 observations", async () => {
  const { parseCodexQuotaEvents, codexCallObservations } = await load();
  for (const bad of [{ ...limit, resets_at: null }, { ...limit, resets_at: -1 },
    { ...limit, used_percent: null }, { ...limit, used_percent: 101 }, { ...limit, used_percent: NaN }]) {
    assert.equal(codexCallObservations(parseCodexQuotaEvents(records([token(0, 1000, bad)]), { accountId })).length, 0);
  }
  assert.equal(codexCallObservations([{ at: null, tokens: 1000, windows: [limit] }]).length, 0);
});

test("cross-file duplicates do not increase tokens, resets and unobserved quota changes break intervals", async () => {
  const { parseCodexQuotaEvents, codexCallObservations } = await load();
  const events = parseCodexQuotaEvents(records([token(0, 1000), token(1, 2000, { ...limit, used_percent: 11 }),
    token(2, 2000, { ...limit, used_percent: 12 }), token(3, 3000, { ...limit, used_percent: 20 }),
    token(20, 4000, { ...limit, used_percent: 21 })]), { accountId });
  const result = codexCallObservations([...events, ...events]);
  assert.equal(result.length, events.length);
  assert.equal(result.at(-1).totalTokens, 4000);
  assert.deepEqual(result.map((point) => point.resetReason), ["first-local-call", null,
    "quota-without-local-usage", "unexplained-quota-jump", "unobserved-gap"]);
});

test("constant quota increments with large residuals cannot report perfect R squared", () => {
  const result = Forecast.fitSegmentedQuota([1e6, 100e6, 1e6, 100e6].map((deltaTokens) => ({ deltaTokens, deltaPercent: 2 })));
  assert.ok(result.model.rSquared < 0.9);
  assert.ok(result.model.relativeError > 0.3);
});

const direct = (name, index, tokens) => ({ segmentIndex: index, startedAt: `2026-11-22T10:0${index}:00Z`,
  endedAt: `2026-11-22T10:0${index}:30Z`, provenance: "codex-local-calls", deltaTokens: tokens,
  deltaPercent: 2, modelDeltas: { [name]: tokens } });
const recent = (names) => [{ totalTokens: names.length * 1e6,
  modelBreakdowns: names.map((modelName) => ({ modelName, totalTokens: 1e6 })) }];

test("mixed local calls and inconsistent shared-account ratios cannot create model calibration", () => {
  const intervals = Array.from({ length: 5 }, (_, index) => ({ ...direct("astra", index, 1e6),
    modelDeltas: { astra: 0.55e6, sol: 0.45e6 } }));
  const weights = { active: true, primaryModels: ["astra", "sol"], weightMap: { astra: 1, sol: 1 } };
  let result = Forecast.assessModelCalibration(intervals, recent(["astra", "sol"]), weights);
  assert.equal(result.ready, false);
  assert.equal(result.support.sol, 5);
  assert.equal(result.modelEvidence.find((entry) => entry.name === "sol").homogeneousIntervalCount, 0);
  result = Forecast.assessModelCalibration([46950, 140428, 1830320].map((tokens, index) => direct("astra", index, tokens)), recent(["astra"]), weights);
  assert.equal(result.reason, "local-quota-attribution-unstable");
  assert.equal(result.modelEvidence[0].validated, false);
  assert.ok(result.modelEvidence[0].rateSpread > 30);
});

test("per-model evidence reports a stable model independently of an unsupported one", () => {
  const intervals = [0, 1, 2].map((index) => direct("astra", index, 1e6));
  intervals.push(direct("sol", 3, 1e6));
  const result = Forecast.assessModelCalibration(intervals, recent(["astra", "sol"]), { active: false });
  assert.equal(result.ready, false);
  assert.equal(result.modelEvidence.find((entry) => entry.name === "astra").validated, true);
  assert.equal(result.modelEvidence.find((entry) => entry.name === "sol").validated, false);
});

test("recovered intervals replace overlapping coarse intervals without duplicating evidence", () => {
  const local = direct("astra", 0, 1e6);
  const coarse = { ...local, provenance: null, startedAt: "2026-11-22T09:00:00Z", endedAt: "2026-11-22T11:00:00Z" };
  const old = { ...coarse, startedAt: "2026-11-20T09:00:00Z", endedAt: "2026-11-20T11:00:00Z" };
  assert.deepEqual(Forecast.selectIndependentIntervals([coarse, old, local]), [old, local]);
});

test("local interval sampling accumulates distinct quota changes and excludes saturation", () => {
  const points = [10, 11, 11, 12, 13, 100].map((usedPercent, index) => ({
    fetchedAt: `2026-11-22T10:0${index}:00Z`, usedPercent, totalTokens: index * 1000,
    modelTotals: { sol: index * 1000 }, provenance: "codex-local-calls", minimumDeltaPercent: 2,
  }));
  const intervals = Forecast.buildSegmentIntervals([points]);
  assert.equal(intervals.length, 1);
  assert.equal(intervals[0].deltaPercent, 2);
  assert.equal(intervals[0].deltaTokens, 3000);
});

test("compressed and live variants share a numerical cache and account changes invalidate it", async () => {
  const { readCodexLocalQuotaHistory, recoverCodexQuotaHistory } = await load();
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "codex-quota-test-"));
  try {
    const codexRoot = path.join(temp, "codex");
    fs.mkdirSync(path.join(codexRoot, "sessions"), { recursive: true });
    const authPath = path.join(codexRoot, "auth.json");
    fs.writeFileSync(authPath, JSON.stringify({ tokens: { account_id: accountId } }));
    const text = records([token(0, 1000), token(1, 2000, { ...limit, used_percent: 12 })]);
    fs.writeFileSync(path.join(codexRoot, "sessions", "live.jsonl"), text);
    fs.writeFileSync(path.join(codexRoot, "sessions", "copy.jsonl.zst"), zstdCompressSync(text));
    const options = { codexRoot, cachePath: path.join(temp, "cache.json"), now: new Date("2026-11-23T00:00:00Z") };
    const first = readCodexLocalQuotaHistory(options);
    assert.equal(first.observations.at(-1).totalTokens, 2000);
    assert.equal(readCodexLocalQuotaHistory(options).parsedFiles, 0);
    assert.equal(first.accountScope, codexAccountScope({ authPath }));
    fs.writeFileSync(authPath, JSON.stringify({ tokens: { account_id: "other" } }));
    assert.equal(readCodexLocalQuotaHistory(options).observations.length, 0);
    fs.writeFileSync(authPath, JSON.stringify({ tokens: { account_id: " " } }));
    assert.equal(readCodexLocalQuotaHistory(options).warning, "account-identity-unavailable");
    assert.equal(codexAccountScope({ authPath }), null);
    const usageRoot = path.join(temp, "usage");
    fs.mkdirSync(usageRoot);
    const lockPath = path.join(usageRoot, "codex-local-quota-cache.json.lock");
    fs.writeFileSync(lockPath, JSON.stringify({ pid: process.pid, nonce: "owned-by-other-job" }));
    assert.equal(recoverCodexQuotaHistory({ usageRoot, codexRoot }).reason, "recovery-running");
    assert.equal(JSON.parse(fs.readFileSync(lockPath)).nonce, "owned-by-other-job");
  } finally { fs.rmSync(temp, { recursive: true, force: true }); }
});

test("quota loader rejects derived observations after account changes or auth disappears", () => {
  const vm = require("node:vm");
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "codex-quota-api-"));
  try {
    const authPath = path.join(temp, "auth.json");
    fs.writeFileSync(authPath, JSON.stringify({ tokens: { account_id: accountId } }));
    const folder = path.join(temp, "quota-observations", "codex");
    fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(path.join(folder, "local-call-observations.json"), JSON.stringify({
      accountScope: codexAccountScope({ authPath }), observations: [{ provenance: "codex-local-calls",
        fetchedAt: "2026-11-22T10:00:00Z", usedPercent: 10, totalTokens: 1000, windowName: "primary" }] }));
    const source = fs.readFileSync(path.join(__dirname, "../server.js"), "utf8");
    const loader = vm.runInNewContext(source.slice(source.indexOf("function listJsonFiles("),
      source.indexOf("function refreshAccountSnapshots(")) + ";quotaSnapshots", {
      fs, path, FORECAST_AGENTS: ["codex"], QUOTA_SNAPSHOT_ROOT: path.join(temp, "snapshots"),
      QUOTA_OBSERVATION_ROOT: path.join(temp, "quota-observations"), codexAccountScope: () => codexAccountScope({ authPath }),
    });
    const read = () => loader("codex");
    assert.equal(read().observations.length, 1);
    fs.writeFileSync(authPath, JSON.stringify({ tokens: { account_id: "different-account" } }));
    assert.equal(read().observations.length, 0);
    fs.unlinkSync(authPath);
    assert.equal(read().observations.length, 0);
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
});
