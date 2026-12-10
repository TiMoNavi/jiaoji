# 12 · 材料管线（文件、外链与 GitHub、照片与视觉）

> 阶段 B · 依赖：00（10 的视觉接口可以先用模拟实现）· 解锁：21、22、23 的真实材料

## 目标

用户交上来的任何材料，都能变成 AI 可以安全读取的正文和元数据：文档能解析，链接能抓取（GitHub 等走专用适配器），照片能处理并配上说明。同时提供 `material.*` MCP 工具。

## 必读

- [03 平台](../../docs/design/03-platform.md)：第 4、5、6 节
- [02 第 5 节：工具表](../../docs/design/02-skill-and-flow.md)
- [08 第 2.3 节](../../docs/design/08-data-model.md)

## 范围

1. **上传**：签名直传到对象存储的私有桶；ClamAV 扫描；类型和大小限制（单个文件 ≤ 20MB，每人最多 20 份）。
2. **文档解析**（`apps/parser`，Python）：Docling / MarkItDown 输出 Markdown 和页码；扫描件走 OCR；**遮蔽**手机号、邮箱、身份证号、微信号（原值加密后存入 `material_redactions`）；分段写入 `material_chunks`。
3. **外链读取**：
   - 规范化，去掉跟踪参数；
   - **SSRF 防护**：每次重定向后都重新检查目标地址；限制响应大小和超时；
   - 按 URL 共享的快照缓存；
   - **平台适配器**：**GitHub（官方 API：资料、置顶和高星仓库、README、语言分布）**、arXiv / Crossref / OpenAlex、B 站、通用网页（Crawl4AI）；其余平台只取 OG 元数据；
   - 封面图转存到自己的存储。
4. **链接归属验证**：GitHub OAuth 验证、反向链接验证（`verification` 字段）。
5. **照片**：去除 EXIF、转 webp、生成多种尺寸；调用 `vision.describe()` 生成说明、建议放入的积木和裁剪焦点；统计人脸数量（不做识别）；内容安全审核。
6. **MCP 工具**：`material.list`、`material.read`（分段读取）、`material.fetch_link(url, purpose)`、`material.describe_photo`。
7. **任务队列**：解析和抓取都是异步任务，完成后发出事件，由 10 转成 SSE 通知前端。

## 不做

上传按钮和材料卡片的界面（14 和 23）；从材料中提炼画像内容（Skill 的工作）。

## 负责的目录

`apps/parser/`、`apps/api/src/materials/`、`apps/worker/src/materials/`、`packages/db` 中材料相关的增量迁移。

## 验收

- 用 Amber 的材料（PDF、链接）跑通：上传 → 解析 → `material.read` 读到已遮蔽的正文。
- SSRF 测试集全部被拦截：内网地址、回环、`file://`，以及重定向到内网。
- GitHub 适配器对一个真实的公开账号返回结构化结果；遇到限流时有退避。
- 照片的 EXIF 中的 GPS 信息被去除（有测试验证）。
