# 个人画像模板参考（Amber 个人说明书）

**用途：画像信息结构的参考。** 它的视觉风格只保留为可选主题 `doc`；新产品的默认视觉以 [homepage](../homepage/README.md) 为准。

| 文件 | 内容 |
| --- | --- |
| `standalone.html` | 单文件版本（图片已内联，约 3.7MB），可以直接在浏览器中打开 |
| `profile-data.js` | **数据结构**：一个人的全部内容。新 profileData 的起点 |
| `template.js`、`template.css`、`icons.js` | 渲染器：12 个模块的固定顺序，各模块可以省略 |
| `module-map.png` | 12 个模块在原页面中的标注图 |
| `first-view.png` | 首屏截图 |
| `build-standalone.cjs` | 打包脚本 |
| `amber-license.txt` | 授权文件 |

**新方案如何使用它**：12 个模块到新积木的映射，以及它“还不够”的地方，见 [06 · 第 5 节](../../docs/design/06-blocks-and-templates.md)。

**注意**：`qr-*.png` 和 `standalone.html` 中有真实的联系二维码。不要用于演示数据、测试截图或任何公开的场合。
