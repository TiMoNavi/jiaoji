# 43 · 推荐前端 · 进度

> 由负责本任务的会话维护。每次停下前更新。任务书见 [README.md](README.md)。

## 状态

2026-12-12，对话内的找人组件已做，工作台壳（14）未就绪，未接入真实对话。

## 已完成

- 2026-12-12 并入主分支：产品页没有 Tailwind，组件改成自带样式（`people.css`，`pp-` 前缀，原生 `<dialog>`），并已接进 `/find`：`lib/agent.ts` 新增 `ui` 条目，`agent-view.tsx` 渲染五类指令（简卡、详情、对比表、我理解的需求、候选夹），点“想认识”等通过 `say` 作为下一条用户消息发出。
- `apps/web/src/modules/people/`：人物简卡 `PersonBriefCard`/`PeopleStrip`、详情对话框 `PersonDetailDialog`（含逐条对照和介绍草稿）、对比表 `CompareTableView`、需求卡 `NeedCard`、候选夹 `ShortlistCard`、`PeopleDirectiveView`（按五类指令渲染；选择题仍用对话页自己的选项卡）、`fetchPersonDetail`（直接请求 REST，不经模型）。
- 预览页 `/dev/people`（现在在 `app/(dev)/dev/people`）（虚构数据重放一轮对话）；桌面和手机宽度已在浏览器里看过，点选择题→对话中间打开详情可用。

## 进行中

（无）

## 阻塞与待决

（无）

## 对其他任务的请求

- **14**：收到 SSE `ui.directive` 且 `tool` 是 `ui.show_people`、`ui.open_person`、`ui.ask_choice` 时交给 `PeopleDirectiveView`（`isPeopleDirective` 判断）；`say` 把文字作为下一条用户消息发出，`load` 用 `fetchPersonDetail(id, conversationId)`。
- **24**：详情里的“发送介绍请求”按钮目前是禁用的，等联系请求流程就绪后接上。
- 还没做：简卡截图对比、减少动态效果的专门检查（现在只有一处 hover 阴影过渡，已加 `motion-reduce`）、历史对话里已回答的选择题的显示。

## 交接说明

（留给下一个接手的会话：现在的进展、下一步、注意事项）
