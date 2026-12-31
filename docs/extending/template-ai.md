# 活动模板、助手和可选总结

[返回扩展入口](README.md)。模板给主办方一套可修改的起点。助手可以按权限查本场资料。总结只根据主办方刚写的笔记给一份待确认的草稿。这三件事分开配置。

## 增加一种活动起始配置

新建 `packages/schema/extensions/reading_hour/template.json`。这是只有一步的共读会。时间选「还没定」会保持报名中。要直接开始，在「不按时间办活动」中选「发布后立即开始，由我手动推进和结束」。建场后仍能改步骤、按钮、板块和开放范围。

```json
{
  "id": "reading_hour",
  "kind": "reading_hour",
  "order": 85,
  "name": "共读会",
  "creation": {
    "group": "reading_hour",
    "label": "共读会",
    "hint": "阅读、讨论",
    "example": "周末读一首诗",
    "order": 85,
    "mark": "circles",
    "colors": ["#4857dc", "#156b7b"]
  },
  "hint": "从一段自由共读开始，之后可加讨论或回顾。",
  "display": {
    "title": "共读会",
    "boards": "先不加现场板块",
    "prepare": "写好活动简介，说明要带哪本书。",
    "visibility": "成员能看名单，只有主办方能发帖，相册关闭。"
  },
  "setup": {
    "join": "open",
    "visibility": "members",
    "posting": "organizer",
    "album": false,
    "roster": "none",
    "needs_visibility": "members"
  },
  "initial": [],
  "lens": "casual",
  "matchGoals": ["找一本书的同好"],
  "facets": [],
  "phases": [
    {
      "id": "read",
      "label": "共读",
      "goal": "邀请对同一段文字感兴趣的人讨论",
      "period": "live",
      "layout": "workshop",
      "guide": {
        "headline": "读完后，说说最想分享的一句话",
        "steps": [],
        "button": { "label": "查看共读安排", "target": "info" },
        "focus": [],
        "via": "talk"
      }
    }
  ]
}
```

