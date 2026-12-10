# 参考资料（只读）

| 目录 | 是什么 | 用来定什么 |
| --- | --- | --- |
| [profile-template/](profile-template/README.md) | Amber 个人说明书模板 | **画像的信息结构** |
| [homepage/](homepage/README.md) | 同频首页（Next.js） | **美术与动效** |

规则：

- 这里的文件只作参考，**不要直接修改**。新代码需要用到时，提炼进 `packages/ui`、`packages/motion` 或 `packages/blocks`，并在提炼出的文件里注明来源。
- 仓库必须保持私有：`homepage/` 基于商业模板（Shadcn UI Kit 的 Signalry）；`profile-template/` 含有 Amber 的真实照片和联系二维码，只限授权范围内使用。
- 复制来源（2026-12-10）：`个人主页视觉复原/template/`（另加 `module-map.png`），以及 `参考frontend/首页/`（不含 `node_modules`、`.next`、历史版本截图）。
