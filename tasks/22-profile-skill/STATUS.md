# 22 · 画像 Skill、标杆画像与评测 · 进度

## 2026-12-18 · 经历字段调整

访谈不再收集单位，教育经历可省略校名。已同步积木字典与实验台。

> 由负责本任务的会话维护。每次停下前更新。任务书见 [README.md](README.md)。

## 状态

2026-12-11，访谈 Skill、四种镜头和六个标杆已实现，工具桩回归通过。真实服务联调及渲染验收待后续任务。

2026-12-11（分支 `claude/skill-refinement-3f8909`，未提交）：按产品方意见重写了 `SKILL.md`，并在独立的 LibreChat 实验台上接好 DeepSeek、Skill 和 8 个交互工具。

- **新版 SKILL.md**：按阶段组织（认识你 → 经历与价值 → 本场想找 → 兴趣与链接 → 看初稿 → 发布）。只写五条带原因的正面原则：先看已有的再问；只问会改变页面的问题；提问时带上猜测的答案（选项卡）；分清本人说的和 AI 推断的；写进去的内容交给画布和卡片展示，不在聊天里复述。没有人设，也不规定语气；盖洛普不问。字段说明移到了工具描述里。
- **交互工具**：选项卡、“对 / 改一下 / 不要”确认卡、组件预览、阶段切换，加上上传和联系方式面板。AI 推断的内容在本人确认前不上页面、不计入清单。契约草案见 [ui-tools-draft.md](ui-tools-draft.md)，**还没改 `packages/schema`**。
- **实验台**：[infra/librechat/profile-lab/](../../infra/librechat/profile-lab/README.md)，LibreChat 在 3081，预览页在 3082。
- **试跑**：黑客松，虚构的嵌入式工程师“小周”，前后跑了两场完整对话（第二场：ab410e8e…，从开场到看初稿共 7 轮）。
  - 第一场只靠 Skill 里的说明，暴露出这些问题：选项说明被当成原话写进页面；定位候选把他想找队友做的事反写成他能给的；说了“点联系方式面板”却没打开；阶段直接跳到看初稿；问候说两遍。
  - 这些都改到了工具和前端上：选项带 `writes`，点选后用 `pick` 原样写入；`quote` 逐字核对；offer 角色的内容必须由本人点选或确认；阶段按写入自动推进；进入看初稿时自动放出预览和联系方式面板；工具调用前的文字由前端折叠。Skill 只改了几句“怎么做”的说明，删掉了一句没起作用的，没有加禁令。
  - 第二场里这几处都没有再出现：9 条全部生效，定位和三条“能给”都来自本人点选或确认。剩下的小问题：“负责”被理解成 `contribution: lead`；兴趣里多补了半句。原因和后续处理见 [ui-tools-draft.md](ui-tools-draft.md) 的“待定”。
  - 其他三种活动（学术、休闲、职业）还没跑。
- **去掉“本场想找”，换成“这次来”**（2026-12-11，产品方意见）：Skill 和实验台都已改成 `purpose` 积木，只写本人为什么来、关心什么。
  - 用学术论坛（虚构博士生“小林”）试跑了三次。第一次 AI 把“导师让我来的”原样写进了选项；补上“写兴趣，不写缘由”的写法后，选项都落到了他自己关心的事上。
  - 要正式采用，需要改 schema、02、06、09、标杆样例，并在 10-decisions 里记一笔。清单见 [ui-tools-draft.md](ui-tools-draft.md)。已记为决定 D22（[10-decisions](../../docs/design/10-decisions.md)），并在 00、20、21、23、41、42 的 STATUS 里留言；六个标杆样例由 22 自己改，还没动。

- **真人资料试跑**（2026-12-11）：从私有的黑客松报名数据里取了三位选手的报名表，联系方式已替换成占位符。资料和对话只留在本机临时目录，不进仓库。参与者按“有能力、讲得清楚、要求很高”的方式扮演，内容不对或表述不准就打回。
  - 做得好的：资料里的限定条件（“大约”“只在自己的 30 个任务上”“没做对比”）在经历里完整保留；本人指出的四处错误一次改对；拒绝“写厉害点”；他说“别再问以前的”就不再追问；他不想点卡片，就改在文字里给选项。
  - 暴露的问题和处理：
    - 模型在同一轮里自己 `confirm` 了本人还没看到的改写。已修：只有上过确认卡、并且本人之后回过话的条目才能确认。
    - 资料一次导入就把阶段推到了“兴趣与链接”。已修：资料导入不推进阶段。
    - 选项卡上同一句话显示两遍。已修：带 `writes` 的选项直接按页面样子显示。
    - 选项里有凑数的兜底项（“没什么特别目标”）。Skill 里补了出选项的做法：每个选项都要能指回具体依据。
    - 学术场合出现表情和玩笑。已修：活动档案里加了 `style`，并由 `profile_get_context` 返回；学术场景还没复测。
    - “冲奖金”被原样写进页面。Skill 里补了“对话是说给你听的，页面是给全场看的”这条原则；还没复测。
