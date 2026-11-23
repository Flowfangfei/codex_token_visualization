# OpenCode 与 DSH 参考计价

用量记录保留完整的 `provider/model` 路由。费用按模型厂商官方 API 参考价折算，付费调用、赠送额度和第三方路由采用同一参考价。

OpenCode 自定义服务商名称通过本地 `usage-logs/opencode-billing-routes.json` 配置；也可用 `OPENCODE_BILLING_ROUTES_PATH` 指定配置文件：

```json
{"providers":{"example-ark-alias":"volcengine"}}
```

DSH 使用 `usage-logs/deepseek-harness-config.json` 中的 `billingProviders` 匹配价格。会话目录内的所有渠道均可入账。上述配置文件均留在 Git 之外。

方舟版本通过明确的映射匹配官方参考价卡：

| 原始模型路由 | 官方参考价卡 |
| --- | --- |
| `deepseek-v4-1-flash-260910` | `deepseek-flash`（DeepSeek V4.1 Flash） |
| `deepseek-v4-pro-260425` | `deepseek-v4-pro`（DeepSeek V4 Pro） |
| `deepseek-v4-pro-ga-260813` | `deepseek-v4-pro`（DeepSeek V4 Pro 0813） |
| `glm-5-3-flash-260828` | `glm-5.3-flash`（GLM-5.3-Flash） |

映射保留日志中的原始版本，不修改工具的模型配置，也不追溯重建服务商内部的实际转发。版本名称依据[方舟模型说明](https://docs.volcengine.com/docs/ark/model-release-announcement?lang=zh)核对；参考单价见 [DeepSeek 官方价格](https://api-docs.deepseek.com/zh-cn/quick_start/pricing/)与[智谱官方价格](https://bigmodel.cn/pricing)。GLM-5.3-Flash 的标准参考价为每百万 Token：输入 ¥0.8、缓存读取 ¥0.23、输出 ¥2.8。

DSH 的 DeepSeek 参考费用按每条请求的北京时间区分高峰和空闲时段，导出时按模型保留 `referenceUsage` Token 桶，展示时用原厂价卡重算。旧账本缺少 Token 时段桶时，与只有日汇总的 OpenCode 一样采用空闲参考价并标注假设；旧 `timedBilling` 和实扣金额不能替代这些 Token 桶。人民币与美元汇总时先换算币种。未知版本保留 Token 并显示“待核价”，记录中的实际扣款金额不混入参考费用。价卡核对日期、路由与来源限制见[计价来源](pricing-sources.md)。
