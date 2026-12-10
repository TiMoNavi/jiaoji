# apps/parser（Python）

文档解析（Docling / MarkItDown）和网页抓取（Crawl4AI），以内网 HTTP 服务的形式供 API 调用。**由任务 12 实现。**

- 不在 pnpm workspace 中；用 `uv` 管理依赖（`uv sync`、`uv run`）。
- 输入输出的数据结构以 `packages/schema/generated/` 中导出的 JSON Schema 为准。
- 遮蔽规则（手机号、邮箱、身份证号、微信号）见 docs/design/03-platform.md 第 5 节。
