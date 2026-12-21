# 12 · 材料管线（文件、外链与 GitHub、照片与视觉） · 进度

> 由负责本任务的会话维护。每次停下前更新。任务书见 [README.md](README.md)。

## 状态

2026-12-11 已实现材料管线基础能力，等待阶段 B 合并与正式 API/身份组合。

## 已完成

- 私有 S3 桶签名直传，单文件 20 MB、每人 20 份。完成上传后校验长度、声明的 MIME 和 SHA-256，再由 BullMQ 调用解析器。
- ClamAV 文件扫描、PDF 页码与扫描页 OCR、Office 和网页文本解析。材料正文在入库前遮蔽，检测到的原值以绑定材料 ID 的 AES-256-GCM 单独加密。MCP 只返回分段和占位信息。
- 用户先登记外链，再由异步任务读取。抓取限制协议、DNS 解析地址、跳转和字节数，绑定经校验的 DNS 答案。已接入 GitHub 公开仓库与账号、Crossref DOI、arXiv、B 站及常见网站的 OG 预览、通用静态网页，提供 24 小时私有快照缓存。
- 照片重新编码成三个去除 EXIF 的 WebP 尺寸，统计正面脸数量。支持注入说明和审核服务，缺省审核状态为 `pending`。
- `pnpm check`、4 个材料测试和 2 个 Python 测试通过。用测试文本跑通 SeaweedFS 签名直传、Redis/BullMQ、真实 ClamAV、解析和 MCP 遮蔽读取。GitHub 的真实公开账户返回结构化数据。

## 进行中

- 需用已授权的 Amber PDF、扫描页 OCR 和实际视觉审核平台继续验收。当前使用合成文本和照片。
- GitHub 置顶仓库及近一年活动、OpenAlex 补充数据、通用站点的 JS 渲染仍待实现。静态网页通过安全代理读取正文。

## 阻塞与待决

- 本机网络默认把 GitHub 解析到保留地址段，抓取器会拒绝这类地址。真实 GitHub 验证使用单独核对的公网 DNS 答案。部署工作进程时应配置可返回真实公网地址的 DNS。
- 浏览器跨域直传时，S3 服务需配置允许应用来源请求的 CORS。同源反代可直接转发签名 POST。解析器和 ClamAV 启动条件见 [解析器 README](../../apps/parser/README.md)。

## 对其他任务的请求

- 10 将 `createMaterialTools(service)` 注册到 MCP 网关，使用委派后的所有者身份。消费 `material.status.changed` outbox 并转换 `material.updated` SSE。
- 11 通过 `githubIdentity(userId)` 提供已验证的 GitHub 登录名，并由认证模块向材料 API 返回用户 ID 和年龄段。

## 交接说明

- 2026-12-18 修复正式站上传仍指向预览 IP 的问题。切换域名时同步更新 API 的 `S3_UPLOAD_ENDPOINT` 为网站 HTTPS 地址（不含桶名），保留服务端内网 `S3_ENDPOINT`，重启 API。已用 Chromium 经正式站同源入口上传 PNG 和 JPEG，均返回 204，读回的大小、类型及 SHA-256 一致，测试对象已删除。

- 用 `createMaterialRuntime(db, env, githubIdentity?)` 初始化服务。将 `createMaterialModule(service, authenticate)` 注册到 API。认证回调接收 `Request`，返回 `{ userId, ageBand? }` 或 `null`。启动工作进程时设置 `MATERIAL_WORKER_ENABLED=1`。
- API 和 Worker 共用 `MATERIAL_PARSER_URL`、`MATERIAL_PARSER_TOKEN`、`MATERIAL_REDACTION_KEY`（64 位十六进制字符）、`REDIS_URL`、`DATABASE_URL`、`S3_ENDPOINT`、`S3_BUCKET`、`S3_ACCESS_KEY_ID`、`S3_SECRET_ACCESS_KEY`。可选 `S3_UPLOAD_ENDPOINT`、`MATERIAL_PROFILE_URL`、`GITHUB_API_TOKEN`、`MATERIAL_VISION_URL` 和 `MATERIAL_VISION_TOKEN`。
- 上传走 `POST /api/materials/uploads`，客户端把返回的 `upload.fields` 放进 multipart 表单，最后加上 `file`。传完后调用 `POST /api/materials/{id}/complete`。登记外链走 `POST /api/materials/links`。


## 2026-12-18 · 仓库和简历一起提交

签发上传表单只代表预留了材料记录。文件和图片在工作进程接手前只向上传者返回，不进入 material.list 和 profile.get_context。空白文档解析失败。用 Chromium 上传生成的测试 PDF，经同源存储、真实解析服务和隔离数据库，已通过 material.read 核实正文。


## 2026-12-18 · 访谈头像

画像访谈通过 `material.request_avatar` 发送 `ui.confirm_avatar` 预览，用户点击后才写入账号头像。照片描述不可用时仍可预览和更换。
