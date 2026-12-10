# @jiaoji/policy

权限判定（纯函数，前后端共用）。所有读取都必须经过这里（08 §3）。

- `canSee(viewer, ctx, fact)`：人能看到；
- `usableFor(purpose, fact, ctx)`：AI 能用；
- `canCite(...)`：推荐理由能否引用；
- `filterProfile(profile, viewer, ctx)`：按访问者裁剪 profileData。

00 实现了基础规则（受众等级、活动范围、撤回、未成年人上限、推荐授权）和权限矩阵测试框架（`test/matrix.test.ts`）。**21 负责补齐完整规则并扩展矩阵**。
