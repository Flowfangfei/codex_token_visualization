# 原厂 API 参考计价与来源

2026-12-02 复核 Codex 模型。其余来源的核对日期见价卡。实现见 [web/billing.js](../web/billing.js)。

账本按模型原厂公开 API 单价重估 Token 用量。赠送额度、订阅内用量和第三方服务商都使用同一价卡；日志中的实扣金额、Cursor 附加费、会员额度倍率不参与计算。这里展示的是当前价卡下的参考价值，不是历次真实账单，也不重建历史价格变更。原始路由、Token 和实扣字段留在本机账本中。

## 已核对来源

以下金额均为每百万 Token，按“普通输入 / 缓存读取 / 默认 TTL 缓存写入 / 输出”排列。`—` 表示厂商未单列该项；实现对这种单独记录的缓存写入按普通输入估算，并保留假设标记。

| 原厂 | 公开来源 | 本次核对结果与适用范围 |
| --- | --- | --- |
| OpenAI | [API Pricing](https://developers.openai.com/api/docs/pricing) | GPT-6.2 Astra：$8 / $0.40 / $10 / $40；6.2 Sol：$2 / $0.10 / $2.50 / $10；6.1 Terra：$1 / $0.05 / $1.25 / $5。6.1 Sol、6 Sol/Luna、6 Astra 与 5.6 系列也按同一表复核。均取 Standard、输入不超过 272K、30 分钟缓存写入价。 |
| Anthropic | [Claude API Pricing](https://platform.claude.com/docs/en/about-claude/pricing) | Fable 5.2：$8 / $0.20 / $10 / $40；Opus 5.5：$4 / $0.20 / $5 / $20；Sonnet 5.5：$2 / $0.10 / $2.50 / $10；Haiku 5.5：$0.10 / $0.01 / $0.125 / $0.50（输入不超过 100K）。默认 5 分钟写入。Sonnet 4.6 的 $3 / $0.30 / $3.75 / $15 与 Sonnet 5 分开。 |
| DeepSeek | [模型与价格](https://api-docs.deepseek.com/zh-cn/quick_start/pricing/) | Flash：¥1 / ¥0.02 / — / ¥4；V4 Pro：¥4.5 / ¥0.15 / — / ¥13.5。高峰为这些价的两倍。原厂表当前对应 Flash-1017 与 Pro-0813。 |
| 智谱 | [API 定价](https://docs.bigmodel.cn/cn/guide/start/pricing) | GLM-5.3：¥8 / ¥2 / — / ¥28；GLM-5.3-Flash：¥0.8 / ¥0.23 / — / ¥2.8。缓存存储目前限时免费；不沿用已结束的 Flash 折扣。 |
| Moonshot | [Kimi API 首页](https://platform.kimi.com/)、[推理计费](https://platform.kimi.com/docs/pricing/chat) | K3：¥20 / ¥2 / ¥20 / ¥100；K3.1 Pro：¥13 / ¥1.3 / ¥13 / ¥68；K3.1 Pro Highspeed：¥26 / ¥1.3 / ¥26 / ¥136。使用原厂 API 价，不乘 Code 会员额度倍率。 |
| xAI | [API Pricing](https://docs.x.ai/developers/pricing) | Grok 4.7、4.6：$2 / $0.50 / — / $6；4.5：$2 / $0.30 / — / $6；Build 0.1：$1 / $0.20 / — / $2。达到 200K 输入后有独立长上下文价；日汇总默认标准上下文。 |
| Google | [Gemini Developer API Pricing](https://aistudio.google.com/docs/pricing) | Gemini 3.8 Flash：$0.75 / $0.075 / — / $3.75；3.1 Pro 的短上下文为 $2 / $0.20 / — / $12。工具与缓存存储费用不在 Token 参考价值中。 |
| Meta | [Pricing and rate limits](https://dev.meta.ai/docs/pricing-rate-limits) | Muse Spark 1.3 Standard：$1.25 / $0.15 / — / $4.25；不采用 Contributor 折扣。 |

同一原厂来源还核对并收录了 Gemini 4 Carbon / Argon（$2 / $0.10 / — / $10）、Neon（$3 / $0.15 / — / $15）、Hydrogen（$1.50 / $0.075 / — / $7.50），以及 Meta Muse Wonder 1.0（$4 / $0.20 / — / $20）、Ember 1.0（$0.10 / $0.004 / — / $0.50，输入超过 200K 时三项均为三倍）和 GLM-5.3-FlashX（¥2 / ¥0.57 / — / ¥7）。

[GPT-5.6 Sol 官方模型页](https://developers.openai.com/api/docs/models/gpt-5.6-sol)目前列出 Standard 价为 $5 / $0.50 / $6.25 / $30。12 小时缓存写入为 $12.50。账本按当前参考价重估，保留原有 Token 记录。

Gemini 4 Carbon / Argon 优惠到 **2026-11-30**，官方公布 2026-12-01 起三项 Token 价格翻倍。Gemini 3.8 Flash 优惠到 **2026-12-31**，官方公布 2027-01-01 起三项 Token 价格翻倍。本项目价卡固定标注核对日期，后续更新须重新核对，不能把截止日前的优惠声明当成长期价格。

## 路由身份与待核价

匹配采用完整模型 ID 或明确列出的别名，不做子串或相似名称兜底。这样 `gpt-6.2-astra` 不会继承 `gpt-6-astra` 的价格，新版本、Fast 后缀和陌生日期版本也不会自动套用邻近价卡。

| 日志路由 | 参考身份或处理 | 证据 |
| --- | --- | --- |
| `deepseek-v4-pro-ga-260813` | `deepseek-v4-pro` 原厂参考卡 | [方舟模型列表](https://docs.volcengine.com/docs/ark/model-list?lang=en)列明完整版本 ID；[DeepSeek 价表](https://api-docs.deepseek.com/zh-cn/quick_start/pricing/)列明 Pro-0813。 |
| `deepseek-v4-1-flash-260910`、`deepseek-v4-1-flash-261017` | `deepseek-flash` 原厂参考卡 | 同一方舟列表确认版本；原厂 Flash 价表用于当前参考估算。保留原始版本，不声称第三方后台已升级。 |
| `deepseek-v4-pro-260425`、`glm-5-3-flash-260828` | 保留既有明确身份映射 | [方舟模型更新说明](https://docs.volcengine.com/docs/ark/model-release-announcement?lang=zh)。参考价来自模型原厂。 |
| `kimi-for-coding` | 2026-09-11 前、带日期的记录可匹配 K2.7 Code；此后或日期缺失时待核价 | [Kimi Code 最新动态](https://www.kimi.com/code/docs/kimi-code/whats-new.html)明确记载 9 月 11 日同一 ID 改为 K2.8 Preview；未核实 K2.8 的公开 API 单价。 |
| `kimi-for-coding-highspeed` | 待核价 | [Code 模型表](https://www.kimi.com/code/docs/kimi-code/models.html)说明为 K2.7 Code Highspeed，会员倍率不能证明独立 API 单价。 |
| `composer-2.5`、`composer-2.5-fast` | 待核价，不出现在 API 价卡中 | [Cursor 价格文档](https://cursor.com/docs/models-and-pricing)提供产品内用量价格，未核实公开原厂 API SKU。 |
| `grok-4.7-fast`、`cursor-grok-*-fast` | 待核价，不采用 Cursor Fast 价格 | xAI 公开 API 表没有对应 SKU；产品价格不能证明原厂 API 速度档位。普通明确的 `cursor-grok-4.5` 路由仍使用已建立的 Grok 4.5 身份。 |
| `auto-smart` 或其他动态路由 | 需日志提供实际模型；缺失则待核价 | Router 的候选列表不等于该条请求的模型身份。 |

K2.7 Code（¥6.5 / ¥1.3 / — / ¥27）与 K2.6（¥6.5 / ¥1.1 / — / ¥27）保留为 `last_known`，依据 2026 年 10 月抓取的原厂首页搜索索引。2026-11-23 首页已不列这两项，文档价格表正文提取为空，不能将其标为当日重新核实的现价。索引来源仍为 `platform.kimi.com`，没有使用第三方报价补齐。

## 日汇总的估算边界

DeepSeek 的逐请求导出保存每个模型的 `referenceUsage` Token 桶，按 `peak` 与 `off_peak` 分组。展示时由当前原厂卡重算这些 Token，不信任旧 `totalCost`。桶必须完整覆盖该模型的各类 Token；不完整的桶不参与时段计价。

旧日账本没有 Token 时段桶，OpenCode 也只有日汇总。这些记录按空闲价估算，返回 `off_peak_without_request_time`。旧 `timedBilling: true` 只说明旧导出行为，不能证明其中金额采用当前原厂价格。重新导出 DSH 后可获得 Token 时段桶；本次没有改写历史账本。

高峰按北京时间周一至周五 9:00–12:00、14:00–18:00，周末及中国法定节假日除外。2026 年节假日依据[国务院办公厅通知](https://www.beijing.gov.cn/cs/gncs/zcwj/202603/t20260327_4568275.html)；国庆 10 月 1–7 日均为空闲。其他年度的节假日表尚未录入，跨年更新需核对。

OpenCode 与 Grok 将回答和推理输出分别记录；Codex、DSH 和 Grok Build 的输出已包含推理。计价优先采用明确的 `outputIncludesReasoning` 标记，否则通过总 Token 与输入、缓存、输出分项的守恒关系计算尚未计入输出的推理部分。推理采用输出单价，不会对已经包含推理的输出重复计费。缺少总数和明确标记时，不凭服务商名称推测输出结构。

日汇总无法恢复单次上下文长度、API 服务速度、缓存 TTL、区域端点或工具调用数。长上下文模型按标准上下文估算，并返回 `standard_context_without_request_lengths`；缓存写入默认 TTL 返回 `default_cache_write_ttl`。不同币种按项目既有固定比例 `1 USD = 1.5 / 0.22 CNY` 汇总；该比例是参考换算，非实时汇率。

## 验证范围

`npm test` 覆盖原厂统一估价、未知相似版本、旧实扣金额排除、Kimi 日期分界、方舟 Pro-0813、国庆空闲计价、Token 桶重估及完整性，以及分离和已包含推理的输出结构。测试使用构造用量，测试中的账单金额不作为生产价格依据。本机实际账本的核对记录单独保留，不写入公开计价资料。
