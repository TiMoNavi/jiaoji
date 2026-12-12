# 21 · 画像领域服务（结构化文本、版本、发布、权限） · 进度

> 由负责本任务的会话维护。每次停下前更新。任务书见 [README.md](README.md)。

## 状态

未开始

## 已完成

（无）

## 进行中

（无）

## 阻塞与待决

（无）

## 对其他任务的请求

（无）

## 交接说明

- 2026-12-11，任务 11 的身份增量迁移增加会话和历史 handle。通过 `createIdentityModuleFromEnv().authenticate(request)` 获取项目用户 UUID。公开主页可通过 `GET /api/account/handles/:handle` 解析旧地址，展示权限由画像服务判断。
- 任务 22 已打磨内置镜头。学术镜头 P1 在 `projects` 收录论文与研究项目。黑客松的 `team` 在独立积木注册前可从用户确认的本场意图读取，`contact>=1` 由独立联系方式设置确认。选填项与明确跳过保留各自状态。六种画像草稿与受众视图见 [标杆](../../benchmarks/README.md)。
- 2026-12-11：真实的 `EventRead` 已实现（`apps/api/src/events/`），用 `createEventModule(...).read` 替换模拟桩。活动档案目前不带 `current_phase`。
