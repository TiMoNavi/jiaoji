# 给交集加一个功能

先选要放在哪儿。下文路径都从仓库根目录算起。扩展代号用 2 到 32 个字符，以小写英文字母开头，后面只用小写英文字母、数字和下划线。目录和说明里的代号必须一致。

| 想做的事                                   | 新建一个目录                            | 里面放什么                                                                                          |
| ------------------------------------------ | --------------------------------------- | --------------------------------------------------------------------------------------------------- |
| 做一张登记表、接龙、问卷、投票或图文页     | `services/activity/src/modules/<代号>/` | 看下方五分钟示例和[登记板块字段表](records.md)，只放 `block.json`                                   |
| 增加海报和起草样式                         | `packages/schema/extensions/<代号>/`    | [海报和起草](poster-draft.md)中的 `poster.json` 和 `draft.json`，插画写在海报里，也可以只做其中一种 |
| 让外部作者写一个交互小窗口                 | `services/activity/src/modules/<代号>/` | [隔离窗口](window.md)中的 `block.json` 和 `window.txt`，本机默认关着                                |
| 多一种办活动的起始配置                     | `packages/schema/extensions/<代号>/`    | [活动模板](template-ai.md)中的 `template.json`                                                      |
| 让助手读本板块合计，或让主办方手动起草总结 | `services/activity/src/modules/<代号>/` | [助手和可选总结](template-ai.md)中的 `ai` 或 `automation` 写回该板块自己的 `block.json`             |

只想在一场活动里换名字、题目或图标，直接在管理页添加已有的图文、问卷、投票或接龙即可。要在不同活动里反复使用同一套问题和规则，再按下面做一种新板块。

## 五分钟做一块交换书架

准备一份装好依赖的本地工作树，Node.js 版本至少 22.12，pnpm 版本 10.34.9。首次安装用 `pnpm install --frozen-lockfile`。页面演示需要已配好的本地测试环境（数据库、迁移、测试登录和后台任务已就绪）、一场已发布且未结束的虚构活动、一个主办方和两个已入场的测试成员。没有运行环境也可先做前两步。全程只用虚构资料，不联系真人。

### 1. 复制这一份文件

新建 `services/activity/src/modules/book_swap/block.json`，把下方完整内容存成 UTF-8 无 BOM 的 JSON。比如做失物登记，可将目录、`kind` 和两个 `activity.book_swap` 中的代号一并换成 `lost_found`，再改标题、题目和导出列。

```json
{
  "kind": "book_swap",
  "title": "交换书架",
  "label": "换书",
  "icon": "M3 5h6l3 2 3-2h6v14h-6l-3 2-3-2H3zM12 7v14",
  "description": "登记想交换的书和交接地点，本场成员都能看到。",
  "engine": "records",
  "version": 1,
  "order": 180,
  "settings": [
    { "key": "icon", "label": "入口图标", "control": "choice" },
    { "key": "body", "label": "换书须知", "control": "long_text", "max": 3000, "private": "omit" },
    {
      "key": "capacity",
      "label": "最多几本",
      "control": "number",
      "min": 1,
      "max": 5000,
      "hint": "可以留空"
    },
    { "key": "opens_at", "label": "开放时间", "control": "time" },
    { "key": "closes_at", "label": "截止时间", "control": "time" },
    { "key": "notify", "label": "开放时发站内通知", "control": "toggle", "default": false }
  ],
  "actions": { "submit": ["member", "organizer"], "withdraw": ["member", "organizer"] },
  "access": {
    "member": "登记书名和交接地点。全场可见，请勿留联系方式。",
    "organizer": "设置换书规则，查看和导出书目。"
  },
  "provides": [],
  "needs": {},
  "home": { "detail": "登记一本书", "results": "看书目" },
  "pages": ["member", "settings"],
  "notifications": ["activity_update"],
  "recommendation": [],
  "columns": ["书名", "交接地点"],
  "retention": { "period": "event", "erasure": "remove" },
  "ai": [
    {
      "capability": "activity.book_swap",
      "tool": "activity.book_swap",
      "label": "书架登记数",
      "description": "只读登记份数，不读书名和交接地点。",
      "read": "totals",
      "audience": "member",
      "defaultEnabled": false,
      "order": 180
    }
  ],
  "collection": {
    "cardinality": "many",
    "visibility": "members",
    "fields": [
      { "id": "book", "label": "书名", "type": "short", "required": true },
      {
        "id": "place",
        "label": "交接地点",
        "type": "single",
        "choices": ["南厅", "北厅"],
        "required": true
      }
    ],
    "submitLabel": "放上书架",
    "withdrawLabel": "取回这本书",
    "exportFields": ["book", "place"]
  }
}
```

