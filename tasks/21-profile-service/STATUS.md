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

（留给下一个接手的会话：现在的进展、下一步、注意事项）
