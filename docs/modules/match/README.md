# 推荐模块：帮我找人

> 2026-12-26 按 `main`（`8d909a6`）的代码整理。这个分支只有说明，没有改代码。
> 标“实测”的是这次跑过的；其余来自读代码。

**一句话**：用户说出此刻想找什么样的人，AI 从本场活动里最多挑 4 位，说清楚为什么值得认识，每条理由都能在对方自己写的资料里找到原文。

**给接手的人**：找人、核对、打分、写理由这条链已经做好，直接复用。要改的是入口和适用范围，见第 7 节。

## 1. 一次找人怎么走

```
一句话需求 ─► 理解意图 ─► 推出角度 ─► 召回 ─► 逐个评估 ─► 核对原文 ─► 打分选人 ─► 写理由并核对 ─► 卡片
              模型        模型        代码      模型        代码        代码        模型＋代码
```

主流程在 [pipeline.ts](../../../services/match/src/pipeline.ts) 的 `find()`。

| 步骤 | 做什么 | 文件 |
| --- | --- | --- |
| 理解意图 | 弄清想找谁、要什么帮助；说不清就反问一句 | [models.ts](../../../services/match/src/models.ts) |
| 推出角度 | 2–4 个角度，第一个是直接能帮忙的人；每个角度带“必须、重要、加分”标准 | 同上 |
| 召回 | 从全场挑出最多 50 人 | [recall.ts](../../../services/match/src/recall.ts) |
| 逐个评估 | 每批 8 人，对照标准打 0–3 级，并逐字摘一段原文 | [models.ts](../../../services/match/src/models.ts) |
| 核对原文 | 2 级以上必须有逐字原文，对不上降为 1 级；引用不存在的内容降为 0 级 | [verify.ts](../../../services/match/src/verify.ts) |
| 打分选人 | 各角度轮流取，最多 4 人 | [score.ts](../../../services/match/src/score.ts) |
| 写理由 | 写完逐句核对，不过就重写一次，再不过就用模板 | [present.ts](../../../services/match/src/present.ts) |

所有提示词都在 `models.ts`。

**打分**：必须、重要、加分的权重是 3、2、1，占总分四分之三；资料可不可信占四分之一。只有自述的人，分数低于有外部证明的人。没有人达标时，给最接近的 2 位，并如实说明没有找到能直接解决的人。

**对口程度**（实测）

| 情况 | 结果 | 分数 |
| --- | --- | --- |
| 必须项 3 级、重要项 2 级、可信度 2 级 | 直接对口 | 0.817 |
| 同上，可信度只有 1 级 | 直接对口 | 0.733 |
| 必须项只有 1 级，其他全是 3 级 | 弱 | 0.700 |
| 必须项 0 级，其他全是 3 级 | 弱 | 0.550 |

## 2. 避免总推荐同一个人

规则在 [exposure.ts](../../../services/match/src/exposure.ts)，计数用 Redis，见 [exposure-redis.ts](../../../services/match/src/exposure-redis.ts)。

- 每次最多 4 人。
- 每人每小时最多出现 3 次，每天最多 12 次。
- 有 5 个待处理的介绍请求时暂停推荐。
- 本人可以设每天上限和免打扰。

后两条只有规则，线上还没接上，见第 7 节。

## 3. 推荐能看到什么

取数在 [member-data.ts](../../../services/match/src/member-data.ts)。一个人的内容要同时满足：

- 是本场有效成员，已发布画像；
- 同意“允许用于推荐”；
- 这条内容对本场成员可见，并且允许 AI 引用。

另外会补上他在本场的项目。

**不能破的规则**

- 联系方式绝不进入推荐。写在正文里的手机号、邮箱、微信号也会遮掉，见 [safety.ts](../../../services/match/src/safety.ts)。
- 画像里写给 AI 的指令会被剔除，不执行。
- 理由只能引用对方写过、提问人看得到的内容。
- 发送介绍请求只能由人点击，AI 只写草稿。
- 不向提问人透露某人因为次数限制被跳过。

## 4. 对话 Skill 和工具

入口是 [SKILL.md](../../../skills/jiaoji-people-finder/SKILL.md)，示例在 [dialogues.md](../../../skills/jiaoji-people-finder/examples/dialogues.md)。对话里的 AI 只负责聊天，不挑人、不排序、不写卡片，这些由服务端完成。

| 工具 | 作用 |
| --- | --- |
| `match.find` | 找人，卡片由服务端直接放进对话 |
| `match.browse` | 浏览本场的人 |
| `match.get_person` / `match.ask_about` / `match.compare` | 看一个人、追问、比较几个人 |
| `match.feedback` | 已认识、方向不对 |
| `match.introduce` | 写介绍草稿 |
| `match.event_info` | 报名人数、能推荐的人数、活动信息 |
| `ui.show_people` / `open_person` / `compare_people` / `show_need` / `show_shortlist` | 显示人物卡、详情、对比、需求、候选名单 |

