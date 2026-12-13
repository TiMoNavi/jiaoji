# 积木字典

由共享积木注册表生成。刷新命令见 [评测说明](../../../tools/eval-profile/README.md)。

## 封面 · `cover`

首屏：问候语、一句话定位、座右铭。一句话定位要让别人能复述你是做什么的，不是职位名称。

版式 `hero`、`compact`

- `headline` · `identity`
- `motto` · `style`
- `intro` · `identity`

## 关于我 · `about`

基本信息表、现在在做、标签。每一行信息是一条事实，可以分别设置可见范围。

版式 `table`、`cards`

- `value` · `identity`
- `position` · `now`
- `paragraphs[]` · `now`
- `tags[]` · `interest`
- `text` · `identity`
- `motto` · `style`

## 经历 · `experience`

一段工作或项目经历：组织、角色、做了什么、能提供的资源。resources 就是“能给”；数字必须带口径。

版式 `timeline`、`compact`、`cards`

- `organization` · `evidence`
- `title` · `evidence`
- `details[]` · `evidence`
- `resources` · `offer`

## 作品与案例 · `projects`

作品、合作案例或产品：标题、一句话、链接、技术栈、个人还是团队、阶段。

版式 `cards`、`case`、`product`、`list`

- `title` · `evidence`
- `note` · `evidence`
- `description` · `evidence`
- `stack[]` · `offer`

## 核心项目 · `featured`

最值得讲的一个项目：大图、数据、长描述。每个数字都要写明口径（basis）。

版式 `spotlight`、`split`

- `name` · `evidence`
- `position` · `evidence`
- `description` · `evidence`
- `stats[].value` · `evidence`
- `stats[].label` · `evidence`
- `resources` · `offer`

## 能给 · `offers`

明确列出“我能帮你什么”。每条都要挂在某段经历、作品或链接上（backedBy）。

版式 `list`、`chips`

- `title` · `offer`
- `description` · `offer`

## 本场想找 · `seeking`

本场想认识谁、想解决什么。要具体到可以行动，例如“找一位懂 ESP32 的队友，周六前组好队”。

版式 `list`、`cards`

- `title` · `seek`
- `detail` · `seek`

## 合作方式 · `collaboration`

Coffee Chat、播客、演讲……每种方式附一句说明。

版式 `cards`、`list`

- `title` · `offer`
- `description` · `offer`

## 兴趣 · `interests`

兴趣要有画面感：一句具体描述，最好挂外链（歌单、视频、书影音）或一张照片。

版式 `cards`、`list`

- `title` · `interest`
- `note` · `interest`
- `description` · `interest`
- `links[]` · `link`

## 照片墙 · `gallery`

生活照片：说明文字、裁剪焦点。他人入镜的照片需要本人确认。

版式 `row`、`grid`、`masonry`

- `caption` · `interest`

## 外链 · `links`

个人网站、公开社媒、GitHub。预览卡由链接抓取自动生成。邮箱、手机号不放这里。

版式 `previews`、`list`、`icons`

- `title` · `link`
- `href` · `link`

## 联系入口 · `contact`

按访问者权限显示联系渠道；没有权限时显示“想认识 TA”。渠道由联系方式服务提供，这里只放标题和话题。

版式 `panel`、`button`

本积木由界面设置，无事实数据。

## 文本 · `text`

一段 Markdown 子集文本（渲染前清洗，不允许 HTML）。

版式 `plain`、`callout`

- `markdown` · `none`

## 数据卡 · `stats`

一个大数字 + 一句说明。**每个数字必须写口径**（basis：时间范围、统计范围）；口径不明的数字不写。团队成果不写成个人成果。

版式 `strip`、`grid`

- `value` · `evidence`
- `label` · `evidence`

## 可以问我 · `ask_me`

3–5 个本人愿意聊的话题，适合线下破冰。写成问题，对方一看就知道怎么开口。

版式 `list`、`cards`、`cloud`

- `question` · `interest`
- `hint` · `interest`
- `topic` · `interest`

## 技能与工具 · `stack`

按类别分组的技能、工具或技术栈；熟练度只写本人认可的三档（在学 / 在用 / 擅长），不编造。

版式 `chips`、`levels`

- `group` · `offer`
- `items[].name` · `offer`

## 引言 · `quote`

本人喜欢、认同的一句话（可注明出处）。他人对本人的评价不用这个积木——那需要对方亲自撰写并同意公开（testimonials）。

版式 `pull`、`plain`

- `text` · `style`

## 我擅长的事 · `strengths`

3–5 个能力词，每个词一条事实（≤12 字，最多 5 条）。只写本人认下、并且经历里有依据的能力；不是技术熟练度（那是 stack），也不是性格（那是 traits）。第一条最大，放最拿得出手的。

版式 `cloud`、`chips`

- `word` · `evidence`

## 我的特点 · `traits`

3–5 个本人认下的特点词，每个词一条事实（≤12 字，最多 5 条）。写本人自己的说法，不由 AI 从言行里推断性格；和 strengths 的词不重复。

版式 `cloud`、`chips`

- `word` · `style`

## 教育经历 · `education`

学校、专业、学位和时间。同一段经历不要同时写进工作经历。

版式 `timeline`

- `school` · `evidence`
- `major` · `evidence`

## 奖项与证书 · `awards`

可核实的获奖和资格证书。参赛、听课不算奖项或证书；颁发方不明就不写。

版式 `list`

- `title` · `evidence`

## 语言 · `languages`

会的语言和水平，水平用本人的说法（母语、流利、工作可用……）。不由所在地或姓名推断。

版式 `list`

- `language` · `identity`

## 论文 · `publications`

可核实的论文：题目、刊物或会议、年份、本人是第几作者。链接只放本人提交的公开地址。

版式 `list`

- `title` · `evidence`

## 演讲与采访 · `talks`

可核实的演讲、播客、采访记录。同一场活动只写一次。

版式 `list`

- `title` · `evidence`

## 开源仓库 · `repos`

公开的代码仓库和本人在里面做了什么。团队仓库要写清本人的贡献，不写成个人作品。

版式 `list`

- `name` · `evidence`
- `contribution` · `evidence`

## 书影音 · `bookshelf`

书、电影、音乐等具体条目，加一句为什么。只写本人确认的，不凭兴趣猜。

版式 `list`

- `title` · `interest`
- `note` · `interest`

## 地点 · `places`

居住、到访或常去的地点，加一句话。不依据照片背景、IP 或工作地点补地点。

版式 `list`

- `name` · `interest`

## 这次来 · `purpose`

这一场活动本人为什么来、关心什么、想弄明白或体验什么，一两句本人口吻的话；可以带最多 3 个愿意聊的话题。写自己，不写“想找什么样的人”。

版式 `statement`

- `statement` · `now`
- `topics[]` · `interest`

示例中先写明作品归属、阶段和本人贡献，再填写能给。没有确认的团队结果或数字保持空缺。见 [工具调用示例](../examples/propose.md)。
