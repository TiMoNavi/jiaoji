# 登记板块的字段和验证

[返回入口和完整 JSON](README.md)。这章适用于 `engine: "records"`。成员填写的内容放在 `collection.fields`，主办方设置的规则放在 `settings`。引擎负责页面、操作和导出，不用写网页或建表。

## 说明的每一项

| 字段                                  | 用法和边界                                                                                                                                          |
| ------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `kind`                                | 稳定代号，等于目录名。避开 `profile`、`home`、`more` 等平台入口名、已有板块名、`constructor`、`prototype` 和 `then`。                               |
| `title`、`label`、`description`       | 添加列表的名称、简短称呼各 1–30 字，介绍 1–100 字。同一场开两次，按各自的实例编号管理，可单独改名。                                                 |
| `icon`                                | 在 24 × 24 里画一条 SVG 路径，以 `M` 或 `m` 开头，最多 1000 字符。只放 `d` 的值。主办方可重新选图标。                                               |
| `engine`、`version`、`order`          | 本章用 `records`。说明版本从正整数 1 开始。`order` 用安全整数，小的排前面，同值按代号排。每场的入口顺序还能单独改。                                 |
| `settings`                            | 管理页设置的数组。下面列出通用引擎认识的项目。空数组也要写。                                                                                        |
| `actions`                             | 可填的表必须同时有 `submit`、`withdraw`，两项都写 `["member","organizer"]`。只读页为 `{}`。服务还会核对本场资格、本人、开放时间和设置版本。         |
| `access`                              | `member` 和 `organizer` 各写 1–120 字，告诉两类人谁能看什么、能做什么。这些文字不会授予权限。                                                       |
| `provides`、`needs`、`recommendation` | 分别填 `[]`、`{}`、`[]`。通用登记表不向其他板块提供记录，也不给找人提供素材。                                                                       |
| `home`                                | `detail` 写主页入口的操作提示，1–40 字。可选 `results` 写提交后的提示，`blocked` 写暂不能提交时的提示。状态、时间及可点的动作由引擎按当前成员生成。 |
| `pages`                               | 用 `["member","settings"]` 表示参加页和设置页。引擎按需加载页面，不接受 URL 或脚本。                                                                |
| `notifications`                       | `[]` 关闭，或 `["activity_update"]` 允许主办方请求一次开放提醒。没有自选收件人、正文、外链或定时发送功能。                                          |
| `columns`                             | CSV 表头，每列 1–40 字，不能重复或有首尾空格。`[]` 只看总数。明细导出顺序和授权见下文。                                                             |
| `retention`                           | 用 `period: "event"` 随本场清理。可写内容须用 `erasure: "remove"`，注销时删本人的记录。不收个人记录的只读页可用 `no_personal_data`。                |
| `ai`                                  | 默认 `[]`。要读合计或公开图文，可加一项[只读工具说明](template-ai.md)。                                                                             |
| `collection`                          | 每人可交几份、答案给谁看、有哪些题、如何导出。见下文。                                                                                              |

内置代码专用的 `integration`、`assistantBeforeOpening`、`reportSummary`、接线和特殊页面选项不要照搬。`native` 用于平台自己实现的特殊流程，`widget` 用于已有的广场等小组件。要交付浏览器程序看[隔离窗口](window.md)，要加自动起草看[可选总结](template-ai.md)。

## 设置和题目

设置的 `key` 不重名，写法与目录代号相同。`label` 最长 40 字，`control` 指控件。`required` 为布尔值，`min`、`max` 是数值边界，`hint` 是提示，`default` 表示默认值，`choices` 可描述可选值。通用页面只处理下表中的设置及选项，另加键、改变默认值或上限并不能扩展服务端的规则。`private: "omit"` 表示不把原始设置随管理配置公开，获准时从本人的页面数据取。内置列表另有 `empty_list`，登记表不用它。

| `key`                   | `control`   | 规则                                                                                          |
| ----------------------- | ----------- | --------------------------------------------------------------------------------------------- |
| `icon`                  | `choice`    | 主办方可用默认图标，也可选地点、星星、书签、对话或日历。                                      |
| `body`                  | `long_text` | 最多 3000 字，须加 `private: "omit"`。若 `required: true`，开放前须有正文。                   |
| `image`                 | `image`     | 须加 `private: "omit"`。用页面选本地图，处理后为不超过 96 KiB、宽高各不超过 1024 的 PNG。     |
| `questions`             | `items`     | 主办方自定问卷题目，须加 `private: "omit"`，对应下文 `"questions"`。                          |
| `options`               | `options`   | 主办方自定投票选项，须加 `private: "omit"`，对应下文 `"options"`。                            |
| `capacity`              | `number`    | 正整数 1–5000。按有效份数占名额，一人交多份占多份。留空时最多 5000 份，不能改到少于已占名额。 |
| `opens_at`、`closes_at` | `time`      | 可留空，两个都填时截止须晚于开放。在「保存时间」单独保存。到点以服务端时钟为准。              |
| `notify`                | `toggle`    | 默认 `false`。同时声明 `activity_update` 才有提醒开关。                                       |

`collection` 的三个必填项决定页面行为。

- `cardinality` 可选 `none`（只读）、`one`（每人一份，先撤回再改）或 `many`（每人多份）。同一个人重复提交完全相同的内容只留一份。
- `visibility` 用 `members` 让本场成员看登记内容，`self` 仅本人能看自己的答案，`totals` 隐去原答案。只在使用动态投票选项时才有每个选项的票数。所有可写登记表都能显示有效提交份数。
- `fields` 可以用固定题目数组，也可以用下面两种动态模式。只读时填 `[]`，配正文或配图。可写时至少一道题，最多 20 道。一次至少填写一项，不能夹带未声明的字段、联系方式或内部用户编号。

