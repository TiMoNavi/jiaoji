# AI 交给谁做，实测了什么

2026-12-30 · [返回停点 3B](README.md) · [产品方第五轮要求](../reviews/stop-3-round-5.md#2-agent-必须走-librechat)

## 用户能看到的区别

能连续对话或能自己调用工具的助手都经 LibreChat。服务不可用时会提示暂时无法使用 AI，用户仍可自己填写。活动、团队、项目和现场总结这四类一次性任务不调用工具，共用[起草流程](../../packages/server/src/creation-draft/index.ts)。先区分可建议的内容和必须有原话的事实，再由本人选择。起草不能替人发布、发好友申请或公布名次。申请理由和经历短句沿用[原来的独立流程](../../services/agent/src/drafts/index.ts)。

板块在自己的说明里登记允许读的内容、身份和提示文字。[检查和生成目录](../../scripts/extensions/generate.mjs)后，[初始化助手](../../infra/librechat/seed-runtime.mjs)和对话服务按同一份目录取工具。新能力默认关闭。开关改变后，助手只拿到授权的工具，旧对话也要重查权限。测试把一个虚构地图板块加进目录，再关闭一项，逐一比对交给助手的清单和实际可调用的清单。另有[禁读字段样例](../../scripts/extensions/catalog.test.mjs)，包括联系方式、他人的画像草稿和仅主办方可见的答案。

## 三份虚构草稿

通过本机测试程序调用 DeepSeek Flash。只发下表这些虚构文本和表单要求，不发照片、二维码、其他成员资料或联系方式。用真实服务的起草函数校验返回结果，未向线上活动提交。三类共用同一套生成和校验，建场还从原有建场入口复查了一次。

| 对象 | 送入的本人文字 | 实际接受的内容 |
| --- | --- | --- |
| 活动 | 想办一场纸艺交流夜。活动名：星灯工坊。一句话介绍：把夜空折进纸灯。活动简介：带一张彩纸来，和大家一起折一盏星星灯。关键词：纸艺、星灯、交流。 | 星灯工坊、把夜空折进纸灯、三项关键词和原文简介。休闲局为类型建议。没有提供面向人群，保留空值。未编造时间或地点 |
| 团队 | 队名：纸翼小队。想做什么：用废纸搭一座可以承重的小桥。招募介绍：欢迎一起探索纸桥结构。做到哪了：只画了结构草图，还没有做模型。还缺谁：结构设计、手工制作。 | 五项都有对应原话。保留“只画了结构草图，还没有做模型”，没有把目标写成成果 |
| 项目 | 项目名：听雨便签。一句话介绍：用雨声记录心情。项目简介：在纸上画出雨滴，用疏密表达心情。进展和效果：目前只有纸面原型，尚未上线。还需要的支持：交互设计、声音采集。 | 五项都有对应原话，明确“目前只有纸面原型，尚未上线”。没有添加用户数、效果或成员经历 |

### 全部六次记录

北京时间。按[官方模型价格](https://api-docs.deepseek.com/zh-cn/quick_start/pricing/)当次所列高峰价保守计算，输入按缓存未命中每百万 2 元，输出每百万 8 元。以服务商账单为准。

| 时间 | 代码 | 流程 | 输入 / 输出 token | 估算人民币 | 结果 |
| --- | --- | --- | ---: | ---: | --- |
| 12:08:39 | `72e85a13` | 活动 | 556 / 49 | 0.001504 | 接受四项，漏了简介 |
| 12:09:04 | `72e85a13` | 团队 | 374 / 51 | 0.001156 | 接受五项 |
| 12:09:12 | `72e85a13` | 项目 | 374 / 53 | 0.001172 | 接受三项，漏了简介和进展 |
| 12:20:31 | `fa85177b` | 建场入口 | 556 / 195 | 0.002672 | 上游模型请求返回 HTTP 200，建场起草未通过内容校验。未保存该次原始响应，不能断定具体哪个字段出错 |
| 12:20:36 | `fa85177b` | 项目 | 374 / 53 | 0.001172 | 修正标点、否定句保留后接受五项 |
| 12:24:59 | `6f2e89c9` | 建场入口补测 | 595 / 49 | 0.001582 | 明确简介要求后，建场接口通过 |

本轮合计 **0.009258 元**。前三种各允许两次，建场另获同意最多再试两次，实际只补一次。含此前的超时预留，累计估算 4.098002 元。没有为了截图再次请求模型。

## 修正后的离线对照

本机用原三份虚构输入和最终保留下来的建议字段，在 `6756644f` 再走了一次公共校验。活动、团队、项目各保留 5 项。活动的类型仍标为建议，其他 14 项均能在本人文字中完整找到。每类都另用“想分享纸桥的折法”对照 8 种未提供的头衔、单位及联合策划署名，24 次全部拒绝。这个复查只重放了已经接收的字段，没有请求新回复，也不能证明以后所有自然语言都能判断正确。名称和标签的复核也覆盖了“活动名禁止使用”“这个名字先别用”“讲者尚未确定”和“这个名字不变”。两份起草校验测试共 114 项通过。不同分词环境或没有明显间隔的署名仍可能漏过，例如把“分享人马小桥”理解成一个普通主题。少数省略标点的表达也可能少填一项。最终文字仍需本人核对。对比本次原话提示调整前后（`ad73193f` → `6c64f327`），普通活动、建场必填简介、团队和项目四份提示逐字相同。此前 `6f2e89c9` 曾调整共用提示，付费的团队和项目样本来自更早的版本。建场补测用了该次新提示。后续对团队和项目只做离线复验。

只准用本人原话的字段，即便最终提交前必须填，也不要求模型硬凑。活动总结的模型如果给出空结果，按现有校验规则最多重试一次，第二次仍预留费用，两次都没有可采用内容则显示手填提示。浏览器里在两种宽度各添加一次总结，起草接口使用固定的虚构回执。未确认时没有复制按钮，采用后可以复制，刷新不保留，参加者接口和页面都没有入口。

## 哪些测试没有经过真正的 LibreChat

**本阶段没有跑真实 LibreChat 对话。** 下面把测试范围与缺口逐项列出。页面替身、离线工具测试、服务启动与一次性起草分别记录，不能互相代替。旧录像和测试文件列在这里说明验证方式，不代表这次重录或重跑了全部页面脚本。

| 测的事 | 实际使用的方法 | 还不能证明的事 |
| --- | --- | --- |
| 画像访谈、建场对话 | [运行与重试](../../services/agent/test/runtime.test.ts)替换上游回复。`selected-profile`、`tool-conversation`、入口的 `interview-materials`、`interview-confirmation` 和画像的 `interview-events`、`interview-evidence` 测选材、本人、场次、确认和撤权 | 真模型会怎样追问，是否正确选工具 |
| 找人、推荐、看图 | [模拟找人对话](../../apps/api/test/support/fake-match-chat.ts)供 `match-chain`、`match-service`、`event-lifecycle` 使用。`guarded-dialogue`、`context-disclosure`、`supplement-failure` 及 [chart-turn](../../services/agent/test/chart-turn.test.ts)用固定输入和替身查依据、权限和三种图 | 真对话的选择、理由与解释质量 |
| 问活动、切场、主办方开关 | [活动问答](../../services/agent/test/assistant-answer.test.ts)用模拟回复。入口的 `assistant-service`、`selected-assistant` 和助手的 `controls`、`selected-event` 核对日程、退场、旧委派和跨场 | 远端助手对日程变更作出的实际答复 |
| 工具清单与同步 | [清单测试](../../services/agent/test/assistant-tools.test.ts)使用模拟请求回执，核对两个默认助手、增加板块、关闭权限、发送内容、MCP 清单、旧授权和 503 错误。另用 [assistant-librechat](../../apps/api/test/assistant-librechat.test.ts) 模拟首次登记、更新、并发认领、删后重建和回执缺工具。用 [assistant-runtime](../../services/agent/test/assistant-runtime.test.ts)、[assistant-gateway](../../services/agent/test/assistant-gateway.test.ts) 和 [assistant-store](../../services/agent/test/assistant-store.test.ts) 分开核对活动与用途、续用和过期委派 | 远端实际登记和调用工具 |
| 本机整套联调、五场、进程隔离 | [启动环境](../../scripts/e2e/services.mjs)给上游配本机占位地址。[联调](../../scripts/e2e/scenario.mjs)用真实网关、数据库和消息转发，直接调[工具授权](../../scripts/e2e/assistant.mjs)。[离线推荐](../../scripts/e2e/discovery-offline.mjs)若访问模型会报错 | 线上登录、模型和对话链路 |
| 浏览器与录像用例 | [页面测试](../../apps/app/test/pages/)中的 backend、assistant、assistant-application、interview-event、interview-files、interview-return 和 phase3 下的 ask-fixtures、ask-offline 等可模拟响应。revision-3、revision-4 的 assistant-session 和旧录屏数据可重放。此次主办方页面用模拟登录，不发对话 | 所有模拟或回放画面都不能当作真实回答 |
| 活动、团队、项目 | [共用引擎](../../packages/server/test/creation-draft.test.ts)、[权限与接入](../../services/agent/test/creation-draft.test.ts)、[建场适配](../../services/event/test/draft.test.ts)用替身，另有上面六次真实的一次性直连 | 仅验一次出草稿，不含工具和多轮追问 |
| 试加讲者介绍 | [试件走查](trials.md)用本人的四句虚构原话过共用校验，再让浏览器接收校验后的固定回执。填表、提交、海报和扫码由本地活动服务实际处理 | 没有请求新模型回答 |
| 可选现场总结 | [现场服务](../../services/activity/test/automation.test.ts)、起草接入和[页面](../../packages/features/activities/test/automation.test.tsx)用替身，检查只读本次主办方笔记、限额、撤权和确认。每次预留 0.10 元，每场至多 0.50 元 | 没用付费模型验总结质量 |
| 申请理由、经历短句、内部评估、照片说明 | [申请与经历](../../services/agent/test/drafts.test.ts)、找人的 `context-disclosure` 和 `supplement-failure`、[照片说明](../../services/material/test/photo-describer.test.ts)用模拟返回，核对引用、授权、超时和失败提示 | 本阶段未另作付费验证 |
| 禁止对话改走直连模型 | [静态规则](../../scripts/architecture/librechat-guard.mjs)和[24 项样例](../../scripts/architecture/librechat-guard.test.mjs)检查产品导入与调用。模拟助手返回 503 后，只允许原地址的一次请求 | 这是接线和失败路径的证据 |

**上线前待办**　接上真实 LibreChat，分别走一次画像访谈、找人和问活动。见[进度](../progress.md)。按第五轮批复留到后面，本阶段到停点 3B 就停。
