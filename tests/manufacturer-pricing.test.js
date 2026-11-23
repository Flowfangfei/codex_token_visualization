const test = require("node:test");
const assert = require("node:assert/strict");
const Billing = require("../web/billing.js");

test("6.2 variants have independent official prices and cannot fall through to Astra", () => {
  for (const [modelName, price] of [["gpt-6.2-astra", 58.4], ["gpt-6.2-sol", 14.6], ["gpt-6.1-terra", 7.3]]) {
    const usage = { modelName, inputTokens: 1e6, cacheReadTokens: 1e6, cacheCreationTokens: 1e6, outputTokens: 1e6 };
    for (const route of [modelName, `private-router/${modelName}`, `Codex · ${modelName}`]) {
      const estimate = Billing.estimateUsageCost({ ...usage, billingProvider: "custom", totalCost: 999 }, route);
      assert.equal(estimate.rate.id, modelName);
      assert.equal(estimate.usd, price);
    }
  }
  for (const unknown of ["gpt-6.9-astra", "gpt-6.2-astra-extra", "gpt-6.2-sol-261231", "not-gpt-6.2-sol"])
    assert.equal(Billing.matchRate(unknown), null, unknown);
});

test("all source charges, including timed zero charges, are excluded from API valuation", () => {
  for (const totalCost of [0, 999]) {
    const usage = { modelName: "gpt-6.2-astra", inputTokens: 1e6, timedBilling: true, costCurrency: "CNY", totalCost };
    assert.equal(Billing.estimateUsageCost(usage).usd, 8);
    assert.equal(Billing.estimateDayCost({ ...usage, modelBreakdowns: [usage] }).usd, 8);
  }
});

test("manufacturer-product prices and unresolved speed variants stay pending", () => {
  for (const model of ["composer-2.5", "composer-2.5-fast", "grok-4.7-fast", "cursor-grok-4.5-high-fast", "kimi-for-coding-highspeed"])
    assert.equal(Billing.matchRate(model), null, model);
  assert.equal(Billing.catalog().rates.some((rate) => rate.id.startsWith("cursor-") || rate.id.startsWith("composer-")), false);
});

test("versioned Ark Pro 0813 uses the original DeepSeek API card", () => {
  const estimate = Billing.estimateUsageCost({ modelName: "private/deepseek-v4-pro-ga-260813", billingProvider: "volcengine", inputTokens: 1e6 });
  assert.equal(estimate.rate.id, "deepseek-v4-pro");
  assert.equal(estimate.amount, 4.5);
  assert.equal(Billing.matchRate("private/deepseek-v4-pro-ga-269999", "volcengine"), null);
});

test("Kimi stable aliases use documented historic identity only before the switch", () => {
  const model = { modelName: "kimi-code/kimi-for-coding", inputTokens: 1e6 };
  const old = Billing.estimateDayCost({ date: "2026-07-18", modelBreakdowns: [model] });
  assert.equal(old.models[0].rate.id, "kimi-k2.7-code");
  assert.equal(old.amount, 6.5);
  assert.equal(Billing.estimateDayCost({ date: "2026-09-11", modelBreakdowns: [model] }).unmatchedTokens, 1e6);
  assert.equal(Billing.matchRate(model.modelName), null);
});

test("Claude Sonnet 4.6 and 5 remain distinct API identities", () => {
  assert.equal(Billing.matchRate("claude-sonnet-4-6").input, 3);
  assert.equal(Billing.matchRate("claude-sonnet-5").input, 2);
  assert.equal(Billing.matchRate("claude-fable-5-2").cacheRead, 0.2);
});

test("current Google, Meta, GLM and Kimi cards use manufacturer Standard API rates", () => {
  for (const [model, amount, currency] of [
    ["gemini-4-carbon", 12.1, "USD"], ["gemini-4-argon", 12.1, "USD"],
    ["gemini-4-neon", 18.15, "USD"], ["gemini-4-hydrogen", 9.075, "USD"],
    ["muse-wonder-1.0", 24.2, "USD"], ["muse-ember-1.0", 0.604, "USD"],
    ["glm-5.3-flashx", 9.57, "CNY"], ["kimi-k3.1-pro", 82.3, "CNY"],
    ["kimi-k3.1-pro-highspeed", 163.3, "CNY"],
  ]) {
    const estimated = Billing.estimateUsageCost({ modelName: model, inputTokens: 1e6,
      cacheReadTokens: 1e6, outputTokens: 1e6 });
    assert.ok(Math.abs(estimated.amount - amount) < 1e-9, model);
    assert.equal(estimated.currency, currency);
  }
});

