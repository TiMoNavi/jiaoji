# 第一版能力验收对照

编号对应[开发步骤](../product/plan.md)。每项写出能做什么、虚构样例和可重跑的检查。构建和浏览器测试用本机进程，服务端测试里的外部服务用明确的替身。真实模型和真实设备另计。

| 编号 | 在产品里能做什么 | 样例与检查 |
| --- | --- | --- |
| R07 | 主办方、参加者和访客都打不开正式环境的开发预览。开发者在本机可显式启用。 | [开关组合](../../apps/app/test/preview.test.ts)、[正式构建请求](../../apps/app/test/pages/production.mjs)、[虚构人物和组件预览](../../apps/app/test/pages/previews.mjs) |
| B09 | 主办方能核对、编辑或切换五段，随时恢复自动，过期修改会被挡住，活动结束进入回顾。 | [河岸共创日与旧晚宴](../../services/event/test/fixtures/phase-samples.ts)、[六种主线](../../services/event/test/guides.test.ts)、[时间边界](../../services/event/test/phase-clock.test.ts)、[读写和通知](../../services/event/test/phase-service.test.ts)、[真实网关并发](../../scripts/e2e/phases.mjs) |
| D74、B21 基础权限 | 报名不采集出生信息。每次发布单选是否对外公开，关闭后旧链接和场外名单不显示本人，图里不回填私人草稿。 | [虚构注册](../../services/identity/test/registration.test.ts)、[发布](../../services/profile/test/publication.test.ts)、[受众](../../packages/policy/test/matrix.test.ts)、[保留真实出处](../../mocks/test/draft-store.test.ts)、[两个屏宽](../../apps/app/test/pages/visibility.mjs) |
| B01 | 创建者可自己填表、请助手起草、改草稿，再亲自发布。链接、海报和邀请码属于同一场，换下来的号码不会分配给其他场次。 | [虚构建场、并发及旧库](../../services/event/test/publish.test.ts)、[起草超时和邀请](../../apps/api/test/publish-invite.test.ts)、[活动接口](../../apps/api/test/events.test.ts) |
| B02 | 重新申请按本次时间排队，重复点不会多占名额。移出拦住再加入，放回时不带回原职责，活动一结束就停止新入场。 | [报名时间与权限](../../packages/policy/test/event.test.ts)、[审批与重试](../../services/signup/test/admission.test.ts)、[虚构的最后一席、放回和职责](../../apps/api/test/signup-admission.test.ts) |

## 怎么复查

- R07 按[测试说明](../../apps/app/test/pages/README.md)运行。正式构建用进程内路由器，模拟登录请求头。只验证预览隔离和正常产品路由。
- B09 执行 `pnpm --filter @jiaoji/event test --maxWorkers=1`。时段操作会写入真实内存数据库，使用可控时钟和模拟成员身份。六套主线样例核对 240 格里的重点位置。每格是否开放和本人完成状态在 U02 验收，不由时段表决定。真实网关走[独立联调](../../scripts/e2e/README.md)。
