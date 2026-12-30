# 做一个本机隔离小窗口

[返回扩展入口](README.md)。本例做一张「心愿便签」。参加者可以保存自己的愿望、换一句提示、再读或撤回。每个人只看得到自己的记录。窗口程序只负责返回一张文字卡片。保存和撤回必须用交集页面的确认区。

## 1. 只加两份文件

新建 `services/activity/src/modules/wish_note/`，只能放两个普通文件，不能放链接、测试、图片或隐藏文件。两份都用 UTF-8 无 BOM。外部小组件的 `engine` 是 `external`，`surface` 才是 `widget`。从「现场」添加。

### block.json

```json
{
  "kind": "wish_note",
  "title": "心愿便签",
  "label": "心愿",
  "description": "给下次见面留一句话。窗口只看活动名、自己的便签和页面样式。",
  "icon": "M5 3h14v12l-6 6H5zM13 21v-6h6M8 8h8",
  "engine": "external",
  "version": 1,
  "order": 190,
  "settings": [
    { "key": "opens_at", "label": "开放时间", "control": "time" },
    { "key": "closes_at", "label": "截止时间", "control": "time" }
  ],
  "actions": { "submit": ["member", "organizer"], "withdraw": ["member", "organizer"] },
  "access": { "member": "保存或撤回自己的心愿", "organizer": "核对本版权限与开放时间" },
  "provides": [],
  "needs": {},
  "home": { "detail": "写张便签", "results": "重读便签" },
  "pages": ["member", "settings"],
  "notifications": [],
  "recommendation": [],
  "columns": [],
  "retention": { "period": "event", "erasure": "remove" },
  "ai": [],
  "collection": {
    "cardinality": "one",
    "visibility": "self",
    "fields": [{ "id": "note", "label": "我的心愿", "type": "short", "required": true }],
    "submitLabel": "保存心愿",
    "withdrawLabel": "撤回心愿"
  },
  "external": {
    "protocol": 1,
    "surface": "widget",
    "permissions": ["event.title", "records.read", "records.write", "theme"]
  }
}
```

### window.txt

```js
const note = input.records?.[0]?.note;
const eventName = input.event?.title || "这场活动";
const prompts = ["下次见面想学会什么？", "希望和大家一起做成什么？"];
return {
  title: note ? "留给下次的心愿" : "给自己写句话",
  text: note && step % 2 === 0 ? note : eventName + " · " + prompts[step % 2],
  button: note ? (step % 2 === 0 ? "看看提示" : "重读心愿") : "换个提示",
};
```

这是普通 JavaScript 函数体，最多 64 KiB，不能含空字符。系统传入 `input` 和从 0 开始的 `step`。点窗口里的按钮只把 `step` 加一，再用相同输入绘制一次。每次绘制使用新的浏览器工作线程，不能依赖上次的变量。网站不在服务端执行这份文本。

输出必须是普通对象，`title` 必填 1–60 字，`text` 必填 1–500 字，`button` 可省略，填时 1–24 字。序列化后最多 4096 字符。窗口按纯文字显示，不能返回 HTML、链接字段或操作指令。单次绘制限 1200 毫秒，不支持等待网络或异步返回。

## 2. 在两个本机终端启动

先在工作树根目录跑 `pnpm extensions:check`。核对新目录中实际的权限和代码后再批准。默认没有获准版本。不要用通配符，不写环境文件或系统设置。以下假定测试主站用 `http://localhost:3000`，本机开发环境已配置好。

**终端 A** 只运行独立小站。最后一个参数是主站来源，端口必须与浏览器地址栏相同，不能带路径、查询串或末尾斜线。

```sh
node scripts/window/server.mjs http://localhost:3000
```

**终端 B** 用 PowerShell 为本次本机开发进程指定一个获准版本。换代号时改两处 `wish_note`。这里只批准该测试件，结束开发进程后恢复当前终端原来的变量。

```powershell
$entry = node --input-type=module -e "import {readBlocks,blocksRoot} from './scripts/extensions/catalog.mjs'; import {readWindow} from './scripts/extensions/isolation.mjs'; const b=readBlocks().find(x=>x.kind==='wish_note'); const d=readWindow(blocksRoot+'/'+b.kind,b).digest; console.log(b.kind+'@'+b.version+':'+d)"
if ($LASTEXITCODE -ne 0 -or $entry -notmatch '^wish_note@[1-9][0-9]*:[0-9a-f]{64}$') {
  throw 'Check the window description and version'
}
$prior = $env:JIAOJI_WINDOW_ALLOWLIST
try {
  $env:JIAOJI_WINDOW_ALLOWLIST = $entry
  pnpm dev
} finally {
  $env:JIAOJI_WINDOW_ALLOWLIST = $prior
}
```

主站若用 `localhost`，小站走 `127.0.0.1:4873`。主站若用 `127.0.0.1`，小站走 `localhost:4873`。只支持本机 HTTP、显式主站端口和不同主机名。已有测试站要让负责启动的人把批准项带给本次活动服务，单在另一个终端设变量不会改变已运行的进程。不要关他人的服务。

小站地址按 `/window/<代号>/<版本>/<摘要>` 生成。它只接收对应主机名上的无凭据 iframe 导航，直接把地址贴到浏览器得到 404 是正常现象。不能将主站改到 4873 或共用主站的登录信息。

## 3. 批准和撤销