### 2. 在根目录跑一次检查

```sh
pnpm extensions:check
```

它会发现新目录、核对说明、生成本地索引，再跑扩展规则测试。先看第一条异常中的代号和字段。比如缺 `collection` 会提示缺少记录规则，`ai.read` 写成 `contacts` 会拒绝。通过时会显示“扩展目录已同步”和测试统计。外部窗口的程序没有在这里运行，页面操作、权限、通知投递和下载仍须分别验证。

首次试用建议先开空白测试场，从 `/organizer/new/form` 选「自定义」。没有可用的测试环境时，可用[板块函数检查](records.md)先验证新文件，别把它记作浏览器实测。

只改说明也要重新生成。开发期间可用 `pnpm extensions:sync`，正式核对仍跑上面那一条。工具生成的 `src/generated/extensions/` 不提交。别改注册表、路由、主页、数据库或助手启动脚本。目录中的每份 JSON 最多 128 KiB，不能写注释、尾逗号或额外字段。

### 3. 在场内看见它

1. 在这份工作树运行 `pnpm dev`，默认打开 [我的活动](http://localhost:3000/events)。若已在运行，确认前后端都已加载新目录，刷新页面。测试站改过端口时用实际端口。
2. 主办方打开这场活动的管理页，直达路径是 `/organizer/<活动编号>#event-activities`。点「现场」→「添加板块」，类型选「交换书架」，点「添加交换书架」。它初始关闭。
3. 填「换书须知」，名额填 5，勾「开放时发站内通知」，点「保存设置」。先把开放和截止时间留空。点「重新开放」，确认提醒。成员应在场内通知中看到新内容提醒，点开能回到这块书架。
4. 用已入场的测试成员打开活动主页，找简称「换书」。改过板块名称时看改后的名字。超过八个入口时先找「更多」。填《纸上的河流》，选「南厅」，点「下一步，核对内容」→「放上书架」。另一位成员能看到书目，只有提交人能撤回自己的记录。
5. 主办方从「数据与导出」→「导出明细」→「导出交换书架」下载 CSV，核对两列。回到「主页入口」用箭头调顺序，点「保存顺序」，再关掉这块书架，确认参加者入口收起。看[逐项验证](records.md)核对第二个实例、通知和注销。

## 出错先看这里

| 现象                       | 从哪里查                                                                                                                                               |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 添加列表没有新类型         | 看是否建在当前运行的工作树里，目录不能以点开头。核对 `kind`、`engine` 和生成时的数量。现场板块每场最多 20 个。隔离小组件也从「现场」添加。             |
| 装配时报重名或权限错误     | 换未占用的代号、报表标题和工具名。按对应分章把不需要的能力设为空数组或空对象，保留必填项，别给自己加权限。                                             |
| 管理页看得到，参加者看不到 | 查活动是否发布、已经入场、板块是否开启、是否在开放时段、是否收到过期设置。新内容先保存设置再开放。后台断线时会提示「更新可能慢一点」。                 |
| 保存时报版本冲突           | 刷新并重新核对这次登录、入场和最新表单。已有提交后要换题，另加一份。关闭可保留记录，删除会连记录一起删除。                                             |
| 检查通过但某个选项没有效果 | 说明只能使用宿主已经提供的字段和操作。字段形状、页面展示和服务端校验分开核对。开发期间只用测试数据，报错记录保留代号和错误信息，避开身份、内容和凭据。 |

## 交回试做结果

三个试件各用自己的试验分支，只提交对应的新目录。先记下开始的提交号 `git rev-parse HEAD`。完成后核对 `git status --short`，未跟踪的新文件不会出现在普通差异中。只暂存新目录后用 `git diff --cached --stat`，已有提交用 `git diff --stat <开始的提交号> HEAD` 并保留原文。

把检查命令、实际结果、手机和电脑看到的内容、被拒绝的权限和没测过的部分分开写。没有真的发通知、没有用真实模型或没有经过 LibreChat 都标明。试件留在试验分支，别把它们放进正式产品。
