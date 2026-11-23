const test = require("node:test");
const assert = require("node:assert/strict");
const Billing = require("../web/billing.js");

test("OpenCode custom aliases resolve to exact provider/version prices", () => {
  const cost = Billing.estimateUsageCost({
    modelName: "private-alias/glm-5-3-flash-260828", billingProvider: "volcengine",
    inputTokens: 1e6, cacheReadTokens: 1e6, outputTokens: 1e6,
  });
  assert.equal(cost.rate.id, "glm-5.3-flash");
  assert.equal(cost.currency, "CNY");
  assert.ok(Math.abs(cost.amount - 3.83) < 1e-9);
  assert.equal(cost.rate.source, "https://docs.bigmodel.cn/cn/guide/start/pricing");
  assert.ok(Math.abs(cost.usd - 3.83 / Billing.CNY_PER_USD) < 1e-9);
});

test("known Ark DeepSeek routes use their manufacturer's explicit reference card", () => {
  for (const [model, id, amount] of [["deepseek-v4-pro-260425", "deepseek-v4-pro", 4.5], ["deepseek-v4-1-flash-260910", "deepseek-flash", 1]]) {
    const result = Billing.estimateUsageCost({ modelName: `private-alias/${model}`, billingProvider: "volcengine", inputTokens: 1e6 });
    assert.equal(result.matched, true);
    assert.equal(result.rate.id, id);
    assert.equal(result.amount, amount);
  }
  assert.equal(Billing.matchRate("alias/deepseek-v4-1-flash-261231", "volcengine"), null);
});

test("provider metadata survives collection and overview display prefixes", async () => {
  const { aggregateOpenCodeUsageRecords } = await import("../scripts/sync-account-quotas.mjs");
  const snapshot = aggregateOpenCodeUsageRecords([{ date: "2026-09-21", modelName: "alias/glm-5-3-flash-260828", billingProvider: "volcengine", inputTokens: 1e6, totalTokens: 1e6 }]);
  const model = snapshot.daily[0].modelBreakdowns[0];
  assert.equal(model.billingProvider, "volcengine");
  model.modelName = `OpenCode · ${model.modelName}`;
  assert.equal(Billing.estimateDayCost(snapshot.daily[0]).usd, 0.8 / Billing.CNY_PER_USD);
});

test("mixed reference currencies are converted and unknown actual charges stay excluded", () => {
  const result = Billing.estimateDayCost({ modelBreakdowns: [
    { modelName: "alias/glm-5-3-flash-260828", billingProvider: "volcengine", inputTokens: 1e6 },
    { modelName: "kimi-k3", inputTokens: 1e6 },
    { modelName: "gpt-6.1-sol", inputTokens: 1e6 },
    { modelName: "unknown/custom", billingProvider: "unknown", inputTokens: 1e6, totalCost: 2 },
  ] });
  assert.equal(result.currency, "USD");
  assert.ok(Math.abs(result.usd - (20.8 / Billing.CNY_PER_USD + 2)) < 1e-9);
  assert.equal(result.unmatchedTokens, 1e6);
});