- **真人测试（2026-12-11，第二轮）**：测试者用自己的账号在实验台里试了一遍，反馈如下。
  - 已改：节奏可以一轮 2–5 个独立问题；问一个方向时顺带问别的方向；确认攒一批、一张卡 3–6 条；经历按模板写成“时间地点单位角色 + 2–3 条做了什么 + 核心资源”，资料里有的必须进草稿；资料读不出来时直接说，不假装读过；实验台的卡片不渲染，选项在正文里编号列出来。
  - **接上解析服务（2026-12-11）**：实验台新增 `lab-parser`（用 `apps/parser` 构建，基础镜像走 `mirror.gcr.io`）和 `lab-clamav`；凭据在 `.local/parser.env`。LibreChat 里新增两个工具：`material_list` 列出上传的文件，`material_read` 调解析服务读取正文，并在读取时把邮箱、手机号、微信号、证件号替换成占位符。合成 PDF 已端到端跑通，原值不返回。
    - 实验 LibreChat 的上传目录现在挂载到 `.local/uploads`，重建容器不会丢文件。之前上传的材料因为没有挂载已经丢了，需要重新上传。
    - Windows 上的 Docker Desktop 因为引擎无响应重启过一次，所有容器已经按原样启动。
  - **联系方式规则修订（2026-12-11，产品方决定）**：CLAUDE.md 原先写“联系方式永远不进模型”，已改为：画像访谈里模型可以看到联系方式（用来帮本人填写）；推荐链路（匹配卡、花名册、推荐理由、搜索索引）绝不读取。决定记录见 D23。实验台 LibreChat 的消息级 PII 过滤已经去掉，因为它会拦截 docx 的文字。
    - `material_read` 不再替换联系方式。页面正文里仍不写联系方式，由联系方式面板负责。
    - 已验证：docx 通过 LibreChat 上下文上传后，发消息不再被拦，模型读到了正文（测试用的是合成文件，含假邮箱和假手机号），联系方式没有写进页面。测试产生的合成文件已删除。
  - 没有修，需要决定：
    - **简历被拒（PII）**：实验台的 LibreChat 对附件内容触发了 `ContentFilterError: Submitted content contains a Email`，而不是替换成占位符。CLAUDE.md 要求联系方式先替换再给模型，这是附件链路的问题，要改的是材料处理（任务 12），不是 skill。
    - **PDF 读不出来**：实验台没有配 `RAG_API_URL`，也没有 PDF 解析器（容器里没有 pypdf / pdfplumber）。要解决需要接任务 12 的解析服务，或在实验容器里加一个解析工具。
  - 还没解决的：
    - 模型生成的选项文字本身也会添话：选项丢了数字的限定，还加上了“压缩、提速”这类原文没有的说法。好在本人看到的就是将写入的原文，能当场打回。
    - 他在文字里说“1 和 3 可以”时，模型没有用 `pick`，又发了一张确认卡，让他再点一次。
    - 模型说已经“改成人话”，实际限定还是挂在括号里。
    - 把队内分工写进了“能给”（确认卡拦住了）。
    - 语气偶尔说教，或者过度自责。
## 已完成

- 主 Skill 覆盖 P0–P7、回访增量、来源、敏感信息、测评与工具调用示例。积木字典从共享 schema 生成。
- 六个案例保存了 `profileData`、公开/本场/本人视图、匹配卡预期和评分要点。已阅读六份标杆的事实文案、证据与可见范围。
- [评测报告](../../benchmarks/REPORT.md) 验证清单、出处、联系人隐私探针和纠正修订。合成资料和 Amber 的授权职业节选用于私有评测。

## 进行中

- 任务 21、12、10 可联调后，用真实访谈与另一家模型裁判验证清单完成率 ≥ 90%、零编造和零泄露。当前评测为确定性预录，不计为模型质量验收。

## 阻塞与待决

- 任务 20 的正式积木渲染器待就绪，六份标杆的 manual/card 桌面、手机截图待补。

## 对其他任务的请求

- 00、21 请留意四个镜头配置已更新。学术 P1 使用已注册的 `projects` 承载论文；`publications` 注册后可视渲染能力迁移。
- 10 的 Skill 加载需保留 `references/` 和 `examples/`，模型只能读取当前镜头和所需参考。
- **画像变成页面的计划**见 [docs/design/12-profile-to-page.md](../../docs/design/12-profile-to-page.md)（2026-12-11），各任务要接的部分：
  - 00：注册 `purpose`，`collaboration` 加 `icon`，`profile.get_context` 加 `page_gaps`（第 0 步）。
  - 20：先做 `manual` / `card` 渲染和 `/dev/profile/[mock]`，再接实验台草稿（第 1、2 步）。
  - 12：文档内嵌图片提取、外链图片（GitHub 头像、预览图、首屏截图）、视觉服务选型、`material.list_images`（第 3 步）。
  - 21、23、14：按第 4、5 步等 20 的渲染器就绪。
  - 22：写“实验台草稿 → `profileData`”的适配器；Skill 里补“拿到图片后怎么问”和“页面缺口反馈”。

