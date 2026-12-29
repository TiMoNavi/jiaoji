# 从十五个业务进程到七个

2026-12-29。按[服务补充](../reviews/stop-3-round-5-services.md)整理。箭头表示发起同步调用，反向通知用已有的领域事件。

## 合并前

在 `00331532` 的每个 `services/*/src/main.ts` 找必需的 `*_SERVICE_URL`，再和调用方登记核对，同一对有向边计一次。以下只列业务服务，另有入口、工具提供方和独立的后台任务。工具请求也要做成环检查，尤其是当时入口提供的头像工具。

| 调用方 | → 被调用方 |
| --- | --- |
| activity | event、file、identity、profile、signup |
| agent | assistant、event、identity、match、profile |
| assistant | activity、identity、profile、signup |
| contact | event、identity、match、signup |
| event | activity、agent、identity、roster、signup |
| file | identity |
| identity | signup |
| match | activity、contact、event、identity、profile、roster、signup |
| material | identity |
| notify | activity、contact、event、identity、signup |
| onboarding | identity |
| profile | agent、contact、event、file、identity、material、signup |
| roster | event、identity、onboarding、signup |
| share | event、identity、signup |
| signup | event、identity、profile、roster |

57 条边中有 16 条留在组内，34 条顺向，7 条反向。9 对直接互调。除 share、notify 外，另外 13 个业务服务都在同一个环中。

## 合并目标与写法

```mermaid
flowchart LR
  api[入口] --> agent[对话]
  agent --> match[找人]
  match --> profile[画像]
  profile --> contact[联系方式]
  contact --> event[活动]
  event --> file[文件]
  file --> identity[账号]
```

图示允许的方向，可以越过不需要的服务。实际进程、模块和端口见[清单](../../packages/schema/src/service-groups.ts)。入口可访问业务接口，不接数据库。仅对话组访问 LibreChat，工具不能调回入口。

1. 每组只有宿主 `src/main.ts` 读环境、装配和监听。各模块目录、数据分区、迁移和测试不变。进程账号只继承组内模块角色。不增加外部依赖。
2. 同组通过包的公开入口或 `public.ts`、`compose.ts` 导出函数，宿主在装配处传给需要的地方。模块不反调宿主，跨模块操作按用例顺序协调。必须一起成功的传同一事务，各模块只写自己的表。用账号组的资料接口和注销作样板。
3. 跨组继续按模块注册 `/internal/<模块>/<方法>`，调用方凭据按进程，方法授权按用途。用所属进程的环境变量，例如访问初步资料读 `IDENTITY_SERVICE_URL`，无需初步资料服务地址。同组不用网络。旧消费组名保留，已处理和待处理记录仍然生效。
4. 注册完成才由入口处理账号响应传来的邀请码，清除内部响应头，保留会话、表单跳转和报名失败时的提示。浏览器不能指定用户编号，入口不把邀请码写进日志。账号无需访问报名。