test("DeepSeek holidays remain off peak and timed buckets revalue with current manufacturer rates", async () => {
  assert.equal(Billing.isPeakAt("2026-10-01T02:00:00Z"), false);
  assert.equal(Billing.isPeakAt("2026-10-08T02:00:00Z"), true);
  const { aggregateDeepSeekHarnessEvents } = await import("../scripts/sync-account-quotas.mjs");
  const events = [{ type: "request/context", route: { provider: "deepseek-account", model: "deepseek-flash" } },
    ...["2026-10-08T02:00:00Z", "2026-10-08T05:00:00Z"].map((at, index) => ({
      type: "assistant/message", key: `1:${index}`, time: Date.parse(at),
      usage: { inputTokens: 1e6, totalTokens: 1e6, totalCost: 999 },
    }))];
  const snapshot = aggregateDeepSeekHarnessEvents([events]);
  const day = snapshot.daily[0];
  assert.equal(day.modelBreakdowns[0].referenceUsage.length, 2);
  day.modelBreakdowns[0].totalCost = 999;
  day.totalCost = 999;
  const estimated = Billing.estimateDayCost(day);
  assert.equal(estimated.amount, 3);
  assert.equal(estimated.timed, true);
  assert.equal(estimated.models[0].window, "time_buckets");
  // A partial/corrupt timing breakdown cannot value more tokens than the model total.
  day.modelBreakdowns[0].referenceUsage[0].inputTokens = 10e6;
  assert.equal(Billing.estimateDayCost(day).amount, 2);
});

test("separate reasoning output is charged once through usage, period and model totals", () => {
  const separate = { modelName: "grok-4.7-build", inputTokens: 100, outputTokens: 20,
    reasoningOutputTokens: 30, totalTokens: 150 };
  const included = { ...separate, outputTokens: 50 };
  const expected = (100 * 2 + 50 * 6) / 1e6;
  for (const usage of [separate, included]) {
    assert.equal(Billing.estimateUsageCost(usage).usd, expected);
    const day = { modelBreakdowns: [usage] };
    assert.equal(Billing.estimatePeriodCost([day, day]).usd, expected * 2);
    assert.equal(Billing.collectModelCosts([day, day])[0].usd, expected * 2);
    assert.equal(Billing.collectModelCosts([day])[0].total, 150);
  }
  assert.equal(Billing.usageParts({ ...separate, totalTokens: undefined, outputIncludesReasoning: false }).output, 50);
  assert.equal(Billing.usageParts({ ...included, outputIncludesReasoning: true }).output, 50);
  // An aggregate can mix inclusive and separate rows of the same model. Its
  // conserved total identifies only the still-unbilled portion of reasoning.
  assert.equal(Billing.usageParts({ inputTokens: 200, outputTokens: 70,
    reasoningOutputTokens: 60, totalTokens: 300 }).output, 100);
  // With no reliable total or explicit schema, do not assume reasoning is extra.
  assert.equal(Billing.usageParts({ ...separate, totalTokens: undefined }).output, 20);
});

test("DeepSeek time buckets preserve both output schemas without double charging reasoning", () => {
  for (const includesReasoning of [false, true]) {
    const bucket = { window: "peak", inputTokens: 100, outputTokens: includesReasoning ? 50 : 20,
      reasoningOutputTokens: 30, totalTokens: 150 };
    const model = { ...bucket, modelName: "deepseek-flash", referenceUsage: [bucket], totalCost: 999 };
    const estimated = Billing.estimateDayCost({ modelBreakdowns: [model] });
    assert.equal(estimated.amount, (100 * 2 + 50 * 8) / 1e6);
    assert.equal(estimated.timed, true);
  }
});