可选 `submitLabel`、`withdrawLabel` 各 1–20 字。可选 `exportFields` 是准许导出的字段编号，按 `columns` 顺序排列，不能重复或引用不存在的题。

每道固定题的 `id` 用小写字母开头，其后只用小写字母、数字、下划线，总长 1–30。`label` 最多 60 字，编号和标题都不能重复。`required` 省略时可跳过。`type` 用 `short`（120 字）、`long`（500 字）、`single`（单选）或 `multiple`（多选）。只有选择题填写 `choices`，给 2–20 个不重复的选项，每个 1–60 字，去掉首尾空格。多选传字符串数组，按选项顺序展示。

| 想收什么 | `fields`             | `cardinality` 和 `visibility` | `columns`                                                   |
| -------- | -------------------- | ----------------------------- | ----------------------------------------------------------- |
| 公开书目 | 快速示例的固定题     | `many`、`members`             | `["书名","交接地点"]`，`exportFields` 填 `["book","place"]` |
| 私密问卷 | 字符串 `"questions"` | `one`、`self`                 | `["题目","作答份数"]`，不要填 `exportFields`                |
| 匿名计票 | 字符串 `"options"`   | `one`、`totals`               | `["选项","票数"]`，不要填 `exportFields`                    |

对固定题，只有 `members` 可导出按份排列的内容。省略 `exportFields` 时，程序按完全相同的题目标题找列。表头不同会留下空格，建议显式列出编号。非公开内容只能导出每题作答数或每项票数。需要导出的明细请在活动结束后 30 天内下载。表名取说明的 `title`，同一类型的后续实例自动编号。避免和其他报表、「报名名单」「报名表」重名，表名不要以空格加正整数结尾。

## 验证刚才新加的书架

在工作树根目录跑过 `pnpm extensions:check` 后，把下面整段贴到 PowerShell。它使用本地生成的板块注册表，在内存中调用新板块的设置、通知请求条件、主页状态、提交、导出和注销清理。换了示例时改 `kind`、`values` 和预期导出顺序。测试用的两项输入对应书名和交接地点。

```powershell
@'
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { MODULES } from "./services/activity/src/registry.ts";
import { openingNotice } from "./services/activity/src/update-notice.ts";
const kind = "book_swap";
const mod = MODULES[kind];
const userId = randomUUID(), id = randomUUID();
const actor = { userId, role: "member", participant: true, onsite: false };
const config = mod.config.parse({ ...mod.defaultConfig(), capacity: 5, notify: true });
mod.validate(config, {});
const now = new Date(), admissions = new Map([[userId, randomUUID()]]);
const ctx = { activityId: id, actor, config, admissions, open: true, now, version: 1,
  state: mod.initialState() };
const row = { id, kind, kindVersion: mod.version, title: mod.title, open: true, config };
const members = new Map([[userId, "member"]]);
assert.equal(openingNotice({ open: false }, row, members, now)?.kind, "activity_update");
assert.equal(openingNotice({ open: true }, row, members, now), undefined);
const view = () => ({ ...row, data: mod.view(ctx) });
const card = () => mod.progress(view(), { now, ended: false });
assert.ok(card().actions.includes("submit"));
const input = { version: 1, expected_user_id: userId, commit_scope: view().data.commit_scope,
  values: { book: "Paper River", place: view().data.content.questions[1].choices[0] } };
const submit = mod.actions.submit;
const data = submit.input.parse(input);
submit.checkAvailability(ctx, data, false);
ctx.state = await submit.apply(ctx, data);
assert.equal(card().status, "completed");
const report = () => mod.report({ ...ctx, actor: { ...actor, role: "organizer" } });
assert.deepEqual((await report()).table.rows, [Object.values(input.values)]);
ctx.state = mod.forget(ctx.state, userId);
assert.equal(view().data.count, 0);
assert.deepEqual((await report()).table.rows, []);
console.log(kind, "OK");
'@ | node --import tsx --input-type=module
```

最后应显示 `book_swap OK`。这段直接测板块函数，不覆盖登录、持久化、通知投递或浏览器。下面两条现有回归用虚构数据覆盖共用服务和页面逻辑。第一条用独立的内存测试库。

```sh
pnpm --filter @jiaoji/activity test test/records.test.ts --maxWorkers=1
pnpm --filter @jiaoji/feature-activities test test/records.test.ts --maxWorkers=1
```

试做时再独立核对以下几项。

1. 打开同场两个同类实例，给它们不同名字。成员在一个实例提交，另一实例没有这条记录。后台「现在」应该在正常连接时约两秒内刷新。它通过同一条更新通道获知变化，再按当前权限重读。无需写新的轮询。
2. 在已发布的测试场，把已勾选提醒的关闭实例立即开放。通知请求交给平台，打开时再核对资格。每场每人十分钟内最多一次。保存已开放的设置、预约未来开放、草稿和已截止场景不补发。分别记录是否产生请求和是否真的到达测试收件箱。
3. 提交后正文、图片、题目和选项锁定，撤回全部后仍锁定。可以调时间、图标或名额。关闭后不能继续提交或撤回。再次入场不能拿旧表单修改过去的记录。
4. 在隔离的测试库核对注销。现有测试用 `conference(db)` 建虚构活动，用 `db.transaction(tx => eraseActivityData(tx, guest))` 模拟活动模块接到注销请求。确认这人的正文、动作记录和统计消失，另一位成员的数据保留。若只做了 `forget` 检查，要注明尚未核验完整注销流程，不能注销真实账号。
