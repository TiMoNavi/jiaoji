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

示例中先写明作品归属、阶段和本人贡献，再填写能给。没有确认的团队结果或数字保持空缺。见 [工具调用示例](../examples/propose.md)。
