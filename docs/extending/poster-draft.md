# 用一份作品做讲者介绍和海报

[返回扩展入口](README.md)。想让讲者自己准备分享，可以把讲题当作作品名、分享概要当作作品简介。复用「项目看板」的投稿、署名、详情和权限。这样能多一种写法和画法，数据仍是一份作品。不能用这个办法新增讲者资料库，或直接读取日程里的讲者名单。

在 `packages/schema/extensions/talk_card/` 里只加下面两份说明。插画就是 `art` 里的图形。改代号时同时改目录和两处 `id`。`host` 保持 `project`，两处选择器分别选择，同名也不会互相切换。

## poster.json

```json
{
  "id": "talk_card",
  "host": "project",
  "name": "讲者介绍",
  "badge": "本场分享",
  "fields": {
    "organizer": "event_title",
    "title": "title",
    "subtitle": "tagline",
    "tags": "gaps",
    "body": ["summary", "progress"]
  },
  "info": { "layout": "people", "heading": "headcount" },
  "ticket": {
    "destination": "target",
    "scan": "扫码看分享",
    "meta": "location",
    "large": "exhibit",
    "size": 20,
    "spacing": 1
  },
  "art": [
    { "shape": "circle", "cx": 262, "cy": 124, "r": 58, "fill": "orb" },
    { "shape": "rect", "x": 247, "y": 86, "width": 30, "height": 51, "rx": 15, "fill": "#fff" },
    {
      "shape": "path",
      "d": "M236 120a26 26 0 0 0 52 0M262 146v16M249 162h26",
      "fill": "none",
      "stroke": "#fff",
      "strokeWidth": 5,
      "strokeLinecap": "round"
    }
  ]
}
```

## draft.json

```json
{
  "id": "talk_card",
  "host": "project",
  "title": "讲者介绍",
  "target": "submit_project",
  "sources": ["idea"],
  "fields": [
    {
      "key": "title",
      "label": "分享题目",
      "control": "line",
      "length": 40,
      "required": true,
      "policy": "suggest"
    },
    {
      "key": "tagline",
      "label": "一句话导读",
      "control": "line",
      "length": 80,
      "policy": "suggest"
    },
    {
      "key": "summary",
      "label": "分享概要",
      "control": "text",
      "length": 500,
      "policy": "suggest",
      "hint": "写清问题和方法，不代替讲者承诺结果。"
    },
    { "key": "progress", "label": "进展", "control": "text", "length": 200, "policy": "verbatim" }
  ],
  "questions": [
    { "key": "focus", "label": "先介绍什么", "options": ["面对的问题", "尝试过的方法"] }
  ],
  "next": "在自己的作品中预览海报，选择讲者介绍"
}
```

## 到哪里打开

1. 在根目录执行 `pnpm extensions:check`，然后按[快速开始](README.md)启动本地测试站。主办方到「现场」添加「项目看板」。将「提交单位」设为「个人」，不关联队伍。重新开放，确保未截止，活动已发布且有有效邀请码。
2. 已入场的测试成员打开活动主页，点「作品」进入刚添加的项目看板，点「提交作品」或「修改作品」。在「起草类型」选「讲者介绍」。只有同一宿主有多份说明时才会出现下拉框。看不到时先核对 `host` 和生成结果。
3. 用虚构内容试填，如“分享题目：纸桥的折法。分享概要：用折线改变纸桥承重。进展：目前只有纸面原型，尚未上线。”。只有在已获准的模型测试或模拟环境里才点「起草」，输入框按回车也会起草。未配置或失败时直接在下方手填。核对每一项的来源、否定词和事实，编辑或清空不想用的内容。点「填入表单」，此时尚未投稿。最后由本人点「提交作品」或「保存修改」。
4. 在自己的作品里决定是否署名，点「预览项目海报」→「海报样式」→「讲者介绍」。先留空背景看话筒插画。下载前再核对一次，点「下载图片」，检查 1080 × 1920 的 PNG。换本地背景后内置插画可能被替换。扫码回到这份作品，场外先走报名，撤回作品后无法继续查看。不能自填扫码地址。
5. 若改用 `event` 宿主，在建场表单 `/organizer/new/form` 点「采用文案」，发布后到管理页的「海报与二维码」选样式。若改用 `team` 宿主，走组队的「建立队伍」→「确认建队」→「预览团队海报」。团队起草只在新建队伍时出现。满员、停止招募或截止后不能再做招募海报。

## 海报能取什么

`name` 是选择器名称，最多 24 字。`badge` 是右上角短句，最多 6 字。`fields.organizer`、`title`、`subtitle` 分别取抬头、标题和短句，`body` 顺序取 1–3 个正文值，`tags` 只能取对应的列表。字段要用下表里的原名，没有任意对象路径、身份编号或外部请求。说明文字不得含尖括号、邮箱符号、网址或连续七位数字。

| `host`    | 可取的文字                                                                     | `tags`     | `info.layout` 和 `ticket.destination` |
| --------- | ------------------------------------------------------------------------------ | ---------- | ------------------------------------- |
| `event`   | `title subtitle organizer_name description date time place floor code details` | `keywords` | `columns`、`invite`                   |
| `team`    | `event_title name idea progress recruiting headcount vacancies deadline`       | `gaps`     | `people`、`target`                    |
| `project` | `event_title title tagline progress summary headcount exhibit location`        | `gaps`     | `people`、`target`                    |