`match.find` 的参数：`query`（想找谁）、`about_me`（补充我的情况）、`scope`（`all` 全场、`checked_in` 已签到、`no_team` 还没组队）。

实现在 [tools.ts](../../../services/match/src/tools.ts)，参数定义在 [packages/schema/src/mcp/match.ts](../../../packages/schema/src/mcp/match.ts)。

## 5. 服务和前端

**服务**在 [services/match/src/](../../../services/match/src/)，端口 4005。它不连数据库，通过接口向身份、活动、报名、现场、画像五个服务取数。

| 文件 | 内容 |
| --- | --- |
| [service.ts](../../../services/match/src/service.ts) | 找人、浏览、详情、比较、反馈、介绍 |
| [routes.ts](../../../services/match/src/routes.ts) | `GET /match/people/:id`，点开某个人 |
| [sessions.ts](../../../services/match/src/sessions.ts) | 这次对话找过谁，存 24 小时 |
| [main.ts](../../../services/match/src/main.ts) | 启动，需要 `DEEPSEEK_API_KEY`、`REDIS_URL` 和五个服务的地址 |
| [data.ts](../../../services/match/src/data.ts) | 本地联调用 `MATCH_SEED_FILE` 读样例，生产环境禁用 |

**前端**

| 文件 | 内容 |
| --- | --- |
| [find-chat.tsx](../../../apps/web/components/flow/find-chat.tsx) | “帮我找人”页面 |
| [people-cards.tsx](../../../apps/web/src/modules/people/people-cards.tsx) | 人物卡、详情、对比 |
| [directive-view.tsx](../../../apps/web/src/modules/people/directive-view.tsx) | 把工具结果显示成卡片 |
| [fetch-detail.ts](../../../apps/web/src/modules/people/fetch-detail.ts) | 点开卡片时取详情 |

点开人物卡看到的，就是对方的“个人说明书”，和他自己的主页是同一个组件。没有头像时用 `default-circle.png`。

## 6. 和画像的关系

- 推荐只读画像，不改画像。没有画像，就没有可以引用的内容。
- 新定位（停点 1 修订稿的 D70）：没有已发布的画像，推荐打不开，先引导去完善画像。
- 画像模块的说明在分支 `claude/profile-module` 的 `docs/modules/profile/README.md`。

## 7. 已知缺口

按对用户的影响排序。

1. **没有画像也能用推荐。** 现在没画像的人可以靠 `about_me` 直接找人，和新定位不符。要在服务端检查，不能只在页面上拦。
2. **只写了兴趣的人永远不会被推荐。** 召回和评估只看“能提供什么”和“做过什么”。实测想找飞盘玩伴，写着“每周六都在公园玩飞盘”的人找不到，只找到写“可以教新手”的人。休闲局、交友类活动基本用不了，需要给“志同道合”这类角度加上兴趣。
3. **提示词写死了黑客松。** 理解意图、写理由、核对、回答这几段都把用户叫“参赛者”。要改成读取当前活动的类型。
4. **活动信息没用上。** 活动主题、面向人群、当前时段只给了对话 AI，没有交给理解意图和推出角度这两步。
5. **召回只靠字面匹配。** 概念匹配写好了，但线上没有传入概念表（`service.ts` 里的 `new RecallIndex(cards)`），实际不起作用；向量召回也没有。说法不同、意思相近的人可能漏掉。
6. **待处理请求和个人上限没接上。** `exposure-redis.ts` 里固定返回“0 个待处理、没有个人设置”，所以第 2 节的后两条不生效。
7. **只有主动问才推荐。** 没有主动推送，也没有双方都合适的双向推荐。

## 8. 测试

| 测试 | 2026-12-26 的结果 |
| --- | --- |
| `apps/api/test/match.test.ts`、`match-chain.test.ts`（核对、打分、限次、整条流程、工具） | 40 条通过 |
| `apps/api/test/match-data.test.ts`、`match-service.test.ts`（取数、服务） | 10 条通过 |
| `apps/api/test/match-exposure.test.ts`（Redis 计数） | 2 条跳过，需要设置 `TEST_REDIS_URL` |

以上在临时环境里单独跑，模型用的是假数据。没有跑整套 `pnpm check`，没有用真实 AI 找过人，所以推荐质量没有验证。

启动网页后打开 `/dev/people` 可以看人物卡的各种样子。`/dev` 页面在正式环境没有关闭，上线前要挡住。

## 9. 相关文档

- [09 · 推荐](../../design/09-recommendation.md)：完整设计。其中匹配卡的数据表、概念图谱、向量召回还没有实现
- [02 · Skill 与流程](../../design/02-skill-and-flow.md)
- [10 · 已定的事](../../design/10-decisions.md)：D41、D45、D46、D47、D48、D52、D54