1. **平台** 按 `代号@正整数版本:64位摘要` 核准。摘要由解析后的说明和统一换行的程序文本一起算出，使用上面的 `readWindow` 即可。多项用英文逗号分隔。按版本停用时从活动进程的批准名单移除对应项，确保更新生效。新请求会复核。
2. **主办方** 在已发布未结束的虚构场次中，从「现场」→「添加板块」选「心愿便签」。逐项阅读并勾选全部所需权限，点「同意并保存本版权限」，再「重新开放」。任何一项不能接受就不开放。点「撤销授权并关闭」可收回本场授权。
3. **已入场的成员** 从活动主页点「心愿」→「打开窗口」。若声明了昵称或头像，还要本人逐项自愿勾选，不勾也能打开。点「换个提示」，在窗口外的「我的提交」里填一句虚构愿望，点「下一步，核对内容」→「保存心愿」。重新打开核对自己的便签，切到另一位成员应看不到，再由本人撤回。
4. **更新** 时提高说明版本，重新检查、核准和加载主站与小站。改程序或说明后不要沿用旧摘要。已有提交的旧实例不会把数据交给新版，即便中途撤销过授权。给新版新加一个实例。

## 4. 只申请必要权限

通用字段见[登记规则](records.md)。`external` 必须恰有 `protocol: 1`、`surface`（`widget` 或 `block`）和非空、不重复的 `permissions`。这里只接受固定题目数组。不要借用动态问卷、助手、其他板块的资源、导出表或推荐。管理页支持时间与授权，另可选开放提醒。即使写了 `members`，窗口也拿不到别人的回答。需要个人便签时明确填 `self`。

| 权限                                       | 能得到什么                                                                                                                                              |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `event.title`、`event.time`、`event.phase` | 分别对应 `input.event` 里的 `title`、`time`、`phase`。每项最多 160 字。没有时间或处于步骤间隙时相应字段可能缺省。                                       |
| `self.nickname`、`self.avatar`             | 本次经本人同意才有 `input.self.nickname`（最多 80 字）或 `input.self.avatar`（JPEG 缩略图的 Base64，最多 16384 字符）。                                 |
| `records.read`                             | `input.records` 只含本人在当前实例、本次入场的获准题目值，取最近最多 20 份，累计 JSON 字符预算 24000。没有记录编号或账号。                              |
| `records.write`                            | 只能让交集显示确认区。可写时必须声明，并配合 `one` 或 `many` 及提交、撤回动作。只读时用 `none`、`fields: []`、`actions: {}` 并去掉写权限。              |
| `notify.request`                           | 须同时写 `notifications: ["activity_update"]`。主办方另勾选并确认立即开放才由平台请求站内提醒，窗口没有发送接口。反之两处都省去权限，保留空的通知数组。 |
| `theme`                                    | `input.theme` 中的 `color`、`font`、`size` 由交集指定。                                                                                                 |

合计输入上限为 49152 个 JSON 字符。只读实际传入的字段，缺少可选项时给默认值。程序无法直接操作父页、登录凭据、联系方式、其他板块、数据库、推荐、摄像头、定位、支付或网络。父页只同指定窗口建立一次信道，核对来源、版本、摘要、随机编号和消息顺序。只收就绪、完成或失败信号。

## 5. 验证拒绝和失败处理

根目录执行以下 PowerShell 检查，换试件时同步改代号和题目编号。它向本地校验器提交四类无效权限和虚构输入，再核对不能夹带别的题目或带网址的动作。不会发送请求或接触真实资料。

```powershell
@'
import assert from "node:assert/strict";
import { readBlocks } from "./scripts/extensions/catalog.mjs";
import { inspectBlock } from "./scripts/extensions/validate.mjs";
import { validInput, parseCard } from "./scripts/window/bridge.mjs";
const b = readBlocks().find(b => b.kind === "wish_note");
const site = { permissions: b.external.permissions.join(","),
  fields: b.collection.fields.map(f => f.id).join(",") };
assert.ok(validInput({ records: [{ note: "A paper boat" }] }, site));
for (const key of ["contacts", "login", "other_block", "network"]) {
  const copy = structuredClone(b);
  copy.external.permissions.push(key);
  assert.throws(() => inspectBlock(copy, copy.kind));
  assert.equal(validInput({ [key]: "fixture" }, site), false);
}
assert.equal(validInput({ records: [{ other_field: "fixture" }] }, site), false);
assert.equal(parseCard(JSON.stringify({ title: "x", text: "y", url: "https://example.invalid" })), undefined);
console.log(b.kind, "OK");
'@ | node --input-type=module
```

最后应显示 `wish_note OK`。再运行下列现有测试。第一条逐个检查本机外部说明对应的小站地址、来源约束、拒绝携带凭据、禁止网络、消息和输出。后两条是共用页面和服务的回归，包含已有示例，不等于新小组件已经在浏览器中运行。

```sh
node --test scripts/window/server.test.mjs
pnpm --filter @jiaoji/feature-activities test test/window-input.test.ts test/window-access.test.ts test/window-frame.test.ts --maxWorkers=1
pnpm --filter @jiaoji/activity test test/external-policy.test.ts test/external-service.test.ts --maxWorkers=1
```

浏览器试做时，用隔离的测试场、虚构值和禁止出网的测试环境。分别记录联系方式、登录信息、另一实例记录以及外站访问的拒绝结果。核对外部站点没有收到请求，不能只看页面没有显示内容。再撤销本场授权，确认窗口收起而其他板块照常。把声明检查、浏览器实测和未验证的部分分开写。

窗口显示“暂时用不了”时，先看端口、主站来源、两端是否加载了同一份说明和摘要、平台与主办方是否均已批准，然后核对入场、时段、输入和输出长度。加载握手最多等 5 秒，从开始重读授权资料到完成首屏有单独的 13 秒时限。切换账号、页面隐藏或离线会收起窗口。若刚提交过，先刷新查看记录。
