(function attachBilling(root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  root.Billing = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function createBilling() {
  "use strict";

  const PRICE_AS_OF = "2026-12-02";
  const PRIOR_PRICE_CHECK = "2026-11-23";
  const CURRENCY = "USD";
  const TOKEN_SCALE = 1_000_000;
  const CNY_PER_USD = 1.5 / 0.22;
  const PRICING_GAPS = Object.freeze([
    { model: "composer-2.5 / composer-2.5-fast", reason: "原厂仅列 Cursor 产品内用量价格，未核实公开 API 单价。", source: "https://cursor.com/docs/models-and-pricing" },
    { model: "grok-4.7-fast / cursor-grok-*-fast", reason: "未核实对应 xAI 公开 API SKU；不采用 Cursor Fast 产品价。", source: "https://docs.x.ai/developers/pricing" },
    { model: "kimi-for-coding", reason: "2026-09-11 起对应 K2.8 Preview，未核实该版本公开 API 单价；历史路由须带日期。", source: "https://www.kimi.com/code/docs/kimi-code/whats-new.html" },
    { model: "kimi-for-coding-highspeed", reason: "Code 会员额度倍率不能替代独立 API 单价。", source: "https://www.kimi.com/code/docs/kimi-code/models.html" },
  ]);
  const VENDOR_PREFIXES = new Set([
    "openai",
    "chatgpt",
    "codex",
    "anthropic",
    "claude",
    "moonshot",
    "moonshotai",
    "kimi",
    "kimi-code",
    "zhipu",
    "zhipuai",
    "deepseek",
    "deepseek-official",
    "xai",
    "x-ai",
    "spacexai",
    "grok",
    "cursor",
    "opencode",
    "google",
    "gemini",
    "meta",
  ]);

  const RATES = Object.freeze([
    rate({
      id: "gemini-4-carbon", vendor: "google", label: "Gemini 4 Carbon",
      input: 2, cacheRead: 0.1, output: 10,
      note: "Standard API 优惠价至 2026-11-30；2026-12-01 起输入 $4、缓存 $0.20、输出 $20。",
      source: "https://aistudio.google.com/docs/pricing",
    }),
    rate({
      id: "gemini-4-argon", vendor: "google", label: "Gemini 4 Argon",
      input: 2, cacheRead: 0.1, output: 10,
      note: "Standard API 优惠价至 2026-11-30；2026-12-01 起输入 $4、缓存 $0.20、输出 $20。",
      source: "https://aistudio.google.com/docs/pricing",
    }),
    rate({
      id: "gemini-4-neon", vendor: "google", label: "Gemini 4 Neon",
      input: 3, cacheRead: 0.15, output: 15,
      source: "https://aistudio.google.com/docs/pricing",
    }),
    rate({
      id: "gemini-4-hydrogen", vendor: "google", label: "Gemini 4 Hydrogen",
      input: 1.5, cacheRead: 0.075, output: 7.5,
      source: "https://aistudio.google.com/docs/pricing",
    }),
    rate({
      id: "muse-wonder-1.0", vendor: "meta", label: "Meta Muse Wonder 1.0",
      input: 4, cacheRead: 0.2, output: 20,
      source: "https://dev.meta.ai/docs/pricing-rate-limits",
    }),
    rate({
      id: "muse-ember-1.0", vendor: "meta", label: "Meta Muse Ember 1.0",
      input: 0.1, cacheRead: 0.004, output: 0.5,
      longContext: { threshold: 200000, input: 0.3, cacheRead: 0.012, output: 1.5 },
      note: "Standard API；超过 200K 输入时整次请求采用长上下文价。日汇总按标准上下文估算。",
      source: "https://dev.meta.ai/docs/pricing-rate-limits",
    }),
    rate({
      id: "glm-5.3-flashx", vendor: "zhipu", label: "GLM-5.3-FlashX", currency: "CNY",
      input: 2, cacheRead: 0.57, output: 7,
      source: "https://docs.bigmodel.cn/cn/guide/start/pricing",
    }),
    rate({
      id: "gpt-6.1-sol",
      verifiedAsOf: PRICE_AS_OF,
      vendor: "openai",
      label: "GPT-6.1 Sol",
      routes: ["gpt-6.1-sol"],
      aliases: ["gpt-6.1-sol", "gpt-6-1-sol"],
      input: 2,
      cacheRead: 0.1,
      cacheWrite: 2.5,
      output: 10,
      longContext: { threshold: 272000, input: 4, cacheRead: 0.2, cacheWrite: 5, output: 15 },
      note: "Standard 参考价；日账本按标准上下文估算。Fast 为 2 倍，Batch / Flex 为半价。",
      source: "https://developers.openai.com/api/docs/models/gpt-6.1-sol",
    }),
    rate({
      "id": "gpt-6-sol",
      verifiedAsOf: PRICE_AS_OF,
      "vendor": "openai",
      "label": "GPT-6 Sol",
      "input": 2,
      "cacheRead": 0.2,
      "cacheWrite": 2.5,
      "output": 10,
      "longContext": {
        "threshold": 272000,
        "input": 4,
        "cacheRead": 0.4,
        "cacheWrite": 5,
        "output": 15
      },
      "source": "https://developers.openai.com/api/docs/pricing",
      "routes": [
        "gpt-6-sol"
      ],
      "aliases": [
        "gpt-6-sol"
      ]
    }),
    rate({
      "id": "gpt-6-luna",
      verifiedAsOf: PRICE_AS_OF,
      "vendor": "openai",
      "label": "GPT-6 Luna",
      "input": 0.1,
      "cacheRead": 0.01,
      "cacheWrite": 0.125,
      "output": 0.5,
      "longContext": {
        "threshold": 272000,
        "input": 0.2,
        "cacheRead": 0.02,
        "cacheWrite": 0.25,
        "output": 0.75
      },
      "source": "https://developers.openai.com/api/docs/pricing",
      "routes": [
        "gpt-6-luna"
      ],
      "aliases": [
        "gpt-6-luna"
      ]
    }),
    rate({
      id: "claude-opus-5.5",
      vendor: "anthropic",
      label: "Claude Opus 5.5",
      aliases: ["claude-opus-5-5","opus-5.5","opus-5-5"],
      input: 4,
      cacheRead: 0.2,
      cacheWrite: 5,
      cacheWriteLong: 8,
      output: 20,
      source: "https://platform.claude.com/docs/en/about-claude/pricing",
    }),
    rate({
      id: "grok-4.7",
      vendor: "xai",
      label: "Grok 4.7",
      aliases: ["grok-4.7-build"],
      input: 2,
      cacheRead: 0.5,
      output: 6,
      longContext: {"threshold":200000,"input":4,"cacheRead":1,"output":12},
      source: "https://docs.x.ai/developers/pricing",
    }),
    rate({
      id: "glm-5.3",
      vendor: "zhipu",
      label: "GLM-5.3",
      currency: "CNY",
      input: 8,
      cacheRead: 2,
      output: 28,
      source: "https://docs.bigmodel.cn/cn/guide/start/pricing",
    }),
    rate({
      id: "glm-5.3-flash",
      vendor: "zhipu",
      label: "GLM-5.3-Flash",
      currency: "CNY",
      input: 0.8,
      cacheRead: 0.23,
      output: 2.8,
      note: "官方 API 标准价，不含限时折扣。",
      source: "https://docs.bigmodel.cn/cn/guide/start/pricing",
    }),
    rate({
      id: "gpt-6-astra",
      verifiedAsOf: PRICE_AS_OF,
      vendor: "openai",
      label: "GPT-6 Astra",
      input: 10,
      cacheRead: 1,
      cacheWrite: 12.5,
      output: 50,
      longContext: {"threshold":272000,"input":20,"cacheRead":2,"cacheWrite":25,"output":75},
      note: "输入超过 272K token 时，整次请求采用长上下文价。日账本没有单次请求长度，因此费用估算使用标准价。",
      source: "https://developers.openai.com/api/docs/pricing",
    }),
    rate({
      id: "gpt-5.6-sol",
      verifiedAsOf: PRICE_AS_OF,
      vendor: "openai",
      label: "GPT-5.6 Sol",
      routes: ["gpt-5.6-sol","gpt-5.6"],
      aliases: ["gpt-5.6"],
      input: 5,
      cacheRead: 0.5,
      cacheWrite: 6.25,
      cacheWriteLong: 12.5,
      output: 30,
      longContext: { threshold: 272000, input: 10, cacheRead: 1, cacheWrite: 12.5, output: 45 },
      source: "https://developers.openai.com/api/docs/models/gpt-5.6-sol",
    }),
    rate({
      id: "gpt-5.6-terra",
      verifiedAsOf: PRICE_AS_OF,
      vendor: "openai",
      label: "GPT-5.6 Terra",
      routes: ["gpt-5.6-terra"],
      aliases: ["gpt-5.6-terra"],
      input: 2,
      cacheRead: 0.2,
      cacheWrite: 2.5,
      output: 12,
      longContext: { threshold: 272000, input: 4, cacheRead: 0.4, cacheWrite: 5, output: 18 },
      source: "https://developers.openai.com/api/docs/pricing",
    }),
    rate({
      id: "gpt-5.6-luna",
      verifiedAsOf: PRICE_AS_OF,
      vendor: "openai",
      label: "GPT-5.6 Luna",
      routes: ["gpt-5.6-luna"],
      aliases: ["gpt-5.6-luna"],
      input: 0.2,
      cacheRead: 0.02,
      cacheWrite: 0.25,
      output: 1.2,
      longContext: { threshold: 272000, input: 0.4, cacheRead: 0.04, cacheWrite: 0.5, output: 1.8 },
      source: "https://developers.openai.com/api/docs/pricing",
    }),
    rate({
      id: "gpt-5.5",
      vendor: "openai",
      label: "GPT-5.5",
      routes: ["gpt-5.5","chat-latest"],
      aliases: ["chat-latest"],
      input: 5,
      cacheRead: 0.5,
      output: 30,
      note: "API 未列独立缓存写入价；单独记录的 cache creation 以普通输入价估算。",
      source: "https://developers.openai.com/api/docs/pricing",
    }),
    rate({
      id: "gpt-5.5-pro",
      vendor: "openai",
      label: "GPT-5.5 Pro",
      input: 30,
      output: 180,
      source: "https://developers.openai.com/api/docs/pricing",
    }),
    rate({
      id: "claude-fable-5.1",
      vendor: "anthropic",
      label: "Claude Fable 5.1",
      routes: ["claude-fable-5-1"],
      aliases: ["claude-fable-5-1","fable-5-1","fable-5.1"],
      input: 10,
      cacheRead: 0.25,
      cacheWrite: 12.5,
      cacheWriteLong: 20,
      output: 50,
      note: "5 分钟缓存写入价；1 小时缓存写入为 $20。",
      source: "https://platform.claude.com/docs/en/about-claude/pricing",
    }),
    rate({
      id: "claude-fable-5",
      vendor: "anthropic",
      label: "Claude Fable 5",
      aliases: ["fable-5"],
      input: 10,
      cacheRead: 1,
      cacheWrite: 12.5,
      cacheWriteLong: 20,
      output: 50,
      source: "https://platform.claude.com/docs/en/about-claude/pricing",
    }),
    rate({
      id: "claude-opus-5",
      vendor: "anthropic",
      label: "Claude Opus 5",
      aliases: ["opus-5"],
      input: 5,
      cacheRead: 0.5,
      cacheWrite: 6.25,
      cacheWriteLong: 10,
      output: 25,
      source: "https://platform.claude.com/docs/en/about-claude/pricing",
    }),
    rate({
      id: "claude-sonnet-5",
      vendor: "anthropic",
      label: "Claude Sonnet 5",
      aliases: ["sonnet-5"],
      input: 2,
      cacheRead: 0.2,
      cacheWrite: 2.5,
      cacheWriteLong: 4,
      output: 10,
      note: "官方已确认 $2/$10 为标准价，原定 2026-09-01 的涨价不再执行。",
      source: "https://platform.claude.com/docs/en/about-claude/pricing",
    }),
    rate({
      id: "claude-haiku-4.5",
      vendor: "anthropic",
      label: "Claude Haiku 4.5",
      routes: ["claude-haiku-4-5"],
      aliases: ["claude-haiku-4-5","haiku-4-5","haiku-4.5"],
      input: 1,
      cacheRead: 0.1,
      cacheWrite: 1.25,
      cacheWriteLong: 2,
      output: 5,
      source: "https://platform.claude.com/docs/en/about-claude/pricing",
    }),
    rate({
      id: "kimi-k3",
      vendor: "moonshot",
      label: "Kimi K3",
      currency: "CNY",
      routes: ["kimi-k3","k3","k3-256k"],
      aliases: ["k3","k3-256k","k3-agent","kimi-k3-agent"],
      input: 20,
      cacheRead: 2,
      cacheWrite: 20,
      output: 100,
      note: "Kimi 官方 API 的 K3 价格；默认 5 分钟缓存写入。Code 套餐额度倍率不计入。",
      source: "https://platform.kimi.com/",
    }),
    rate({
      id: "kimi-k2.7-code",
      vendor: "moonshot",
      label: "Kimi K2.7 Code",
      currency: "CNY",
      aliases: ["k2.7-code"],
      input: 6.5,
      cacheRead: 1.3,
      output: 27,
      verifiedAsOf: "2026-10",
      pricingStatus: "last_known",
      note: "官方首页 2026-10 搜索索引留存价；当前首页已不列 K2。kimi-for-coding 仅在 2026-09-11 前按此身份估算。",
      source: "https://platform.kimi.com/",
    }),
    rate({
      id: "kimi-k2.6",
      vendor: "moonshot",
      label: "Kimi K2.6",
      currency: "CNY",
      aliases: ["k2.6"],
      input: 6.5,
      cacheRead: 1.1,
      output: 27,
      verifiedAsOf: "2026-10",
      pricingStatus: "last_known",
      note: "官方首页 2026-10 搜索索引留存价；当前首页已不列 K2。",
      source: "https://platform.kimi.com/",
    }),
    rate({
      id: "deepseek-flash",
      vendor: "deepseek",
      label: "DeepSeek V4.1 Flash",
      currency: "CNY",
      routes: ["deepseek-flash","deepseek-v4-flash","deepseek-v4-flash-vision-exp"],
      aliases: ["deepseek-v4.1-flash","deepseek-v4-flash","deepseek-v4-flash-vision-exp","v4.1-flash","v4-flash"],
      input: 1,
      cacheRead: 0.02,
      output: 4,
      peakTimezone: "Asia/Shanghai",
      peak: {"input":2,"cacheRead":0.04,"output":8},
      note: "原厂 Flash API 参考价；工作日北京时间 9–12、14–18 为高峰，周末及中国法定节假日为空闲。无请求时间时按空闲参考价。",
      source: "https://api-docs.deepseek.com/zh-cn/quick_start/pricing/",
    }),
    rate({
      id: "deepseek-v4-pro",
      vendor: "deepseek",
      label: "DeepSeek V4 Pro",
      routes: ["deepseek-v4-pro"],
      aliases: ["deepseek-v4-pro", "v4-pro"],
      currency: "CNY",
      peakTimezone: "Asia/Shanghai",
      input: 4.5,
      cacheRead: 0.15,
      cacheWrite: null,
      output: 13.5,
      peak: { input: 9, cacheRead: 0.3, output: 27 },
      note: "官方价表仍列为 V4-Pro-0813，按 Pro 峰谷价估算。",
      source: "https://api-docs.deepseek.com/zh-cn/quick_start/pricing/",
    }),
    rate({
      id: "grok-4.6",
      vendor: "xai",
      label: "Grok 4.6",
      routes: ["grok-4.6"],
      aliases: ["grok-4.6", "grok-4.6-build", "grok-4-6"],
      input: 2,
      cacheRead: 0.5,
      cacheWrite: null,
      output: 6,
      longContext: { threshold: 200000, input: 4, cacheRead: 1, output: 12 },
      note: "提示达到 200K 后整单按长上下文价。日账本无法还原单次提示长度，估算用标准价。",
      source: "https://docs.x.ai/developers/pricing",
    }),
    rate({
      id: "grok-4.5",
      vendor: "xai",
      label: "Grok 4.5",
      routes: ["grok-4.5"],
      aliases: ["grok-4.5", "grok-4-5"],
      input: 2,
      cacheRead: 0.3,
      cacheWrite: null,
      output: 6,
      longContext: { threshold: 200000, input: 4, cacheRead: 0.6, output: 12 },
      source: "https://docs.x.ai/developers/pricing",
    }),
    rate({
      id: "grok-4.3",
      vendor: "xai",
      label: "Grok 4.3",
      routes: ["grok-4.3"],
      aliases: ["grok-4.3", "grok-4-3", "grok-4-1-fast-reasoning", "grok-4-1-fast-non-reasoning", "grok-4-fast-reasoning", "grok-4-fast-non-reasoning", "grok-4-0709", "grok-code-fast-1", "grok-3"],
      input: 1.25,
      cacheRead: 0.2,
      cacheWrite: null,
      output: 2.5,
      longContext: { threshold: 200000, input: 2.5, cacheRead: 0.4, output: 5 },
      note: "2026-05-15 下线的一组旧路由目前由 Grok 4.3 提供服务。",
      source: "https://docs.x.ai/developers/pricing",
    }),
    rate({
      id: "grok-build-0.1",
      vendor: "xai",
      label: "Grok Build 0.1",
      routes: ["grok-build-0.1"],
      aliases: ["grok-build-0.1"],
      input: 1,
      cacheRead: 0.2,
      cacheWrite: null,
      output: 2,
      longContext: { threshold: 200000, input: 2, cacheRead: 0.4, output: 4 },
      source: "https://docs.x.ai/developers/pricing",
    }),
    rate({
      id: "gemini-3.1-pro",
      vendor: "google",
      label: "Gemini 3.1 Pro",
      routes: ["gemini-3.1-pro-preview"],
      aliases: ["gemini-3.1-pro-preview","gemini-3-1-pro"],
      input: 2,
      cacheRead: 0.2,
      output: 12,
      longContext: {"threshold":200000,"input":4,"cacheRead":0.4,"output":18},
      note: "Google API 标准上下文参考价；输入超过 200K 时采用长上下文价。",
      source: "https://ai.google.dev/gemini-api/docs/pricing",
    }),
    rate({
      id: "gemini-3.8-flash",
      vendor: "google",
      label: "Gemini 3.8 Flash",
      routes: ["gemini-3.8-flash"],
      aliases: ["gemini-3.8-flash", "gemini-3-8-flash"],
      input: 0.75,
      cacheRead: 0.075,
      cacheWrite: null,
      output: 3.75,
      note: "Google API 截至 2026-12-31 的公开优惠价。",
      source: "https://ai.google.dev/gemini-api/docs/pricing",
    }),
    rate({
      id: "muse-spark-1.3",
      vendor: "meta",
      label: "Meta Muse Spark 1.3",
      aliases: ["muse-spark-1-3"],
      input: 1.25,
      cacheRead: 0.15,
      output: 4.25,
      source: "https://dev.meta.ai/docs/pricing-rate-limits",
    }),
    rate({
      id: "gpt-6.2-astra",
      verifiedAsOf: PRICE_AS_OF,
      vendor: "openai",
      label: "GPT-6.2 Astra",
      input: 8,
      cacheRead: 0.4,
      cacheWrite: 10,
      cacheWriteLong: 20,
      output: 40,
      longContext: {"threshold":272000,"input":16,"cacheRead":0.8,"cacheWrite":20,"output":60},
      note: "Standard API、≤272K 输入；默认 30 分钟缓存写入。日汇总无法还原速度档位、单次上下文长度和缓存 TTL。",
      source: "https://developers.openai.com/api/docs/pricing",
    }),
    rate({
      id: "gpt-6.2-sol",
      verifiedAsOf: PRICE_AS_OF,
      vendor: "openai",
      label: "GPT-6.2 Sol",
      input: 2,
      cacheRead: 0.1,
      cacheWrite: 2.5,
      cacheWriteLong: 5,
      output: 10,
      longContext: {"threshold":272000,"input":4,"cacheRead":0.2,"cacheWrite":5,"output":15},
      note: "Standard API、≤272K 输入；默认 30 分钟缓存写入。日汇总无法还原速度档位、单次上下文长度和缓存 TTL。",
      source: "https://developers.openai.com/api/docs/pricing",
    }),
    rate({
      id: "gpt-6.1-terra",
      verifiedAsOf: PRICE_AS_OF,
      vendor: "openai",
      label: "GPT-6.1 Terra",
      input: 1,
      cacheRead: 0.05,
      cacheWrite: 1.25,
      cacheWriteLong: 2.5,
      output: 5,
      longContext: {"threshold":272000,"input":2,"cacheRead":0.1,"cacheWrite":2.5,"output":7.5},
      note: "Standard API、≤272K 输入；默认 30 分钟缓存写入。日汇总无法还原速度档位、单次上下文长度和缓存 TTL。",
      source: "https://developers.openai.com/api/docs/pricing",
    }),
    rate({
      id: "claude-fable-5.2",
      vendor: "anthropic",
      label: "Claude Fable 5.2",
      aliases: ["claude-fable-5-2"],
      input: 8,
      cacheRead: 0.2,
      cacheWrite: 10,
      cacheWriteLong: 16,
      output: 40,
      note: "官方 API 标准价；默认 5 分钟缓存写入，1 小时写入单独列示。",
      source: "https://platform.claude.com/docs/en/about-claude/pricing",
    }),
    rate({
      id: "claude-sonnet-5.5",
      vendor: "anthropic",
      label: "Claude Sonnet 5.5",
      aliases: ["claude-sonnet-5-5"],
      input: 2,
      cacheRead: 0.1,
      cacheWrite: 2.5,
      cacheWriteLong: 4,
      output: 10,
      note: "官方 API 标准价；默认 5 分钟缓存写入，1 小时写入单独列示。",
      source: "https://platform.claude.com/docs/en/about-claude/pricing",
    }),
    rate({
      id: "claude-haiku-5.5",
      vendor: "anthropic",
      label: "Claude Haiku 5.5",
      aliases: ["claude-haiku-5-5"],
      input: 0.1,
      cacheRead: 0.01,
      cacheWrite: 0.125,
      cacheWriteLong: 0.2,
      output: 0.5,
      longContext: {"threshold":100000,"input":0.5,"cacheRead":0.05,"cacheWrite":0.625,"output":2.5},
      note: "官方 API 标准价；默认 5 分钟缓存写入，1 小时写入单独列示。",
      source: "https://platform.claude.com/docs/en/about-claude/pricing",
    }),
    rate({
      id: "claude-opus-4.8",
      vendor: "anthropic",
      label: "Claude Opus 4.8",
      aliases: ["claude-opus-4-8"],
      input: 5,
      cacheRead: 0.5,
      cacheWrite: 6.25,
      cacheWriteLong: 10,
      output: 25,
      note: "官方 API 标准价；默认 5 分钟缓存写入，1 小时写入单独列示。",
      source: "https://platform.claude.com/docs/en/about-claude/pricing",
    }),
    rate({
      id: "claude-sonnet-4.6",
      vendor: "anthropic",
      label: "Claude Sonnet 4.6",
      aliases: ["claude-sonnet-4-6"],
      input: 3,
      cacheRead: 0.3,
      cacheWrite: 3.75,
      cacheWriteLong: 6,
      output: 15,
      note: "官方 API 标准价；默认 5 分钟缓存写入，1 小时写入单独列示。",
      source: "https://platform.claude.com/docs/en/about-claude/pricing",
    }),
    rate({
      id: "kimi-k3.1-pro",
      vendor: "moonshot",
      label: "Kimi K3.1 Pro",
      currency: "CNY",
      aliases: ["k3.1-pro"],
      input: 13,
      cacheRead: 1.3,
      cacheWrite: 13,
      output: 68,
      note: "官方 API 公开价；默认缓存 TTL。Code 套餐额度倍率不计入。",
      source: "https://platform.kimi.com/",
    }),
    rate({
      id: "kimi-k3.1-pro-highspeed",
      vendor: "moonshot",
      label: "Kimi K3.1 Pro Highspeed",
      currency: "CNY",
      aliases: ["k3.1-pro-highspeed"],
      input: 26,
      cacheRead: 1.3,
      cacheWrite: 26,
      output: 136,
      note: "官方 API 公开价；默认缓存 TTL。Code 套餐额度倍率不计入。",
      source: "https://platform.kimi.com/",
    }),
  ]);

  // Explicit model identity mappings; actual providers and logged names stay intact.
  const REFERENCE_MODELS = Object.freeze({
    "deepseek-v4-1-flash-260910": "deepseek-flash",
    "deepseek-v4-pro-260425": "deepseek-v4-pro",
    "deepseek-v4-pro-ga-260813": "deepseek-v4-pro",
    "deepseek-v4-1-flash-261017": "deepseek-flash",
    "glm-5-3-flash-260828": "glm-5.3-flash",
    "cursor-grok-4.5": "grok-4.5",
    "cursor-grok-4.5-high": "grok-4.5",
    "cursor-grok-4-5": "grok-4.5",
  });

  const ROUTES = Object.freeze([
    Object.freeze({
      id: "ark-official-reference",
      provider: "opencode",
      providers: Object.freeze(["opencode", "deepseek-harness"]),
      kind: "reference",
      route: "deepseek-v4-1-flash-260910 / deepseek-v4-pro-ga-260813 / deepseek-v4-pro-260425 / glm-5-3-flash-260828",
      destinations: Object.freeze(["deepseek-flash", "deepseek-v4-pro", "glm-5.3-flash"]),
      note: "OpenCode 与 DSH 保留方舟原始路由，费用按对应模型厂商的官方 API 参考价折算。",
      source: "https://docs.volcengine.com/docs/ark/model-release-announcement?lang=zh",
    }),
    Object.freeze({
      id: "cursor-auto-smart",
      provider: "cursor",
      route: "auto-smart",
      destinations: Object.freeze(["gpt-5.5", "claude-opus-5", "grok-4.5", "claude-fable-5-1"]),
      note: "Cursor Router 按 Cost、Balance 或 Intelligence 模式选择模型，并按实际路由模型计费。Teams 与 Enterprise 的第三方模型另收 Cursor Token Rate。",
      source: "https://prod.cursor.com/help/models-and-usage/available-models",
    }),
    Object.freeze({
      id: "kimi-thinking-fallback",
      provider: "kimi",
      route: "k3 / k3-256k / kimi-for-coding",
      destinations: Object.freeze(["kimi-k2.8-preview"]),
      note: "当前 K3 / K2.7 Code 关闭 Thinking 时转到 K2.8 Preview；该版本无已核实公开 API 单价，保留待核价。",
      source: "https://www.kimi.com/code/docs/kimi-code/models.html",
    }),
    Object.freeze({
      id: "deepseek-flash-legacy-routes",
      provider: "deepseek-harness",
      route: "deepseek-v4-flash / deepseek-v4-flash-vision-exp",
      destinations: Object.freeze(["deepseek-flash"]),
      note: "旧 Flash 路由由 V4.1 Flash 提供服务；Pro 保持独立路由和价格。",
      source: "https://api-docs.deepseek.com/zh-cn/quick_start/pricing/",
    }),
  ]);

  const MATCHERS = RATES.flatMap((entry) => {
    const aliases = unique([entry.id, ...(entry.aliases || [])]);
    return aliases.map((alias) => ({ alias, rate: entry, length: alias.length }));
  }).sort((a, b) => b.length - a.length);

  function rate(entry) {
    return Object.freeze({
      id: entry.id,
      vendor: entry.vendor,
      label: entry.label,
      currency: entry.currency || "USD",
      peakTimezone: entry.peakTimezone || null,
      routes: Object.freeze([...(entry.routes || [entry.id])]),
      aliases: Object.freeze([...(entry.aliases || [])]),
      input: entry.input,
      cacheRead: entry.cacheRead ?? null,
      cacheWrite: entry.cacheWrite ?? null,
      cacheWriteLong: entry.cacheWriteLong ?? null,
      output: entry.output,
      verifiedAsOf: entry.verifiedAsOf || PRIOR_PRICE_CHECK,
      pricingStatus: entry.pricingStatus || "verified",
      peak: entry.peak ? Object.freeze({ ...entry.peak }) : null,
      longContext: entry.longContext ? Object.freeze({ ...entry.longContext }) : null,
      redirect: entry.redirect ? Object.freeze({ ...entry.redirect }) : null,
      note: entry.note || null,
      source: entry.source,
    });
  }

  function unique(values) {
    return [...new Set(values.filter(Boolean))];
  }

  function numberOrZero(value) {
    const number = Number(value);
    return Number.isFinite(number) && number > 0 ? number : 0;
  }

  function stripDisplayPrefix(value) {
    return String(value || "").replace(/^[^\n]+ · /, "");
  }

  function normalizeModelName(name) {
    let value = stripDisplayPrefix(name).trim().toLowerCase().replace(/_/g, "-");
    value = value.replace(/\\/g, "/");
    const parts = value.split("/").filter(Boolean);
    while (parts.length > 1 && VENDOR_PREFIXES.has(parts[0])) {
      parts.shift();
    }
    return parts.join("-");
  }

  function matchRate(modelName, billingProvider, options = {}) {
    const route = stripDisplayPrefix(modelName).trim().toLowerCase().replace(/_/g, "-").replace(/\\/g, "/");
    const model = route.includes("/") ? route.slice(route.lastIndexOf("/") + 1) : route;
    // This stable Code route changed its underlying model. A current name cannot
    // establish a historic identity without a date; never guess K2.8's API price.
    if (model === "kimi-for-coding") {
      const date = String(options.date || options.at || "").slice(0, 10);
      return date && date < "2026-09-11" ? RATES.find((entry) => entry.id === "kimi-k2.7-code") : null;
    }
    const reference = REFERENCE_MODELS[model];
    if (reference) return RATES.find((entry) => entry.id === reference) || null;
    // Exact identities work regardless of source, gifts, or third-party charges.
    // Substring matching previously priced GPT-6.2 Astra as GPT-6 Astra.
    return MATCHERS.find((entry) => entry.alias === model)?.rate || null;
  }

  function usageParts(usage) {
    const input = numberOrZero(usage?.inputTokens);
    const cacheRead = numberOrZero(usage?.cacheReadTokens ?? usage?.cachedInputTokens);
    const cacheWrite = numberOrZero(usage?.cacheCreationTokens);
    const reportedOutput = numberOrZero(usage?.outputTokens);
    const reasoning = numberOrZero(usage?.reasoningOutputTokens);
    const explicit = numberOrZero(usage?.totalTokens);
    const subtotal = input + cacheRead + cacheWrite + reportedOutput;
    // OpenCode and Grok split output into answer and reasoning. Codex, DSH and
    // Grok Build already include reasoning in output. Prefer explicit schema
    // metadata, then require exact component conservation to identify the split.
    const extraReasoning = usage?.outputIncludesReasoning === false ? reasoning
      : usage?.outputIncludesReasoning === true ? 0
        : reasoning > 0 && explicit >= subtotal && explicit <= subtotal + reasoning
          ? explicit - subtotal : 0;
    const output = reportedOutput + extraReasoning;
    const tokens = explicit || input + cacheRead + cacheWrite + output;
    return { input, cacheRead, cacheWrite, output, tokens };
  }

  function rateAmount(rateEntry, field) {
    const value = rateEntry?.[field];
    return Number.isFinite(Number(value)) ? Number(value) : 0;
  }

  function clockInZone(date, timeZone) {
    const formatter = new Intl.DateTimeFormat("en-US", {
      timeZone,
      weekday: "short",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    });
    const parts = Object.fromEntries(formatter.formatToParts(date).map((part) => [part.type, part.value]));
    return {
      weekday: parts.weekday,
      date: `${parts.year}-${parts.month}-${parts.day}`,
      minutes: Number(parts.hour) * 60 + Number(parts.minute),
    };
  }

  // 2026 State Council holiday schedule; weekend make-up workdays remain
  // off-peak because DeepSeek explicitly says weekends are off-peak.
  const CN_HOLIDAY_RANGES = Object.freeze([
    ["2026-01-01", "2026-01-03"], ["2026-02-15", "2026-02-23"],
    ["2026-04-04", "2026-04-06"], ["2026-05-01", "2026-05-05"],
    ["2026-06-19", "2026-06-21"], ["2026-09-25", "2026-09-27"],
    ["2026-10-01", "2026-10-07"],
  ]);

  function isPeakAt(value, timeZone = "Asia/Shanghai") {
    const date = value instanceof Date ? value : new Date(value);
    if (Number.isNaN(date.getTime())) return false;
    const clock = clockInZone(date, timeZone);
    if (clock.weekday === "Sat" || clock.weekday === "Sun") return false;
    if (CN_HOLIDAY_RANGES.some(([start, end]) => clock.date >= start && clock.date <= end)) return false;
    return (clock.minutes >= 9 * 60 && clock.minutes < 12 * 60)
      || (clock.minutes >= 14 * 60 && clock.minutes < 18 * 60);
  }

  function toUsd(amount, currency) {
    if (currency === "CNY") return Number(amount || 0) / CNY_PER_USD;
    return Number(amount || 0);
  }

  function pricedRate(rateEntry, at) {
    if (!rateEntry) return null;
    const instant = at == null ? new Date() : at instanceof Date ? at : new Date(at);
    const redirectActive = rateEntry.redirect
      && !Number.isNaN(instant.getTime())
      && instant.getTime() >= new Date(rateEntry.redirect.effectiveAt).getTime();
    const routed = redirectActive
      ? RATES.find((entry) => entry.id === rateEntry.redirect.targetId) || rateEntry
      : rateEntry;
    const peak = routed.peak && at != null && isPeakAt(at, routed.peakTimezone || "Asia/Shanghai");
    if (!peak) {
      return { ...routed, routedFrom: redirectActive ? rateEntry.id : null, window: "off_peak" };
    }
    return {
      ...routed,
      input: routed.peak.input,
      cacheRead: routed.peak.cacheRead ?? routed.cacheRead,
      cacheWrite: routed.peak.cacheWrite ?? routed.cacheWrite,
      output: routed.peak.output,
      routedFrom: redirectActive ? rateEntry.id : null,
      window: "peak",
    };
  }

  function estimateUsageCost(usage, modelName = usage?.modelName || usage?.name, options = {}) {
    const parts = usageParts(usage);
    const matched = matchRate(modelName, usage?.billingProvider, { ...options, date: options.date || usage?.date });
    const name = String(modelName || usage?.modelName || usage?.name || "unknown-model");
    if (!matched) {
      return {
        modelName: name,
        rate: null,
        amount: 0,
        currency: "USD",
        usd: 0,
        window: "off_peak",
        matched: false,
        assumptions: ["unknown_model_or_public_api_price"],
        ...parts,
      };
    }

    const buckets = validReferenceUsage(usage?.referenceUsage, parts);
    if (buckets && matched.peak) {
      const results = buckets.map((bucket) => priceParts(usageParts(bucket), {
        ...matched, ...(bucket.window === "peak" ? matched.peak : {}), window: bucket.window,
      }));
      const amount = results.reduce((sum, item) => sum + item, 0);
      return { modelName: name, rate: matched, amount, currency: matched.currency,
        usd: toUsd(amount, matched.currency), window: "time_buckets", matched: true,
        assumptions: [], ...parts };
    }
    const active = pricedRate(matched, options.at);
    const assumptions = [];
    if (active.peak && options.at == null) assumptions.push("off_peak_without_request_time");
    if (active.longContext) assumptions.push("standard_context_without_request_lengths");
    if (active.cacheWrite != null && parts.cacheWrite) assumptions.push("default_cache_write_ttl");
    if (active.cacheWrite == null && parts.cacheWrite) assumptions.push("cache_write_as_uncached_input");
    if (active.pricingStatus === "last_known") assumptions.push("last_known_manufacturer_api_price");
    const amount = priceParts(parts, active);
    const currency = active.currency || "USD";

    return {
      modelName: name, rate: active, amount, currency, usd: toUsd(amount, currency),
      window: active.window, matched: true, assumptions, ...parts,
    };
  }

  function validReferenceUsage(buckets, parts) {
    if (!Array.isArray(buckets) || !buckets.length
      || buckets.some((bucket) => !["peak", "off_peak"].includes(bucket?.window))) return null;
    const totals = buckets.map(usageParts).reduce((sum, bucket) => {
      for (const field of ["input", "cacheRead", "cacheWrite", "output"]) sum[field] += bucket[field];
      return sum;
    }, { input: 0, cacheRead: 0, cacheWrite: 0, output: 0 });
    return Object.keys(totals).every((field) => totals[field] === parts[field]) ? buckets : null;
  }

  function priceParts(parts, active) {
    const cacheReadRate = active.cacheRead == null ? active.input : active.cacheRead;
    const cacheWriteRate = active.cacheWrite == null ? active.input : active.cacheWrite;
    return (
      (parts.input * rateAmount(active, "input") +
        parts.cacheRead * Number(cacheReadRate || 0) +
        parts.cacheWrite * Number(cacheWriteRate || 0) +
        parts.output * rateAmount(active, "output")) /
      TOKEN_SCALE);
  }

  function listDayModels(day) {
    if (day?.models && typeof day.models === "object" && !Array.isArray(day.models)) {
      return Object.entries(day.models).map(([name, usage]) => ({
        modelName: name,
        ...usage,
      }));
    }
    if (Array.isArray(day?.modelBreakdowns)) return day.modelBreakdowns;
    return [];
  }

  function estimateDayCost(day) {
    const models = listDayModels(day);
    const details = models.map((model) => estimateUsageCost(model, model.modelName || model.name, { date: day?.date }));
    const matchedTokens = details.reduce((sum, item) => sum + (item.matched ? item.tokens : 0), 0);
    const unmatchedTokens = details.length
      ? details.reduce((sum, item) => sum + (item.matched ? 0 : item.tokens), 0) : usageParts(day).tokens;
    const currencies = new Set(details.filter((item) => item.matched).map((item) => item.currency));
    const currency = currencies.size === 1 ? [...currencies][0] : "USD";
    const usd = details.reduce((sum, item) => sum + item.usd, 0);
    return {
      amount: currency === "CNY" ? usd * CNY_PER_USD : usd,
      currency, usd, matched: matchedTokens > 0,
      timed: details.some((item) => item.window === "time_buckets"),
      matchedTokens, unmatchedTokens, fallback: false, models: details,
      assumptions: unique(details.flatMap((item) => item.assumptions || [])),
    };
  }

  function estimateDaysCost(days) {
    const list = Array.isArray(days) ? days : [];
    return list.reduce((sum, day) => sum + estimateDayCost(day).usd, 0);
  }

  function estimatePeriodCost(days) {
    const list = Array.isArray(days) ? days : [];
    if (!list.length) return { amount: 0, currency: "USD", usd: 0 };
    const first = estimateDayCost(list[0]);
    const homogeneous = list.every((day) => estimateDayCost(day).currency === first.currency);
    const usd = estimateDaysCost(list);
    if (!homogeneous) return { amount: usd, currency: "USD", usd };
    return {
      amount: list.reduce((sum, day) => sum + estimateDayCost(day).amount, 0),
      currency: first.currency,
      usd,
    };
  }

  function collectModelCosts(days) {
    const totals = new Map();
    for (const day of Array.isArray(days) ? days : []) {
      const estimated = estimateDayCost(day);
      if (estimated.models.length) {
        for (const model of estimated.models) {
          const prev = totals.get(model.modelName) || {
            name: model.modelName,
            total: 0,
            usd: 0,
            amount: 0,
            currency: "USD",
            matched: false,
            rate: null,
          };
          prev.total += model.tokens;
          prev.usd += model.usd;
          prev.amount += model.amount || model.usd;
          prev.currency = model.currency || prev.currency;
          prev.matched = prev.matched || model.matched;
          prev.rate = prev.rate || model.rate;
          totals.set(model.modelName, prev);
        }
        continue;
      }

      const name = "unknown-model";
      const parts = usageParts(day);
      const prev = totals.get(name) || {
        name,
        total: 0,
        usd: 0,
        amount: 0,
        currency: "USD",
        matched: false,
        rate: null,
      };
      prev.total += parts.tokens;
      totals.set(name, prev);
    }

    return [...totals.values()].sort((a, b) => b.total - a.total);
  }

  function formatRateLabel(entry) {
    if (!entry) return "无公开单价";
    const currency = entry.currency || "USD";
    const cache = entry.cacheRead == null ? "—" : formatListedRate(entry.cacheRead, currency);
    return `${formatListedRate(entry.input, currency)} / ${cache} / ${formatListedRate(entry.output, currency)}`;
  }

  function trimNumber(value) {
    const number = Number(value);
    if (!Number.isFinite(number)) return "0";
    return String(Number(number.toFixed(4)));
  }

  function formatUsdRate(value) {
    return formatListedRate(value, "USD");
  }

  function formatListedRate(value, currency = "USD") {
    if (value == null || !Number.isFinite(Number(value))) return "—";
    return `${currency === "CNY" ? "¥" : "$"}${trimNumber(value)}`;
  }

  const VENDOR_LABELS = Object.freeze({
    zhipu: "智谱",
    volcengine: "火山方舟",
    openai: "OpenAI",
    anthropic: "Anthropic",
    moonshot: "Moonshot",
    deepseek: "DeepSeek",
    xai: "xAI",
    cursor: "Cursor",
    google: "Google",
    meta: "Meta",
  });

  const PROVIDER_VENDORS = Object.freeze({
    codex: Object.freeze(["openai"]),
    claude: Object.freeze(["anthropic"]),
    cursor: Object.freeze(["cursor", "openai", "anthropic", "xai", "google", "meta"]),
    kimi: Object.freeze(["moonshot"]),
    "deepseek-harness": Object.freeze(["deepseek"]),
    grok: Object.freeze(["xai", "cursor"]),
    "grok-build": Object.freeze(["xai", "cursor"]),
  });

  function vendorLabel(vendor) {
    return VENDOR_LABELS[vendor] || vendor;
  }

  function ratesForProvider(providerId, days = []) {
    const vendors = PROVIDER_VENDORS[providerId];
    if (!vendors) return [...RATES];
    const allowed = new Set(vendors);
    const used = usedRateIds(days);
    return RATES.filter((entry) => used.has(entry.id) || allowed.has(entry.vendor)
      && (!["grok", "grok-build"].includes(providerId)
        || entry.vendor !== "cursor" || entry.id.startsWith("cursor-grok-")));
  }

  function routesForProvider(providerId) {
    if (!providerId || providerId === "overview") return [...ROUTES];
    return ROUTES.filter((entry) => entry.provider === providerId || entry.providers?.includes(providerId));
  }

  function usedRateIds(days) {
    return new Set(
      collectModelCosts(days)
        .map((model) => model.rate?.id)
        .filter(Boolean)
    );
  }

  function roundUsd(value) {
    return Math.round((Number(value) || 0) * 1e6) / 1e6;
  }

  function annotateSnapshot(snapshot) {
    const days = Array.isArray(snapshot?.daily) ? snapshot.daily : [];
    const annotatedDays = days.map((day) => {
      const estimated = estimateDayCost(day);
      return {
        ...day,
        estimatedCostUSD: roundUsd(estimated.usd),
        unpricedTokens: estimated.unmatchedTokens,
        pricingAssumptions: estimated.assumptions,
        estimatedCostCNY: estimated.currency === "CNY" ? roundUsd(estimated.amount) : undefined,
      };
    });
    const period = estimatePeriodCost(days);
    const models = collectModelCosts(days).map((model) => ({
      name: model.name,
      usd: roundUsd(model.usd),
      amount: roundUsd(model.amount || model.usd),
      currency: model.currency || "USD",
      rate: model.rate?.id || null,
    }));
    return {
      ...snapshot,
      daily: annotatedDays,
      totals: {
        ...(snapshot?.totals || {}),
        estimatedCostUSD: roundUsd(period.usd),
        estimatedCostCNY: period.currency === "CNY" ? roundUsd(period.amount) : snapshot?.totals?.estimatedCostCNY,
      },
      billing: {
        asOf: PRICE_AS_OF,
        policy: "current_manufacturer_public_api",
        currency: period.currency,
        estimatedCostUSD: roundUsd(period.usd),
        estimatedCostCNY: period.currency === "CNY" ? roundUsd(period.amount) : null,
        timedBilling: days.some((day) => estimateDayCost(day).timed),
        assumptions: unique(annotatedDays.flatMap((day) => day.pricingAssumptions)),
        models,
      },
    };
  }

  function catalog() {
    return {
      asOf: PRICE_AS_OF,
      currency: CURRENCY,
      unit: "currency_per_million_tokens",
      policy: "current_manufacturer_public_api",
      exchangeRate: { cnyPerUsd: CNY_PER_USD, kind: "fixed_reference", note: "沿用项目固定换算比例，非实时汇率。" },
      gaps: PRICING_GAPS.map((entry) => ({ ...entry })),
      note: "按模型厂商官方 API 参考价从 Token 构成估算。赠送额度和第三方路由采用同一参考价；未知型号保留 Token 并待核价。各型号按标注币种计算，跨币种汇总时换算。",
      referenceModels: { ...REFERENCE_MODELS },
      rates: RATES.map((entry) => ({
        id: entry.id,
        vendor: entry.vendor,
        vendorLabel: vendorLabel(entry.vendor),
        label: entry.label,
        currency: entry.currency,
        routes: [...entry.routes],
        aliases: [...entry.aliases],
        input: entry.input,
        cacheRead: entry.cacheRead,
        cacheWrite: entry.cacheWrite,
        output: entry.output,
        cacheWriteLong: entry.cacheWriteLong,
        verifiedAsOf: entry.verifiedAsOf,
        pricingStatus: entry.pricingStatus,
        peak: entry.peak ? { ...entry.peak } : null,
        longContext: entry.longContext ? { ...entry.longContext } : null,
        redirect: entry.redirect ? { ...entry.redirect } : null,
        note: entry.note,
        source: entry.source,
      })),
      routes: ROUTES.map((entry) => ({
        ...entry,
        destinations: [...entry.destinations],
      })),
    };
  }

  return {
    PRICE_AS_OF,
    CURRENCY,
    TOKEN_SCALE,
    CNY_PER_USD,
    RATES,
    ROUTES,
    VENDOR_LABELS,
    PROVIDER_VENDORS,
    catalog,
    vendorLabel,
    ratesForProvider,
    routesForProvider,
    usedRateIds,
    annotateSnapshot,
    normalizeModelName,
    matchRate,
    isPeakAt,
    usageParts,
    listDayModels,
    estimateUsageCost,
    estimateDayCost,
    estimateDaysCost,
    estimatePeriodCost,
    collectModelCosts,
    formatRateLabel,
    formatUsdRate,
    formatListedRate,
    toUsd,
  };
});