- `info.layout` 为 `people` 时用 `heading` 指一个文字字段。只印本人已同意的署名，未同意者只算人数。不接受自行传入的姓名、头像或联系方式。海报不要把队伍成果归给某个人。
- `columns` 布局要正好两项，每项给短标签 `label`（最多 10 字）和主副字段 `main`、`sub`。例子是 `{"layout":"columns","columns":[{"label":"时间","main":"date","sub":"time"},{"label":"地点","main":"place","sub":"floor"}]}`。
- `ticket.scan` 是扫码提示，最多 12 字。`meta` 和 `large` 指说明和大字的字段，`size` 为 16–27，`spacing` 为 0–3。票根链接取自宿主，涉及个人资料和外链的文字会被过滤。
- `art` 接受 1–32 个图形，整张设计画布为 360 × 640。建议先在右上区域画，避免遮住标题。`shape` 用 `circle`（`cx cy r`）、`ellipse`（`cx cy rx ry`）、`rect`（`x y width height`，可加 `rx ry`）或 `path`（`d` 为 M/m 开头的路径，最多 1000 字符）。
- 坐标等数值在 −720 到 720 之间。`fill` 和 `stroke` 可用 `none orb peach aqua` 或三、六位十六进制色。可写 `strokeWidth`、`fillOpacity` 和 `strokeOpacity`（透明度 0–1）、`strokeDasharray`（数字、点、逗号或空格至多 40 字符）、`strokeLinecap`（`round square butt`）。`transform` 只接受 `rotate(角度 中心X 中心Y)` 这样的旋转。不嵌脚本、HTML 或远程图片。

## 起草能填什么

`title` 是起草类型名称，最多 24 字。`target` 固定为现有操作。`sources` 是允许参考的来源，必含 `idea`（本人输入 2–500 字），最多三种且不重复。允许参考不表示能照搬他人资料。`next` 最多 45 字，接在“保存后可”后面，只是提示。

| `host` 和 `target`           | 允许建议的字段及最大长度                                                                | 只能照原话或手填                                                 | 可再参考                                                                 |
| ---------------------------- | --------------------------------------------------------------------------------------- | ---------------------------------------------------------------- | ------------------------------------------------------------------------ |
| `event` → `prepare_event`    | `title` 40、`subtitle` 60、`description` 2000、`keywords` 43、`audience` 200、`kind` 32 | `starts_at ends_at` 各 50、`location` 80、`fee` 30、`capacity` 5 | 无。建场页仅采用建议文案，时间、地点、费用和名额手填。                   |
| `team` → `create_team`       | `name` 30、`idea` 200、`recruiting` 200                                                 | `progress` 200、`gaps` 247                                       | `own_publication` 须本人当次勾选且已有公开介绍，`event_brief` 为活动简介 |
| `project` → `submit_project` | `title` 40、`tagline` 80、`summary` 500                                                 | `progress` 200、`gaps` 247                                       | `linked_team` 只取获准的关联队伍文字                                     |

- `fields` 最多 16 项。`key` 不重复，`label` 最多 24 字，`length` 为正整数且不能超过表中上限，可选 `hint` 最多 90 字。团队必备 `name`，其余必备 `title`，设 `required: true`。名称用 `suggest` 才能自动得到建议。
- `policy` 用 `suggest` 允许起草文案，`verbatim` 只保留可核对的本人完整原话，`manual` 留给本人手填。`control` 用 `line` 单行、`text` 多行、`tags` 顿号分隔、`choice` 活动类型。不要申请分配功劳、虚构进展或把原型写成上线。
- `questions` 可为空数组，最多两个补问。每题的 `key` 唯一、`label` 最多 50 字、`options` 含 2–6 个不同的选项，每个最多 60 字。代号遵守[入口规则](README.md)。勾选只作为本次参考。
- 新说明通过 `POST /api/conversations/drafts/compose` 复用一次性起草流程。没有对话历史和工具，结果格式或内容未通过核对时最多重试一次。单次模型请求最多 18 秒，起草引擎整体 39 秒。用户可切回手填。连续对话或自行调工具必须走 LibreChat。

## 在本机免费核对新说明

跑完扩展检查后在根目录贴到 PowerShell。它取刚生成的两份说明，模拟一份候选，检查本人原话能采用、虚构进展被丢弃、二维码指向宿主，换宿主不能借用样式。不会调用模型或保存作品。改代号时替换 `talk_card`，改了字段映射也要同步改断言。

```powershell
@'
import assert from "node:assert/strict";
import { draftsFor } from "./packages/schema/src/creation-drafts.ts";
import { descriptionFor, posterModel } from "./packages/web-kit/src/poster/model.ts";
import { verifyCreation } from "./packages/server/src/creation-draft/verify.ts";
const id = "talk_card";
const spec = draftsFor("project").find(d => d.id === id);
assert.equal(spec.target, "submit_project");
const source = "Paper Garden";
const draft = verifyCreation(spec, source, { title: source, progress: "invented" });
assert.equal(draft.id, id);
assert.equal(draft.fields.find(f => f.key === "title").origin, "said");
assert.ok(!draft.fields.some(f => f.key === "progress"));
const data = { host: "project", values: { title: source }, lists: { gaps: [] },
  links: { target: "/example" } };
const poster = posterModel(data, descriptionFor(data.host, id));
assert.equal(poster.title, source);
assert.equal(poster.url, "/example");
assert.throws(() => descriptionFor("team", id));
console.log(id, "OK");
'@ | node --import tsx --input-type=module
```

最后应显示 `talk_card OK`。还可用下面的现有测试核对共用页面和起草逻辑。模拟候选不能代替真实模型、手机和电脑预览、下载原图或扫码验证。

```sh
pnpm --filter @jiaoji/web-kit test test/poster.test.ts test/creation-draft.test.tsx --maxWorkers=1
pnpm --filter @jiaoji/server test test/creation-draft.test.ts --maxWorkers=1
```
