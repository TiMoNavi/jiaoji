# 41 · 推荐后端

> 阶段 E · 依赖：40 的结论、21（画像读接口与事件）、30（时段事件）· 解锁：42、43

## 目标

按 40 选定的方案，实现生产环境的推荐服务。以下范围以 09 的主方案为假设；40 的结论不同时，先修改本任务书。

## 必读

- [09 推荐架构](../../docs/design/09-recommendation.md)
- 40 的评测报告，以及 10-decisions 中的推荐方案决定
- [08 第 1 节、第 3 节](../../docs/design/08-data-model.md)：权限的执行方式

## 范围

1. **独立的数据库 schema**：match_cards、roster_maps、match_edges、intents、exposures、feedback、blind_matches、intros。
2. **索引任务**（订阅 `profile.*`、`consent.changed`、`event.*` 事件）：
   - 匹配卡编译（只用带 `match_*` 用途的事实）；
   - 全场地图；
   - 关系边的粗筛和 LLM 判断，增量更新；
   - 撤回或撤销同意后，5 分钟内删除对应数据。
3. **MCP 工具**：`match.my_edges`、`search`、`who_offers`、`who_seeks`、`get_person`、`compare`、`set_intent`、`introduce`。返回的每条理由都要经过出处校验。
4. **双向介绍**：生成给双方的两段介绍；接入 24 的联系请求。
5. **触发器**：时段切换、新人加入、即时求助；频率控制和免打扰时段；通知渠道（应用内通知；服务号订阅消息等资质到位后再接）。
6. **曝光上限与反馈**：记录曝光和反馈，更新偏好记忆。

## 负责的目录

`apps/api/src/match/`、`apps/worker/src/match/`、`packages/db` 中推荐相关的迁移。

## 验收

- 在 40 的评测集上，生产实现的指标不低于实验结论。
- 用户撤回“允许用于推荐”后，5 分钟内其所有匹配卡、边和曝光记录都被删除（有测试验证）。
- 推荐理由中不出现读者不可见的事实（有测试验证）。
