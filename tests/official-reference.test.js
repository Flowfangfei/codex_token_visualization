const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const Billing = require("../web/billing.js");

test("GPT-6.1 Sol has its own input, cached input, cache-write and output prices", () => {
  for (const modelName of ["gpt-6.1-sol", "openai/gpt-6.1-sol", "Codex · gpt-6.1-sol"]) {
    const result = Billing.estimateUsageCost({ modelName, inputTokens: 1e6,
      cacheReadTokens: 1e6, cacheCreationTokens: 1e6, outputTokens: 1e6 });
    assert.equal(result.rate.id, "gpt-6.1-sol");
    assert.equal(result.usd, 14.6);
    assert.deepEqual(result.rate.longContext,
      { threshold: 272000, input: 4, cacheRead: 0.2, cacheWrite: 5, output: 15 });
  }
  assert.equal(Billing.matchRate("gpt-6-sol").cacheRead, 0.2);
  assert.ok(Billing.ratesForProvider("codex").some(rate => rate.id === "gpt-6.1-sol"));
});

test("official, gifted and Ark DSH Flash routes have equal reference costs at the same time", async () => {
  const { aggregateDeepSeekHarnessEvents } = await import("../scripts/sync-account-quotas.mjs");
  const routes = [["deepseek-official", "deepseek-flash"],
    ["deepseek-account", "deepseek-flash"], ["my-ark", "deepseek-v4-1-flash-260910"]];
  const sessions = routes.map(([provider, model]) => [
    { type: "request/context", route: { provider, model } },
    { type: "assistant/message", key: "1:1", time: Date.parse("2026-10-01T02:00:00Z"),
      usage: { inputTokens: 1e6, cacheReadTokens: 1e6, outputTokens: 1e6, totalTokens: 3e6, totalCost: 0 } },
  ]);
  const result = aggregateDeepSeekHarnessEvents(sessions, "2026-10-01T02:00:00Z", {
    billingProviders: { "my-ark": "volcengine" },
  });
  assert.equal(result.recordCount, 3);
  assert.equal(result.totals.totalTokens, 9e6);
  assert.equal(result.costCurrency, "CNY");
  assert.ok(Math.abs(result.totals.totalCost - 15.06) < 1e-9);
  assert.equal(result.daily[0].modelBreakdowns.length, 3);
  for (const model of result.daily[0].modelBreakdowns) {
    assert.equal(model.totalCost, 5.02);
    assert.equal(Billing.matchRate(model.modelName, model.billingProvider).id, "deepseek-flash");
  }
  assert.equal(Billing.estimateDayCost(result.daily[0]).unmatchedTokens, 0);
});

test("unknown timed models retain pending tokens instead of inheriting source charges", () => {
  const result = Billing.estimateDayCost({ timedBilling: true, costCurrency: "CNY",
    modelBreakdowns: [{ modelName: "unknown", totalTokens: 123, totalCost: 99 }] });
  assert.equal(result.amount, 0);
  assert.equal(result.unmatchedTokens, 123);
  assert.equal(result.matchedTokens, 0);
});

test("DSH price table includes used third-party models alongside DeepSeek cards", () => {
  const days = [{ modelBreakdowns: [{ modelName: "my-ark/glm-5-3-flash-260828",
    billingProvider: "volcengine", inputTokens: 100 }] }];
  const rates = Billing.ratesForProvider("deepseek-harness", days);
  assert.ok(rates.some(rate => rate.id === "glm-5.3-flash"));
  assert.ok(rates.some(rate => rate.id === "deepseek-flash"));
  assert.ok(Billing.routesForProvider("deepseek-harness").some(route => route.kind === "reference"));
});

test("model display shows V4.1 Flash clearly while preserving overview source labels", () => {
  const source = fs.readFileSync(path.join(__dirname, "../web/app.js"), "utf8");
  const fn = source.match(/function modelDisplayName\(model\) \{[\s\S]*?\n\}/)[0];
  const display = vm.runInNewContext(fn + "; modelDisplayName");
  for (const name of ["deepseek-account/deepseek-flash", "myapi/deepseek-v4-1-flash-260910"]) {
    const rate = Billing.matchRate(name, "volcengine");
    assert.equal(display({ name, rate }), "DeepSeek V4.1 Flash");
    assert.equal(display({ name: `DSH · ${name}`, rate }), "DSH · DeepSeek V4.1 Flash");
  }
  assert.equal(display({ name: "unknown" }), "unknown");
});

test("Google and Cursor-wrapped Grok models use manufacturer API reference prices", () => {
  assert.equal(Billing.matchRate("gemini-3.8-flash").output, 3.75);
  assert.equal(Billing.matchRate("cursor-grok-4.5-high").cacheRead, 0.3);
});
