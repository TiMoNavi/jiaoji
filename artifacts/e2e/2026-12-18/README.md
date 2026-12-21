# 交集端到端测试记录

- 日期：2026-12-18
- 页面：主要流程使用 `http://127.0.0.1:3109`。联系方式写入和清理使用隔离来源配置的 `http://localhost:3110`，其 API 为 `http://127.0.0.1:4110`。
- AI 对话由本机原生运行的 LibreChat 提供，找人和画像访谈均在浏览器中实际对话。
- 截图均为操作时的完整页面截图。文件名按操作顺序编号，可直接打开查看。
- 测试使用 E2E 虚构账号和虚构测试活动。活动名称为“桌游交流夜”，邀请码 `WWEHMZ`，活动 ID `1a37753c-e02c-4fed-b5b2-6921705efac9`。活动已发布，测试结束时仍保留在本地联调所连接的数据中。

## 截图索引

| 文件 | 操作与页面 |
| --- | --- |
| `00-home.png` | 首页 |
| `00-profile.png` | 我的画像入口 |
| `00-find.png` | 找人入口 |
| `00-events.png` | 全部活动入口 |
| `00-new-event.png` | 办一场活动入口 |
| `01-draft-manager.png` | 活动草稿管理页 |
| `02-create-event-start.png` | 开始创建活动 |
| `03-create-event-prompt.png` | 向 AI 描述活动想法 |
| `04-create-event-ai-result.png` | AI 生成活动草稿和预览 |
| `05-events-with-drafts.png` | 活动列表中的草稿 |
| `06-test-event-before-publish.png` | 发布前检查测试活动 |
| `07-published-event-management.png` | 发布后的活动管理页 |
| `08-public-event-page.png` | 活动公开页 |
| `09-join-confirmation.png` | 第二个测试账号报名确认 |
| `10-join-submitted.png` | 报名提交后的状态 |
| `11-management-pending-approval.png` | 主办方查看待审批报名 |
| `12-management-member-approved.png` | 主办方审批后的管理页 |
| `13-event-members.png` | 活动成员页 |
| `14-find-page.png` | AI 找人页面 |
| `15-find-prompt.png` | 输入找人需求 |
| `16-find-ai-result.png` | AI 找人推荐结果 |
| `17-find-fact-query.png` | 询问活动开始时间，模型调用活动信息工具后按返回结果回答 |
| `18-find-fact-query.png` | 追问报名人数，模型调用活动信息工具并区分报名人数和可推荐画像数 |
| `19-profile-chat-start.png` | AI 画像对话起始状态 |
| `20-profile-chat-prompt.png` | 输入画像访谈回答 |
| `21-profile-chat-result.png` | AI 画像访谈结果 |
| `22-profile-after-ai-draft.png` | 回到画像页面检查草稿状态 |
| `23-contact-privacy-settings.png` | 联系方式标签页、空状态和隐私说明 |
| `24-find-quick-suggestion.png` | 点击快捷建议后，文本填入输入框 |
| `25-contact-add-form.png` | 打开添加联系方式表单 |
| `26-contact-form-validation.png` | 不符合微信号格式时的前端校验提示 |
| `27-contact-added-mutual-consent.png` | 添加虚构邮箱，默认范围为互相同意交换后可见 |
| `28-contact-visibility-event.png` | 将测试邮箱改为同一场活动的人可见 |
| `29-contact-visibility-private-again.png` | 将测试邮箱恢复为只有本人可见 |
| `30-contact-removed.png` | 删除测试邮箱并确认联系方式数量归零 |

## 测试结论

| 流程 | 结果 |
| --- | --- |
| AI 起草活动、查看草稿、发布活动 | 通过，截图 02–08 |
| 第二账号报名、主办方审批、成员页查看 | 通过，截图 09–13 |
| AI 找人对话及快捷建议 | 对话和快捷建议通过，截图 14–16、24 |
| AI 查询活动事实 | 通过。找出两处运行配置问题，找人 Agent 漏配 `match_event_info`，LibreChat 还连接着 4000 的旧 API，而当前本地登录和活动数据在 4110。补齐工具、把本轮原生 LibreChat 的 MCP 地址改到 4110 后，浏览器中模型能回答开始时间和报名人数。两轮均产生 `match.event_info` 成功审计记录 |
| AI 画像对话 | 对话及草稿写入流程可用，截图 19–22。API 仍过滤“这一题先放下了，你已经往下聊了”这句内部状态文案，过滤逻辑有单元测试覆盖。本轮未再次诱发模型输出该文案进行浏览器复测 |
| 画像内容 | 本轮仅查看草稿，未发布。没有编辑画像事实，也没有改画像编写或推荐逻辑 |
| 联系方式 | 添加、输入校验、逐条改可见范围、恢复为只有本人可见、删除均通过，截图 23、25–30。测试邮箱已删除，账号联系方式数量回到 0 |

## 联系方式写入未完成说明

最初使用的 Web 开发服务和 API 来源配置不一致，表单提交被正确拒绝。之后另起隔离 Web/API 端口，令页面来源和 API 来源配置匹配，再完成联系方式增删改和清理。测试邮箱为虚构地址 `example.com`，最终已删除。

## 测试数据和范围

- 测试活动为虚构内容，当前保持已发布。产品规则不允许删除已发布活动。本次没有通过直接改库方式清除它。
- 测试邮箱已删除，账号联系方式数量确认归零。
- 未修改 Skill、画像编写逻辑或推荐逻辑。
- 这次模型工具调用的测试使用已报名到“交集测试｜AI × 产品共创局（虚构测试活动）”的本地测试账号。服务端读取工具结果后由模型组织回答，没有由服务端代答。
- LibreChat 的本机原生服务已重新启动并连接 4110，原有 API 4000、Web 3109 和其他原服务保持运行。MCP 地址写在生成的本地运行配置中，运行环境重建时应继续使用本机联调 API 地址。
- 画像编写和推荐逻辑未修改。