| 字段                           | 如何填写                                                                                                                                                                                                                                                                                                                                                       |
| ------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`、`kind`、`order`          | `id` 同目录。新活动类型用相同的 `kind`。同一类型想有第二套配置，换 `id`，`kind` 取已存在且 `id` 与 `kind` 相同的类型。`order` 是整数排序。全站只有一个 `default: true`，新增时不要写。                                                                                                                                                                         |
| `name`、`hint`、`display`      | 名称最多 32 字，提示最多 200 字。`display` 的 `title boards prepare visibility` 依次写建场卡片标题、预设板块、准备工作和可见范围，都要有文字。                                                                                                                                                                                                                 |
| `setup`                        | `join` 为 `open approval roster` 之一，分别代表谁都能来、我来审核、只限名单。`visibility` 控制名单可见范围，可选 `organizer members public`。`posting` 可选 `members organizer`，`album` 是布尔值。`roster` 可选 `none prefill admit`，分别表示不用名单、预填、核验入场。按学号核验时可加 `method: "student_code"`。`needs_visibility` 为 `members` 或 `private`。 |
| `initial`                      | 0–20 个起始板块，每项填 `kind`，可选 `links`。要连分场签到可写 `[{"kind":"schedule"},{"kind":"checkin","links":{"sessions":"schedule"}}]`。被连接的来源排在前面，必须声明提供对应资源。不要放旧式 `widget`。组队、作品、比赛都能单独开。                                                                                                                       |
| `lens`、`matchGoals`、`facets` | 画像提问方式用 `pro hackathon academic casual` 之一。找人目标最多 10 项，每项 1–40 字。额外资料项最多 10 项，不用就留空数组。                                                                                                                                                                                                                                  |
| `phases`                       | 1–12 步。每步 `id` 不重复，小写英文字母开头，后接小写字母、数字、下划线或短横线，总长最多 31。`label` 1–20 字，`goal` 1–60 字。`period` 用 `before live after` 表示活动前、中、后。`layout` 用 `welcome recruiting workshop showcase review` 之一。编号不能决定阶段行为。                                                                                      |
| `guide`                        | `headline` 1–40 字。`steps` 0–5 项，`button` 必填。小步和按钮各用 1–32 字 `label` 和入口 `target`。`focus` 最多 32 个已登记板块或小组件代号。`via` 指向 `discover talk team` 之一。                                                                                                                                                                            |
| 可选调整                       | 每步 `readOnlyFallback` 可给只读状态备用按钮。根级 `sessionsRequired` 要求分场签到核对日程，`evidenceByLayout` 调整找人依据，`omitCommercialIntent` 隐去商业意图。按需使用布尔值。`legacyNotes legacySteps replaceLegacyButton` 留给旧活动升级，不给新模板填。                                                                                                 |

首屏卡片由 `creation` 提供。用 `group` 组织一组变体，用 `label` 和 `hint` 展示类型和简短说明，`example` 作为示例，`colors` 是两个六位颜色值。图标 `mark` 可用 `circles cup screen columns cap plus`。不同模板共用一个首屏入口时，卡片和 `setup.join` 保持一致，给每份模板加不同的 `creation.variant` 和顶层 `order`，第二屏会按顺序让人选。需要参赛方式时可参考[比赛模板](../../packages/schema/extensions/hackathon/template.json)，不需要则省略。旧模板没有卡片时会沿用原名称。

`target` 可用已登记的入口代号，也可用 `profile recommend inbox connections announcement recap info registration materials members`。不要写网址或执行命令。`activity_id` 和 `focus_ids` 用于主办方在具体场次里选实例，新模板不绑某一场编号。

跑 `pnpm extensions:check` 后，可用 `pnpm --filter @jiaoji/schema test test/template-catalog.test.ts --maxWorkers=1` 检查每份模板能否保存。在 `/organizer/new` 找到「共读会」，检查「谁能来」默认是「谁都能来」。填完资料，预览后直接发布。到「现场」的「编辑活动步骤」加一步、调整顺序、保存，再看参加者主页。修改当前步骤先看影响提示。保存时核对时间，顺序变化不会改时间。删除后面的步骤不应删除板块或记录。要试切换，请先定下时间或选择手动推进，进入「现场」的「手动切换」，再选「指定步骤」。

## 让助手只读登记数

[交换书架](README.md)中的 `ai` 是一个完整示例，下表解释每个字段。无需助手时写 `[]`。一份通用登记说明最多声明一个工具。

| 键                                    | 例子和限制                                                                                                                                                               |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `capability`、`tool`                  | 两处都必须是 `activity.<本板块代号>`，如 `activity.book_swap`。不可借用现有工具、主办方或找人权限。                                                                      |
| `label`、`description`                | 1–28 字的开关名和 1–100 字的说明。说清能查什么和谁看得到。                                                                                                               |
| `read`                                | `totals` 只给有效提交数，动态投票可附各项票数。只有 `cardinality: "none"` 的图文页可用 `public` 读获准的正文。不要传答卷、联系方式、他人的草稿或仅给主办方看的报名答案。 |
| `audience`、`defaultEnabled`、`order` | 读者为 `member` 或 `organizer`。新增项默认关闭，明确写 `false`。`order` 为可选安全整数。外部窗口不提供助手工具。                                                         |

现有对话助手面向参加者。要在该助手里看见这个开关，用 `audience: "member"`。`organizer` 的声明不会让参加者助手多出工具。先确认板块已经开放，再到管理页「设置」→「活动助手」→「活动助手能读什么」，打开助手和该项，点「保存助手设置」。关闭该项后，工具清单和服务调用都要拒绝继续读取。每次查询仍按当前身份、活动和开放情况复核。

生成目录里的 `assistant-tools.json` 从板块说明产生，不能手改。对话或自主调工具必须通过 LibreChat，交给它的清单按本场设置收窄。服务不可用时保留手动操作，不能悄悄改走模型。离线的声明测试不能证明 LibreChat 已联通。

## 只让主办方按笔记起草总结

已有的示例代号是 `field_notes`，可在管理页「现场」找这项设置。下面用另一个代号演示说明格式。只有确实要增加第二种时才新建 `services/activity/src/modules/reading_notes/block.json`。不用另外写 `draft.json`，生成器会按代号生成 `prepare_summary`，名称不能和其他起草类型重复。

```json
{
  "kind": "reading_notes",
  "title": "共读小结",
  "label": "小结",
  "icon": "M5 3h14v18H5zM8 8h8M8 12h8M8 16h5",
  "description": "从主办方手写笔记中选一句原话，确认后自行复制。每场最多预留五十分。",
  "engine": "automation",
  "version": 1,
  "order": 210,
  "settings": [],
  "actions": {},
  "access": { "member": "不向参加者提供", "organizer": "手写笔记并核对总结，只有你能看到" },
  "provides": [],
  "needs": {},
  "home": { "detail": "仅主办方可用" },
  "pages": ["settings"],
  "notifications": [],
  "recommendation": [],
  "columns": [],
  "retention": { "period": "event", "erasure": "no_personal_data" },
  "ai": [],
  "automation": {
    "operation": "summary",
    "sources": ["organizer.notes"],
    "actor": "organizer",
    "audience": "organizer",
    "maximumFen": 50,
    "publish": "confirm"
  }
}
```

- `operation` 只提供 `summary`，`sources` 只收 `["organizer.notes"]`。输入来自这次手写的笔记，不读取活动简介、参加者、报名答案、画像或其他板块。只允许摘取一句完整原话，生成的 `summary` 最多 500 字。
- `actor` 和 `audience` 都固定为 `organizer`。只有本场仍有权限的主办方能在设置里启用、起草和查看。`publish` 固定为 `confirm`，核对后手动确认采用，再自行复制。没有自动发布、通知或替人操作。
- `maximumFen` 是每场该类功能的上限，整数 10–10000 分。示例 50 分，每次请求预留 10 分，最多容纳 5 次请求。一次起草若重试一次，合计预留 20 分。额度按场和种类累计，不能靠删掉实例再加来重置。预留金额不能当作模型实际账单。
- 缺少有效授权、设置变化、额度不足或服务不可用时停止起草。测试时不要实际花钱，使用虚构资料和已有模拟测试。`node --test scripts/extensions/isolation.test.mjs` 会验证来源、身份、费用下限和禁止自动发出等声明约束，实际限额与确认操作还需服务和页面联调。
