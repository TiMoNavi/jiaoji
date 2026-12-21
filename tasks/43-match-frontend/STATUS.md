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

## 2026-12-20 · 介绍请求发送流程

人物详情按成员 ID 加载已发布画像。介绍页展示双方画像摘要和可编辑留言，用户复核后确认发送。

## 2026-12-20 · 找人简卡与画像查看

简卡按 16∶9 横排，取发布画像的关于我和小圆头像。窄屏可滑动，桌面支持按钮和键盘切换。详情与介绍中的完整画像复用编辑页版式，桌面右侧打开，手机从下方升起。浏览器覆盖 320、375、390、768、1024、1440、1920px。测试脚本和截图清单见 artifacts/e2e/2026-12-20-v2-README.md。

## 2026-12-21 · 单栏目与默认头像回归

只有「关于我」一个快捷入口时不再渲染重复的整行入口。画像没有上传头像时，个人说明书使用 default-rect，圆形身份头像使用 default-circle。头像服务有上传照片时继续优先用用户照片。E2E 夹具现在使用真实无头像状态，并断言两种默认形状和模块结构。avatar-1 至 avatar-6 是演示人物素材，当前账号并无选择这些图片作为默认头像的设置。
