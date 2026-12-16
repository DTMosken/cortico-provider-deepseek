<!-- Owner: index.ts, protocol/, pricing.ts, webui/client.ts, webui/server.ts, webui/schedule-panel.ts, webui/pricing-panel.ts, scripts/migrate-rmb-currency.mjs, package.json -->

# cortico-provider-deepseek

`cortico-provider-deepseek` 是 Cortico 的 DeepSeek 模型供应商扩展，使用 DeepSeek Responses API，提供峰谷计价与关闭、低、高、最大四档思考。

## 安装

要求 Cortico 0.2.13 或以上版本，模型供应商扩展 API 6。在 Cortico 仓库的 `extensions/` 目录安装：

```powershell
Set-Location "<Cortico 仓库路径>\extensions"
corepack pnpm add --ignore-workspace cortico-provider-deepseek
```

在 Cortico 控制台中新建 DeepSeek 端点，填写 API 密钥。默认模型为 `deepseek-flash`。

## 联网工具与图片输入

在 DeepSeek 端点的「联网工具」中可分别打开「联网搜索」和「阅读链接」，默认均关闭。保存后，`deepseek-flash` 可在普通文本回答中自行搜索，或阅读用户消息中的链接。现有函数工具也随请求发送。强制指定工具或要求 JSON 输出的请求沿用原工具配置。

搜索和抓取免收工具调用费，模型 token 按用量计费。见 [DeepSeek 联网工具](https://api-docs.deepseek.com/zh-cn/guides/web_tools/)。

在支持附件回退的 Cortico 上（已验证 0.2.21），模型服务拒收含图片的请求时，Cortico 会去掉图片重试一次，保留原有工具。适用于 HTTP 413 和非上下文超限的 HTTP 400。重试成功后，同一端点实例会记住被拒的附件。Cortico 0.2.13 没有这项回退能力。

## 成本与计价

插件为 `deepseek-flash` 提供人民币模块价目。“DeepSeek 官方价目”面板显示峰谷单价和当前计价档位。端点自定义报价在 Core 的报价编辑区设置，可按模型覆盖模块价目；未设置时使用模块价目。编辑后保存端点生效。

人民币报价使用 `CNY`。已有自定义报价中的 `RMB` 在读取和保存时转换为 `CNY`，单价保持不变。Cortico 的用量报告可按 `usage.rates.CNY` 换算这些费用。

控制台的 `zh-Hant` 使用中文回退文案；其他未提供翻译的语言使用英文。

| 每百万 tokens | 空闲时段 | 高峰时段 |
| --- | ---: | ---: |
| 输入，缓存命中 | ¥0.02 | ¥0.04 |
| 输入，缓存未命中 | ¥1 | ¥2 |
| 输出 | ¥4 | ¥8 |

默认高峰时段为北京时间周一至周五（不含例外日期）的 09:00–12:00、14:00–18:00。周末和例外日期全天为空闲时段。时间区间包含开始时刻，不包含结束时刻。

“当前计价时段”面板可调整两段高峰时间和例外日期；例外日期每行填写一个 `YYYY-MM-DD`。初始列表包含 2026 年中国法定节假日；后续年份需要按官方安排更新。保存后的时段设置用于新请求。

价格可能变化，发布的单价以 [DeepSeek 中文价格页](https://api-docs.deepseek.com/zh-cn/quick_start/pricing/) 为准。

## 迁移历史人民币费用

`scripts/migrate-rmb-currency.mjs` 处理指定的端点配置、含 `providers` 的部署配置和 `data/usage.jsonl`。它将自定义报价及历史费用快照的币种标签从 `RMB` 改为 `CNY`，保留金额、单价、用量、快照 ID 和时间。JSONL 中无法解析的行原样保留，并在输出的 `damagedLines` 中计数。

先预览需要迁移的文件：

```powershell
node scripts/migrate-rmb-currency.mjs "<部署路径>/data/usage.jsonl" "<端点路径>/config.json"
```

停止使用该费用账本的 bot 后，加 `--write` 写入：

```powershell
node scripts/migrate-rmb-currency.mjs --write "<部署路径>/data/usage.jsonl" "<端点路径>/config.json"
```

每个有改动的文件会先保存一份同目录备份，路径显示在输出的 `backup` 中。再次运行时，已转换的 `CNY` 不产生改动或新备份。迁移只处理传入的文件路径。

## 许可证与代码来源

项目采用 MIT License，详见 [LICENSE](LICENSE)。

部分代码源自 Phantivia 编写的 Cortico `src/providers/openai-responses-compat/`。新增和修改部分由 DTMosken 编写；LICENSE 保留上游版权声明。

## 开发

`pnpm install` 安装固定的 Cortico 0.2.13 开发依赖。`pnpm test`、`pnpm typecheck` 与 `pnpm build:webui` 使用这份依赖。扩展优先使用宿主的公共 Responses 传输模块，旧版宿主使用原有客户端入口。

在 Cortico 0.2.21 仓库根目录运行附件回退测试。脚本使用本机模拟端点，无需 API 密钥。

```powershell
node --import tsx --import ./src/extensions/runtime.ts --test ../cortico-provider-deepseek/tests/attachment-fallback.mjs
```

发布前从 Cortico 仓库运行 `pnpm describe:extension <本包目录>` 和 `pnpm check:extension <本包目录>`。协议、登录方式与输入能力通过 `describe.json` 提供给扩展市场；发布规则见 [AGENTS.md](AGENTS.md)，更新说明见 [CHANGELOG.md](CHANGELOG.md)。
