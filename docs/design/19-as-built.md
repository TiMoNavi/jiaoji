# 现在的后端长什么样（2026-12-25 按代码核对）

本页只写代码里实际存在的东西：调用关系取自 `packages/service-kit/src/callers.ts`，路径归属取自 `apps/gateway/src/routes.ts`，表取自各服务的 `src/db.ts`。设计意图见 [13](13-microservices.md)。

## 整体

```mermaid
flowchart TB
  web["网页 apps/web"] --> gateway["gateway 唯一入口 按路径分发"]
  gateway --> core["core apps/api 页面拼装和统计 无数据库"]
  gateway --> events
  gateway --> person
  gateway --> ai

  subgraph events["办活动"]
    event["event 创建管理 广场"]
    signup["signup 报名 审批 成员"]
    share["share 邀请页 海报 无数据库"]
    roster["roster 名单导入和认领"]
    activity["activity 现场板块"]
    file["file 项目附件"]
  end

  subgraph person["人和资料"]
    identity["identity 登录 账号"]
    onboarding["onboarding 初步资料"]
    profile["profile 画像"]
    material["material 材料解析"]
    contact["contact 联系方式"]
  end

  subgraph ai["AI"]
    agent["agent 对话"]
    assistant["assistant 能力开关"]
    match["match 找人 无数据库"]
  end

  agent --> librechat["LibreChat 和 DeepSeek"]
  material --> parser["parser Python 文档解析"]
```

## 数据和基础设施

| 东西 | 谁用 |
| --- | --- |
| Postgres | 一个实例，每个服务一个 schema 和一个数据库账号；`core`、`share`、`match` 没有自己的表 |
| Redis | 领域事件、限流、推荐曝光计数、对话事件流 |
| 对象存储（S3） | `event` 和 `share`（海报、广场图片）、`file`（附件） |
| `worker` | 材料解析队列、事件转发 |

## 各服务的表和对外依赖

| 服务 | 表 | 它会调用 |
| --- | --- | --- |
| identity | users、identities、sessions、consents 等 | signup |
| onboarding | onboarding_profiles | identity |
| event | events、event_profiles、event_posts 等 | identity、signup、agent |
| signup | event_members | identity、event、profile |
| share | 无 | identity、event、signup |
| roster | rosters、entries、access_log | identity、event、signup、onboarding |
| activity | activities、activity_actions | identity、event、signup、file |
| file | files | identity |
| profile | facts、publications 等 | identity、event、signup、agent、contact、material |
| material | materials 等 | identity |
| contact | contact_channels、contact_grants 等 | identity、signup |
| match | 无 | identity、event、signup、profile、activity |
| agent | conversations、messages 等 | identity、assistant、提供 AI 工具的服务 |
| assistant | assistants、capability_calls | identity、signup、提供 AI 工具的服务 |

提供 AI 工具的服务：core、profile、event、activity、match、material。

## 一次报名怎么走

```mermaid
sequenceDiagram
  participant W as 网页
  participant G as gateway
  participant S as signup
  participant E as event
  W->>G: POST /invites/邀请码/join
  G->>S: 转发
  S->>E: 这场活动开着吗 名额 审批方式 截止时间
  E-->>S: 活动状态
  S->>S: 按活动加锁 数名额 写成员
  S-->>W: active 或 pending
```

## 一场活动怎么进场（2026-12-25，决定 D67）

两个开关分开设。“谁能进场”归活动（`signup` 执行），“名单用来做什么”归名单（`roster`）。

| 谁能进场 | 名单直接入场 | 名单只帮着填资料 |
| --- | --- | --- |
| 凭邀请码直接加入 | 名单上的人认领即入场，其他人报名即入场 | 认领只填资料，所有人照常报名 |
| 需要审批 | 名单上的人免审批 | 认领只填资料，所有人都要审批 |
| 仅限名单 | 只有名单上的人能进 | 设置不生效，认领即入场 |

认领直接入场不受名额和报名截止限制。没导入名单时，“仅限名单”的活动没人能进。

## 活动流程的几条规则（2026-12-25 修正，见决定 D66）

| 情形 | 现在的行为 |
| --- | --- |
| 被移出或退出的人 | 全员不在场的项目不展示、不参赛；他投的票和打的分不计。放回来就恢复。已经公布的名次不变 |
| 名单认领 | 不受名额和报名截止限制，界面上写明 |
| 创建者注销 | 他创建的已发布活动停止接收报名 |
| 拒绝报名 | 对方可以重新申请；移出才挡住以后的报名 |
| 改成直接加入 | 待审批的人按申请先后放行，名额满了就停 |
| 活动结束 | 成员和工作人员不能再操作板块（评委打分、收藏日程除外），主办方可以补录 |

还没处理的：

- 只用学号认领时，任何人填别人的学号就能占住那一行，本人看到的是“等主办方确认”，直到主办方驳回。
- 现场板块每个操作都锁板块那一行并读全场名单，200–300 人同时扫码签到的表现没有压测过。