## 来自 20 的留言（2026-12-12，第二条）

- 新注册 8 个 P2 积木：`education`、`awards`、`languages`、`publications`、`talks`、`repos`、`bookshelf`、`places`（见 `packages/schema/CHANGELOG.md`）。Skill 的积木字典（`references/blocks.md`）已重新生成；学术镜头的论文可以改用 `publications`。

## 交接说明

- **来自 Docker 结构整理（2026-12-21，D56）**：`infra/librechat/profile-lab/compose.yaml` 和 `profile-trial/compose.yaml` 已删除。实验台改为 `pnpm infra --profile profile-lab up -d --wait`，容器名变成 `jiaoji-lab-librechat-1` 等；解析服务改名为 `parser`（实验台 `librechat.yaml` 已改成 `http://parser:4052`），凭据用 `infra/.env` 的 `MATERIAL_PARSER_TOKEN`。隔离试跑见 `infra/README.md`。
- 2026-12-18：头像更换由访谈发出带照片预览的确认卡，本人点击才会执行；Skill 说明照片理解边界、头像与 cover 的区别和工具调用规则。真实模型读图效果仍需在登录状态下实测。

- 从 [评测工具说明](../../tools/eval-profile/README.md) 复跑，更新样例时复核报告和期望视图。
- 20、23 可先用虚构标杆做渲染或演示。Amber 样例仅用于私有评测。
- 实验台的容器（`jiaoji-profile-lab-*`）在 Windows 的 Docker 主机上。本机经 SSH（`win-admin-host`，本机 42222 端口）连过去；通道断了，就既用不了 `docker`，也打不开 3081 和 3082。恢复后先把端口转发到本机，再按实验台 README 接着跑。
- 实验台的登录信息在 `infra/librechat/profile-lab/.local/login.json`（已忽略，不提交）。改了 SKILL.md 之后重跑 `seed.mjs` 即可。
- `references/` 和 `examples/` 暂时保留：新版 SKILL.md 不再引用它们，但 `tools/eval-profile` 还在读 `references/`。

## 留言 · 2026-12-12 · 来自任务 20：新增 4 个 P2 积木

任务 20 在 `packages/schema/src/blocks/p2.ts` 注册了 `stats`（数据卡）、`ask_me`（可以问我）、`stack`（技能与工具）、`quote`（引言），原有 P1 积木不变，详见 `packages/schema/CHANGELOG.md`。渲染已在 `packages/blocks` 实现，并有开发预览 `/dev/profile/blocks`。
- 请求任务 22：Skill 可在访谈里按需使用这 4 个积木（字段说明由 guide 生成）；`stats` 每个数字必须问清口径，`ask_me` 适合线下破冰场景。
- 2026-12-12（来自任务 20）：新增 P2 积木 `strengths`、`traits`，`ask_me` 增加可选 `topic` 与 `cloud` 变体，`BlockDefinition` 增加可选 `maxFacts`（写入时校验，词块类最多 5 条）。只增不改，详见 `packages/schema/CHANGELOG.md`。积木字典 `references/blocks.md` 已重新生成；写词块时一词一条事实（≤12 字），写 `ask_me` 时尽量带 `topic`；不要在页面上写“这场想认识”（D22）。
- 2026-12-12（来自任务 31）：`ui.*` 五个工具已在 API 里实现（`apps/api/src/mcp/ui.ts`，按现有契约，`ui.ask_choice` 一次一个问题），MCP 路径 `/mcp/ui`，运行时自带。你们扩展 `ui.ask_choice`（多问题、`writes`）或新增 `ui.confirm_facts` 等时，改契约和这个文件即可；没有改动 `packages/schema` 里的 ui 契约。

## 留言 · 2026-12-12 · 访谈工具已在 API 实现

`profile.get_context`、`profile.get_draft`、`profile.propose`（含 `pick`、`confirm`）和 `ui.ask`、`ui.confirm_facts`、`ui.show_preview`、`ui.set_stage` 已实现并挂在 `/mcp/profile`、`/mcp/ui`，工具名与 Skill、实验台一致，规则见 D52。Skill 已补写资料来源的写法（`src` 带 `materialId`，`quote` 逐字摘录）。LibreChat 侧：`prepare-runtime.mjs` 生成 `jiaoji-profile`、`jiaoji-material` 两个 MCP 服务；`JIAOJI_PROFILE_BUILDER=1` 时 `seed-runtime.mjs` 建「交集画像」Agent（见 `infra/librechat/README.md`）。**还没用真实 LibreChat 和 DeepSeek 跑过**，接手后先跑一遍真实访谈，看模型是否会：先看上下文再问、攒一批确认、`origin` 填对、不替本人确认。
